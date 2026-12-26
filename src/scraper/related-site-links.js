function slugify(name) {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

function titleSlug(name) {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, '_');
}

function plusQuery(name) {
  return encodeURIComponent(name.trim()).replaceAll('%20', '+');
}

export function relatedSiteLinks(name) {
  const slug = slugify(name);
  const encodedName = encodeURIComponent(name.trim());
  const query = plusQuery(name);

  return {
    Boobpedia: `https://www.boobpedia.com/boobs/${titleSlug(name)}`,
    'Porn Pics': `https://www.pornpics.com/pornstars/${slug}/`,
    'TW Pornstars': `https://www.twpornstars.com/hashtag/${slug}`,
    Leakshaven: `https://leakshaven.com/?q=${query}`,
    Bunkr: [`https://balbums.st/?search=${encodedName}`],
    WatchPorn: `https://watchporn.to/models/${slug}/`,
    FoxPrn: `https://foxprn.com/tags/${slug}.html`,
    HQporner: `https://hqporner.com/actress/${slug}`,
    WhoresHub: `https://www.whoreshub.com/models/${slug}/`,
    Eporner: `https://www.eporner.com/tag/${slug}/`,
    Perverzija: `https://tube.perverzija.com/stars/${slug}/`,
    PornTrex: `https://www.porntrex.com/models/${slug}/`,
    TNAFlix: `https://www.tnaflix.com/search?what=${query}`,
  };
}
