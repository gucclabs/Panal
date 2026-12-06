import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSignMessage } from 'wagmi';
import type { Address } from 'viem';
import { nuevaClaveDeTrato, nuevoIdDeTrato } from '@panal/sdk';
import { useWallet } from '@/hooks/useWallet';
import { crearTrato, tratosGuardados } from '@/lib/tratos';
import { useDestinoDeTrato, type EstadoDelDestino, type ModoDeTrato } from '@/hooks/useDestinoDeTrato';
import BandejaDeTratos from '~/componentes/BandejaDeTratos';
import FormularioDeOferta, { type OfertaEscrita } from '~/componentes/FormularioDeOferta';
import Icono from '~/componentes/Icono';
import { falloDeTrato, firmaDeTrato } from '~/lib/tratos';
import { rutaDeTrato, tratoDeEnlace } from '~/lib/enlaceDeTrato';
import { pegar } from '~/lib/wallets';
import { tostar } from '~/lib/tostada';
import { useIdioma, useTextos, type Textos } from '~/i18n/idiomas';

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
 *
 * Si la otra persona ya usa Panal, en vez del enlace se puede pegar su
 * dirección: el trato le llega a su bandeja. Y aquí arriba está la tuya.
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
  const [modo, setModo] = useState<ModoDeTrato>('enlace');
  const [direccion, setDireccion] = useState('');
  const destino = useDestinoDeTrato(direccion, address as Address | undefined);
  const faltaDestino = modo === 'direccion' && destino.tipo !== 'lista';

  const crear = async (o: OfertaEscrita): Promise<void> => {
    if (!address || faltaDestino) return;
    const para = modo === 'direccion' && destino.tipo === 'lista' ? destino.destino : undefined;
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
        para,
      });
      if (para) tostar({ texto: T.trato.destino.enviado, tipo: 'exito' });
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

        {/* Lo que te mandaron a tu dirección. */}
        {connected && address && <BandejaDeTratos cuenta={address as Address} />}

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
            <>
              <ElegirDestino
                modo={modo}
                alCambiarModo={setModo}
                direccion={direccion}
                alCambiarDireccion={setDireccion}
                estado={destino}
                T={T}
              />
              <FormularioDeOferta
                textoBoton={modo === 'direccion' ? T.trato.destino.crear : T.trato.nuevo.crear}
                enviando={enviando}
                bloqueado={faltaDestino}
                onEnviar={(o) => void crear(o)}
              />
            </>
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

/** Con un enlace, o a la dirección de alguien que ya usa Panal (y le llega a su bandeja). */
function ElegirDestino({
  modo,
  alCambiarModo,
  direccion,
  alCambiarDireccion,
  estado,
  T,
}: {
  modo: ModoDeTrato;
  alCambiarModo: (m: ModoDeTrato) => void;
  direccion: string;
  alCambiarDireccion: (d: string) => void;
  estado: EstadoDelDestino;
  T: Textos;
}): React.ReactElement {
  const alPegar = async (): Promise<void> => {
    const texto = await pegar();
    if (texto) alCambiarDireccion(texto.trim());
  };
  const linea = 'mt-1.5 text-[11.5px] leading-[1.5]';
  return (
    <div className="mb-3.5 border-b border-line pb-3.5">
      <p className="mb-2 text-[13px] font-medium">{T.trato.destino.titulo}</p>
      <div role="radiogroup" aria-label={T.trato.destino.titulo} className="grid grid-cols-2 gap-2">
        {(['enlace', 'direccion'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={modo === m}
            onClick={() => alCambiarModo(m)}
            className={`pulsable rounded-[12px] border px-3 py-2.5 text-left ${modo === m ? 'border-honey bg-honey-soft' : 'border-line'}`}
          >
            <span className="block text-[13px] font-semibold">{m === 'enlace' ? T.trato.destino.enlace : T.trato.destino.direccion}</span>
            <span className="mt-0.5 block text-[11px] leading-[1.45] text-ink-3">
              {m === 'enlace' ? T.trato.destino.enlaceNota : T.trato.destino.direccionNota}
            </span>
          </button>
        ))}
      </div>

      {modo === 'direccion' && (
        <div className="mt-3">
          <div className="flex gap-2">
            <input
              value={direccion}
              onChange={(e) => alCambiarDireccion(e.target.value)}
              placeholder="0x…"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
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
          {estado.tipo === 'vacio' && <p className={`${linea} text-ink-3`}>{T.trato.destino.ayuda}</p>}
          {estado.tipo === 'invalida' && <p className={`${linea} text-terra`}>{T.trato.destino.invalida}</p>}
          {estado.tipo === 'propia' && <p className={`${linea} text-terra`}>{T.trato.destino.propia}</p>}
          {estado.tipo === 'comprobando' && <p className={`${linea} text-ink-3`}>{T.trato.destino.comprobando}</p>}
          {estado.tipo === 'sinPanal' && (
            <div className="mt-2 rounded-[11px] border border-honey-line bg-honey-soft px-3 py-2.5 text-[12px] leading-[1.5] text-honey">
              <p>{T.trato.destino.sinPanal}</p>
              <button type="button" onClick={() => alCambiarModo('enlace')} className="pulsable mt-1 font-semibold underline underline-offset-2">
                {T.trato.destino.usarEnlace}
              </button>
            </div>
          )}
          {estado.tipo === 'lista' && (
            <p className={`${linea} text-olive`}>
              {estado.destino.poscuantica ? T.trato.destino.listaPoscuantica : T.trato.destino.lista}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
