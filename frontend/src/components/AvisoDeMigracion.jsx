import { useEffect, useState } from 'react';
import { RotateCw, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { IconButton, SecondaryButton } from './ui/Buttons';
import { Notice } from './ui/Feedback';
import { Card } from './ui/Layout';

export default function AvisoDeMigracion() {
  const { t } = useI18n();
  const [estado, setEstado] = useState(null);
  const [reintentando, setReintentando] = useState(false);
  const [cerrado, setCerrado] = useState(false);

  useEffect(() => {
    let vivo = true;
    window.api?.estadoMigracionInterfaz?.().then((e) => { if (vivo) setEstado(e); }).catch(() => {});
    return () => { vivo = false; };
  }, []);

  if (!estado?.fallida || cerrado) return null;

  const reintentar = async () => {
    setReintentando(true);
    try {

      const r = await window.api.reintentarMigracionInterfaz();
      if (!r?.reiniciando) setEstado({ fallida: true, motivo: r?.motivo });
    } catch (e) {
      setEstado({ fallida: true, motivo: String(e?.message || e) });
    } finally {
      setReintentando(false);
    }
  };

  return (
    <Card className="fixed bottom-4 left-4 z-[300] max-w-sm shadow-2xl" role="status">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <p className="text-body-emphasis text-text-primary">{t('migration.pending')}</p>
          {estado.motivo && <Notice tone="error" compact className="mt-2">{estado.motivo}</Notice>}
          <div className="mt-3 flex flex-wrap gap-2">
            <SecondaryButton icon={RotateCw} onClick={reintentar} disabled={reintentando}>
              {reintentando ? t('migration.retrying') : t('migration.retry')}
            </SecondaryButton>
          </div>
        </div>
        <IconButton size="sm" icon={X} onClick={() => setCerrado(true)} label={t('common.close')} />
      </div>
    </Card>
  );
}
