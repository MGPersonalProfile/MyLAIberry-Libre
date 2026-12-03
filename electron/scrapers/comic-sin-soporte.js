const { urlHttp } = require('./comic.js');

const MEDIDA = '24-11-2026';
const SITIOS = [
  { host: 'qimanga.com', motivo: 'la serie lista sus capítulos, pero la página de un capítulo sólo monta unas pocas viñetas a la vez (lector con carga diferida) y ninguna fuente las recorre', medida: MEDIDA },
  { host: 'reaperscans.com', motivo: 'su servidor no respondía (Cloudflare 522 «Connection timed out», tanto a Node como a una ventana)', medida: MEDIDA },
  { host: 'toonkotsu.com', motivo: 'Cloudflare da 403 a Node y sólo entra una ventana, y cada capítulo es un lector paginado que ninguna fuente recorre', medida: MEDIDA },
  { host: 'vermanhwa.com', motivo: 'Cloudflare Turnstile duro (HTTP 403 cf-mitigated: challenge tanto en Node como en ventana de Electron)', medida: '01-12-2026' },
  { host: 'zonatmo.com', motivo: 'dominio original de TMO sin resolución DNS (EAI_AGAIN); el espejo activo soportado es zonatmo.org', medida: '01-12-2026' },
  { host: 'visortmo.com', motivo: 'dominio original de TMO sin resolución DNS (EAI_AGAIN); el espejo activo soportado es zonatmo.org', medida: '01-12-2026' },
  { host: 'lectortmo.com', motivo: 'dominio original de TMO caído (ENOTFOUND); el espejo activo soportado es zonatmo.org', medida: '01-12-2026' },
  { host: 'tumangaonline.com', motivo: 'dominio original de TMO caído (ENOTFOUND); el espejo activo soportado es zonatmo.org', medida: '01-12-2026' },
  { host: 'lectormanga.com', motivo: 'dominio antiguo de LectorManga caído (ENOTFOUND); el dominio activo soportado es lector-mangas.lat', medida: '01-12-2026' }
];

const sitioDe = url => {
  const u = urlHttp(url);
  return u && SITIOS.find(s => u.hostname === s.host || u.hostname === `www.${s.host}`);
};
const esUrlDeComicSinSoporte = url => !!sitioDe(url);

async function scrape(url) {
  const sitio = sitioDe(url);
  const { nombresDeFuentesComic } = require('./index.js');
  throw Object.assign(new Error(`${sitio?.host || 'Este sitio'} es un sitio de cómics que MyLAIberry no soporta (medido el ${sitio?.medida || MEDIDA}: ${sitio?.motivo}). ` +
    `Sólo importa cómics de ${nombresDeFuentesComic()}.`), { noSoportado: true, noConsultado: true });
}

const downloadChapters = async (chapters) => scrape(chapters?.[0]?.url);

module.exports = { esUrlDeComicSinSoporte, scrape, downloadChapters, SITIOS };
