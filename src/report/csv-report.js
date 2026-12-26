import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

function escapeCsv(value) {
  const text = Array.isArray(value) ? value.join(' | ') : value == null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export async function writeCsvReport(results, directory) {
  await mkdir(directory, { recursive: true });
  const timestamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
  const filePath = path.join(directory, `babepedia-scrape-${timestamp}.csv`);
  const columns = [
    'performer_name',
    'profile_url',
    'status',
    'database_action',
    'row_uuid',
    'scrape_method',
    'fields_extracted',
    'fields_missing',
    'source_errors',
    'reason',
    'completed_at',
  ];
  const lines = [columns.join(',')];
  for (const result of results) {
    lines.push(columns.map((column) => escapeCsv(result[column])).join(','));
  }
  await writeFile(filePath, `${lines.join('\r\n')}\r\n`, 'utf8');
  return filePath;
}
