function bloquesDeComentarios(raiz) {
  if (!raiz || !raiz.querySelectorAll) return [];
  const PROTEGIDOS = 'main, [role="main"], #storytext, #workskin, .chapter-content, .entry-content, #chapters, img[data-page-index]';
  const ETIQUETAS_META = /^(?:DT|DD|TH|TD|TR|META|LINK|TITLE)$/;
  const ETIQUETAS_WIDGET = /^(?:HYVOR-TALK-VIEW|HYVOR-TALK-COMMENTS|GISCUS-WIDGET|DISQUS-COMMENTS)$/;
  const ESTADO_INOCUO = /^(?:(?:has|with|no|allow|enable|disable|show|hide|open|close|toggle|post|entry|page|single|site)[-_]?comments?(?:[-_](?:open|closed|enabled|disabled|count|link))?|comments?[-_](?:open|closed|enabled|disabled|allowed|off|on))$/i;
  const PLATAFORMA = /^(?:disqus|dsq|wpdiscuz|wpcomm|wpdcom|wpd[-_](?:comment|thread|form|reply|sec|main|list|wrap)|giscus|utterances|cusdis|remark42|graphcomment|isso|hyvor[-_]?talk|livefyre|intensedebate|talkyard|fb[-_]?comments?)(?:[-_]\w+)?$/i;
  const CONTENEDOR = /^(?:(?:user|reader|post|chapter|article|page|site|blog|manga|comic|novel|div|li|ol|ul|section|wp|para|inline)[-_])?comments?(?:[-_](?:section|area|box|list|wrap(?:per)?|container|block|thread|threads|body|content|item|card|row|form|respond|reply|replies|composer|editor|widget|panel|tab|holder|placeholder|feed|stream|tree|footer|header|notes|pagination|nav|navigation|title|count|loading|root|module|inner|outer|main|view|group|entries|entrance[-_]?icon|\d+))?$/i;
  const DISCUSION = /^(?:respond|commentform|commentlist|bypostauthor|reply[-_](?:form|box|list|thread|section|area|container|wrapper|item|title|comment)|replies[-_](?:list|section|container|wrapper|thread|box)|comment[-_]?replies?|(?:reader|user|chapter|series|comic|post)[-_]discussions?|discussions?[-_](?:section|area|box|list|thread|threads|wrap(?:per)?|container|block|panel|widget|board|comments?)|(?:(?:seccion|caja|lista|hilo|bloque)[-_])?comentarios?(?:[-_]\w+)?|discusi[oó]n[-_](?:seccion|caja|lista|hilo|bloque|comentarios?))$/i;
  const ENCABEZADO_EXPLICITO = /^(?:\d[\d,.kKmM]*\s+)?(?:comments?|comentarios?|leave a (?:reply|comment)|post a comment|add a comment|join the discussion|reader comments?|user comments?|deja un comentario|dejar una respuesta|what did you think of this (?:chapter|series|episode|story)\??)(?:\s*(?:[·•|:\-–(].*)?)?$/i;
  const ENCABEZADO_AMBIGUO = /^(?:\d[\d,.kKmM]*\s+)?(?:discussion|discusi[oó]n|replies|respuestas)(?:\s*(?:[·•|:\-–(].*)?)?$/i;
  const ARIA_COMENTARIOS = /^\s*(?:comments?|comentarios?|discussion|discusi[oó]n|replies|reader comments?|user comments?)(?:\b|[^a-z])/i;
  const UI_COMENTARIOS = /\b\d+\s*(?:min|hr|hour|day|wk|week|mo|month|yr|year)s?\s+ago\b/i;

  function esProtegido(el) {
    if (!el || el.nodeType !== 1) return true;
    const tag = (el.tagName || '').toUpperCase();
    if (/^(?:HTML|BODY|HEAD|MAIN|SCRIPT|STYLE)$/.test(tag)) return true;
    if (el.matches && el.matches('[role="main"], #storytext, #workskin, .chapter-content, .entry-content, #chapters')) return true;
    return !!(el.querySelector && el.querySelector(PROTEGIDOS));
  }

  function tokenEsComentario(tok) {
    if (!tok || ESTADO_INOCUO.test(tok)) return false;
    return PLATAFORMA.test(tok) || CONTENEDOR.test(tok) || DISCUSION.test(tok);
  }

  function tieneAtributoComentario(el, tag) {
    if (tag === 'IFRAME') {
      const info = [el.getAttribute('src'), el.id, el.getAttribute('name'), el.getAttribute('title')].join(' ');
      return /disqus|giscus|utteranc|hyvor|cusdis|graphcomment|facebook\.com\/plugins\/comments|remark42|talkyard|isso|\bcomments?\b/i.test(info);
    }
    if (tag === 'ASTRO-ISLAND') {
      return /comment|disqus|discussion/i.test((el.getAttribute('component-url') || '') + ' ' + (el.getAttribute('opts') || ''));
    }
    for (let i = 0; i < (el.attributes ? el.attributes.length : 0); i++) {
      const a = el.attributes[i];
      const n = a.name.toLowerCase();
      if (n.indexOf('data-comments-') === 0) return true;
      if (n === 'data-comic-tab' && /^comments?$/i.test(a.value)) return true;
      if (/^data-(?:component|testid|section|widget)$/.test(n) && /comment|disqus|wpdiscuz|discussion/i.test(a.value)) return true;
    }
    if (/^(?:SECTION|DIV|ASIDE|OL|UL|NAV|FORM)$/.test(tag) && ARIA_COMENTARIOS.test(el.getAttribute('aria-label') || '')) return true;
    return false;
  }

  function esBloqueDirecto(el) {
    if (esProtegido(el)) return false;
    const tag = (el.tagName || '').toUpperCase();
    if (ETIQUETAS_META.test(tag)) return false;
    if (ETIQUETAS_WIDGET.test(tag) || tieneAtributoComentario(el, tag)) return true;
    if (el.id && tokenEsComentario(el.id.trim())) return true;
    const clases = (el.getAttribute && el.getAttribute('class') || '').trim().split(/\s+/);
    for (let i = 0; i < clases.length; i++) if (tokenEsComentario(clases[i])) return true;
    return false;
  }

  function tieneSenalUi(nodo) {
    if (!nodo) return false;
    if (nodo.querySelector && nodo.querySelector('form, textarea, [contenteditable="true"], button, [class*="comment" i], [id*="comment" i], [class*="reply" i]')) return true;
    return UI_COMENTARIOS.test(nodo.textContent || '');
  }

  const hallados = [];
  const todos = raiz.querySelectorAll('*');
  for (let i = 0; i < todos.length; i++) {
    if (esBloqueDirecto(todos[i])) hallados.push(todos[i]);
  }
  const encabezados = raiz.querySelectorAll('h2, h3, h4, h5, h6');
  for (let i = 0; i < encabezados.length; i++) {
    const h = encabezados[i];
    if (hallados.some(b => b.contains(h))) continue;
    const texto = (h.textContent || '').replace(/\s+/g, ' ').trim();
    if (!texto || texto.length > 70) continue;
    const explicito = ENCABEZADO_EXPLICITO.test(texto);
    const ambiguo = !explicito && ENCABEZADO_AMBIGUO.test(texto);
    if (!explicito && !ambiguo) continue;
    const siguientes = [];
    for (let s = h.nextElementSibling; s && !esProtegido(s) && tieneSenalUi(s); s = s.nextElementSibling) {
      siguientes.push(s);
    }
    const caja = h.parentElement;

    const dedicado = caja?.firstElementChild === h && /^(?:DIV|SECTION|ASIDE)$/.test(caja.tagName)
      && !esProtegido(caja) && siguientes.some(s => s.matches('form') || s.querySelector('form'))
      && siguientes.some(s => UI_COMENTARIOS.test(s.textContent || '') && !s.matches('form'))
      && Array.from(caja.children).every(s => s === h || siguientes.includes(s) || s.matches('a[href]'));
    if (dedicado) hallados.push(caja);
    else if (siguientes.length) hallados.push(h, ...siguientes);
  }
  return hallados.filter(el => !hallados.some(otro => otro !== el && otro.contains(el)));
}

function quitarComentariosDelDom(doc) {
  const bloques = bloquesDeComentarios(doc);
  for (const el of bloques) el.remove();
  return bloques.length;
}

const HASH_COMENTARIO = /^#(?:comments?(?:[-_].*)?|respond|disqus(?:_thread)?|reply(?:[-_].*)?|wpcomm|wpdcom|discussion|comentarios?)$/i;
const QUERY_COMENTARIO = /(?:^|[?&])(?:replytocom|comment_id|commentId|cpage|unapproved)=/i;
const RUTA_COMENTARIO = /\/(?:comments?|comment-page-\d+|comentarios?|disqus|wp-comments-post\.php)(?:\/|$)/i;
const TEXTO_COMENTARIO = /^(?:(?:\d[\d,.kKmM]*\s+)?(?:comments?|comentarios?|replies|respuestas?)|leave a (?:reply|comment)|post a comment|add a comment|write a comment|join the discussion|sign (?:up|in) to (?:comment|join the discussion)|log in to (?:comment|reply)|(?:view|show|hide|load|see) (?:all |more )?(?:\d+\s+)?(?:comments?|replies|comentarios?|respuestas?)|older comments(?:\s+\d+)?|newer comments(?:\s+\d+)?|reply(?:\s+\d+)?|responder|comentar|deja(?:r)? un comentario)$/i;

function esEnlaceDeComentario(url, texto = '') {
  const limpio = String(texto || '').replace(/\s+/g, ' ').trim();
  if (limpio && TEXTO_COMENTARIO.test(limpio)) return true;
  const cruda = String(url || '').trim();
  if (!cruda) return false;
  try {
    const u = new URL(cruda);
    if (HASH_COMENTARIO.test(u.hash) || QUERY_COMENTARIO.test(u.search) || RUTA_COMENTARIO.test(u.pathname)) return true;
  } catch {
    if (HASH_COMENTARIO.test(cruda) || QUERY_COMENTARIO.test(cruda) || RUTA_COMENTARIO.test(cruda)) return true;
  }
  return false;
}

module.exports = { bloquesDeComentarios, quitarComentariosDelDom, esEnlaceDeComentario };
