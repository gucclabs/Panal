import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSignMessage } from 'wagmi';
import type { Address } from 'viem';
import { nuevaClaveDeTrato, nuevoIdDeTrato } from '@panal/sdk';
import { useWallet } from '@/hooks/useWallet';
import { crearTrato, tratosGuardados } from '@/lib/tratos';
import { useDestinoDeTrato, type EstadoDelDestino, type ModoDeTrato } from '@/hooks/useDestinoDeTrato';
import { CADENA_PRINCIPAL } from '@/contracts/config';
import { recordarDestino } from '@/lib/direcciones';
import AvisosDeDireccion from '~/componentes/AvisosDeDireccion';
import { CabeceraInterior, CabeceraPestana } from '~/componentes/Cabecera';
import { Numero } from '~/componentes/Celda';
import Cuadro from '~/componentes/Cuadro';
import Icono from '~/componentes/Icono';
import { FichaOpcion } from '~/componentes/Opciones';
import Pieza from '~/componentes/Pieza';
import Plegable from '~/componentes/Plegable';
import { Cargando } from '~/componentes/VistoBueno';
import BandejaDeTratos from '~/componentes/BandejaDeTratos';
import MisTratos from '~/componentes/MisTratos';
import FormularioDeOferta, { type OfertaEscrita } from '~/componentes/FormularioDeOferta';
import Campana from '~/componentes/Campana';
import Menu from '~/componentes/Menu';
import { falloDeTrato, firmaDeTrato } from '~/lib/tratos';
import { rutaDeTrato, tratoDeEnlace } from '~/lib/enlaceDeTrato';
import { pegar } from '~/lib/wallets';
import { tostar } from '~/lib/tostada';
import { useIdioma, useTextos, type Textos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';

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
  const [params] = useSearchParams();
  const escribiendo = params.get('nuevo') === '1';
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
      if (para) {
        recordarDestino(direccion);
        tostar({ texto: T.trato.destino.enviado, tipo: 'exito' });
      }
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

  const conectar = (
    <button type="button" onClick={connect} disabled={connecting} className="pulsable boton boton-grande boton-miel mt-4">
      {connecting && <Cargando />}
      {connecting ? T.comun.conectando : T.trato.conectar}
    </button>
  );

  const empezar = (
    <button type="button" onClick={() => navegar('/tratos?nuevo=1')} className="pulsable boton boton-grande boton-miel shrink-0">
      <Icono nombre="mas" tamano={18} grosor={2.8} />
      {T.trato.lista.empezar}
    </button>
  );

  return (
    <>
      {/* Escribir uno es otra cosa que mirar los que hay: tiene su pantalla. Va
          en la URL para que «atrás» vuelva a la lista, y el formulario sigue
          montado debajo, así que lo escrito no se pierde por salir a mirar algo. */}
      <div className={escribiendo ? 'aparecer flex min-h-0 grow flex-col' : 'hidden'}>
        <CabeceraInterior titulo={<Frase texto={T.trato.nuevo.titulo} />} onVolver={() => navegar(-1)} />
        <div className="flex min-h-0 grow flex-col overflow-y-auto px-4 pb-6 pt-2">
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
            <Cuadro pieza="wallet" debajo={conectar}>
              <p className="text-[14px] leading-[1.55] text-ink">{T.trato.nuevo.conecta}</p>
            </Cuadro>
          )}
        </div>
      </div>

      <div className={escribiendo ? 'hidden' : 'flex min-h-0 grow flex-col'}>
        {/* Es una pestaña (está en la barra de abajo): título grande y el menú,
            como el mercado o el saldo, y sin «atrás». */}
        <CabeceraPestana titulo={T.trato.lista.titulo}>
          <Campana />
          <Menu />
        </CabeceraPestana>

        <div className="rueda flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 pb-6 pt-1">
          {/* La acción de la pantalla, la primera. Con la explicación solo hasta
              que se hace el primero. */}
          {connected && mios.length > 0 ? (
            <Cuadro pieza="trato" lado={134} tono="lila" debajo={<div className="mt-3">{empezar}</div>}>
              <p className="cifra text-[44px] leading-none">{mios.length}</p>
              <p className="mt-1.5 text-[14px] font-medium leading-[1.45]">{T.trato.lista.enEsteTelefono(mios.length)}</p>
            </Cuadro>
          ) : (
            <Cuadro tono="lila" debajo={connected ? <div className="mt-4">{empezar}</div> : conectar}>
              <span className="flex justify-center">
                <Pieza nombre="trato" tamano={168} className="flotar -mb-1 -mt-3 drop-shadow-[0_18px_18px_rgba(5,3,14,.45)]" />
              </span>
              <h2 className="text-center font-display text-[24px] font-semibold leading-tight -tracking-[0.02em] text-ink">
                <Frase texto={T.trato.nuevo.titulo} />
              </h2>
              <p className="mx-auto mt-2 max-w-[320px] text-pretty text-center text-[13.5px] leading-[1.5]">{T.trato.nuevo.intro}</p>
            </Cuadro>
          )}

          {/* Lo que te mandaron a tu dirección. */}
          {connected && address && <BandejaDeTratos cuenta={address as Address} />}

          {/* Los que ya tienes: es lo que se busca al volver. */}
          {mios.length > 0 && <MisTratos tratos={mios} yo={(address ?? undefined) as Address | undefined} idioma={idioma} T={T} />}

          {/* Abrir el que te han mandado. */}
          <Plegable pieza="telefono" titulo={T.trato.lista.abrirTitulo} abiertoAlEntrar={mios.length === 0}>
            <div className="p-3.5">
              <div className="campo flex items-center gap-1 py-1 pl-3.5 pr-1">
                <input
                  value={enlace}
                  onChange={(e) => setEnlace(e.target.value)}
                  placeholder="https://panal.lat/trato/…"
                  spellCheck={false}
                  autoCapitalize="none"
                  autoCorrect="off"
                  className="min-w-0 grow bg-transparent py-2 font-mono text-[12.5px] text-ink outline-none"
                />
                <button type="button" onClick={() => void alPegar()} className="pulsable boton boton-linea boton-chico shrink-0">
                  {T.trato.lista.pegar}
                </button>
              </div>
              {enlace.trim() && !pegado && <p className="aparecer mt-1.5 text-[12px] text-terra">{T.trato.lista.enlaceMalo}</p>}
              {pegado && (
                <button
                  type="button"
                  onClick={() => navegar(rutaDeTrato(pegado.id, pegado.clave))}
                  className="pulsable boton boton-miel aparecer mt-3 w-full"
                >
                  {T.trato.lista.abrir}
                </button>
              )}
            </div>
          </Plegable>

          {/* Cómo va, para quien no ha hecho ninguno. */}
          {mios.length === 0 && (
            <ol className="tarjeta shrink-0 divide-y divide-[rgba(183,168,252,.14)]">
              {(
                [
                  ['lapiz', T.trato.nuevo.pasos.uno],
                  ['telefono', T.trato.nuevo.pasos.dos],
                  ['garantia', T.trato.nuevo.pasos.tres],
                ] as const
              ).map(([pieza, paso], i) => (
                <li key={pieza} className="flex items-center gap-3 p-3.5 text-[13.5px] leading-[1.5] text-ink-2">
                  <span className="relative shrink-0">
                    <Pieza nombre={pieza} tamano={56} />
                    <span className="absolute -bottom-1 -left-1">
                      <Numero n={i + 1} tamano={24} />
                    </span>
                  </span>
                  <span className="min-w-0">{paso}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </>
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
  const linea = 'mt-1.5 text-[12px] leading-[1.5]';
  return (
    <div className="mb-5">
      <p className="etiqueta mb-2">{T.trato.destino.titulo}</p>
      <div role="radiogroup" aria-label={T.trato.destino.titulo} className="grid grid-cols-2 gap-2.5">
        {(['enlace', 'direccion'] as const).map((m) => (
          <FichaOpcion
            key={m}
            pieza={m === 'enlace' ? 'telefono' : 'persona'}
            titulo={m === 'enlace' ? T.trato.destino.enlace : T.trato.destino.direccion}
            nota={m === 'enlace' ? T.trato.destino.enlaceNota : T.trato.destino.direccionNota}
            puesta={modo === m}
            onElegir={() => alCambiarModo(m)}
          />
        ))}
      </div>

      {modo === 'direccion' && (
        <div className="mt-3">
          <div className="campo flex items-center gap-1 py-1 pl-3.5 pr-1">
            <input
              value={direccion}
              onChange={(e) => alCambiarDireccion(e.target.value)}
              placeholder="0x…"
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              className="min-w-0 grow bg-transparent py-2 font-mono text-[12.5px] text-ink outline-none"
            />
            <button type="button" onClick={() => void alPegar()} className="pulsable boton boton-linea boton-chico shrink-0">
              {T.trato.lista.pegar}
            </button>
          </div>
          {estado.tipo === 'vacio' && <p className={`${linea} text-ink-3`}>{T.trato.destino.ayuda}</p>}
          {estado.tipo === 'invalida' && <p className={`${linea} text-terra`}>{T.trato.destino.invalida}</p>}
          {estado.tipo === 'propia' && <p className={`${linea} text-terra`}>{T.trato.destino.propia}</p>}
          {estado.tipo === 'comprobando' && <p className={`${linea} text-ink-3`}>{T.trato.destino.comprobando}</p>}
          {estado.tipo === 'sinPanal' && (
            <div className="tarjeta-miel mt-2 px-3.5 py-3 text-[12.5px] leading-[1.5] text-ink-2">
              <p>{T.trato.destino.sinPanal}</p>
              <button type="button" onClick={() => alCambiarModo('enlace')} className="pulsable tocable mt-1 font-semibold text-honey">
                {T.trato.destino.usarEnlace}
              </button>
            </div>
          )}
          {estado.tipo === 'lista' && (
            <p className={`${linea} flex items-start gap-1.5 text-olive`}>
              <Icono nombre="check" tamano={14} color={COLOR.oliva} grosor={2.6} className="mt-0.5 shrink-0" />
              {estado.destino.poscuantica ? T.trato.destino.listaPoscuantica : T.trato.destino.lista}
            </p>
          )}
          {estado.tipo !== 'propia' && <AvisosDeDireccion direccion={direccion} cadena={CADENA_PRINCIPAL} />}
        </div>
      )}
    </div>
  );
}
