import { useState } from 'react';
import { Check, Clock, Download, ExternalLink } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { Card } from '../ui/Layout';
import { IconButton, PrimaryButton, SecondaryButton } from '../ui/Buttons';
import { Girando, Tag } from '../ui/Feedback';
import { formatearCifra, formatearPopularidad } from './filtrosExternos';

export default function TarjetaResultadoExterno({ obra, fuente, motivo, alImportar, alProponer }) {
  const { t } = useI18n();
  const [estadoImp, setEstadoImp] = useState(obra.enBiblioteca ? 'biblioteca' : 'libre');
  const [estadoProp, setEstadoProp] = useState('libre');
  const [error, setError] = useState('');

  const importar = async () => {
    if (!window.api?.scrapeStory || !obra.url || estadoImp === 'importando') return;
    setEstadoImp('importando');
    setError('');
    try {
      const r = await window.api.scrapeStory(obra.url);
      if (r?.status === 'error') throw new Error(r.message || t('explore.ext.error'));
      setEstadoImp('importada');
      alImportar?.();
    } catch (e) {
      setEstadoImp('libre');
      setError(e?.message || t('explore.ext.error'));
    }
  };

  const proponer = async () => {
    if (!window.api?.proponerObrasExternas || !obra.url || estadoProp !== 'libre') return;
    setEstadoProp('enviando');
    setError('');
    try {
      const r = await window.api.proponerObrasExternas({ urls: [obra.url], motivo });
      if (r?.status === 'error') throw new Error(r.message || t('explore.ext.error'));
      const primera = r?.obras?.[0];
      if (primera?.error) throw new Error(primera.error);
      if (primera?.yaEnLaBiblioteca) setEstadoImp('biblioteca');
      setEstadoProp('propuesta');
      alProponer?.();
    } catch (e) {
      setEstadoProp('libre');
      setError(e?.message || t('explore.ext.error'));
    }
  };

  const palabras = formatearCifra(obra.wordCount || obra.palabras);
  const popularidad = formatearPopularidad(obra);
  const capitulos = obra.totalChapters || obra.capitulos;

  return (
    <Card className="flex flex-col justify-between gap-3" data-resultado-externo>
      <div className="space-y-2 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className="text-body-emphasis text-text-primary leading-snug line-clamp-2">{obra.title}</h4>
            {obra.author && <p className="text-footnote text-text-secondary truncate mt-0.5">{obra.author}</p>}
          </div>
          {obra.url && window.api?.abrirEnNavegador && (
            <IconButton
              size="sm"
              icon={ExternalLink}
              label={t('explore.ext.open_web')}
              onClick={() => window.api.abrirEnNavegador(obra.url)}
              className="shrink-0"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Tag>{obra.source || fuente}</Tag>
          {capitulos > 0 && <Tag>{t('discover.chapters_short', { n: capitulos })}</Tag>}
          {palabras && <Tag>{t('explore.ext.words_short', { n: palabras })}</Tag>}
          {popularidad && <Tag>{popularidad}</Tag>}
          {obra.completa === true && <Tag tone="success">{t('explore.ext.complete')}</Tag>}
          {estadoImp === 'biblioteca' && <Tag tone="accent">{t('explore.ext.in_library')}</Tag>}
        </div>

        <p className="text-small text-text-secondary leading-relaxed line-clamp-3">
          {obra.synopsis || t('explore.ext.no_synopsis')}
        </p>
        {error && <p className="text-caption text-destructive" role="alert">{error}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-separator/70">
        {estadoImp === 'biblioteca' ? (
          <span className="text-footnote text-text-secondary inline-flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5 text-success" /> {t('explore.ext.in_library')}
          </span>
        ) : (
          <>
            <PrimaryButton
              size="sm"
              icon={estadoImp === 'importando' ? Girando : estadoImp === 'importada' ? Check : Download}
              disabled={estadoImp !== 'libre'}
              onClick={importar}
            >
              {estadoImp === 'importando'
                ? t('explore.ext.importing')
                : estadoImp === 'importada' ? t('explore.ext.imported') : t('explore.ext.import')}
            </PrimaryButton>
            {window.api?.proponerObrasExternas && estadoImp === 'libre' && (
              <SecondaryButton
                size="sm"
                icon={estadoProp === 'propuesta' ? Check : Clock}
                disabled={estadoProp !== 'libre'}
                onClick={proponer}
              >
                {estadoProp === 'propuesta' ? t('explore.ext.in_to_decide') : t('explore.ext.to_decide')}
              </SecondaryButton>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
