import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function positiveInteger(value, fallback, label) {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${label} must be a positive integer.`);
  }
  return parsed;
}

export const config = {
  projectRoot,
  inputFile: path.resolve(projectRoot, process.env.PERFORMERS_FILE || 'data/performers_list.txt'),
  reportsDirectory: path.resolve(projectRoot, process.env.REPORTS_DIRECTORY || 'reports'),
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseKey:
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_KEY,
  tableName: process.env.SUPABASE_TABLE || 'Performers',
  concurrency: positiveInteger(process.env.SCRAPE_CONCURRENCY, 1, 'SCRAPE_CONCURRENCY'),
  scrapeRetries: positiveInteger(process.env.SCRAPE_RETRIES, 2, 'SCRAPE_RETRIES'),
  retryDelayMs: positiveInteger(process.env.RETRY_DELAY_MS, 2_000, 'RETRY_DELAY_MS'),
  requestTimeoutMs: positiveInteger(process.env.REQUEST_TIMEOUT_MS, 30_000, 'REQUEST_TIMEOUT_MS'),
  browserFallback: process.env.BROWSER_FALLBACK !== 'false',
  babepediaBaseUrl: 'https://www.babepedia.com',
};

export function validateDatabaseConfig() {
  const missing = [];
  if (!config.supabaseUrl) missing.push('SUPABASE_URL');
  if (!config.supabaseKey)
    missing.push('SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY for legacy projects)');
  if (missing.length) {
    throw new Error(`Missing database configuration: ${missing.join(', ')}. Add them to .env.`);
  }
}
