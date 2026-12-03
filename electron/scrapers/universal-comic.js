const { textoPlano } = require('../capitulo-valido.js');
const { bloquesDeComentarios } = require('./comentarios-dom.js');

const MIN_VINHETAS = 5;
const MAX_TEXTO_DE_COMIC = 3000;
const SEGUIDOS = 3;

function pareceCapituloDeComic({ imagenesGrandes = 0, texto = 0 }) {
  return imagenesGrandes >= MIN_VINHETAS && texto < MAX_TEXTO_DE_COMIC;
}

function largoEfectivo(texto = '') {
  const cjk = (texto.match(/[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/g) || []).length;
  return texto.length + cjk * 2;
}

function imagenesGrandesDelContenido(bloques) {
  var fuera = 'header, nav, aside, footer, [class*="related"], [class*="sidebar"], [id*="sidebar"], #comments, #comments-section, #disqus_thread, #wpcomm, #wpdcom, #respond, .comments-area, .comment-list, .comment-respond, [data-comments-preview], [data-comments-discussion]';
  var coms = Array.isArray(bloques) ? bloques : [];
  function enComentarios(el) {
    for (var j = 0; j < coms.length; j++) if (coms[j].contains(el)) return true;
    return false;
  }
  function contar(raiz) {
    var n = 0, imgs = raiz.querySelectorAll('img');
    for (var k = 0; k < imgs.length; k++) {
      var i = imgs[k];
      if (i.closest(fuera) || enComentarios(i)) continue;
      var r = i.getBoundingClientRect();
      var lazy = i.getAttribute('loading') === 'lazy';
      var nw = i.naturalWidth || (lazy ? Number(i.getAttribute('width')) || 0 : 0);
      var nh = i.naturalHeight || (lazy ? Number(i.getAttribute('height')) || 0 : 0);
      if (nw >= 500 && nh >= 500 && r.width >= 300 && r.height >= 300) n++;
    }
    return n;
  }
  var candidatos = Array.prototype.slice.call(
    document.querySelectorAll('article, main, [role=main], #content, .entry-content, .chapter-content, #storytext')
  ).filter(function (e) { return !e.closest(fuera) && !enComentarios(e); });
  var raiz = null;
  if (candidatos.length) {
    var largo = function (e) {
      var total = ((e.innerText || e.textContent) || '').trim().length;
      for (var j = 0; j < coms.length; j++) if (e.contains(coms[j])) total -= ((coms[j].innerText || coms[j].textContent) || '').trim().length;
      return Math.max(0, total);
    };
    candidatos.sort(function (a, b) {
      var diff = largo(b) - largo(a);
      return diff !== 0 ? diff : contar(b) - contar(a);
    });
    raiz = candidatos[0];
  }
  return raiz ? contar(raiz) : contar(document.body);
}

const GUION_IMAGENES_GRANDES = `(${imagenesGrandesDelContenido.toString()})((${bloquesDeComentarios.toString()})(document))`;

async function esPaginaDeComic(win, pagina) {
  const imagenesGrandes = await win.webContents.executeJavaScript(GUION_IMAGENES_GRANDES).catch(() => 0);
  return pareceCapituloDeComic({ imagenesGrandes, texto: largoEfectivo(textoPlano(pagina?.content)) });
}

function errorDeComic(url) {
  let host = 'Este sitio'; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch {  }
  const { nombresDeFuentesComic } = require('./index.js');
  return Object.assign(new Error(`${host} publica sus capítulos como imágenes (es un cómic) y MyLAIberry no tiene fuente para él: ` +
    `sólo importa cómics de ${nombresDeFuentesComic()}.`), { noSoportado: true });
}

async function comprobarObraNoEsComic(win, candidatos, leer) {
  const muestra = candidatos.slice(0, SEGUIDOS);
  if (muestra.length < SEGUIDOS) return;
  for (const c of muestra) {
    if (!await esPaginaDeComic(win, await leer(c.url))) return;
  }
  throw errorDeComic(muestra[0].url);
}

function cuentaDeComics({ conTexto: inicial = false } = {}) {
  let seguidos = 0, conTexto = !!inicial;
  return {
    nota(esComic, url) {
      if (!esComic) conTexto = true;
      seguidos = esComic ? seguidos + 1 : 0;
      if (!conTexto && seguidos >= SEGUIDOS) throw errorDeComic(url);
    }
  };
}

module.exports = { pareceCapituloDeComic, largoEfectivo, imagenesGrandesDelContenido, esPaginaDeComic, errorDeComic,
  comprobarObraNoEsComic, cuentaDeComics };
