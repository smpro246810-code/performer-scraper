import { load } from 'cheerio';

const ARRAY_FIELDS = new Set([
  'Aliases',
  'Nationality',
  'Ethnicity',
  'Professions',
  'Hair Color',
  'Tattoos',
  'Piercings',
  'Pubic Hair',
  'Performances',
  'Profile Image URLs',
  'Picture Sets',
  'Bunkr',
  'Other Sites',
]);

const LABELS = new Map([
  ['alias', 'Aliases'],
  ['aliases', 'Aliases'],
  ['rating', 'Rating'],
  ['rank', 'Rank'],
  ['age', 'Age'],
  ['born', 'Born'],
  ['years active', 'Years active'],
  ['birthplace', 'Birthplace'],
  ['nationality', 'Nationality'],
  ['ethnicity', 'Ethnicity'],
  ['profession', 'Professions'],
  ['professions', 'Professions'],
  ['sexuality', 'Sexuality'],
  ['hair color', 'Hair Color'],
  ['eye color', 'Eye Color'],
  ['height', 'Height'],
  ['weight', 'Weight'],
  ['measurements', 'Measurements'],
  ['bra/cup size', 'Bra/Cup Size'],
  ['bra size', 'Bra/Cup Size'],
  ['tattoos', 'Tattoos'],
  ['piercings', 'Piercings'],
  ['pubic hair', 'Pubic Hair'],
  ['performances', 'Performances'],
  ['body type', 'Body Type'],
  ['body shape', 'Body Shape'],
  ['breast type', 'Breast Type'],
  ['breast implant type', 'Breast Implant Type'],
  ['breast size', 'Breast Size'],
  ['breast shape', 'Breast Shape'],
  ['booty type', 'Booty Type'],
  ['booty size', 'Booty Size'],
  ['booty shape', 'Booty Shape'],
  ['age group', 'Age Group'],
  ['died', 'Died'],
]);

const cleanText = (value) => value.replace(/\s+/g, ' ').trim();

function labelKey(value) {
  return cleanText(value)
    .replace(/\s*:\s*$/, '')
    .toLocaleLowerCase();
}

function splitValues(value) {
  return [
    ...new Set(
      value
        .split(/\s*(?:,|;|\|)\s*/)
        .map(cleanText)
        .filter(Boolean),
    ),
  ];
}

function parseInteger(value) {
  const match = value.match(/-?\d+/);
  return match ? Number.parseInt(match[0], 10) : null;
}

function parseNumeric(value, field) {
  const normalized = value.toLocaleLowerCase().replace(/,/g, '');
  if (field === 'Height') {
    const centimeters = normalized.match(/(-?\d+(?:\.\d+)?)\s*cm\b/);
    if (centimeters) return Number(centimeters[1]);
    const feetAndInches = normalized.match(
      /(\d+)\s*(?:ft|feet|')\s*(\d+(?:\.\d+)?)?\s*(?:in|inches|["])?/,
    );
    if (feetAndInches)
      return Number(
        (Number(feetAndInches[1]) * 30.48 + Number(feetAndInches[2] || 0) * 2.54).toFixed(2),
      );
    const inches = normalized.match(/(-?\d+(?:\.\d+)?)\s*(?:in|inches|["])/);
    if (inches) return Number((Number(inches[1]) * 2.54).toFixed(2));
  }
  if (field === 'Weight') {
    const kilograms = normalized.match(/(-?\d+(?:\.\d+)?)\s*kg\b/);
    if (kilograms) return Number(kilograms[1]);
    const pounds = normalized.match(/(-?\d+(?:\.\d+)?)\s*(?:lb|lbs|pounds?)\b/);
    if (pounds) return Number((Number(pounds[1]) * 0.45359237).toFixed(2));
  }
  const firstNumber = value.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return firstNumber ? Number(firstNumber[0]) : null;
}

function parseDate(value) {
  const normalized = cleanText(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return normalized;

  const match = normalized.match(
    /^(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})$/i,
  );
  if (!match) return null;
  const date = new Date(`${match[1]} ${match[2]}, ${match[3]} 12:00:00 UTC`);
  return Number.isNaN(date.valueOf()) ? null : date.toISOString().slice(0, 10);
}

function extractPairs($) {
  const pairs = [];
  $('tr').each((_, row) => {
    const cells = $(row).children('th, td');
    if (cells.length < 2) return;
    pairs.push([$(cells[0]).text(), $(cells.slice(1)).text()]);
  });

  $('dt').each((_, term) => {
    const definition = $(term).next('dd');
    if (definition.length) pairs.push([$(term).text(), definition.text()]);
  });

  $('[class*="profile"], [class*="babe"], [id*="profile"], [id*="babe"]').each((_, element) => {
    const node = $(element);
    const label = node.children('b, strong, span.label, .label').first();
    if (!label.length) return;
    const value = node.clone();
    value.find('b, strong, span.label, .label').first().remove();
    pairs.push([label.text(), value.text()]);
  });

  return pairs;
}

function imageUrls($, pageUrl) {
  const candidates = [];
  const contentImages = $('main img, #content img, #mw-content-text img, article img');
  (contentImages.length ? contentImages : $('img')).each((_, element) => {
    const image = $(element);
    const raw =
      image.attr('data-src') ||
      image.attr('data-original') ||
      image.attr('src') ||
      image.attr('srcset')?.split(',')[0]?.trim().split(/\s+/)[0];
    if (!raw || raw.startsWith('data:')) return;
    const width = Number(image.attr('width'));
    const height = Number(image.attr('height'));
    if ((width && width < 80) || (height && height < 80)) return;
    const url = new URL(raw, pageUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (
      /logo|avatar|icon|banner|tracking|pixel/i.test(`${url.pathname} ${image.attr('alt') || ''}`)
    )
      return;
    candidates.push(url.href);
  });
  return [...new Set(candidates)];
}

function extractStructuredData($) {
  const objects = [];
  $('script[type="application/ld+json"]').each((_, script) => {
    try {
      const parsed = JSON.parse($(script).contents().text());
      objects.push(...(Array.isArray(parsed) ? parsed : [parsed]));
    } catch {
      // Ignore malformed or non-JSON script blocks; visible profile fields remain usable.
    }
  });
  return objects;
}

export function parseBabepediaProfile(html, { name, url }) {
  const $ = load(html);
  const pageText = cleanText($('body').text());
  if (
    /just a moment|checking your browser|verify you are human|enable javascript and cookies/i.test(
      pageText,
    ) &&
    /cloudflare|challenge/i.test(html)
  ) {
    throw new Error('Babepedia returned an anti-bot challenge instead of the profile page.');
  }
  if (
    /page not found|does not exist|no results/i.test(pageText.slice(0, 1500)) &&
    !$('h1').length
  ) {
    throw new Error('Babepedia profile was not found for the generated URL.');
  }

  const row = { Name: name, Babepedia: url };
  for (const [rawLabel, rawValue] of extractPairs($)) {
    const field = LABELS.get(labelKey(rawLabel));
    const value = cleanText(rawValue);
    if (!field || !value) continue;
    if (ARRAY_FIELDS.has(field)) row[field] = splitValues(value);
    else if (field === 'Age' || field === 'Rank') row[field] = parseInteger(value);
    else if (field === 'Rating' || field === 'Height' || field === 'Weight')
      row[field] = parseNumeric(value, field);
    else if (field === 'Born') row[field] = parseDate(value);
    else row[field] = value;
  }

  const structured = extractStructuredData($);
  for (const item of structured) {
    const person =
      item['@type'] === 'Person' ||
      (Array.isArray(item['@type']) && item['@type'].includes('Person'));
    if (!person) continue;
    if (!row.Name && item.name) row.Name = item.name;
    if (!row.Born && item.birthDate) row.Born = parseDate(item.birthDate);
    if (!row.Nationality && item.nationality)
      row.Nationality = splitValues(
        typeof item.nationality === 'string' ? item.nationality : item.nationality.name || '',
      );
    if (!row['Profile Image URLs'] && item.image) {
      const image = Array.isArray(item.image) ? item.image : [item.image];
      row['Profile Image URLs'] = image
        .map((entry) => (typeof entry === 'string' ? entry : entry.url))
        .filter(Boolean);
    }
  }

  row['Profile Image URLs'] = [
    ...new Set([...(row['Profile Image URLs'] || []), ...imageUrls($, url)]),
  ];
  row.Name ||= name;
  if (!row.Professions?.length) row.Professions = undefined;

  const extractedFields = Object.keys(row).filter((key) => key !== 'Name' && key !== 'Babepedia');
  if (extractedFields.length === 0)
    throw new Error('Profile loaded, but no supported metadata or image URLs were found.');
  return { data: row, extractedFields };
}
