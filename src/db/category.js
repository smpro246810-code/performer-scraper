export function deriveCategory(professions) {
  const values = (professions || []).map((value) => value.trim().toLocaleLowerCase());
  if (values.includes('porn star')) return 'Pornstar';
  if (values.includes('actress')) return 'Celeb';
  return 'OF Model';
}
