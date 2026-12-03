import { pluginNativo } from '../../plataforma.js';

const viaje = () => pluginNativo('ViajeNativo');

export async function estadoViajeNativo(obraId, plugin = viaje()) {
  const r = await plugin.estadoObra({ id: String(obraId) }).catch(() => null);
  return r?.estado || null;
}

export async function guardarViajeNativo({ id, total, ficha, idioma = null, forzar = false }, plugin = viaje()) {
  const r = await plugin.guardarObra({
    id: String(id),
    total: Number(total),
    ficha,
    ...(idioma ? { idioma } : {}),
    forzar: Boolean(forzar)
  });
  return r?.estado || null;
}

export async function borrarViajeNativo(obraId, plugin = viaje()) {
  await plugin.borrarObra({ id: String(obraId) });
}

export async function espacioViajeNativo(plugin = viaje()) {
  const r = await plugin.espacioDisponible().catch(() => null);
  if (!r || !Number.isFinite(r.disponibles)) return null;
  return { disponibles: r.disponibles, total: r.total };
}

export function suscribirViajeNativo(obraId, alRecibir, plugin = viaje()) {
  const idStr = String(obraId);
  const promesa = plugin.addListener('viajeEstado', (evento) => {
    if (String(evento?.id) === idStr) alRecibir(evento.estado ?? null);
  });
  return () => {
    Promise.resolve(promesa).then(h => h?.remove?.()).catch(() => {});
  };
}
