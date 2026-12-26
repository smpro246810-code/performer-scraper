import path from 'node:path';
import { config, validateDatabaseConfig } from './config.js';
import { loadPerformers, toBabepediaUrl } from './input/performers.js';
import { BabepediaScraper } from './scraper/babepedia.js';
import { createPerformerRepository } from './db/supabase-repository.js';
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
  const results = new Array(performers.length);

  console.log(
    `Scraping ${performers.length} performers from Babepedia (concurrency: ${config.concurrency}).`,
  );
  try {
    await runWorkers(performers, config.concurrency, async (performer, index) => {
      const profileUrl = toBabepediaUrl(performer.name, config.babepediaBaseUrl);
      const completedAt = new Date().toISOString();
      try {
        const scraped = await scraper.scrape(performer);
        let databaseResult = { action: 'dry-run', id: '' };
        if (repository) databaseResult = await repository.save(scraped.data);
        const fieldsMissing = PROFILE_FIELDS.filter((field) => {
          const value = scraped.data[field];
          return value == null || value === '' || (Array.isArray(value) && value.length === 0);
        });
        const status = fieldsMissing.length > PROFILE_FIELDS.length * 0.65 ? 'partial' : 'success';
        results[index] = {
          performer_name: performer.name,
          profile_url: scraped.url || profileUrl,
          status,
          database_action: databaseResult.action,
          row_uuid: databaseResult.id,
          scrape_method: scraped.method,
          fields_extracted: scraped.extractedFields.join(' | '),
          fields_missing: fieldsMissing.join(' | '),
          reason:
            status === 'partial' ? 'Profile loaded, but most supported fields were not found.' : '',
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
