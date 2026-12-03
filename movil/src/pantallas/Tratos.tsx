import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSignMessage } from 'wagmi';
import type { Address } from 'viem';
import { nuevaClaveDeTrato, nuevoIdDeTrato } from '@panal/sdk';
import { useWallet } from '@/hooks/useWallet';
import { crearTrato, tratosGuardados } from '@/lib/tratos';
import FormularioDeOferta, { type OfertaEscrita } from '~/componentes/FormularioDeOferta';
import Icono from '~/componentes/Icono';
import { falloDeTrato, firmaDeTrato } from '~/lib/tratos';
import { rutaDeTrato, tratoDeEnlace } from '~/lib/enlaceDeTrato';
import { pegar } from '~/lib/wallets';
import { tostar } from '~/lib/tostada';
import { useIdioma, useTextos } from '~/i18n/idiomas';

/**
 * Tratos: empezar uno con otra persona, abrir el enlace que te mandaron y los
 * que hay en este teléfono.
 *
 * Un trato es acordar con alguien concreto un trabajo, un precio y un plazo, y
 * pagarlo por el escrow como cualquier encargo. Aquí se firma la primera
 * oferta; el enlace para mandarlo sale en la pantalla del trato.
 *
 * Pegar un enlace está aquí y no escondido: el enlace llega por WhatsApp o por
 * correo y el teléfono lo abre en el navegador. Desde la web se puede volver a
 * la app con un botón, pero copiarlo y pegarlo aquí es lo que no falla nunca.
 */
export default function Tratos(): React.ReactElement {
  const T = useTextos();
  const idioma = useIdioma();
  const navegar = useNavigate();
  const { connected, connect, connecting, address } = useWallet();
  const { signMessageAsync } = useSignMessage();
  const [enviando, setEnviando] = useState(false);
  const [enlace, setEnlace] = useState('');
  const [mios] = useState(() => tratosGuardados());
  const pegado = tratoDeEnlace(enlace);

  const crear = async (o: OfertaEscrita): Promise<void> => {
    if (!address) return;
    setEnviando(true);
    const id = nuevoIdDeTrato();
    const clave = nuevaClaveDeTrato();
    try {
      await crearTrato({
        id,
        clave,
        de: address as Address,
        rol: o.rol,
        terminos: o.terminos,
        contenido: o.contenido,
        firmar: firmaDeTrato((message) => signMessageAsync({ message })),
      });
      navegar(rutaDeTrato(id, clave), { state: { recienCreado: true } });
    } catch (err) {
      const texto = falloDeTrato(T, err);
      if (texto) tostar({ texto, tipo: 'error' });
      setEnviando(false);
    }
  };

  const alPegar = async (): Promise<void> => {
    const texto = await pegar();
    if (texto) setEnlace(texto);
  };

  return (
    <div className="flex min-h-0 grow flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3">
        <button
          type="button"
          onClick={() => navegar(-1)}
          className="pulsable tocable -ml-1 flex h-9 w-9 items-center justify-center"
          aria-label={T.comun.atras}
        >
          <Icono nombre="atras" tamano={19} color="#F2EFFA" />
        </button>
        <h1 className="font-display text-[19px] font-semibold -tracking-[0.015em]">{T.trato.lista.titulo}</h1>
      </header>

      <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-5 py-4">
        <p className="shrink-0 text-[13px] leading-[1.55] text-ink-2">{T.trato.nuevo.intro}</p>

        {/* Abrir el que te han mandado. */}
        <div className="shrink-0 rounded-[14px] border border-line p-3.5">
          <p className="text-[13px] font-medium">{T.trato.lista.abrirTitulo}</p>
          <div className="mt-2.5 flex gap-2">
            <input
              value={enlace}
              onChange={(e) => setEnlace(e.target.value)}
              placeholder="https://panal.lat/trato/…"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              className="min-w-0 grow rounded-[11px] border border-line bg-sand px-3 py-2.5 font-mono text-[12px] text-ink outline-none placeholder:text-ink-3 focus:border-honey"
            />
            <button
              type="button"
              onClick={() => void alPegar()}
              className="pulsable shrink-0 rounded-[11px] border border-line px-3 text-[12.5px] text-ink-2"
            >
              {T.trato.lista.pegar}
            </button>
          </div>
          {enlace.trim() && !pegado && <p className="mt-1.5 text-[11.5px] text-terra">{T.trato.lista.enlaceMalo}</p>}
          <button
            type="button"
            onClick={() => pegado && navegar(rutaDeTrato(pegado.id, pegado.clave))}
            disabled={!pegado}
            className="pulsable tocable mt-2.5 w-full rounded-full border border-honey py-2.5 text-[14px] font-semibold text-honey disabled:opacity-40"
          >
            {T.trato.lista.abrir}
          </button>
        </div>

        {/* Empezar uno. */}
        <div className="shrink-0 rounded-[14px] border border-line bg-cream p-3.5">
          <p className="mb-3 text-[14.5px] font-semibold">{T.trato.nuevo.titulo}</p>
          {connected ? (
            <FormularioDeOferta textoBoton={T.trato.nuevo.crear} enviando={enviando} onEnviar={(o) => void crear(o)} />
          ) : (
            <>
              <p className="text-[12.5px] leading-[1.55] text-ink-2">{T.trato.nuevo.conecta}</p>
              <button
                type="button"
                onClick={connect}
                disabled={connecting}
                className="pulsable tocable mt-3 w-full rounded-full bg-miel py-3 text-[14.5px] font-semibold text-noche shadow-miel disabled:opacity-60"
              >
                {connecting ? T.comun.conectando : T.trato.conectar}
              </button>
            </>
          )}
        </div>

        <ol className="flex shrink-0 flex-col gap-2">
          {[T.trato.nuevo.pasos.uno, T.trato.nuevo.pasos.dos, T.trato.nuevo.pasos.tres].map((paso, i) => (
            <li key={i} className="flex gap-3 rounded-[12px] border border-line px-3.5 py-3 text-[12.5px] leading-[1.5] text-ink-2">
              <span className="font-mono text-[11.5px] text-honey">{i + 1}</span>
              {paso}
            </li>
          ))}
        </ol>

        {mios.length > 0 && (
          <>
            <p className="mt-1 shrink-0 text-[11.5px] uppercase tracking-[0.06em] text-ink-3">{T.trato.mios}</p>
            <div className="shrink-0 divide-y divide-line overflow-hidden rounded-[14px] border border-line">
              {mios.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => navegar(rutaDeTrato(m.id, m.clave))}
                  className="pulsable flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left"
                >
                  <span className="font-mono text-[12.5px] text-ink-2">{m.id.slice(0, 8)}…</span>
                  <span className="text-[11.5px] text-ink-3">
                    {new Intl.DateTimeFormat(idioma, { dateStyle: 'medium' }).format(m.ts)}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
