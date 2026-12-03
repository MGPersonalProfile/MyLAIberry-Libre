import { useState } from 'react';
import { PrimaryButton, SecondaryButton } from '../ui/Buttons';
import { equipoActual } from '../../equipo';
import { esAppNativa } from '../../plataforma';
import ConectarServidor from './ConectarServidor';

export default function SinPuente() {
  const [editando, setEditando] = useState(false);
  const { tipo, nombre } = equipoActual();
  const nativa = esAppNativa();
  if (editando && nativa) {
    return (
      <ConectarServidor
        urlInicial={window.__MYLAIBERRY_SERVIDOR_URL__ || ''}
        alCancelar={() => setEditando(false)}
      />
    );
  }

  const pista = tipo === 'pc'
    ? 'Comprueba que MyLAIberry está abierto en el PC, con «Leer desde el móvil» encendido, y que el móvil tiene conexión.'
    : `Comprueba que el ${nombre} está encendido, que el móvil tiene internet y, si estás fuera de casa, que Tailscale está activado en el móvil.`;
  return (
    <div className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-background px-8 text-center text-text-primary">
      <p className="text-title-3">No se puede hablar con el {nombre}</p>
      <p className="text-small text-text-secondary">{pista}</p>
      <PrimaryButton onClick={() => location.reload()}>Reintentar</PrimaryButton>
      {nativa && (
        <SecondaryButton onClick={() => setEditando(true)}>
          Cambiar dirección del servidor
        </SecondaryButton>
      )}
    </div>
  );
}
