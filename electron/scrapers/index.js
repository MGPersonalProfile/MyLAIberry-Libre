const royalroad = require('./royalroad');
const ao3 = require('./ao3');
const ffn = require('./ffn');
const fichub = require('./fichub');
const sequential = require('./sequential');
const webnovel = require('./webnovel');
const universal = require('./universal');
const gutenberg = require('./gutenberg');
const webtoon = require('./webtoon');
const flame = require('./flame');
const mangadex = require('./mangadex');
const asura = require('./asura');
const zonatmo = require('./zonatmo');
const lectormanga = require('./lectormanga');
const olympus = require('./olympus');
const sinSoporte = require('./comic-sin-soporte');

const fuentesComic = [
  { reconoce: webtoon.esUrlDeWebtoon, scraper: webtoon, name: 'Webtoon', tier: 1, esComic: true },
  { reconoce: flame.esUrlDeFlame, scraper: flame, name: 'Flame Comics', tier: 1, esComic: true },
  { reconoce: mangadex.esUrlDeMangaDex, scraper: mangadex, name: 'MangaDex', tier: 1, esComic: true },
  { reconoce: asura.esUrlDeAsura, scraper: asura, name: 'Asura Scans', tier: 1, esComic: true },
  { reconoce: zonatmo.esUrlDeZonaTmo, scraper: zonatmo, name: 'ZonaTMO', tier: 1, esComic: true },
  { reconoce: lectormanga.esUrlDeLectorManga, scraper: lectormanga, name: 'LectorManga', tier: 1, esComic: true },
  { reconoce: olympus.esUrlDeOlympus, scraper: olympus, name: 'Olympus Scanlation', tier: 1, esComic: true }
];
const fuenteDeComic = url => fuentesComic.find(fuente => fuente.reconoce(url));
const esUrlDeComic = url => !!fuenteDeComic(url);

const META_FUENTES = {
  Webtoon: { idiomas: ['es', 'en'], dominios: ['webtoons.com'] },
  'Flame Comics': { idiomas: ['en'], dominios: ['flamecomics.xyz', 'flamecomics.com'] },
  MangaDex: { idiomas: ['es', 'es-la', 'en'], dominios: ['mangadex.org'] },
  'Asura Scans': { idiomas: ['en'], dominios: ['asurascans.com'] },
  ZonaTMO: { idiomas: ['es'], dominios: ['zonatmo.org'] },
  LectorManga: { idiomas: ['es'], dominios: ['lector-mangas.lat', 'lectormangaa.com'] },
  'Olympus Scanlation': { idiomas: ['es'], dominios: ['olympusxyz.com', 'olympusbiblioteca.com'] },
  RoyalRoad: { idiomas: ['en'], dominios: ['royalroad.com'] },
  'Archive of Our Own': { idiomas: ['en', 'es'], dominios: ['archiveofourown.org'] },
  'FanFiction.net': { idiomas: ['en', 'es'], dominios: ['fanfiction.net'] },
  'We Tried TLS': { idiomas: ['en'], dominios: ['wetriedtls.com'] },
  Webnovel: { idiomas: ['en', 'es'], dominios: ['webnovel.com'] },
  'Project Gutenberg': { idiomas: ['en', 'es'], dominios: ['gutenberg.org'] },
  'SpaceBattles (FicHub)': { idiomas: ['en'], dominios: ['spacebattles.com'] },
  'SufficientVelocity (FicHub)': { idiomas: ['en'], dominios: ['sufficientvelocity.com'] },
  'QuestionableQuesting (FicHub)': { idiomas: ['en'], dominios: ['questionablequesting.com'] },
  'FictionPress (FicHub)': { idiomas: ['en'], dominios: ['fictionpress.com'] },
  'AdultFanfiction (FicHub)': { idiomas: ['en'], dominios: ['adultfanfiction.org'] }
};

function nombresDeFuentesComic() {
  const nombres = fuentesComic.map(f => f.name);
  return nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}` : nombres[0] || '';
}

const SITE_MATCHERS = [
  ...fuentesComic,

  { reconoce: sinSoporte.esUrlDeComicSinSoporte, scraper: sinSoporte, name: 'Cómics sin soporte', tier: 3 },

  { pattern: /royalroad\.com/i,          scraper: royalroad,   name: 'RoyalRoad',              tier: 1 },
  { pattern: /archiveofourown\.org/i,    scraper: ao3,         name: 'Archive of Our Own',     tier: 1 },
  { pattern: /fanfiction\.net/i,         scraper: ffn,         name: 'FanFiction.net',         tier: 1 },
  { pattern: /wetriedtls\.com/i,         scraper: sequential,  name: 'We Tried TLS',           tier: 1 },

  { pattern: /webnovel\.com/i,            scraper: webnovel,    name: 'Webnovel',               tier: 1 },

  { pattern: /gutenberg\.org/i,           scraper: gutenberg,   name: 'Project Gutenberg',      tier: 1 },

  { pattern: /spacebattles\.com/i,       scraper: fichub,      name: 'SpaceBattles (FicHub)',   tier: 2 },
  { pattern: /sufficientvelocity\.com/i, scraper: fichub,      name: 'SufficientVelocity (FicHub)', tier: 2 },
  { pattern: /questionablequesting/i,    scraper: fichub,      name: 'QuestionableQuesting (FicHub)', tier: 2 },
  { pattern: /fictionpress\.com/i,       scraper: fichub,      name: 'FictionPress (FicHub)',   tier: 2 },
  { pattern: /adultfanfiction\.org/i,    scraper: fichub,      name: 'AdultFanfiction (FicHub)', tier: 2 },
];

function fuentesDeImportacion() {
  return SITE_MATCHERS
    .filter(m => m.scraper !== sinSoporte)
    .map(m => {
      const meta = META_FUENTES[m.name] || {};
      return {
        nombre: m.name,
        tipoObra: m.esComic ? 'imagen' : 'texto',
        tier: m.tier,
        idiomas: meta.idiomas || [],
        dominios: meta.dominios || []
      };
    });
}

function detectScraper(url) {
  for (const matcher of SITE_MATCHERS) {
    if (matcher.reconoce ? matcher.reconoce(url) : matcher.pattern.test(url)) {
      const { scraper, name, tier, esComic } = matcher;
      return { scraper, name, tier, ...(esComic ? { esComic } : {}) };
    }
  }

  if (/\/(chapter|capitulo|capítulo)-\d+/i.test(url) || /\/series\/[^/]+\/?$/i.test(url)) {
    let host = 'Sitio de novelas';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch {  }
    return { scraper: sequential, name: `${host} (secuencial)`, tier: 2 };
  }

  return { scraper: universal, name: 'Sitio genérico', tier: 3 };
}

function opcionesDeRelectura(fanfic) {
  const elegidos = fanfic?.episodiosElegidos;
  return Array.isArray(elegidos) && elegidos.length ? { episodios: elegidos } : undefined;
}

async function scrapeStory(url, onProgress, opciones) {
  const { scraper, name, tier } = detectScraper(url);

  if (onProgress) {
    onProgress({
      step: 'detect',
      message: `Sitio detectado: ${name}`,
      details: `Usando extractor Tier ${tier}`
    });
  }

  return await scraper.scrape(url, onProgress, opciones);
}

async function leerAutor(autorUrl) {
  const { scraper, name } = detectScraper(autorUrl);
  if (!scraper || typeof scraper.leerAutor !== 'function') {
    throw new Error(`Todavía no se pueden seguir autores de ${name}`);
  }
  return await scraper.leerAutor(autorUrl);
}

function admiteAutores(url) {
  const { scraper } = detectScraper(url);
  return !!(scraper && typeof scraper.leerAutor === 'function');
}

function urlDeAutor(url) {

  const { scraper } = detectScraper(url);
  const candidatos = scraper && typeof scraper.urlDeAutor === 'function'
    ? [scraper]
    : SITE_MATCHERS.map(m => m.scraper).filter(s => typeof s.urlDeAutor === 'function');

  for (const s of candidatos) {
    const canonica = s.urlDeAutor(url);
    if (canonica) return canonica;
  }
  return url;
}

module.exports = {
  detectScraper,
  esUrlDeComic,
  fuenteDeComic,
  nombresDeFuentesComic,
  fuentesDeImportacion,
  scrapeStory,
  opcionesDeRelectura,
  leerAutor,
  admiteAutores,
  urlDeAutor,
  SITE_MATCHERS
};
