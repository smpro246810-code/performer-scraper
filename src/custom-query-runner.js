import 'dotenv/config';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';

const { Client } = pg;
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const queriesDirectory = path.join(projectRoot, 'custom-queries');
const queriesFile = path.join(queriesDirectory, 'queries.sql');
const resultsDirectory = path.join(projectRoot, 'custom-query-results');

export function parseNamedQueries(sqlText) {
  const markerPattern = /^--\s*name:\s*([A-Za-z0-9_-]+)\s*$/gm;
  const markers = [...sqlText.matchAll(markerPattern)];
  if (!markers.length) throw new Error('No named queries found in custom-queries/queries.sql.');

  const queries = [];
  const names = new Set();
  for (let index = 0; index < markers.length; index += 1) {
    const marker = markers[index];
    const name = marker[1];
    if (names.has(name)) throw new Error(`Duplicate query name: ${name}`);
    names.add(name);

    const blockStart = marker.index + marker[0].length;
    const blockEnd = markers[index + 1]?.index ?? sqlText.length;
    const block = sqlText.slice(blockStart, blockEnd);
    const descriptionMatch = block.match(/^\s*--\s*description:\s*(.+)$/m);
    const sql = block
      .split(/\r?\n/)
      .filter((line) => !/^\s*--\s*(description:\s*.+|name:\s*.+)\s*$/i.test(line))
      .join('\n')
      .trim();
    if (!sql) throw new Error(`Query "${name}" is empty.`);
    queries.push({
      name,
      description: descriptionMatch?.[1]?.trim() || '',
      sql,
    });
  }
  return queries;
}

function stripCommentsAndStrings(sql) {
  let output = '';
  let index = 0;
  while (index < sql.length) {
    if (sql.startsWith('--', index)) {
      const end = sql.indexOf('\n', index);
      index = end === -1 ? sql.length : end + 1;
      continue;
    }
    if (sql.startsWith('/*', index)) {
      const end = sql.indexOf('*/', index + 2);
      index = end === -1 ? sql.length : end + 2;
      continue;
    }
    if (sql[index] === "'") {
      index += 1;
      while (index < sql.length) {
        if (sql[index] === "'" && sql[index + 1] === "'") index += 2;
        else if (sql[index] === "'") {
          index += 1;
          break;
        } else index += 1;
      }
      continue;
    }
    if (sql[index] === '"') {
      index += 1;
      while (index < sql.length) {
        if (sql[index] === '"' && sql[index + 1] === '"') index += 2;
        else if (sql[index] === '"') {
          index += 1;
          break;
        } else index += 1;
      }
      continue;
    }
    output += sql[index];
    index += 1;
  }
  return output;
}

export function validateSelectOnly(sql) {
  const stripped = stripCommentsAndStrings(sql).trim();
  if (!/^(SELECT|WITH)\b/i.test(stripped)) {
    throw new Error('Only SELECT queries and WITH ... SELECT queries are allowed.');
  }
  const statements = stripped.replace(/;+$/g, '').trim();
  if (statements.includes(';')) throw new Error('One named block must contain exactly one query.');
  if (
    /\b(INSERT|UPDATE|DELETE|MERGE|UPSERT|CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|CALL|COPY|VACUUM|REINDEX|CLUSTER)\b/i.test(
      statements,
    )
  ) {
    throw new Error('Only read-only SELECT queries are allowed.');
  }
}

function formatValue(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function formatTable(rows, fields) {
  if (!fields.length) return '(no columns)';
  const headers = fields.map((field) => field.name);
  const values = rows.map((row) => headers.map((header) => formatValue(row[header])));
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...values.map((row) => row[index].length)),
  );
  const line = (cells) => cells.map((cell, index) => cell.padEnd(widths[index])).join(' | ');
  const separator = widths.map((width) => '-'.repeat(width)).join('-+-');
  return [line(headers), separator, ...values.map(line)].join('\n');
}

function parseArgs(argv) {
  const args = { names: [], all: false, list: false };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--all') args.all = true;
    else if (argv[index] === '--list') args.list = true;
    else if (argv[index] === '--name') {
      const name = argv[index + 1];
      if (!name) throw new Error('--name requires a query name.');
      args.names.push(name);
      index += 1;
    } else throw new Error(`Unknown argument: ${argv[index]}`);
  }
  if (args.all && args.names.length) throw new Error('Use --all or --name, not both.');
  return args;
}

function timestampForFilename(date) {
  return date
    .toISOString()
    .replaceAll(':', '-')
    .replace(/\.(\d{3})Z$/, '-$1Z');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sqlText = await readFile(queriesFile, 'utf8');
  const queries = parseNamedQueries(sqlText);
  const byName = new Map(queries.map((query) => [query.name, query]));

  if (args.list) {
    for (const query of queries) {
      console.log(`${query.name}${query.description ? ` - ${query.description}` : ''}`);
    }
    return;
  }
  if (!args.all && !args.names.length) {
    throw new Error('Choose a query with --name <name>, --all, or --list.');
  }

  const selected = args.all
    ? queries
    : args.names.map((name) => {
        const query = byName.get(name);
        if (!query) throw new Error(`Unknown query name: ${name}`);
        return query;
      });

  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set. Add it to .env.');
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.PGSSLMODE === 'disable' ? false : { rejectUnauthorized: false },
  });
  await client.connect();
  await client.query('SET default_transaction_read_only = on');

  const started = new Date();
  const sections = [
    'Custom query run',
    `Started: ${started.toISOString()}`,
    `Database: configured PostgreSQL database`,
  ];

  try {
    for (const query of selected) {
      sections.push(`\n=== Query: ${query.name} ===`);
      if (query.description) sections.push(`Description: ${query.description}`);
      sections.push(query.sql);
      const queryStarted = performance.now();
      try {
        validateSelectOnly(query.sql);
        const result = await client.query(query.sql);
        sections.push(`\nRows: ${result.rows.length}`);
        sections.push(`Duration: ${Math.round(performance.now() - queryStarted)} ms`);
        sections.push(formatTable(result.rows, result.fields));
      } catch (error) {
        sections.push(`\nERROR: ${error.message}`);
      }
    }
  } finally {
    await client.end();
  }

  await mkdir(resultsDirectory, { recursive: true });
  const outputFile = path.join(
    resultsDirectory,
    `${timestampForFilename(started)}_${selected[0].name}.txt`,
  );
  await writeFile(outputFile, `${sections.join('\n')}\n`, 'utf8');
  console.log(`Saved ${outputFile}`);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
