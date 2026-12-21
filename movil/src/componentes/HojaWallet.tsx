import { useState } from 'react';
import { WALLETS, abrirFuera, copiar } from '~/lib/wallets';
import { recordarWallet } from '~/lib/regreso';
import Celda, { Numero } from '~/componentes/Celda';
import Icono from '~/componentes/Icono';
import { Espera, Problema } from '~/componentes/PiezasDeHoja';
import type { WalletGuardada } from '~/lib/llavero';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import AvisoTerminos from '~/componentes/AvisoTerminos';

/**
 * La hoja de conectar la wallet.
 *
 * Es la única puerta de la app: sin esto no se puede hablar con un agente, ni
 * encargar, ni ver un saldo. Antes era un botón que no hacía nada.
 *
 * Sube desde abajo y no ocupa la pantalla entera a propósito: conectar no es
 * un trámite de registro, es un momento dentro de lo que estabas haciendo, y
 * al volver de la wallet quieres reconocer dónde estabas.
 *
 * AHORA HAY DOS FORMAS, Y NO SON IGUALES
 *
 * La del teléfono va primera porque es la que resuelve el problema por el que
 * se abre esta hoja: con ella, cada firma se aprueba aquí dentro y no hay que
 * salir a otra aplicación por cada mensaje de chat. La de fuera va segunda
 * porque es la que ya tiene la gente y donde está su dinero.
 *
 * Las dos van con su letra pequeña al lado. No es documentación: la diferencia
 * es de verdad y afecta a lo que puede pasar con el dinero. Una wallet de
 * fuera te enseña lo que firmas en su propia pantalla; la de aquí no, y quien
 * la elija tiene derecho a saberlo ANTES, no al leer una nota luego.
 *
 * Y TAMBIÉN SIRVE PARA CAMBIARSE, que es lo que no había.
 *
 * Con una wallet ya firmando, esta hoja deja de ser «conecta» y pasa a ser
 * «cambia»: el título lo dice, y la que está en uso sale marcada en vez de con
 * el candado. Sin esa marca, una lista de cuatro filas iguales no contesta la
 * única pregunta que se hace quien la abre —¿con cuál estoy pagando ahora?—, y
 * la respuesta importa antes de tocar nada.
 *
 * Y LA DE FUERA NO SALE SIEMPRE (`conFuera`). Solo hace falta para administrar
 * un agente —el registro on-chain actúa sobre quien firma, así que hay que
 * firmar con la wallet del propio agente—, y ponerla delante de todo el mundo
 * hacía que la primera decisión de la app fuera entre dos caminos cuya
 * diferencia todavía no se puede entender. Donde no se ofrece, se dice dónde
 * está: una opción que desaparece sin explicación se busca durante un rato.
 */
export default function HojaWallet({
  abierta,
  uri,
  hayWalletConnect,
  conFuera,
  fallo,
  delTelefono,
  recordada,
  enUso,
  onElegirDelTelefono,
  onIrAlLlavero,
  onCerrar,
}: {
  abierta: boolean;
  uri: string | null;
  hayWalletConnect: boolean;
  /** Si aquí tiene sentido ofrecer una wallet de fuera (zona de agentes). */
  conFuera: boolean;
  fallo: string | null;
  /** Las wallets del llavero de este teléfono. */
  delTelefono: WalletGuardada[];
  /** Cuál se usó la última vez, para ponerla arriba. */
  recordada: string | null;
  /** Cuál está firmando AHORA, o `null` si todavía no hay ninguna. */
  enUso: string | null;
  onElegirDelTelefono: (w: WalletGuardada) => void;
  onIrAlLlavero: () => void;
  onCerrar: () => void;
}): React.ReactElement | null {
  const [copiado, setCopiado] = useState(false);
  const T = useTextos();

  if (!abierta) return null;

  const alCopiar = async (): Promise<void> => {
    if (!uri) return;
    const ok = await copiar(uri);
    setCopiado(ok);
    if (ok) window.setTimeout(() => setCopiado(false), 2200);
  };

  return (
    <div className="velo fixed inset-0 z-50 flex flex-col justify-end bg-[rgba(8,6,14,.74)]">
      <button type="button" aria-label={T.comun.cerrar} className="grow" onClick={onCerrar} />

      <div className="hoja-sube con-barra-abajo max-h-[92%] overflow-y-auto rounded-t-[28px] bg-[#1A1728] px-5 pt-2.5 shadow-hoja">
        <div className="mx-auto h-1.5 w-11 rounded-full bg-[#3A3353]" />
        <div className="flex min-h-[56px] items-center gap-3 pt-2">
          <h2 className="min-w-0 grow text-pretty font-display text-[21px] font-semibold leading-[1.2] -tracking-[0.015em]">
            {enUso ? T.hojaWallet.tituloCambiar : T.hojaWallet.titulo}
          </h2>
          <button type="button" aria-label={T.comun.cerrar} onClick={onCerrar} className="pulsable redondo -mr-1.5 !h-9 !w-9">
            <Icono nombre="cerrar" tamano={15} color="#CBC6DF" grosor={2.2} />
          </button>
        </div>
        <p className="mt-1 text-[13.5px] leading-[1.55] text-ink-2">
          {enUso ? T.hojaWallet.entradillaCambiar : T.hojaWallet.entradilla}
        </p>
        {/* Antes de elegir: lo que se acepta al conectar y lo que Panal nunca pide. */}
        <AvisoTerminos texto={T.hojaWallet.aceptas} T={T} className="mt-2.5 !text-left" />

        <DelTelefono
          wallets={ordenar(delTelefono, recordada)}
          enUso={enUso}
          onElegir={onElegirDelTelefono}
          onCrear={onIrAlLlavero}
          T={T}
        />

        {!conFuera ? (
          <p className="pozo mb-2 mt-5 px-4 py-3 text-[12.5px] leading-[1.55] text-ink-3">
            {T.hojaWallet.fueraEnAgentes}
          </p>
        ) : (
          <>
        <div className="mt-5 flex items-center gap-3">
          <div className="h-px grow bg-[rgba(183,168,252,.14)]" />
          <span className="text-[12.5px] font-semibold text-ink-3">{T.hojaWallet.oLaQueYaUsas}</span>
          <div className="h-px grow bg-[rgba(183,168,252,.14)]" />
        </div>
        <p className="mt-2 text-[12.5px] leading-[1.5] text-ink-3">
          {T.hojaWallet.fueraPie}
        </p>

        {!hayWalletConnect ? (
          <SinWalletConnect T={T} />
        ) : fallo ? (
          <Fallo texto={fallo} T={T} />
        ) : !uri ? (
          <Esperando T={T} />
        ) : (
          <>
            {/* Lo primero es lo genérico: Android saca el selector con TODAS
                las wallets que tenga instaladas. No hay que reconocer ninguna
                marca de una lista. */}
            <button
              type="button"
              onClick={() => {
                // Aquí elige Android, así que no sabemos cuál será. Se borra
                // lo apuntado antes para no acabar mandando a la wallet de la
                // sesión anterior.
                recordarWallet(null);
                abrirFuera(uri);
              }}
              className="pulsable boton boton-miel boton-grande mt-5"
            >
              <Icono nombre="fuera" tamano={18} color="#14111E" grosor={2} />
              {T.hojaWallet.abrirMiWallet}
            </button>
            <p className="mt-2 text-center text-[12px] leading-[1.45] text-ink-3">
              {T.hojaWallet.abrirMiWalletPie}
            </p>

            <ul className="tarjeta mt-4 overflow-hidden">
              {WALLETS.map((w, i) => (
                <li key={w.id}>
                  {i > 0 && <div className="mx-4 h-px bg-[rgba(183,168,252,.1)]" />}
                  <button
                    type="button"
                    onClick={() => {
                      // Se apunta CUÁL para poder volver a ella cuando haya
                      // una firma esperando (`lib/regreso.ts`). Es el plan B:
                      // lo normal es que la wallet mande su propio enlace de
                      // vuelta en los metadatos de la sesión.
                      recordarWallet(w.base);
                      abrirFuera(w.enlace(uri));
                    }}
                    className="pulsable flex min-h-[60px] w-full items-center gap-3 px-4 py-3"
                  >
                    <Numero n={w.sigla} color={w.color} tamano={38} />
                    <span className="grow text-left text-[15px] font-semibold">{w.nombre}</span>
                    <Icono nombre="fuera" tamano={15} color="#A39CBD" />
                  </button>
                </li>
              ))}
            </ul>

            {/* La salida que funciona SIEMPRE. Si no hay ninguna wallet que
                sepa abrir un enlace `wc:`, tocar cualquier botón de arriba no
                hace nada visible —Android no encuentra a quién dárselo— y sin
                esto volveríamos al botón mudo que estamos arreglando. */}
            <button
              type="button"
              onClick={alCopiar}
              className="pulsable boton boton-linea boton-grande mt-3"
            >
              <Icono nombre={copiado ? 'check' : 'copiar'} tamano={16} color={copiado ? '#A2B972' : '#A39CBD'} />
              {copiado ? T.hojaWallet.enlaceCopiado : T.hojaWallet.copiarEnlace}
            </button>
            <p className="mt-2 pb-1 text-center text-[12px] leading-[1.45] text-ink-3">
              {T.hojaWallet.copiarPie}
            </p>
          </>
        )}
          </>
        )}
      </div>
    </div>
  );
}

function Esperando({ T }: { T: Textos }): React.ReactElement {
  return (
    <Espera texto={T.hojaWallet.preparando} />
  );
}

function Fallo({ texto, T }: { texto: string; T: Textos }): React.ReactElement {
  return (
    <Problema className="mb-2 mt-4">
      <p className="font-semibold">{T.hojaWallet.noSePudo}</p>
      <p className="seleccionable mt-1 text-[12.5px] text-ink-2">{texto}</p>
    </Problema>
  );
}

/**
 * El paquete se compiló sin `VITE_WALLETCONNECT_PROJECT_ID`.
 *
 * Se dice en voz alta en vez de enseñar una lista de wallets que no van a
 * poder abrirse: es un fallo de compilación, no del teléfono, y quien lo lea
 * puede contarlo tal cual.
 */
function SinWalletConnect({ T }: { T: Textos }): React.ReactElement {
  return (
    <div className="pozo mt-4 flex gap-2.5 px-3.5 py-3">
      <Icono nombre="info" tamano={16} color="#A39CBD" className="mt-px shrink-0" />
      <p className="text-[12px] leading-[1.55] text-ink-3">
        {T.hojaWallet.sinWalletConnect}{' '}
        <span className="font-mono">VITE_WALLETCONNECT_PROJECT_ID</span>.
      </p>
    </div>
  );
}

/* ── la wallet de este teléfono ──────────────────────────────────────────── */

/** La última usada arriba: es casi siempre la que se va a volver a usar. */
function ordenar(wallets: WalletGuardada[], recordada: string | null): WalletGuardada[] {
  if (!recordada) return wallets;
  const i = wallets.findIndex((w) => w.id === recordada);
  return i <= 0 ? wallets : [wallets[i], ...wallets.filter((_, j) => j !== i)];
}

function DelTelefono({
  wallets,
  enUso,
  onElegir,
  onCrear,
  T,
}: {
  wallets: WalletGuardada[];
  enUso: string | null;
  onElegir: (w: WalletGuardada) => void;
  onCrear: () => void;
  T: Textos;
}): React.ReactElement {
  if (wallets.length === 0) {
    return (
      <button
        type="button"
        onClick={onCrear}
        className="tarjeta-miel pulsable mt-5 flex w-full items-center gap-3 p-4 text-left"
      >
        <Celda icono="llave" color="#E9A53A" llena />
        <div className="min-w-0 grow">
          <p className="text-[15px] font-semibold">{T.hojaWallet.crearAqui}</p>
          <p className="mt-0.5 text-[12.5px] leading-[1.45] text-ink-2">
            {T.hojaWallet.crearAquiPie}
          </p>
        </div>
        <Icono nombre="atras" tamano={16} color="#E9A53A" className="shrink-0 rotate-180" />
      </button>
    );
  }

  return (
    <>
      <p className="etiqueta mt-5">{T.hojaWallet.deEsteTelefono}</p>
      <ul className="tarjeta mt-2 overflow-hidden">
        {wallets.map((w, i) => (
          <li key={w.id}>
            {i > 0 && <div className="mx-4 h-px bg-[rgba(183,168,252,.1)]" />}
            <button
              type="button"
              onClick={() => onElegir(w)}
              className="pulsable flex min-h-[60px] w-full items-center gap-3 px-4 py-3"
            >
              <Numero n={w.nombre.slice(0, 1).toUpperCase()} color={w.id === enUso ? '#E9A53A' : '#A894FF'} tamano={38} />
              <span className="min-w-0 grow text-left">
                <span className="block truncate text-[15px] font-semibold">{w.nombre}</span>
                <span className="mt-0.5 block font-mono text-[12px] text-ink-3">
                  {w.direccion.slice(0, 6)}…{w.direccion.slice(-4)}
                </span>
              </span>
              {/* La que firma va marcada; las demás, con el candado que dice
                  que hay que teclear el PIN para pasarse a ellas. */}
              {w.id === enUso ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-olive/15 px-2.5 py-1 text-[12px] font-semibold text-olive">
                  <Icono nombre="check" tamano={12} color="#A2B972" grosor={2.8} />
                  {T.hojaWallet.enUso}
                </span>
              ) : (
                <Icono nombre="candado" tamano={15} color="#A39CBD" />
              )}
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[12.5px] leading-[1.5] text-ink-3">
        {enUso ? T.hojaWallet.cambiarPie : T.hojaWallet.dentroPie}
      </p>
    </>
  );
}
