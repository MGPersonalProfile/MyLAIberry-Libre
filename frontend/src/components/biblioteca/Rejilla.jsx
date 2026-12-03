import { useState } from 'react';
import { Search, LayoutGrid, List, FileText, Images } from 'lucide-react';
import Baldosa from './Baldosa';
import Cover from '../Cover';
import { useI18n } from '../../i18n/I18nContext';
import useIniciativa from '../../hooks/useIniciativa';
import { PAGINA, REJILLA } from '../pagina';
import { PageHeader } from '../ui/Layout';
import { SecondaryButton } from '../ui/Buttons';
import { SearchField, SegmentedControl } from '../ui/Controls';
import { InsetGroupedList, ActionCell, Divider } from '../ui/List';
import { EmptyState, Tag } from '../ui/Feedback';

const SOLO = ['shelves'];
const ESTADOS = [['en pausa', 'reading_status.paused'], ['abandonada', 'reading_status.dropped'], ['leída fuera', 'reading_status.read_elsewhere']];
const esImagen = (obra) => obra?.tipoObra === 'imagen' || obra?.esComic === true || obra?.tipo === 'comic';

function ListaDeObras({ obras, alAbrir }) {
  return (
    <InsetGroupedList>
      {obras.map((obra, idx) => {
        const capActual = (obra.currentChapter || 0) + 1;
        const capTotal = obra.totalChapters || '?';
        return (
          <div key={obra.id}>
            {idx > 0 && <Divider inset />}
            <ActionCell
              icon={() => (
                <div className="w-10 h-14 rounded-sm overflow-hidden shrink-0 border border-border/60">
                  <Cover story={obra} className="w-full h-full" imgClassName="w-full h-full object-cover" />
                </div>
              )}
              title={obra.title}
              subtitle={obra.author}
              detail={obra.totalChapters > 0 ? `${capActual}/${capTotal}` : undefined}
              chevron
              onClick={() => alAbrir(obra)}
            />
          </div>
        );
      })}
    </InsetGroupedList>
  );
}

function BarraDeFiltros({ t, hayTipos, totalTexto, totalImagen, tipoVigente, setTipo, estados, conObras, vigente, setFiltro }) {
  const hayExtras = estados.length > 0 || conObras.length > 0;
  if (!hayTipos && !hayExtras) return null;
  const alternar = (siguiente, activo) => setFiltro(activo ? null : siguiente);
  const limpiar = () => { setTipo(null); setFiltro(null); };

  return (
    <div className="flex flex-wrap items-center gap-2 mb-6" data-filtros-biblioteca>
      {hayTipos ? (
        <div role="group" aria-label={t('library.filter_type')} className="inline-flex flex-wrap items-center gap-2" data-filtro-tipo>
          <Tag onClick={limpiar} active={!tipoVigente && !vigente}>{t('library.filter_all')}</Tag>
          <Tag onClick={() => setTipo('texto')} active={tipoVigente === 'texto'}>
            <FileText className="w-3.5 h-3.5" />
            {t('library.type_text')}
            <span className="opacity-70 tabular-nums">{totalTexto}</span>
          </Tag>
          <Tag onClick={() => setTipo('imagen')} active={tipoVigente === 'imagen'}>
            <Images className="w-3.5 h-3.5" />
            {t('library.type_image')}
            <span className="opacity-70 tabular-nums">{totalImagen}</span>
          </Tag>
        </div>
      ) : (
        <Tag onClick={limpiar} active={!vigente}>{t('library.filter_all')}</Tag>
      )}
      {hayTipos && hayExtras && <span className="h-4 w-px bg-border/60 mx-0.5 hidden sm:inline-block" aria-hidden="true" />}
      {estados.map(([e, clave]) => (
        <Tag key={e} onClick={() => alternar({ estado: e }, vigente?.estado === e)} active={vigente?.estado === e}>
          {t(clave)}
        </Tag>
      ))}
      {conObras.map(e => (
        <Tag key={e.id} onClick={() => alternar({ estanteria: e.id }, vigente?.estanteria === e.id)} active={vigente?.estanteria === e.id}>
          {e.name}
        </Tag>
      ))}
    </div>
  );
}

export default function Rejilla({ obras, consulta, alBuscar, alAbrir }) {
  const { t } = useI18n();
  const { estanterias } = useIniciativa(null, { solo: SOLO });
  const [tipo, setTipo] = useState(null);
  const [filtro, setFiltro] = useState(null);
  const [modoVista, setModoVista] = useState('rejilla');

  const totalImagen = obras.filter(esImagen).length;
  const totalTexto = obras.length - totalImagen;
  const hayTipos = totalImagen > 0 && totalTexto > 0;
  const tipoVigente = hayTipos ? tipo : null;

  const estados = ESTADOS.filter(([e]) => obras.some(o => o.estadoLectura === e));
  const conObras = estanterias.filter(e => e.ids.length);
  const estante = filtro?.estanteria && conObras.find(e => e.id === filtro.estanteria);
  const vigente = filtro && (filtro.estado ? estados.some(([e]) => e === filtro.estado) : !!estante) ? filtro : null;

  const porTipo = !tipoVigente ? obras
    : tipoVigente === 'imagen' ? obras.filter(esImagen)
    : obras.filter(o => !esImagen(o));
  const vistas = !vigente ? porTipo
    : vigente.estado ? porTipo.filter(o => o.estadoLectura === vigente.estado)
    : porTipo.filter(o => estante.ids.map(String).includes(String(o.id)));

  const subtitulo = `${vistas.length} ${vistas.length === 1 ? t('library.story_one') : t('library.story_other')}`;
  const hayFiltroActivo = Boolean(tipoVigente || vigente);

  return (
    <main className={PAGINA}>
      <PageHeader
        title={consulta ? t('library.results_for', { q: consulta }) : t('library.mine')}
        subtitle={subtitulo}
        actions={
          <div className="flex items-center gap-3 flex-wrap max-md:w-full">
            {alBuscar && (
              <SearchField
                value={consulta}
                onChange={alBuscar}
                placeholder={t('nav.search_placeholder')}
                className="max-md:w-full md:w-64"
              />
            )}
            <SegmentedControl
              value={modoVista}
              onChange={setModoVista}
              options={[
                { id: 'rejilla', label: t('library.view_grid'), icon: LayoutGrid },
                { id: 'lista', label: t('library.view_list'), icon: List }
              ]}
            />
          </div>
        }
      />

      <BarraDeFiltros
        t={t}
        hayTipos={hayTipos}
        totalTexto={totalTexto}
        totalImagen={totalImagen}
        tipoVigente={tipoVigente}
        setTipo={setTipo}
        estados={estados}
        conObras={conObras}
        vigente={vigente}
        setFiltro={setFiltro}
      />

      {vistas.length > 0 ? (
        modoVista === 'lista' ? (
          <ListaDeObras obras={vistas} alAbrir={alAbrir} />
        ) : (
          <div className={REJILLA}>
            {vistas.map(obra => <Baldosa key={obra.id} obra={obra} alAbrir={alAbrir} />)}
          </div>
        )
      ) : (
        <EmptyState
          icon={Search}
          title={t('library.no_results')}
          description={t('library.no_results_hint')}
          action={hayFiltroActivo ? (
            <SecondaryButton onClick={() => { setTipo(null); setFiltro(null); }}>
              {t('library.clear_filters')}
            </SecondaryButton>
          ) : undefined}
        />
      )}
    </main>
  );
}
