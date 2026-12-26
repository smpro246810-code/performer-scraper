import { createClient } from '@supabase/supabase-js';
import { deriveCategory } from './category.js';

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
      const { error } = await table().update(patch).eq('id', existing.id);
      if (error) throw error;
      return { action: 'updated', id: existing.id };
    }

    const { data, error } = await table().insert(patch).select('id').single();
    if (error) throw error;
    return { action: 'inserted', id: data.id };
  }

  async function getBreastTypeOptions() {
    const { data, error } = await tableFor('Custom Options')
      .select('"Breast Type"')
      .not('Breast Type', 'is', null);
    if (error) throw error;
    return [...new Set(data.map((row) => row['Breast Type'].trim()).filter(Boolean))];
  }

  function tableFor(name) {
    return supabase.from(name);
  }

  return { save, getBreastTypeOptions };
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
