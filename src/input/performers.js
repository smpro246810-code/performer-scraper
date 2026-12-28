import { readFile } from 'node:fs/promises';

export async function loadPerformers(filePath) {
  const content = await readFile(filePath, 'utf8');
  const seen = new Set();
  const performers = [];

  for (const [index, rawLine] of content.split(/\r?\n/).entries()) {
    const name = rawLine.trim();
    if (!name || name.startsWith('#')) continue;

    const key = name.normalize('NFKC').toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    performers.push({ name, inputLine: index + 1 });
  }

  return performers;
}

export function toBabepediaUrl(name, baseUrl) {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/\s*\(/g, '_(')
    .replace(/[^\p{L}\p{N}()-]+/gu, '_')
    .replace(/^_+|_+$/g, '');

  return `${baseUrl}/babe/${encodeURIComponent(slug).replaceAll('%5F', '_')}`;
}
