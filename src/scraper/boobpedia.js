import { load } from 'cheerio';

const cleanText = (value) => value.replace(/\s+/g, ' ').trim();

export async function scrapeBoobpediaPubicHair(url, timeoutMs) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      accept: 'text/html,application/xhtml+xml',
      'user-agent': 'PerformerMetadataScraper/1.0',
    },
  });
  if (!response.ok) throw new Error(`Boobpedia returned HTTP ${response.status}.`);

  const html = await response.text();
  const $ = load(html);
  const values = [];
  $('tr').each((_, row) => {
    const cells = $(row).children('td');
    if (
      cells.length < 2 ||
      cleanText($(cells[0]).text()).replace(/:\s*$/, '').toLowerCase() !== 'pubic hair'
    ) {
      return;
    }
    values.push(...cleanText($(cells[1]).text()).split(',').map(cleanText).filter(Boolean));
  });

  const uniqueValues = [...new Set(values)];
  if (!uniqueValues.length) throw new Error('Boobpedia page has no Pubic hair table value.');
  return uniqueValues;
}
