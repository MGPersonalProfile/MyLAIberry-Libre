export const FUENTES_EXTERNAS = [
  'AO3',
  'FanFiction.net',
  'RoyalRoad',
  'Wattpad',
  'Project Gutenberg',
  'WeTriedTLs',
  'Webnovel'
];

export const ORDENES_EXTERNOS = ['popularidad', 'recientes', 'publicadas', 'palabras', 'relevancia'];

export const FILTROS_EXTERNOS_VACIOS = {
  query: '',
  fuente: '',
  orden: 'popularidad',
  estado: '',
  minPalabras: '',
  fandom: '',
  pareja: '',
  genero: '',
  idioma: ''
};

export function tieneCriterioExterno(f = {}) {
  return Boolean(
    String(f.query || '').trim()
    || f.fuente
    || f.estado
    || Number(f.minPalabras) > 0
    || String(f.fandom || '').trim()
    || String(f.pareja || '').trim()
    || String(f.genero || '').trim()
    || f.idioma
  );
}

export function construirPedidoExterno(f = {}) {
  const pedido = {};
  const query = String(f.query || '').trim();
  if (query) pedido.query = query;
  if (f.orden) pedido.orden = f.orden;
  if (f.fuente) pedido.fuente = f.fuente;
  if (f.estado === 'completa') { pedido.estado = 'completa'; pedido.completa = true; }
  else if (f.estado === 'en_curso') pedido.estado = 'en_curso';
  const minP = Number(f.minPalabras);
  if (Number.isInteger(minP) && minP > 0) pedido.minPalabras = minP;
  const fandom = String(f.fandom || '').trim();
  if (fandom) pedido.fandom = fandom;
  const pareja = String(f.pareja || '').trim();
  if (pareja) pedido.pareja = pareja;
  const generos = String(f.genero || '').split(',').map(g => g.trim()).filter(Boolean).slice(0, 4);
  if (generos.length) pedido.generos = generos;
  if (f.idioma) pedido.idioma = f.idioma;
  const pagina = Number(f.pagina);
  if (Number.isInteger(pagina) && pagina > 1) pedido.pagina = pagina;
  return pedido;
}

export function formatearCifra(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1000000) return `${(num / 1000000).toFixed(1).replace('.', ',')}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace('.', ',').replace(',0', '')}k`;
  return String(Math.round(num));
}

export function clavesDeFiltros(valor) {
  if (Array.isArray(valor)) return valor.filter(Boolean);
  if (valor && typeof valor === 'object') return Object.keys(valor).filter(Boolean);
  return [];
}

export function formatearPopularidad(obra = {}) {
  if (typeof obra.popularidad === 'string' && obra.popularidad.trim()) return obra.popularidad.trim();
  return formatearCifra(obra.kudos || obra.popularidad);
}
