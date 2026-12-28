import { createClient } from '@supabase/supabase-js';
import { deriveCategory } from './category.js';
import { normalizePubicHairValue } from '../normalization.js';

const ARRAY_COLUMNS = new Set([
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

const PROTECTED_EXISTING_COLUMNS = new Set([
  'Name',
  'Aliases',
  'Category',
  'Ethnicity',
  'Body Type',
  'Breast Type',
  'Breast Implant Type',
  'Boobpedia',
  'Porn Pics',
  'TW Pornstars',
  'Profile Image URLs',
  'Picture Sets',
  'Leakshaven',
  'Bunkr',
  'WatchPorn',
  'FoxPrn',
  'HQporner',
  'WhoresHub',
  'Eporner',
  'Perverzija',
  'PornTrex',
  'TNAFlix',
]);

export function createPerformerRepository({ url, key, tableName }) {
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const table = () => supabase.from(tableName);

  async function findExisting(scraped) {
    const profileUrl = scraped.Babepedia;
    if (profileUrl) {
      const { data, error } = await table().select('*').eq('Babepedia', profileUrl).limit(2);
      if (error) throw error;
      if (data.length > 1)
        throw new Error(
          `More than one row has Babepedia URL ${profileUrl}; refusing an ambiguous update.`,
        );
      if (data[0]) return data[0];
    }

    const { data, error } = await table().select('*').eq('Name', scraped.Name).limit(2);
    if (error) throw error;
    if (data.length > 1)
      throw new Error(
        `More than one row has the exact Name ${scraped.Name}; refusing an ambiguous update.`,
      );
    return data[0] || null;
  }

  async function save(scraped) {
    const existing = await findExisting(scraped);
    const extracted = { ...scraped };
    if (Array.isArray(extracted['Pubic Hair'])) {
      extracted['Pubic Hair'] = [...new Set(extracted['Pubic Hair'].map(normalizePubicHairValue))];
    }
    if (Array.isArray(extracted.Professions) && extracted.Professions.length) {
      extracted.Category = deriveCategory(extracted.Professions);
    } else if (!existing?.Category) {
      extracted.Category = 'OF Model';
    }

    const patch = {};
    for (const [column, value] of Object.entries(extracted)) {
      if (value === undefined || value === null || value === '') continue;
      if (ARRAY_COLUMNS.has(column) && (!Array.isArray(value) || value.length === 0)) continue;
      patch[column] = value;
    }
    patch['updated_at'] = new Date().toISOString();

    if (existing) {
      const updatePatch = Object.fromEntries(
        Object.entries(patch).filter(([column]) => !PROTECTED_EXISTING_COLUMNS.has(column)),
      );
      const { error } = await table().update(updatePatch).eq('id', existing.id);
      if (error) throw error;
      return { action: 'updated', id: existing.id };
    }

    const { data, error } = await table().insert(patch).select('id').single();
    if (error) throw error;
    return { action: 'inserted', id: data.id };
  }

  async function getCustomOptions() {
    const { data, error } = await tableFor('Custom Options').select('"Breast Type", "Age"');
    if (error) throw error;
    return {
      breastTypeOptions: [
        ...new Set(data.map((row) => row['Breast Type']?.trim()).filter(Boolean)),
      ],
      ageGroupOptions: [...new Set(data.map((row) => row.Age?.trim()).filter(Boolean))],
    };
  }

  function tableFor(name) {
    return supabase.from(name);
  }

  return { save, getCustomOptions };
}

export function matchCustomOption(value, options) {
  if (!value) return null;
  const normalize = (text) =>
    text
      .trim()
      .replace(/\s*\/\s*/g, '/')
      .replace(/\s+/g, ' ')
      .toLocaleLowerCase();
  const normalizedValue = normalize(value);
  return options.find((option) => normalize(option) === normalizedValue) || null;
}

export function resolveAgeGroup(age, options) {
  if (!Number.isFinite(age)) return { option: null, reason: '' };

  const ranges = options.flatMap((option) => {
    const openEnded = option.match(/(\d+)\s*\+/);
    const bounded = option.match(/(\d+)\s*(?:-|–|to)\s*(\d+)/i);
    if (openEnded) {
      return [{ option, minimum: Number(openEnded[1]), maximum: Number.POSITIVE_INFINITY }];
    }
    if (bounded) {
      return [{ option, minimum: Number(bounded[1]), maximum: Number(bounded[2]) }];
    }
    return [];
  });

  const matches = ranges.filter(({ minimum, maximum }) => age >= minimum && age <= maximum);
  if (matches.length === 1) return { option: matches[0].option, reason: '' };
  if (matches.length > 1) {
    return { option: null, reason: `age ${age} matches multiple Custom Options Age ranges.` };
  }
  return { option: null, reason: `no Custom Options Age range matches age ${age}.` };
}
