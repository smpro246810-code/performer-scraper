export function deriveCategory(professions) {
  const values = (professions || []).map((value) =>
    value
      .trim()
      .replace(/\s*\(former\)\s*$/i, '')
      .toLocaleLowerCase(),
  );
  if (values.includes('porn star') || values.includes('milf porn star')) return 'Pornstar';
  if (values.includes('actress')) return 'Celeb';
  return 'OF Model';
}
