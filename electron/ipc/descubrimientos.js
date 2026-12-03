const { ipcMain } = require('electron');

const cola = require('../cola.js');
const {
  getFanficById, getAutores, seguirAutor, dejarDeSeguirAutor,
  getSuscripciones, anadirSuscripcion, quitarSuscripcion
} = require('../db.js');
const { admiteAutores, urlDeAutor } = require('../scrapers/index.js');
const { confirmarGenero, descartarGenero } = require('../db.js');
const { propagarGenero } = require('../tareas/generos.js');

const ORDENES_EXTERNOS = new Set(['popularidad', 'recientes', 'publicadas', 'palabras', 'relevancia']);
const ESTADOS_EXTERNOS = new Set(['completa', 'en_curso']);
const RATINGS_EXTERNOS = new Set(['general', 'adolescente', 'maduro', 'explicito']);

function validarPedidoExterno(pedido = {}) {
  if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido)) {
    throw new Error('Pedido de búsqueda no válido.');
  }
  const { FUENTES } = require('../filtros/index.js');
  const consulta = String(pedido.query || '').trim();
  if (consulta.length > 300) throw new Error('La consulta no puede superar 300 caracteres.');
  const orden = pedido.orden ? String(pedido.orden) : 'popularidad';
  if (!ORDENES_EXTERNOS.has(orden)) throw new Error('Orden de búsqueda no válido.');

  const filtros = {};
  if (pedido.fuente) {
    if (!FUENTES.includes(pedido.fuente)) throw new Error(`Sitio no admitido: ${pedido.fuente}`);
    filtros.fuente = pedido.fuente;
  }
  for (const [k, max] of [['fandom', 120], ['pareja', 120], ['idioma', 2]]) {
    const v = String(pedido[k] || '').trim();
    if (v) filtros[k] = v.slice(0, max);
  }
  if (pedido.estado) {
    if (!ESTADOS_EXTERNOS.has(pedido.estado)) throw new Error('Estado no válido.');
    filtros.estado = pedido.estado;
  }
  if (typeof pedido.completa === 'boolean') filtros.completa = pedido.completa;
  if (pedido.rating) {
    if (!RATINGS_EXTERNOS.has(pedido.rating)) throw new Error('Clasificación no válida.');
    filtros.rating = pedido.rating;
  }
  if (typeof pedido.sinCrossovers === 'boolean') filtros.sinCrossovers = pedido.sinCrossovers;
  for (const [k, max] of [['minPalabras', 5000000], ['maxPalabras', 5000000], ['minCapitulos', 10000]]) {
    const n = Number(pedido[k]);
    if (Number.isInteger(n) && n >= 1 && n <= max) filtros[k] = n;
  }
  for (const k of ['generos', 'sinGeneros', 'personajes']) {
    if (Array.isArray(pedido[k])) {
      const limpia = pedido[k].map(x => String(x || '').trim()).filter(Boolean).slice(0, 4);
      if (limpia.length) filtros[k] = limpia;
    }
  }
  if (pedido.pagina !== undefined) {
    const p = Number(pedido.pagina);
    if (!Number.isInteger(p) || p < 1 || p > 50) throw new Error('Página fuera de rango.');
    filtros.pagina = p;
  }
  const hayFiltro = Object.keys(filtros).some(k => k !== 'pagina');
  if (!consulta && !hayFiltro) throw new Error('Escribe una consulta o elige al menos un filtro o sitio.');
  return { consulta, orden, filtros };
}

async function ejecutarBusquedaExterna(pedido, { buscar } = {}) {
  try {
    const { consulta, orden, filtros } = validarPedidoExterno(pedido);
    const fn = buscar || require('./asistente.js').buscarEnTodos;
    const fuentes = await fn(consulta, orden, filtros);
    return { status: 'ok', fuentes };
  } catch (e) {
    return { status: 'error', message: e.message };
  }
}

async function ejecutarPropuestaExterna(entrada = {}, opciones = {}) {
  try {
    const urls = Array.isArray(entrada?.urls) ? entrada.urls.map(u => String(u || '').trim()).filter(Boolean) : [];
    if (!urls.length || urls.length > 30) throw new Error('Indica entre 1 y 30 obras para dejar en «Por decidir».');
    const motivo = typeof entrada?.motivo === 'string' ? entrada.motivo.slice(0, 300) : '';
    const horas = Number.isInteger(entrada?.horas) ? entrada.horas : undefined;
    const res = await require('../propuestas.js').proponer({ urls, motivo, horas }, opciones);
    return { status: 'ok', ...res };
  } catch (e) {
    return { status: 'error', message: e.message };
  }
}

function registrar() {
  ipcMain.handle('buscar-obras-externas', async (_event, pedido) => ejecutarBusquedaExterna(pedido));
  ipcMain.handle('proponer-obras-externas', async (_event, entrada) => ejecutarPropuestaExterna(entrada));

  ipcMain.handle('import-bookmarks', async (event, url) => {
    const limpia = String(url || '').trim();
    if (!/archiveofourown\.org\/users\//.test(limpia)) {
      return { status: 'error', message: 'Pega la dirección de tu perfil de AO3 (archiveofourown.org/users/…)' };
    }
    await cola.encolar('importar-marcadores', { url: limpia, pagina: 1 });
    return { status: 'ok' };
  });

  ipcMain.handle('get-subscriptions', async () => await getSuscripciones());

  ipcMain.handle('add-subscription', async (event, consulta, umbral) => {
    const texto = String(consulta || '').trim();
    if (!texto) return { status: 'error', message: 'Escribe qué quieres vigilar' };

    const esNueva = await anadirSuscripcion({ consulta: texto, fuente: 'AO3', umbral });
    if (!esNueva) return { status: 'ok', yaExistia: true };

    const sub = (await getSuscripciones()).find(s => s.consulta === texto);
    if (sub) await cola.encolar('comprobar-busqueda', { id: sub.id });

    return { status: 'ok' };
  });

  ipcMain.handle('remove-subscription', async (event, id) => {
    await quitarSuscripcion(id);
    return { status: 'ok' };
  });

  ipcMain.handle('get-followed-authors', async () => await getAutores());

  ipcMain.handle('follow-author', async (event, fanficId) => {
    const fanfic = await getFanficById(String(fanficId));
    if (!fanfic?.autorUrl) {

      return {
        status: 'error',
        message: 'Esta obra no guarda la dirección del autor. Pulsa "Buscar capítulos nuevos" y vuelve a intentarlo.'
      };
    }

    if (!admiteAutores(fanfic.autorUrl)) {
      return { status: 'error', message: `Todavía no se pueden seguir autores de ${fanfic.source}` };
    }

    const url = urlDeAutor(fanfic.autorUrl) || fanfic.autorUrl;

    const esNuevo = await seguirAutor({ url, nombre: fanfic.author, fuente: fanfic.source });

    if (esNuevo) await cola.encolar('comprobar-autor', { url });

    return { status: 'ok', yaSeguido: !esNuevo, url };
  });

  ipcMain.handle('unfollow-author', async (event, url) => {
    await dejarDeSeguirAutor(url);
    return { status: 'ok' };
  });

  ipcMain.handle('decidir-genero', async (event, fanficId, nombre, aceptar) => {
    const id = String(fanficId);
    if (!aceptar) {
      const ok = await descartarGenero(id, nombre);
      return { status: ok ? 'ok' : 'error' };
    }

    const ok = await confirmarGenero(id, nombre);

    const propagadas = ok ? await propagarGenero(id, nombre) : 0;
    return { status: ok ? 'ok' : 'error', propagadas };
  });

}

module.exports = { registrar, validarPedidoExterno, ejecutarBusquedaExterna, ejecutarPropuestaExterna };
