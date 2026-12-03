import { useEffect } from 'react';
import {
  borrarViajeNativo,
  espacioViajeNativo,
  estadoViajeNativo,
  guardarViajeNativo,
  suscribirViajeNativo
} from './viajeNativo';
import { llevarAnotacionesDeViaje } from './anotacionesDeViaje';

export function useViajeNativoEfecto({ activoNativo, obraId, setEstado, setActivo, setLibres }) {
  useEffect(() => {
    if (!activoNativo) return undefined;
    let vivo = true;
    const aplicar = (e) => {
      if (!vivo) return;
      setEstado(e || null);
      setActivo(Boolean(e?.enCurso || e?.enFondo) && !e?.error && !e?.completa);
    };
    const refrescar = () => estadoViajeNativo(obraId).then(aplicar).catch(() => {});
    const soltar = suscribirViajeNativo(obraId, aplicar);
    refrescar();
    espacioViajeNativo().then(esp => {
      if (vivo && esp?.disponibles != null) setLibres(Math.floor(esp.disponibles / 1048576));
    }).catch(() => {});
    const pulso = setInterval(refrescar, 4000);
    return () => { vivo = false; clearInterval(pulso); soltar(); };
  }, [activoNativo, obraId, setEstado, setActivo, setLibres]);
}

export async function enviarViajeNativo(tipo, { obra, total, setEstado, setActivo }) {
  const id = String(obra.id);
  if (tipo === 'viaje-borrar') {
    await borrarViajeNativo(id);
    setEstado(null);
    setActivo(false);
    return;
  }
  setActivo(true);
  setEstado(prev => prev && { ...prev, error: null });
  llevarAnotacionesDeViaje(window.api, obra.id).catch(() => {});
  const ajustes = await window.api?.getSettings?.().catch(() => null);
  const idioma = ajustes?.readTranslated && typeof ajustes.lang === 'string' ? ajustes.lang : null;
  const ficha = JSON.parse(JSON.stringify(obra));
  const estado = await guardarViajeNativo({ id, total, ficha, idioma, forzar: tipo === 'viaje-refrescar' });
  if (estado) setEstado(estado);
}
