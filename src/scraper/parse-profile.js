import { load } from 'cheerio';
import { relatedSiteLinks } from './related-site-links.js';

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
  ['performances', 'Performances'],
  ['body type', 'Body Type'],
  ['body shape', 'Body Shape'],
  ['boobs', 'Breast Type'],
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
const ALLOWED_ALIAS_NOTES = new Set(['real name', 'full name', 'name at birth']);
const SOUTH_ASIAN_NATIONALITIES = new Set([
  'bangladeshi',
  'indian',
  'nepalese',
  'pakistani',
  'sri lankan',
]);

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
  $('.info-item').each((_, element) => {
    const label = $(element).children('.label').first();
    const value = $(element).children('.value').first();
    if (label.length && value.length) pairs.push([label.text(), value.text()]);
  });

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
  return [
    ...new Set(
      $('.left-column #profbox2 a[rel="gallery"][href]')
        .map((_, element) => new URL($(element).attr('href'), pageUrl).href)
        .get(),
    ),
  ];
}

function userUploadedPictureSets($, pageUrl) {
  const heading = $('h2')
    .filter((_, element) => /uploaded by our users/i.test($(element).text()))
    .first();
  if (!heading.length) return [];

  const gallery = heading.nextAll('.gallery.useruploads2').first();
  return [
    ...new Set(
      gallery
        .find('a[href]')
        .map((_, element) => new URL($(element).attr('href'), pageUrl).href)
        .get(),
    ),
  ];
}

function parseAliases($, actualName) {
  const groups = new Map();
  $('.aliasbox').each((_, element) => {
    const alias = cleanText($(element).find('.aliasname').first().text());
    if (!alias || alias.toLocaleLowerCase() === actualName.toLocaleLowerCase()) return;

    const key = alias.toLocaleLowerCase();
    const existing = groups.get(key) || { alias, sites: new Set(), notes: new Set() };
    const site = cleanText($(element).find('.aliassite').first().text());
    const rawNote = cleanText($(element).find('.aliasnote').first().text());
    const noteText = rawNote.replace(/^\(|\)$/g, '').trim();
    const note = ALLOWED_ALIAS_NOTES.has(noteText.toLocaleLowerCase()) ? `(${noteText})` : '';
    if (site) existing.sites.add(site);
    if (note) existing.notes.add(note);
    groups.set(key, existing);
  });

  return [...groups.values()].map(({ alias, sites, notes }) => {
    const aliasValue = sites.size === 1 ? `${alias} - ${[...sites][0]}` : alias;
    return [...notes].reduce((value, note) => `${value} ${note}`, aliasValue);
  });
}

function parseBorn($, value) {
  const birthdayPath = $('a[href^="/birthdays/"]').first().attr('href');
  const yearPath = $('a[href^="/born-in-the-year/"]').first().attr('href');
  const monthDay = birthdayPath?.match(/\/(\d{1,2})-(\d{1,2})$/);
  const year = yearPath?.match(/\/(\d{4})$/)?.[1];
  if (monthDay && year) {
    return `${year}-${monthDay[2].padStart(2, '0')}-${monthDay[1].padStart(2, '0')}`;
  }
  return parseDate(value);
}

function parsePerformances($) {
  const heading = $('.info-item.info-title h3')
    .filter((_, element) => cleanText($(element).text()).toLocaleLowerCase() === 'performances')
    .first();
  if (!heading.length) return [];

  const values = [];
  heading
    .closest('.info-item')
    .nextAll('.info-item')
    .each((_, element) => {
      const item = $(element);
      if (item.hasClass('info-title')) return false;
      const label = cleanText(item.children('.label').first().text()).replace(/:\s*$/, '');
      const value = cleanText(item.children('.value').first().text());
      if (label && value) values.push(`${label}: ${value}`);
      return undefined;
    });
  return values;
}

function parseBraCupSize($, valueElement) {
  const cleaned = valueElement.clone();
  cleaned.find('#showcupconversions, #cupconversions, small').remove();
  return cleanText(cleaned.text());
}

function parseBreastType($, valueElement, rawValue) {
  const stripMoreInfo = (value) =>
    cleanText(value)
      .replace(/\s*\(\s*more info\s*\)/gi, '')
      .replace(/\s*\(\s*\)/g, '')
      .trim();
  if (!valueElement.length) {
    return stripMoreInfo(rawValue);
  }
  const cleaned = valueElement.clone();
  cleaned
    .find('a')
    .filter((_, link) => /more info/i.test($(link).text()))
    .remove();
  return stripMoreInfo(cleaned.text());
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
  const profileName = cleanText($('#babename').first().text());
  if (profileName) row.Name = profileName;
  Object.assign(row, relatedSiteLinks(row.Name));
  const aliases = parseAliases($, row.Name);
  if (aliases.length) row.Aliases = aliases;
  const rating = $('.rating-global strong')
    .first()
    .text()
    .match(/\d+(?:\.\d+)?/);
  if (rating) row.Rating = Number(rating[0]);
  const highestRank = $('.rating-rank a')
    .filter((_, element) => /highest rank/i.test($(element).text()))
    .first()
    .text()
    .match(/\d+/);
  const rankCaption = $('.rating-rank small a')
    .first()
    .text()
    .match(/#\s*(\d+)/);
  if (highestRank) row.Rank = Number.parseInt(highestRank[0], 10);
  else if (rankCaption) row.Rank = Number.parseInt(rankCaption[1], 10);

  for (const [rawLabel, rawValue] of extractPairs($)) {
    const field = LABELS.get(labelKey(rawLabel));
    const valueElement = $('.info-item')
      .filter((_, element) => {
        return labelKey($(element).children('.label').first().text()) === labelKey(rawLabel);
      })
      .first()
      .children('.value')
      .first();
    const value =
      field === 'Bra/Cup Size' && valueElement.length
        ? parseBraCupSize($, valueElement)
        : field === 'Breast Type'
          ? parseBreastType($, valueElement, rawValue)
          : cleanText(rawValue);
    if (!field || !value) continue;
    if (field === 'Nationality') {
      row[field] = splitValues(value).map((item) => item.replace(/^\((.*)\)$/, '$1').trim());
    } else if (ARRAY_FIELDS.has(field)) row[field] = splitValues(value);
    else if (field === 'Age' || field === 'Rank') row[field] = parseInteger(value);
    else if (field === 'Rating' || field === 'Height' || field === 'Weight')
      row[field] = parseNumeric(value, field);
    else if (field === 'Born') row[field] = parseBorn($, value);
    else if (field === 'Birthplace') row[field] = value.replace(/\s*\(#\d+\)\s*$/, '').trim();
    else row[field] = value;
  }

  if (
    row.Nationality?.some((nationality) =>
      SOUTH_ASIAN_NATIONALITIES.has(cleanText(nationality).toLocaleLowerCase()),
    )
  ) {
    row.Ethnicity = row.Ethnicity?.map((ethnicity) =>
      cleanText(ethnicity).toLocaleLowerCase() === 'asian' ? 'South Asian' : ethnicity,
    );
  }

  const performances = parsePerformances($);
  if (performances.length) row.Performances = performances;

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

  row['Profile Image URLs'] = imageUrls($, url);
  const pictureSets = userUploadedPictureSets($, url);
  if (pictureSets.length) row['Picture Sets'] = pictureSets;
  row.Name ||= name;
  if (!row.Professions?.length) row.Professions = undefined;

  const extractedFields = Object.keys(row).filter((key) => key !== 'Name' && key !== 'Babepedia');
  if (extractedFields.length === 0)
    throw new Error('Profile loaded, but no supported metadata or image URLs were found.');
  return { data: row, extractedFields };
}
