import path from 'node:path';
import { config, validateDatabaseConfig } from './config.js';
import { loadPerformers, toBabepediaUrl } from './input/performers.js';
import { BabepediaScraper } from './scraper/babepedia.js';
import {
  scrapeBoobpediaBreastImplantType,
  scrapeBoobpediaPubicHair,
} from './scraper/boobpedia.js';
import {
  createPerformerRepository,
  matchCustomOption,
  resolveAgeGroup,
} from './db/supabase-repository.js';
import { writeCsvReport } from './report/csv-report.js';

const PROFILE_FIELDS = [
  'Aliases',
  'Rating',
  'Rank',
  'Age',
  'Born',
  'Years active',
  'Birthplace',
  'Nationality',
  'Ethnicity',
  'Professions',
  'Sexuality',
  'Hair Color',
  'Eye Color',
  'Height',
  'Weight',
  'Measurements',
  'Bra/Cup Size',
  'Tattoos',
  'Piercings',
  'Pubic Hair',
  'Performances',
  'Body Type',
  'Body Shape',
  'Breast Type',
  'Breast Implant Type',
  'Breast Size',
  'Breast Shape',
  'Booty Type',
  'Booty Size',
  'Booty Shape',
  'Age Group',
  'Profile Image URLs',
];

function parseArgs(args) {
  const options = { dryRun: false, inputFile: config.inputFile };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--input') {
      if (!args[index + 1]) throw new Error('--input requires a file path.');
      options.inputFile = path.resolve(args[++index]);
    } else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

function printHelp() {
  console.log(`Usage: npm start [-- --input <file>] [--dry-run]

  --input <file>  Read one performer name per line (default: data/performers_list.txt)
  --dry-run       Scrape and write the CSV report without connecting to Supabase
  --help          Show this help`);
}

async function runWorkers(items, concurrency, worker) {
  let nextIndex = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (true) {
        const index = nextIndex++;
        if (index >= items.length) return;
        await worker(items[index], index);
      }
    }),
  );
}

function isRetryableScrapeError(error) {
  const message = error.message || '';
  if (/anti-bot challenge|profile was not found/i.test(message)) return false;
  return (
    /HTTP (?:429|5\d\d)/i.test(message) ||
    /timeout|timed out|fetch failed|network|ECONN|EAI_AGAIN|ENOTFOUND|net::ERR_/i.test(message)
  );
}

async function scrapeWithRetries(scraper, performer) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await scraper.scrape(performer);
    } catch (error) {
      if (attempt >= config.scrapeRetries || !isRetryableScrapeError(error)) throw error;
      const delayMs = config.retryDelayMs * 2 ** attempt;
      console.warn(
        `Retrying ${performer.name} in ${delayMs}ms after transient error (${attempt + 1}/${config.scrapeRetries} retries): ${error.message}`,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) return printHelp();
  if (!options.dryRun) validateDatabaseConfig();

  const performers = await loadPerformers(options.inputFile);
  if (!performers.length) throw new Error(`No performer names found in ${options.inputFile}.`);

  const scraper = new BabepediaScraper({
    timeoutMs: config.requestTimeoutMs,
    browserFallback: config.browserFallback,
    baseUrl: config.babepediaBaseUrl,
  });
  const repository = options.dryRun
    ? null
    : createPerformerRepository({
        url: config.supabaseUrl,
        key: config.supabaseKey,
        tableName: config.tableName,
      });
  let customOptions = { breastTypeOptions: [], ageGroupOptions: [] };
  let customOptionsError = '';
  if (repository) {
    try {
      customOptions = await repository.getCustomOptions();
      console.log(
        `Loaded ${customOptions.breastTypeOptions.length} Breast Type and ${customOptions.ageGroupOptions.length} Age custom options.`,
      );
    } catch (error) {
      customOptionsError = `Could not load Custom Options values: ${error.message}`;
      console.error(customOptionsError);
    }
  } else {
    customOptionsError =
      'Dry run: Custom Options were not loaded, so Breast Type and Age Group were not mapped.';
  }
  const results = new Array(performers.length);

  console.log(
    `Scraping ${performers.length} performers from Babepedia (concurrency: ${config.concurrency}).`,
  );
  try {
    await runWorkers(performers, config.concurrency, async (performer, index) => {
      const profileUrl = toBabepediaUrl(performer.name, config.babepediaBaseUrl);
      const completedAt = new Date().toISOString();
      try {
        const scraped = await scrapeWithRetries(scraper, performer);
        const sourceErrors = customOptionsError ? [customOptionsError] : [];
        try {
          scraped.data['Pubic Hair'] = await scrapeBoobpediaPubicHair(
            scraped.data.Boobpedia,
            config.requestTimeoutMs,
          );
          if (!scraped.extractedFields.includes('Pubic Hair')) {
            scraped.extractedFields.push('Pubic Hair');
          }
        } catch (error) {
          sourceErrors.push(`Boobpedia Pubic Hair: ${error.message}`);
        }
        const breastType = scraped.data['Breast Type']?.trim().toLocaleLowerCase();
        if (breastType === 'fake/enhanced') {
          try {
            scraped.data['Breast Implant Type'] = await scrapeBoobpediaBreastImplantType(
              scraped.data.Boobpedia,
              config.requestTimeoutMs,
            );
            if (!scraped.extractedFields.includes('Breast Implant Type')) {
              scraped.extractedFields.push('Breast Implant Type');
            }
          } catch (error) {
            sourceErrors.push(`Boobpedia Breast Implant Type: ${error.message}`);
          }
        } else {
          delete scraped.data['Breast Implant Type'];
          scraped.extractedFields = scraped.extractedFields.filter(
            (field) => field !== 'Breast Implant Type',
          );
        }
        if (scraped.data['Breast Type']) {
          const canonicalBreastType = matchCustomOption(
            scraped.data['Breast Type'],
            customOptions.breastTypeOptions,
          );
          if (canonicalBreastType) {
            scraped.data['Breast Type'] = canonicalBreastType;
          } else if (
            scraped.data['Breast Type'].toLocaleLowerCase() === 'real (removed implants)'
          ) {
            scraped.data['Breast Type'] = 'Real (Removed implants)';
          } else {
            sourceErrors.push(
              `Custom Options Breast Type: no exact option matched "${scraped.data['Breast Type']}".`,
            );
            delete scraped.data['Breast Type'];
            scraped.extractedFields = scraped.extractedFields.filter(
              (field) => field !== 'Breast Type',
            );
          }
        }
        if (scraped.data.Age !== undefined && scraped.data.Age !== null) {
          const ageGroup = resolveAgeGroup(scraped.data.Age, customOptions.ageGroupOptions);
          if (ageGroup.option) {
            scraped.data['Age Group'] = ageGroup.option;
            if (!scraped.extractedFields.includes('Age Group')) {
              scraped.extractedFields.push('Age Group');
            }
          } else if (ageGroup.reason) {
            sourceErrors.push(`Custom Options Age Group: ${ageGroup.reason}`);
            delete scraped.data['Age Group'];
          }
        }
        let databaseResult = { action: 'dry-run', id: '' };
        if (repository) databaseResult = await repository.save(scraped.data);
        const fieldsMissing = PROFILE_FIELDS.filter((field) => {
          const value = scraped.data[field];
          return value == null || value === '' || (Array.isArray(value) && value.length === 0);
        });
        const status =
          sourceErrors.length || fieldsMissing.length > PROFILE_FIELDS.length * 0.65
            ? 'partial'
            : 'success';
        results[index] = {
          performer_name: performer.name,
          profile_url: scraped.url || profileUrl,
          status,
          database_action: databaseResult.action,
          row_uuid: databaseResult.id,
          scrape_method: scraped.method,
          fields_extracted: scraped.extractedFields.join(' | '),
          fields_missing: fieldsMissing.join(' | '),
          source_errors: sourceErrors.join(' | '),
          reason:
            sourceErrors.join(' | ') ||
            (status === 'partial'
              ? 'Profile loaded, but most supported fields were not found.'
              : ''),
          completed_at: completedAt,
        };
        console.log(`[${index + 1}/${performers.length}] ${status}: ${performer.name}`);
      } catch (error) {
        results[index] = {
          performer_name: performer.name,
          profile_url: profileUrl,
          status: 'failed',
          database_action: 'none',
          row_uuid: '',
          scrape_method: 'http/browser',
          fields_extracted: '',
          fields_missing: PROFILE_FIELDS.join(' | '),
          source_errors: '',
          reason: error.message,
          completed_at: completedAt,
        };
        console.error(
          `[${index + 1}/${performers.length}] failed: ${performer.name} — ${error.message}`,
        );
      }
    });
  } finally {
    await scraper.close();
  }

  const reportPath = await writeCsvReport(results, config.reportsDirectory);
  const failed = results.filter((result) => result.status === 'failed').length;
  const partial = results.filter((result) => result.status === 'partial').length;
  console.log(
    `Finished: ${performers.length - failed - partial} complete, ${partial} partial, ${failed} failed.`,
  );
  console.log(`CSV report: ${reportPath}`);
  if (failed || partial) process.exitCode = 2;
}

main().catch((error) => {
  console.error(`Scrape stopped: ${error.message}`);
  process.exitCode = 1;
});
