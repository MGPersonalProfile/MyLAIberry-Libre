import { useState } from 'react';
import { ChevronLeft, ChevronRight, Globe, Search, SlidersHorizontal, X } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { PrimaryButton, SecondaryButton } from '../ui/Buttons';
import { SearchField } from '../ui/Controls';
import { EmptyState, Girando, Notice, Tag } from '../ui/Feedback';
import { Card, SectionHeader } from '../ui/Layout';
import { CLASE_CAMPO } from '../ui/clases';
import TarjetaResultadoExterno from './TarjetaResultadoExterno';
import {
  FUENTES_EXTERNAS, ORDENES_EXTERNOS, FILTROS_EXTERNOS_VACIOS,
  clavesDeFiltros, construirPedidoExterno, tieneCriterioExterno
} from './filtrosExternos';

const SELECT_CLS = `${CLASE_CAMPO} min-w-0 cursor-pointer`;
const MIN_PALABRAS = [0, 10000, 40000, 100000];

function FiltrosAvanzados({ filtros, actualizar, t }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-separator/70">
      <input
        value={filtros.fandom}
        onChange={e => actualizar('fandom', e.target.value)}
        placeholder={t('explore.ext.fandom')}
        aria-label={t('explore.ext.fandom')}
        maxLength={120}
        className={CLASE_CAMPO}
      />
      <input
        value={filtros.pareja}
        onChange={e => actualizar('pareja', e.target.value)}
        placeholder={t('explore.ext.pairing')}
        aria-label={t('explore.ext.pairing')}
        maxLength={120}
        className={CLASE_CAMPO}
      />
      <input
        value={filtros.genero}
        onChange={e => actualizar('genero', e.target.value)}
        placeholder={t('explore.ext.genre')}
        aria-label={t('explore.ext.genre')}
        maxLength={80}
        className={CLASE_CAMPO}
      />
      <select
        aria-label={t('explore.ext.lang')}
        value={filtros.idioma}
        onChange={e => actualizar('idioma', e.target.value)}
        className={SELECT_CLS}
      >
        <option value="">{t('explore.ext.lang_any')}</option>
        <option value="en">{t('explore.ext.lang_en')}</option>
        <option value="es">{t('explore.ext.lang_es')}</option>
      </select>
    </div>
  );
}

function BloqueFuente({ grupo, motivo, alImportar, alProponer, t }) {
  const obras = grupo.obras || [];
  if (grupo.error) {
    return (
      <Notice variant="warning" compact>
        <strong className="text-text-primary">{grupo.fuente}:</strong> {grupo.error}
      </Notice>
    );
  }
  if (!obras.length) {
    if (!grupo.aviso) return null;
    return (
      <Notice variant="info" compact>
        <strong className="text-text-primary">{grupo.fuente}:</strong> {grupo.aviso}
      </Notice>
    );
  }
  const f = grupo.filtros || {};
  const enWeb = clavesDeFiltros(f.enLaWeb);
  const enApp = clavesDeFiltros(f.comprobadoPorLaApp);
  const sinVer = clavesDeFiltros(f.noVerificable);
  return (
    <section className="space-y-3" data-fuente-externa={grupo.fuente}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeader title={`${grupo.fuente} · ${obras.length}`} className="!mb-0" />
        <div className="flex flex-wrap gap-1.5">
          {enWeb.length > 0 && <Tag>{t('explore.ext.applied_web', { filtros: enWeb.join(', ') })}</Tag>}
          {enApp.length > 0 && <Tag>{t('explore.ext.applied_app', { filtros: enApp.join(', ') })}</Tag>}
          {sinVer.length > 0 && <Tag tone="warning">{t('explore.ext.unverified', { filtros: sinVer.join(', ') })}</Tag>}
        </div>
      </div>
      {grupo.aviso && <Notice variant="info" compact>{grupo.aviso}</Notice>}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {obras.map(obra => (
          <TarjetaResultadoExterno
            key={obra.url || obra.title}
            obra={obra}
            fuente={grupo.fuente}
            motivo={motivo}
            alImportar={alImportar}
            alProponer={alProponer}
          />
        ))}
      </div>
    </section>
  );
}

export default function BuscadorExterno({ alImportar, alProponer }) {
  const { t } = useI18n();
  const [filtros, setFiltros] = useState(FILTROS_EXTERNOS_VACIOS);
  const [masFiltros, setMasFiltros] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [buscando, setBuscando] = useState(false);
  const [fuentes, setFuentes] = useState(null);
  const [error, setError] = useState('');

  const actualizar = (k, v) => setFiltros(prev => ({ ...prev, [k]: v }));

  const buscar = async (paginaDestino = 1) => {
    if (!tieneCriterioExterno(filtros)) {
      setError(t('explore.ext.error_empty'));
      return;
    }
    setBuscando(true);
    setError('');
    try {
      const pedido = construirPedidoExterno({ ...filtros, pagina: paginaDestino });
      const res = await window.api.buscarObrasExternas(pedido);
      if (res?.status !== 'ok') throw new Error(res?.message || t('explore.ext.error'));
      setPagina(paginaDestino);
      setFuentes(Array.isArray(res.fuentes) ? res.fuentes : []);
    } catch (e) {
      setError(e?.message || t('explore.ext.error'));
    } finally {
      setBuscando(false);
    }
  };

  const limpiar = () => { setFiltros(FILTROS_EXTERNOS_VACIOS); setPagina(1); setFuentes(null); setError(''); };
  const totalObras = (fuentes || []).reduce((acc, g) => acc + (g.obras?.length || 0), 0);
  const motivo = [filtros.query, filtros.fandom, filtros.pareja, filtros.fuente].filter(Boolean).join(' · ') || t('explore.mode_external');

  return (
    <div className="space-y-6" data-buscador-externo>
      <Card as="form" onSubmit={(e) => { e.preventDefault(); buscar(1); }} className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <div className="flex-1 min-w-56">
            <SearchField
              value={filtros.query}
              onChange={v => actualizar('query', v)}
              placeholder={t('explore.ext.placeholder')}
              clearLabel={t('discover.search_clear')}
            />
          </div>
          <PrimaryButton type="submit" icon={buscando ? Girando : Search} disabled={buscando}>
            {buscando ? t('explore.ext.searching') : t('explore.ext.search')}
          </PrimaryButton>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={t('explore.ext.site_label')} value={filtros.fuente} onChange={e => actualizar('fuente', e.target.value)} className={SELECT_CLS}>
            <option value="">{t('explore.ext.all_sites')}</option>
            {FUENTES_EXTERNAS.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <select aria-label={t('explore.ext.order_label')} value={filtros.orden} onChange={e => actualizar('orden', e.target.value)} className={SELECT_CLS}>
            {ORDENES_EXTERNOS.map(o => <option key={o} value={o}>{t(`explore.ext.order.${o}`)}</option>)}
          </select>
          <select aria-label={t('explore.ext.state_label')} value={filtros.estado} onChange={e => actualizar('estado', e.target.value)} className={SELECT_CLS}>
            <option value="">{t('discover.state_all')}</option>
            <option value="completa">{t('discover.state_done')}</option>
            <option value="en_curso">{t('discover.state_ongoing')}</option>
          </select>
          <select aria-label={t('explore.ext.words_label')} value={filtros.minPalabras} onChange={e => actualizar('minPalabras', e.target.value)} className={SELECT_CLS}>
            {MIN_PALABRAS.map(n => <option key={n} value={n || ''}>{n ? t('explore.ext.words_n', { n: n.toLocaleString() }) : t('explore.ext.words_any')}</option>)}
          </select>
          <SecondaryButton size="sm" icon={SlidersHorizontal} onClick={() => setMasFiltros(v => !v)} aria-expanded={masFiltros}>
            {masFiltros ? t('explore.ext.less_filters') : t('explore.ext.more_filters')}
          </SecondaryButton>
          {tieneCriterioExterno(filtros) && (
            <SecondaryButton size="sm" icon={X} onClick={limpiar}>{t('explore.clear')}</SecondaryButton>
          )}
        </div>

        {masFiltros && <FiltrosAvanzados filtros={filtros} actualizar={actualizar} t={t} />}
      </Card>

      {error && <Notice variant="error" compact>{error}</Notice>}

      {fuentes === null && !buscando && (
        <EmptyState icon={Globe} title={t('explore.ext.empty_title')} description={t('explore.ext.empty_hint')} />
      )}

      {fuentes !== null && (
        <div className="space-y-6">
          {totalObras === 0 && !fuentes.some(g => g.error || g.aviso) && (
            <EmptyState icon={Search} title={t('explore.ext.no_results')} />
          )}
          {fuentes.map(g => (
            <BloqueFuente key={g.fuente} grupo={g} motivo={motivo} alImportar={alImportar} alProponer={alProponer} t={t} />
          ))}
          {(totalObras > 0 || pagina > 1) && (
            <div className="flex items-center justify-center gap-3 pt-2">
              {pagina > 1 && (
                <SecondaryButton size="sm" icon={ChevronLeft} disabled={buscando} onClick={() => buscar(pagina - 1)}>
                  {t('explore.ext.prev_page')}
                </SecondaryButton>
              )}
              <span className="text-footnote text-text-secondary">{t('explore.ext.page_n', { n: pagina })}</span>
              {totalObras > 0 && (
                <SecondaryButton size="sm" disabled={buscando} onClick={() => buscar(pagina + 1)}>
                  {t('explore.ext.next_page', { n: pagina + 1 })} <ChevronRight className="w-4 h-4" />
                </SecondaryButton>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
