const { rutaDeMangaDex, urlDeManga } = require('./scrapers/mangadex-url.js');

function claveDeObra(url) {
  const manga = rutaDeMangaDex(url);
  if (manga?.tipo === 'title') return urlDeManga(manga.id, manga.idioma);
  const u = String(url || '');

  const asura = u.match(/^https?:\/\/(?:www\.)?asurascans\.com\/comics\/([a-z0-9][a-z0-9-]*?)(?:-(?=[0-9a-f]*\d)[0-9a-f]{8})?(?:[/?#]|$)/i);
  if (asura) return `asurascans.com/comics/${asura[1].toLowerCase()}`;

  const webtoon = u.match(/^https?:\/\/(?:[a-z0-9-]+\.)*webtoons?\.com\/.*[?&]title_?no=(\d+)/i);
  if (webtoon) return `webtoons.com/title/${webtoon[1]}`;
  const zt = u.match(/^https?:\/\/(?:www\.)?zonatmo\.org\/library\/([a-z0-9_-]+)\/(\d+)(?:\/|$)/i);
  if (zt) return `zonatmo.org/library/${zt[1].toLowerCase()}/${zt[2]}`;
  const lm = u.match(/^https?:\/\/(?:www\.)?(?:lector-mangas\.lat|lectormangaa\.com)\/comics\/([a-z0-9][a-z0-9-]*)(?:\/|$)/i);
  if (lm) return `lector-mangas.lat/comics/${lm[1].toLowerCase()}`;
  const ol = u.match(/^https?:\/\/(?:www\.)?(?:olympusxyz\.com|olympusbiblioteca\.com)\/series\/comic-([a-z0-9][a-z0-9-]*)(?:\/|$)/i);
  if (ol) return `olympusxyz.com/series/comic-${ol[1].toLowerCase()}`;
  const m = u.match(/archiveofourown\.org\/works\/(\d+)/) || u.match(/royalroad\.com\/fiction\/(\d+)/) ||
    u.match(/fanfiction\.net\/s\/(\d+)/) || u.match(/gutenberg\.org\/ebooks\/(\d+)/) ||
    u.match(/webnovel\.com\/book\/(\d+)/) || u.match(/wetriedtls\.com\/series\/([^/?#]+)/);
  return m ? m[0] : u.replace(/^https?:\/\/(www\.|m\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
}

const mismaObra = (a, b) => !!a && !!b && claveDeObra(a) === claveDeObra(b);

module.exports = { claveDeObra, mismaObra };
