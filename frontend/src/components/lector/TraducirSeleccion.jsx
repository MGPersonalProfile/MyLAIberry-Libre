import { useCallback, useEffect, useState } from 'react';
import { BookmarkPlus, Check, Copy, Languages, RotateCcw, X } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { IconButton, PrimaryButton, SecondaryButton } from '../ui/Buttons';
import { Girando, Notice, Tag } from '../ui/Feedback';
import { CLASE_CAMPO } from '../ui/clases';
import { reglaGuardableDe } from './reglaTraduccion';

const CAJA = 'dark fixed z-[260] w-[340px] max-w-[calc(100vw-16px)] rounded-lg bg-surface-secondary border border-border shadow-xl p-3 space-y-2.5 text-text-primary';
const dentro = (x, ancho) => Math.min(Math.max(8, x - ancho / 2), window.innerWidth - ancho - 8);

export default function TraducirSeleccion({ pedido, obra, cerrar }) {
  const { t, lang } = useI18n();
  const obraId = obra?.id;
  const textoPedido = pedido.texto;
  const [instruccion, setInstruccion] = useState('');
  const [aplicada, setAplicada] = useState('');
  const [estado, setEstado] = useState({ fase: 'cargando', datos: null, error: '' });
  const [copiada, setCopiada] = useState(false);
  const [guardada, setGuardada] = useState(false);

  const pedir = useCallback(async (regla = '') => {
    setEstado({ fase: 'cargando', datos: null, error: '' });
    setGuardada(false);
    try {
      const r = await window.api.translateFragment({
        texto: textoPedido,
        workId: obraId,
        idioma: lang || 'es',
        instruccion: regla
      });
      if (r?.status !== 'ok') throw new Error(r?.message || t('reader.frag.error'));
      setAplicada(regla);
      setEstado({ fase: 'ok', datos: r, error: '' });
    } catch (e) {
      setEstado({ fase: 'error', datos: null, error: e?.message || t('reader.frag.error') });
    }
  }, [textoPedido, obraId, lang, t]);

  useEffect(() => {

    pedir('');
  }, [pedir]);

  useEffect(() => {
    const alTecla = (e) => { if (e.key === 'Escape') cerrar(); };
    window.addEventListener('keydown', alTecla);
    return () => window.removeEventListener('keydown', alTecla);
  }, [cerrar]);

  const copiar = async () => {
    if (!estado.datos?.traducido) return;
    try {
      await navigator.clipboard?.writeText(estado.datos.traducido);
      setCopiada(true);
      setTimeout(() => setCopiada(false), 1800);
    } catch {  }
  };

  const reglaGuardable = reglaGuardableDe(aplicada);
  const guardarEnGlosario = async () => {
    if (!reglaGuardable || !obra?.id || !window.api?.getGlossary || !window.api?.setGlossary) return;
    const actual = (await window.api.getGlossary(obra.id).catch(() => [])) || [];
    const resto = actual.filter(g => String(g.termino).toLowerCase() !== reglaGuardable.termino.toLowerCase());
    await window.api.setGlossary(obra.id, [...resto, reglaGuardable]);
    setGuardada(true);
  };

  const top = Math.min(Math.max(12, pedido.abajo + 10), Math.max(12, window.innerHeight - 320));

  return (
    <div
      className={CAJA}
      data-traducir-seleccion
      role="dialog"
      aria-label={t('reader.frag.title')}
      style={{ left: dentro(pedido.x, 340), top }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-small font-semibold text-text-primary">
          <Languages className="w-4 h-4 text-accent" /> {t('reader.frag.title')}
        </span>
        <IconButton size="sm" icon={X} label={t('common.close')} onClick={cerrar} />
      </div>

      <p className="text-caption text-text-secondary line-clamp-2 italic">«{pedido.texto}»</p>

      {estado.fase === 'cargando' && (
        <p className="text-small text-text-secondary inline-flex items-center gap-2 py-2" role="status">
          <Girando className="w-4 h-4 text-accent" /> {t('reader.frag.loading')}
        </p>
      )}

      {estado.fase === 'error' && (
        <Notice
          variant="error"
          compact
          action={<SecondaryButton size="sm" icon={RotateCcw} onClick={() => pedir(instruccion.trim())}>{t('reader.frag.retry')}</SecondaryButton>}
        >
          {estado.error}
        </Notice>
      )}

      {estado.fase === 'ok' && estado.datos && (
        <div className="space-y-2">
          <p className="text-body text-text-primary leading-relaxed max-h-44 overflow-y-auto whitespace-pre-wrap" data-traduccion-texto>
            {estado.datos.traducido}
          </p>
          {estado.datos.aplicadas?.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-caption text-text-tertiary">{t('reader.frag.rules_applied')}:</span>
              {estado.datos.aplicadas.map(term => <Tag key={term}>{term}</Tag>)}
            </div>
          )}
        </div>
      )}

      <form onSubmit={(e) => { e.preventDefault(); pedir(instruccion.trim()); }} className="flex items-center gap-1.5 pt-1 border-t border-separator">
        <input
          value={instruccion}
          onChange={e => setInstruccion(e.target.value)}
          maxLength={200}
          placeholder={t('reader.frag.rule_placeholder')}
          aria-label={t('reader.frag.rule_placeholder')}
          className={`flex-1 min-w-0 !min-h-[var(--control-btn-sm-h)] text-footnote ${CLASE_CAMPO}`}
        />
        <PrimaryButton type="submit" size="sm" disabled={estado.fase === 'cargando'}>
          {t('reader.frag.retranslate')}
        </PrimaryButton>
      </form>

      {reglaGuardable && obra?.id && window.api?.setGlossary && (
        guardada
          ? <p className="text-caption text-success" role="status">{t('reader.frag.saved_glossary')}</p>
          : <SecondaryButton size="sm" icon={BookmarkPlus} onClick={guardarEnGlosario} className="w-full">
              {t('reader.frag.save_glossary')}: {reglaGuardable.valor ? `${reglaGuardable.termino} → ${reglaGuardable.valor}` : reglaGuardable.termino}
            </SecondaryButton>
      )}

      <div className="flex items-center justify-end gap-2">
        {estado.fase === 'ok' && (
          <SecondaryButton size="sm" icon={copiada ? Check : Copy} onClick={copiar}>
            {copiada ? t('reader.frag.copied') : t('reader.frag.copy')}
          </SecondaryButton>
        )}
        <SecondaryButton size="sm" onClick={cerrar}>{t('common.close')}</SecondaryButton>
      </div>
    </div>
  );
}
