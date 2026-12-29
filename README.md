# Performer Scraper

Performer Scraper is a Node.js command-line application that:

1. reads performer names;
2. creates Babepedia profile URLs;
3. fetches and parses public profile metadata;
4. supplements selected fields from Boobpedia;
5. maps fields to Supabase/PostgreSQL custom-option values;
6. inserts or updates a Supabase `Performers` table;
7. writes a timestamped CSV report for every input performer.

The scraper is designed for public metadata collection, not for downloading or storing profile images. Image URLs found in the page are stored in the database; image bytes are not downloaded or uploaded.

> Use the scraper responsibly and in accordance with the source sites' terms, robots rules, applicable law, and your organization's policies. The project has no stealth-browser or challenge-bypass implementation.

## Table of contents

- [How the project works](#how-the-project-works)
- [Requirements](#requirements)
- [Installation](#installation)
- [Configuration](#configuration)
- [Environment variables](#environment-variables)
- [Running the scraper](#running-the-scraper)
- [Scraping flow](#scraping-flow)
- [Babepedia parsing](#babepedia-parsing)
- [Boobpedia supplements](#boobpedia-supplements)
- [Retry behavior](#retry-behavior)
- [Concurrency](#concurrency)
- [Database updates](#database-updates)
- [Categories and custom options](#categories-and-custom-options)
- [Reports](#reports)
- [Custom read-only SQL queries](#custom-read-only-sql-queries)
- [Project structure](#project-structure)
- [Tools and dependencies](#tools-and-dependencies)
- [Testing and code quality](#testing-and-code-quality)
- [Operational and implementation notes](#operational-and-implementation-notes)

## How the project works

At a high level, `src/cli.js` is the orchestrator:

1. It loads `.env` through `dotenv/config`.
2. It parses CLI arguments.
3. It validates database settings unless `--dry-run` is used.
4. It reads the performer input file.
5. It creates a Babepedia scraper.
6. It creates a Supabase repository, unless in dry-run mode.
7. It loads `Breast Type` and `Age` custom-option values from the Supabase `Custom Options` table.
8. It processes performers through a bounded worker pool.
9. It optionally obtains Boobpedia values.
10. It inserts or updates Supabase rows.
11. It closes the scraper and writes a CSV report.

The orchestration is fail-soft at the performer level: a failure for one profile is recorded and the remaining performers continue to run.

## Requirements

- Node.js 22 or newer is recommended for the ECMAScript and Node APIs used by the project.
- npm.
- Chromium if Playwright fallback is needed or enabled:

  ```powershell
  npx playwright install chromium
  ```

- A Supabase project and appropriate key for database writes, or `--dry-run`.
- PostgreSQL access if using `npm run query`.

## Installation

From the project root:

```powershell
npm install
npx playwright install chromium
copy .env.example .env
```

Edit `.env` and add the values for the environment in which the scraper runs.

The repository's `.gitignore` should keep `.env` and real credentials out of source control. Do not commit real Supabase keys or PostgreSQL connection strings.

## Configuration

Configuration is centralized in `src/config.js`.

| Setting | Source | Default | Notes |
| --- | --- | --- | --- |
| Project root | Derived from `src/config.js` | Repository parent of `src` | Used to resolve relative input/report paths |
| Performer input | `PERFORMERS_FILE` | `data/performers_list.txt` | Relative paths are resolved from the project root |
| Reports directory | `REPORTS_DIRECTORY` | `reports` | Relative paths are resolved from the project root |
| Supabase table | `SUPABASE_TABLE` | `Performers` | Table name passed to Supabase |
| Concurrency | `SCRAPE_CONCURRENCY` | `1` | Must be a positive integer |
| Retries | `SCRAPE_RETRIES` | `2` | Number of retry attempts after the initial attempt |
| Retry delay | `RETRY_DELAY_MS` | `2000` | Base delay in milliseconds |
| Request timeout | `REQUEST_TIMEOUT_MS` | `30000` | Used for fetch and browser operations |
| Browser fallback | `BROWSER_FALLBACK` | `true` | Only exact value `false` disables fallback |
| Babepedia base URL | Hard-coded | `https://www.babepedia.com` | No environment override in the current code |

Positive-integer configuration values are validated. An undefined or empty environment value uses the fallback; zero, negative numbers, decimals, and nonnumeric values throw an error naming the setting.

CLI arguments are not stored in `src/config.js`; `--input` and `--dry-run` are parsed in `src/cli.js`.

## Environment variables

Start from `.env.example`.

### Scraper and Supabase

| Variable | Required | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | Yes for normal runs | Supabase project URL |
| `SUPABASE_SECRET_KEY` | Yes for normal runs, unless a legacy key alias is set | Preferred server-side Supabase secret key |
| `SUPABASE_SERVICE_ROLE_KEY` | Legacy fallback | Used when `SUPABASE_SECRET_KEY` is absent |
| `SUPABASE_KEY` | Legacy fallback | Used if neither of the preceding key variables is set |
| `SUPABASE_TABLE` | No | Supabase table name, default `Performers` |
| `PERFORMERS_FILE` | No | Performer input file |
| `REPORTS_DIRECTORY` | No | CSV report directory |
| `SCRAPE_CONCURRENCY` | No | Positive worker count |
| `SCRAPE_RETRIES` | No | Retry count after the initial attempt |
| `RETRY_DELAY_MS` | No | Initial retry delay |
| `REQUEST_TIMEOUT_MS` | No | Fetch/browser timeout |
| `BROWSER_FALLBACK` | No | Set exactly `false` to disable |

The normal scraper code requires `SUPABASE_URL` and one of `SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `SUPABASE_KEY`. The secret/service-role key is privileged: it can bypass normal Row Level Security policy behavior in the configured Supabase client and must only be used in a trusted server-side or local operator environment.

### Custom PostgreSQL query runner

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes for `npm run query` | PostgreSQL connection string |
| `PGSSLMODE` | No | Set `disable` for a non-TLS local/direct connection; otherwise the runner uses SSL with `rejectUnauthorized: false` |

These variables are separate from the Supabase scraper variables. The query runner uses `pg` and a direct PostgreSQL connection rather than the Supabase JavaScript client.

## Running the scraper

Add one performer name per line to `data/performers_list.txt`:

```text
Example Name
Another Performer
# Lines beginning with # are comments
```

Run from the project root:

```powershell
npm start
```

Equivalent:

```powershell
npm run scrape
```

Scrape an alternate input file:

```powershell
npm start -- --input .\data\performers_list.txt
```

Run without Supabase reads/writes:

```powershell
npm start -- --dry-run
```

Dry-run behavior scrapes profiles and writes the CSV report, but it does not connect to Supabase or load custom options. Breast Type and Age Group cannot be fully canonicalized in this mode.

Show CLI help:

```powershell
npm start -- --help
```

Unknown CLI arguments cause an error.

## Scraping flow

### Input normalization

`src/input/performers.js`:

- reads the input UTF-8 file;
- trims lines;
- ignores blank lines and lines whose trimmed first character is `#`;
- removes duplicate names using NFKC-normalized, case-normalized keys;
- preserves the original input spelling of the first occurrence;
- records the source line number.

Babepedia URLs are generated from the name:

- compatibility/combining marks are removed;
- `&` becomes ` and `;
- parentheses are handled specially;
- other unsupported characters become `_`;
- leading/trailing underscores are removed;
- the result is appended to `/babe/`.

The URL is not necessarily guaranteed to exist. It is tested/fetched during the scrape.

### HTTP fetch

The first scrape attempt uses Node's built-in `fetch` with:

- `AbortSignal.timeout(REQUEST_TIMEOUT_MS)`;
- `Accept: text/html,application/xhtml+xml`;
- user-agent `PerformerMetadataScraper/1.0`.

The response body is checked for challenge text before profile parsing.

If the HTTP fetch or parse fails and browser fallback is enabled, the scraper may use Playwright Chromium. Browser fallback is not a stealth or anti-bot mechanism.

### Playwright fallback

The single Chromium browser is created lazily and reused for the run. For a fallback page:

- images, media, and fonts are aborted;
- navigation uses `domcontentloaded`;
- the configured timeout is used;
- the scraper waits briefly for `networkidle`, catching timeout so it does not make `networkidle` mandatory;
- page content is checked for anti-bot challenge text;
- profile HTML is parsed;
- the page is closed after processing.

If fallback cannot be used or challenge/permanent profile-not-found conditions are detected, the profile is failed rather than silently guessed.

## Babepedia parsing

`src/scraper/parse-profile.js` uses Cheerio to inspect HTML.

Supported pair extraction includes:

- `.info-item` label/value pairs;
- table rows;
- `dt`/`dd` pairs;
- limited profile/babe container fallbacks.

Known labels are mapped to canonical database field names. Arrays and scalar fields are separated, including:

- aliases;
- nationality and ethnicity;
- professions;
- hair color;
- tattoos and piercings;
- performances;
- profile/image URLs;
- selected picture-set URLs.

Additional parsing:

- **Age/rank:** integer parsing.
- **Height:** centimeters, feet/inches, and inches are converted to centimeters when units are recognizable.
- **Weight:** kilograms and pounds are converted to kilograms or stored as bare numbers.
- **Bare numeric height/weight values:** because no source unit is available, the scraper retains the bare number rather than applying a conversion.
- **Born:** Babepedia birthday/year links can build a `YYYY-MM-DD` value; otherwise supported date text is converted.
- **Nationality:** comma/semicolon/pipe values are split and parentheses are cleaned.
- **South Asian normalization:** if nationality contains a configured South Asian nationality and an ethnicity is `Asian`, the ethnicity is changed to `South Asian`.
- **Aliases:** aliases are parsed from `.aliasbox`; duplicate aliases are merged, known site information is retained, and supported alias notes are retained.
- **Structured data:** JSON-LD Person objects are used as fallback for selected fields.
- **Images:** gallery links from `#profbox2` are collected.
- **User picture sets:** links following an “Uploaded by our users” gallery heading are collected.
- **Performances:** performance sections are collected from adjacent profile items.

A page that looks like an anti-bot challenge is rejected. A limited not-found check rejects generated URLs that appear to be missing profiles. Parsing must find at least one supported metadata or image field beyond `Name` and `Babepedia`, or it throws “no supported metadata or image URLs” and the profile fails.

## Boobpedia supplements

After Babepedia parsing, `src/cli.js` requests Boobpedia Pubic Hair for the related Boobpedia URL generated in `related-site-links.js`.

- The table row labeled `Pubic Hair` is read.
- Comma-separated values are normalized.
- Duplicate values are removed.
- `Trimmed/Shaved` and `Full Bush` receive canonical normalization.

If the parsed Babepedia breast type is exactly `Fake/Enhanced` case-insensitively, the scraper separately reads the Boobpedia `Boobs` table row and follows an implant-category link. Text such as `silicone implants` is reduced to the material/name and its leading letter is title-cased; for example, `Silicone`.

If breast type is not fake/enhanced, a parsed implant type is removed from the Babepedia record and the implant lookup is skipped.

Boobpedia failures are `source_errors`, not always whole-profile failures:

- a Pubic Hair or implant lookup failure is recorded;
- the rest of Babepedia data can still be saved;
- only a fatal Babepedia scrape error prevents the normal save flow.

## Retry behavior

`scrapeWithRetries` in `src/cli.js` initially executes the scrape and allows `SCRAPE_RETRIES` additional attempts. For example, the default `SCRAPE_RETRIES=2` means one initial attempt and up to two retries.

An error is retried only when it is considered transient:

- HTTP 429;
- HTTP 5xx;
- timeout/timed-out text;
- fetch failed;
- network text;
- common Node/DNS/system/network patterns such as `ECONN`, `EAI_AGAIN`, `ENOTFOUND`, and Playwright `net::ERR_` patterns.

Permanent anti-bot challenge and profile-not-found conditions are not retried.

Backoff is exponential:

```text
base delay × 2^attempt
```

The base delay is `RETRY_DELAY_MS`, and attempts begin at zero. With the default 2000 ms and two retries, the delays are 2000 ms and 4000 ms. “In 1/2 retries” and similar console text describes retry progress; it is not an HTTP retry-loop limit for 429/5xx browser fallback.

Boobpedia supplemental requests have timeouts but do not use the main retry wrapper. Browser fallback does not add stealth or challenge bypass behavior.

## Concurrency

The main run uses a bounded shared-index worker pool:

- worker count is `min(SCRAPE_CONCURRENCY, performer count)`;
- every worker repeatedly claims the next array index;
- workers do not spawn an unbounded promise for every performer;
- results are written back into the original input index to preserve input order;
- `Promise.all` waits for all workers.

For `SCRAPE_CONCURRENCY=1`, performers are effectively handled serially. Higher values increase simultaneous HTTP/browser/Supabase work and should be chosen based on source-site behavior, local resources, and database/API limits.

Concurrency is not a Playwright pool: browser fallback reuses one Chromium browser, but pages are created and closed by concurrent workers as needed.

## Database updates

The repository is implemented in `src/db/supabase-repository.js` using `@supabase/supabase-js`.

The Supabase client:

- does not persist an auth session;
- disables automatic token refresh;
- uses the Supabase URL and key supplied by `src/config.js`.

### Matching

Before saving, the repository searches:

1. exact match on the `Babepedia` URL;
2. exact match on `Name` if no URL match exists.

Both lookups ask for at most two rows:

- no match: insert;
- one match: update;
- more than one match: abort for ambiguity rather than guessing.

This protects against accidental updates when legacy duplicate rows or duplicate names exist.

### Insert

For a new row:

- non-null, non-empty values are added to the insert payload;
- empty arrays and empty-string-like values are omitted;
- `updated_at` is set to the current ISO timestamp;
- the database-generated `id` is requested and returned.

The database itself must generate or otherwise supply `id` and schema defaults/constraints as configured.

### Update

For an existing row:

- a patch is built from non-empty scraped values;
- empty values do not overwrite existing values;
- `updated_at` is set;
- the update is issued with an exact `id` filter;
- `Name`, `Aliases`, `Category`, `Ethnicity`, `Body Type`, `Breast Type`, `Breast Implant Type`, `Boobpedia`, `Porn Pics`, `TW Pornstars`, `Profile Image URLs`, `Picture Sets`, `Leakshaven`, `Bunkr`, `WatchPorn`, `FoxPrn`, `HQporner`, `WhoresHub`, `Eporner`, `Perverzija`, `PornTrex`, and `TNAFlix` are protected from update by this current code.

`Pubic Hair` is **not** in the protected list and can be updated when non-empty. Array columns other than `Pubic Hair` are generally also protected if listed above or may be updated if not protected and not empty.

Protected existing fields can still be populated on a new row. A protected field will not replace an existing database value.

The implementation does not perform a Supabase upsert; it explicitly queries and then inserts or updates.

### Array columns

The repository recognizes array fields including aliases, nationality, ethnicity, professions, hair color, tattoos, piercings, Pubic Hair, performances, profile URLs, picture sets, Bunkr, and Other Sites. Empty arrays are not included in the insert/update payload.

### Supabase privileges

`supabase/migrations/20261226000000_grant_performers_service_role.sql` grants:

- schema usage;
- select, insert, and update on `public."Performers"`;
- select on `public."Custom Options"`;

to `service_role`. The repository uses select, insert, update, and custom-option select. It does not create the tables or define their full schema in this migration.

If permissions are missing, apply appropriate migrations/policies in Supabase and verify the actual key role and table privileges.

## Categories and custom options

If Professions is present and non-empty, `deriveCategory` maps it:

1. `Porn Star` or `MILF Porn Star`, including entries with trailing `(former)`, to `Pornstar`.
2. otherwise `Actress` to `Celeb`.
3. all other/missing lists to `OF Model`.

There is currently a mismatch in the bundled examples: `src/db/category.js` derives
`Celeb`, while `custom-queries/queries.sql`'s `celeb_names` query filters for
`'Celebrity'`. If the database uses `Celebrity`, update the category derivation or the
query (and its existing data) so they agree.

If there are no professions and no existing row category, the repository assigns `OF Model` only when creating or saving that shape. Existing category is protected from scraped updates.

Before processing, normal (non-dry-run) mode loads:

- `Breast Type` values from `Custom Options`;
- `Age` range labels from `Custom Options`.

Breast Type values are matched case-insensitively and whitespace-normalized. `Real (Removed implants)` has an explicit canonical fallback. If no exact option matches, it is removed from this scrape payload and reported as a custom-option source error.

Age labels are parsed for:

- open-ended labels such as `18+`;
- bounded labels using `-`, `–`, or `to`.

A unique matching age range becomes `Age Group`; ambiguous/no-match results are source errors and remove the computed field.

These lookups require normal run Supabase access and may fail independently. A custom-options load failure is reported and remains in the worker's source errors.

## Reports

Each run writes:

```text
reports/babepedia-scrape-<ISO timestamp>.csv
```

Colons and dots in the ISO timestamp are converted to hyphens for the filename.

Columns:

- `performer_name`
- `profile_url`
- `status`
- `database_action`
- `row_uuid`
- `scrape_method`
- `fields_extracted`
- `fields_missing`
- `source_errors`
- `reason`
- `completed_at`

Statuses:

- `success`: no source errors and fewer than roughly 65% of supported fields missing.
- `partial`: source errors exist or at least roughly 65% of supported fields are missing.
- `failed`: fatal profile or orchestration error.

The CSV is created even when the whole run has failures. CSV fields are escaped for commas, quotes, and line breaks.

The process exit code is:

- `0` for a completed run with no partial/failed results;
- `2` if one or more partial or failed performers exist;
- `1` if startup or a top-level fatal error stops the run.

## Custom read-only SQL queries

Named queries are stored in `custom-queries/queries.sql`:

```sql
-- name: pornstar_names
-- description: Pornstar names
SELECT "Name"
FROM public."Performers"
WHERE "Category" = 'Pornstar'
ORDER BY "Name" ASC;
```

Run:

```powershell
npm run query -- --list
npm run query -- --name pornstar_names
npm run query -- --name query_one --name query_two
npm run query -- --all
```

The query runner:

- parses `-- name:` markers;
- rejects duplicate/empty named blocks;
- allows only a single SELECT or WITH…SELECT statement;
- rejects SQL statements after comment/string stripping;
- sets `default_transaction_read_only = on`;
- catches per-query errors and continues;
- writes timestamped text reports to `custom-query-results/`;
- uses `DATABASE_URL` and optional `PGSSLMODE`.

The runner is an application-level safety check, not a replacement for database permissions or a read-only database role. Prefer a read-only role and test that privileges prevent writes.

## Project structure

```text
src/
  cli.js                    # CLI, worker pool, retry and orchestration
  config.js                 # dotenv and environment configuration
  normalization.js          # Pubic Hair normalization
  custom-query-runner.js    # Direct PostgreSQL named query runner
  input/
    performers.js           # Input parsing and Babepedia URL generation
  scraper/
    babepedia.js            # Fetch, browser fallback, lifecycle
    boobpedia.js            # Boobpedia supplements
    parse-profile.js        # Babepedia Cheerio parser
    related-site-links.js   # Related-site URL generation
  db/
    category.js             # Category derivation
    supabase-repository.js  # Matching, insert/update, custom options
  report/
    csv-report.js           # CSV report output
data/
  performers_list.txt       # Default performer input
reports/                    # Generated scrape reports
custom-queries/             # Named SQL query definitions
custom-query-results/       # Generated query-runner reports
supabase/migrations/        # Project SQL grants
```

## Tools and dependencies

Runtime dependencies:

- **Node.js built-in `fetch` and timers:** HTTP scraping and abort timeout.
- **Cheerio:** HTML parsing for Babepedia/Boobpedia DOM data.
- **Playwright Chromium:** browser fallback.
- **Supabase JavaScript client:** table reads/writes and custom-option reads.
- **pg:** direct PostgreSQL custom-query runner.
- **dotenv:** `.env` loading.

Development dependencies:

- **ESLint:** static JavaScript checks.
- **Prettier:** formatting.
- **Node built-in test runner:** tests invoked with `node --test`.

No stealth plugin, CAPTCHA solver, anti-bot bypass, proxy manager, or headless browser evasion is used.

## Testing and code quality

Run tests:

```powershell
npm test
```

Format:

```powershell
npm run format
npm run format:check
```

Lint:

```powershell
npm run lint
npm run lint:fix
```

The repository includes tests near implementation modules, including:

- `src/custom-query-runner.test.js`
- `src/input/performers.test.js`

Before production use, also validate the Supabase schema and privileges against the environment, and run a small controlled scrape to inspect report/status behavior.

## Operational and implementation notes

- The scraper stores URLs and extracted text/arrays/numbers, not downloaded image files.
- Browser fallback is shared, while concurrent profile pages are separate Chromium pages.
- A higher concurrency setting can create more source-site and database load.
- Failed or partial performers do not stop workers processing the remaining input.
- Existing data is protected selectively rather than through a blanket “don't update anything” policy.
- The README documents current code behavior; table shape, constraints, policies, and generated database defaults are environment/schema concerns and are not fully created by this repository's migration.
- Supabase service/secret keys should never be exposed in client-side code or committed.
