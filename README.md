# Performer scraper

Scrapes metadata and image URLs from Babepedia profile pages and writes one row per performer to the Supabase `public."Performers"` table. Images are not downloaded or uploaded; their URLs are stored in `"Profile Image URLs"`.

## Setup

1. Install Node.js 22 or newer.
2. Install dependencies: `npm install`.
3. Install the Playwright Chromium browser: `npx playwright install chromium`.
4. Copy `.env.example` to `.env` and set `SUPABASE_URL` and `SUPABASE_SECRET_KEY`.
5. Put one performer name per line in `data/performers_list.txt`.

Keep the Supabase service-role key private. It bypasses Row Level Security and must never be bundled into a client-side app.

If a run reports `permission denied for table Performers`, apply the SQL in `supabase/migrations/20261226000000_grant_performers_service_role.sql` in the Supabase SQL Editor. The scraper performs `SELECT`, `INSERT`, and `UPDATE` operations; the migration grants only those table privileges to `service_role`.

## Run

```powershell
npm start
npm start -- --dry-run
npm start -- --input .\data\performers_list.txt
```

## Custom SQL queries

Store named read-only SELECT queries in `custom-queries/queries.sql`:

```sql
-- name: pornstar_names
-- description: Pornstar names in ascending order
SELECT "Name"
FROM public."Performers"
WHERE "Category" = 'Pornstar'
ORDER BY "Name" ASC;
```

Set `DATABASE_URL` in `.env`, then run:

```powershell
npm run query -- --list
npm run query -- --name pornstar_names
npm run query -- --name query_one --name query_two
npm run query -- --all
```

Each run creates a new timestamped text file in `custom-query-results/`. The runner permits only
single SELECT statements (including WITH ... SELECT) and sets the PostgreSQL session transaction
to read-only. Use a read-only database role for the `DATABASE_URL` where possible.

## Code quality

```powershell
npm run format       # Format supported project files with Prettier
npm run format:check # Check formatting without changing files
npm run lint         # Run ESLint
npm run lint:fix     # Apply safe ESLint fixes
```

The scraper tries ordinary HTTP first and uses a standard Playwright browser only when the page needs JavaScript or the HTTP response cannot be parsed. It uses configurable concurrency (`SCRAPE_CONCURRENCY`, default `1`) and does not use stealth plugins or anti-bot challenge bypasses. Transient network, timeout, HTTP 429, and HTTP 5xx errors are retried up to `SCRAPE_RETRIES` times (default `2`) with exponential backoff starting at `RETRY_DELAY_MS` (default `2000`). Detected anti-bot challenges and other permanent errors are not retried; the profile is marked failed with the reason in the CSV report. `Body Type` is saved from Babepedia when present. When Babepedia's `Breast Type` is `Fake/Enhanced` (case-insensitive), `Breast Implant Type` is read from the Boobpedia `Boobs` row; values such as `silicone implants` are saved as the material alone (for example, `Silicone`). Otherwise, the implant lookup is skipped and no implant type is saved.

## Database behavior

- A row is looked up by exact `"Babepedia"` profile URL first, then by exact `"Name"` for legacy rows.
- Existing rows are updated by their UUID `id`; new rows are inserted and receive the database-generated UUID.
- Non-empty scraped values overwrite existing values. Missing/empty scrape values leave existing database values intact.
- For existing rows, `Name`, `Aliases`, `Category`, `Ethnicity`, `Pubic Hair`, `Body Type`, `Breast Type`, `Breast Implant Type`, `Boobpedia`, `Porn Pics`, `TW Pornstars`, `Profile Image URLs`, `Picture Sets`, `Leakshaven`, `Bunkr`, `WatchPorn`, `FoxPrn`, `HQporner`, `WhoresHub`, `Eporner`, `Perverzija`, `PornTrex`, and `TNAFlix` are left unchanged. These columns are still populated on new rows.
- `"Category"` is derived from `"Professions"`: `Porn Star` or `MILF Porn Star` (including entries marked `(former)`) → `Pornstar`; otherwise `Actress` → `Celeb`; all other/missing profession lists → `OF Model`.
- For numeric measurements, height is normalized to centimeters and weight to kilograms when source units are present; a bare number is kept as-is.
- `updated_at` is set on updates and inserts.

## Reports

Each run writes a timestamped CSV into `reports/`. It includes each input performer, generated profile URL, scrape status, database action and UUID, method used, extracted/missing field names, failure/partial reason, and completion time. Failed profiles do not stop the rest of the run.

## Project structure

- `src/cli.js` — command-line entry point and bounded worker pool
- `src/config.js` — environment/configuration
- `src/input/` — performer input and Babepedia URL generation
- `src/scraper/` — HTTP/browser fetching and profile parsing
- `src/db/` — category derivation and Supabase repository
- `src/report/` — CSV report writer
- `data/` — performer names
- `reports/` — generated run reports
