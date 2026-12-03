import { useState } from 'react';
import { Server } from 'lucide-react';
import { PrimaryButton, SecondaryButton } from '../ui/Buttons';
import { Notice } from '../ui/Feedback';
import { normalizarUrlServidor } from '../../api-nativa';
import { pluginNativo } from '../../plataforma';

export default function ConectarServidor({ urlInicial = '', alCancelar = null }) {
  const [url, setUrl] = useState(urlInicial);
  const [probando, setProbando] = useState(false);
  const [error, setError] = useState('');

  const conectar = async (e) => {
    e.preventDefault();
    setError('');
    let limpia;
    try {
      limpia = normalizarUrlServidor(url);
    } catch (err) {
      setError(err.message);
      return;
    }
    setProbando(true);
    try {
      const nativo = pluginNativo('MyLAIberryNativo');
      const r = await nativo.peticion({ base: limpia, ruta: '/puente.json', metodo: 'GET', timeoutMs: 10000 });
      if (!r?.ok) throw new Error(`El servidor respondió ${r?.status || 'sin datos'}. Revisa el código de acceso.`);
      const datos = JSON.parse(r.cuerpo || '{}');
      if (!datos?.metodos) throw new Error('Esa dirección no parece un servidor de MyLAIberry.');
      await nativo.configurarServidor({ url: limpia });
      window.location.reload();
    } catch (err) {
      setError(String(err?.message || 'No se pudo conectar con el servidor.').replace(/^sin-conexion:\s*/i, ''));
      setProbando(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center bg-background px-6 py-10 text-text-primary">
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center gap-2">
          <div className="w-12 h-12 rounded-2xl bg-surface-secondary border border-border flex items-center justify-center">
            <Server className="w-6 h-6 text-accent" />
          </div>
          <h1 className="text-title-2 font-semibold">Conectar con MyLAIberry</h1>
          <p className="text-small text-text-secondary">
            Pega la dirección que muestra tu servidor en Ajustes → «Leer desde el móvil». Sólo se pide una vez.
          </p>
        </div>

        <form onSubmit={conectar} className="space-y-3">
          <label className="block text-caption text-text-secondary" htmlFor="servidor-url">
            Dirección del servidor
          </label>
          <input
            id="servidor-url"
            type="url"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://tu-servidor.ts.net/CODIGO/app/"
            className="w-full rounded-lg bg-surface-secondary border border-border px-4 py-3 text-callout text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-accent"
          />
          {error && <Notice tone="danger" compact>{error}</Notice>}
          <PrimaryButton type="submit" disabled={probando || !url.trim()} className="w-full">
            {probando ? 'Comprobando conexión…' : 'Conectar'}
          </PrimaryButton>
          {alCancelar && (
            <SecondaryButton type="button" onClick={alCancelar} className="w-full">
              Volver
            </SecondaryButton>
          )}
        </form>
      </div>
    </div>
  );
}
