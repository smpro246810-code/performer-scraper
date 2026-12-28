import { load } from 'cheerio';
import { normalizePubicHairValue } from '../normalization.js';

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
    values.push(
      ...cleanText($(cells[1]).text())
        .split(',')
        .map(cleanText)
        .filter(Boolean)
        .map(normalizePubicHairValue),
    );
  });

  const uniqueValues = [...new Set(values)];
  if (!uniqueValues.length) throw new Error('Boobpedia page has no Pubic hair table value.');
  return uniqueValues;
}

export async function scrapeBoobpediaBreastImplantType(url, timeoutMs) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      accept: 'text/html,application/xhtml+xml',
      'user-agent': 'PerformerMetadataScraper/1.0',
    },
  });
  if (!response.ok) throw new Error(`Boobpedia returned HTTP ${response.status}.`);

  const $ = load(await response.text());
  let implantType = null;
  $('tr').each((_, row) => {
    const cells = $(row).children('td');
    if (
      cells.length < 2 ||
      cleanText($(cells[0]).text()).replace(/:\s*$/, '').toLowerCase() !== 'boobs'
    ) {
      return;
    }

    const implantLink = $(cells[1])
      .find('a[href*="Category:"][href*="implant"]')
      .filter((__, link) => /implant/i.test($(link).attr('title') || $(link).text()))
      .first();
    const rawType = cleanText(implantLink.attr('title') || implantLink.text())
      .replace(/^Category:\s*/i, '')
      .replace(/\bimplants?\b/gi, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    if (rawType) implantType = rawType.replace(/\b\w/g, (letter) => letter.toUpperCase());
    return false;
  });

  if (!implantType) throw new Error('Boobpedia page has no breast implant type value.');
  return implantType;
}
