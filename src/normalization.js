export function normalizePubicHairValue(value) {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  const comparable = cleaned.toLocaleLowerCase().replace(/\s*\/\s*/g, '/');
  if (comparable === 'trimmed/shaved' || comparable === 'shaved/trimmed') {
    return 'Trimmed/Shaved';
  }
  if (comparable === 'full' || comparable === 'full bush') return 'Full Bush';
  return cleaned.replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase());
}
