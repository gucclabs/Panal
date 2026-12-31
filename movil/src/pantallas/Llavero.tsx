import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Apartado, CabeceraInterior, CabeceraPestana } from '~/componentes/Cabecera';
import { Numero } from '~/componentes/Celda';
import Icono from '~/componentes/Icono';
import Hoja from '~/componentes/Hoja';
import { Acciones, Interruptor, Problema } from '~/componentes/PiezasDeHoja';
import Vacio from '~/componentes/Vacio';
import Teclado from '~/componentes/Teclado';
import HojaCambiar from '~/componentes/HojaCambiar';
import HojaEnviar from '~/componentes/HojaEnviar';
import HojaRecibir from '~/componentes/HojaRecibir';
import HojaImportar from '~/componentes/HojaImportar';
import HojaRecuperar from '~/componentes/HojaRecuperar';
import { copiar } from '~/lib/wallets';
import { BASE_ENABLED } from '@/contracts/config';
import { baseAceros, conDecimales, useSaldosLlavero } from '~/lib/usarSaldos';
import { cuantoFalta } from '~/lib/formato';
import type { Par } from '~/lib/usarSaldos';
import {
  MAX_NOMBRE,
  abrir,
  borrar,
  buscarApartados,
  crearLlavero,
  crearWallet,
  esperaDelPin,
  hayLlavero,
  listar,
  marcarCopiada,
  nombrePorDefecto,
  renombrar,
  verSecreto,
} from '~/lib/llavero';
import type { Llave, Recuperable, Secreto, WalletGuardada } from '~/lib/llavero';
import { abrirSesion, idRecordado, renombrarEnSesion, useSesion } from '~/lib/sesion';
import { useCambio } from '~/lib/cambio';
import { useSinCapturas } from '~/lib/pantalla';
import { useVolver } from '~/lib/volver';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { INICIO, SIN_PAGOS } from '~/lib/canal';
import { useInactividad } from '~/lib/usarInactividad';
import { huella, useHuella } from '~/lib/huella';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';
import Enlace from '~/componentes/Enlace';
import Hexagono from '~/componentes/Hexagono';
import Pieza, { Moneda } from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import Recado from '~/componentes/Recado';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import CifraJusta from '~/componentes/CifraJusta';

/**
 * El llavero.
 *
 * Wallets que viven en este teléfono: se crean aquí o se traen de fuera, se
 * guardan cifradas con el PIN, se les ve el saldo y se manda desde ellas. La
 * clave no sale del móvil — `lib/llavero.ts` no hace una sola petición de red,
 * y quien firma es `lib/enviar.ts`, con la cuenta ya en la mano.
 *
 * LO QUE FALTABA Y AHORA ESTÁ
 *
 * Esta pantalla decía «esta wallet está vacía hasta que le mandes algo» y
 * mandaba a la persona a escribir las doce palabras en OTRA wallet para verle
 * el saldo. No era una elección de producto: era que `useSaldos` lee de la
 * wallet conectada por WalletConnect, y una wallet del llavero no está
 * conectada a nada. `useSaldosLlavero` pregunta por dirección, sin conectar
 * nada, y con eso el saldo se ve aquí. Y si se puede firmar con la clave —que
 * está dentro—, también se puede mandar: no hacía falta ningún conector de
 * wagmi, hacía falta un `WalletClient` de viem.
 *
 * Las dos monedas van siempre juntas y separadas, como en Saldo: con $PANAL y
 * cero MON no se puede mover nada, ni el propio $PANAL, porque la comisión de
 * red se paga en MON. Enseñar un solo número escondería justo eso.
 *
 * LO QUE SIGUE SIN SER
 *
 * La wallet de un agente. Hoy el agente firma sus entregas desde su servidor,
 * así que su clave vive allí; traerla aquí también sería tenerla en dos sitios.
 * Con el cambio de registro que describe `design/Cambios.dc.html` —dueño
 * distinto de agente— esta wallet pasa a ser la DUEÑA: manda y cobra sin salir
 * del teléfono.
 *
 * DE DÓNDE SE LLEGA AQUÍ LA PRIMERA VEZ
 *
 * Y del saldo, con `?hacer=enviar` o `?hacer=cambiar`: mandar dinero exige la llave descifrada, y
 * esa solo existe aquí, tras el PIN. En vez de duplicar el desbloqueo en otra
 * pantalla, el botón manda aquí y se abre la hoja sola en cuanto se abre el
 * llavero — con la wallet que esté en uso, que es de la que se quiere mandar.
 *
 * De la bienvenida, con `?hacer=crear` o `?hacer=traer`. Esta pantalla ya sabía
 * hacer las dos cosas —poner el PIN, crear, importar—, así que la bienvenida no
 * las repite: manda aquí y dice cuál. Lo único que cambia con ese parámetro es
 * el final: en vez de quedarse en el llavero, se abre la sesión con la wallet
 * recién hecha y se entra en la app. Sin eso, quien acaba de crear su primera
 * wallet tendría que volver a teclear el PIN para poder usarla.
 */
type Paso =
  | { que: 'estrenar'; primero: string | null }
  | { que: 'bloqueado' }
  | { que: 'abierto' }
  /**
   * El PIN otra vez, estando ya dentro: para ver las palabras si se entró con
   * la huella, o para activarla (hace falta el PIN para guardarlo).
   */
  | { que: 'pin'; para: 'secreto'; wallet: WalletGuardada }
  | { que: 'pin'; para: 'huella' }
  | { que: 'secreto'; wallet: WalletGuardada; secreto: Secreto; recien: boolean };

const SIN_SALDO: Par = { mon: 0n, panal: 0n, estables: [], base: null };

export default function Llavero(): React.ReactElement {
  const navegar = useNavigate();
  const volver = useVolver();
  const [parametros] = useSearchParams();
  /** `crear` o `traer` si se llega desde la bienvenida; si no, nada. */
  const hacer = parametros.get('hacer');

  // El primer paso se decide leyendo el disco, y eso se puede hacer aquí
  // mismo: no hace falta pintar un estado «cargando» que dure un fotograma.
  const [paso, setPaso] = useState<Paso>(() =>
    hayLlavero() ? { que: 'bloqueado' } : { que: 'estrenar', primero: null },
  );
  const [llave, setLlave] = useState<Llave | null>(null);
  const [wallets, setWallets] = useState<WalletGuardada[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [abierta, setAbierta] = useState<WalletGuardada | null>(null);
  const [enviando, setEnviando] = useState<WalletGuardada | null>(null);
  const [recibiendo, setRecibiendo] = useState<WalletGuardada | null>(null);
  const [cambiando, setCambiando] = useState<WalletGuardada | null>(null);
  const [importando, setImportando] = useState(false);
  /** Llaveros que el chip no abrió en su día y hoy sí: se ofrecen, con su PIN. */
  const [apartados, setApartados] = useState<Recuperable[]>([]);
  const [recuperando, setRecuperando] = useState<Recuperable | null>(null);
  /**
   * Si se abrió con la huella. Entonces las doce palabras piden el PIN: el
   * dedo abre el llavero para usarlo —mandar, recibir, cambiar de wallet—,
   * pero sacar la wallet entera del teléfono tiene que seguir costando el PIN.
   */
  const [conHuella, setConHuella] = useState(false);
  const estadoHuella = useHuella();

  // Antes de los `return` de abajo: los hooks no admiten atajos. Con el
  // llavero cerrado la lista está vacía y la consulta ni sale.
  const saldos = useSaldosLlavero(wallets.map((w) => w.direccion));
  const T = useTextos();
  const sesion = useSesion();
  const { cambiar, soltar } = useCambio();

  /** Con cuál se está firmando ahora mismo, si es una de éstas. */
  const enUso = sesion.abierta ? (sesion.wallet?.id ?? null) : null;

  const refrescar = useCallback(() => setWallets(listar()), []);

  /**
   * Cerrar es tirar la clave descifrada y todo lo que la necesitaba: las hojas
   * abiertas y las doce palabras, si estaban en pantalla. Lo guardado sigue cifrado.
   */
  const bloquear = useCallback((): void => {
    setLlave(null);
    setConHuella(false);
    setError(null);
    setAbierta(null);
    setEnviando(null);
    setRecibiendo(null);
    setCambiando(null);
    setImportando(false);
    setRecuperando(null);
    setPaso({ que: 'bloqueado' });
  }, []);
  // El mismo reloj que la sesión: esta pantalla tiene su propio candado y se
  // quedaba abierta hasta tocarlo o salir.
  useInactividad(llave !== null, bloquear);

  // Se miran al abrir, no al arrancar la app: preguntarle al chip tarda.
  const buscar = useCallback(() => {
    void buscarApartados().then(setApartados, () => undefined);
  }, []);
  const abiertoYa = llave !== null;
  useEffect(() => {
    if (abiertoYa) buscar();
  }, [abiertoYa, buscar]);

  /** Estrenar el llavero: el mismo teclado dos veces, y tienen que coincidir. */
  const alEstrenar = async (pin: string): Promise<void> => {
    const estado = paso as { que: 'estrenar'; primero: string | null };
    if (estado.primero === null) {
      setError(null);
      setPaso({ que: 'estrenar', primero: pin });
      return;
    }
    if (estado.primero !== pin) {
      setError(T.llavero.pinNoCoinciden);
      setPaso({ que: 'estrenar', primero: null });
      return;
    }
    setOcupado(true);
    try {
      const k = await crearLlavero(pin);
      setLlave(k);
      setError(null);
      refrescar();
      setPaso({ que: 'abierto' });
      // Recién puesto el PIN, se sigue con lo que se eligió en la bienvenida
      // en vez de dejar a la persona delante de un llavero vacío.
      if (hacer === 'crear') await alCrearWallet(k);
      else if (hacer === 'traer') setImportando(true);
      else if (hacer === 'enviar') abrirEnvio();
      else if (hacer === 'cambiar' && !SIN_PAGOS) abrirEnvio(setCambiando);
    } catch {
      setError(T.llavero.noSePudoCrear);
      setPaso({ que: 'estrenar', primero: null });
    } finally {
      setOcupado(false);
    }
  };

  const alAbrir = async (pin: string, deHuella = false): Promise<void> => {
    setOcupado(true);
    // Un respiro antes de derivar: PBKDF2 bloquea el hilo medio segundo en un
    // teléfono, y sin esto React no llega a pintar el sexto punto.
    await new Promise((r) => setTimeout(r, 30));
    const k = await abrir(pin, { deHuella });
    setOcupado(false);
    if (!k) {
      // Con la huella, un PIN que no abre es un PIN guardado que ya no vale:
      // fuera, para no volver a ofrecerlo.
      if (deHuella) huella.desactivar();
      const espera = deHuella ? 0 : await esperaDelPin();
      setError(deHuella ? T.huella.yaNoVale : espera > 0 ? T.llavero.pinEspera(cuantoFalta(espera)) : T.llavero.pinMalo);
      return;
    }
    setLlave(k);
    setConHuella(deHuella);
    setError(null);
    refrescar();
    setPaso({ que: 'abierto' });
    // Con el llavero ya estrenado se llega aquí en vez de a `alEstrenar`: si
    // se venía de la bienvenida, el camino sigue igual.
    if (hacer === 'crear' && listar().length === 0) await alCrearWallet(k);
    else if (hacer === 'traer') setImportando(true);
    else if (hacer === 'enviar') abrirEnvio();
    else if (hacer === 'cambiar' && !SIN_PAGOS) abrirEnvio(setCambiando);
  };

  /**
   * Abre «enviar» (o «cambiar») con la wallet en uso, que es de la que se venía a mandar.
   *
   * Si no hubiera ninguna en uso —se entró con el llavero recién estrenado— no
   * se abre nada y se queda la lista, que es donde se elige. Inventar una
   * wallet aquí sería peor: mandar dinero desde la que no era.
   */
  const abrirEnvio = (abrirla: (w: WalletGuardada) => void = setEnviando): void => {
    const id = idRecordado();
    const w = listar().find((x) => x.id === id) ?? null;
    if (w) abrirla(w);
  };

  /**
   * Termina el alta que empezó en la bienvenida: sesión abierta y a la app.
   *
   * Solo cuando se llegó con `?hacer=`. Entrando por el menú, crear una wallet
   * más no tiene por qué cambiar con cuál estás firmando.
   */
  const terminarAlta = async (w: WalletGuardada, k: Llave | null): Promise<void> => {
    if (!hacer || !k) return;
    await abrirSesion(k, w);
    // `replace` para que el botón de atrás no devuelva a la pantalla de alta,
    // que ya no tiene nada que hacer.
    navegar(INICIO, { replace: true });
  };

  // La clave llega por parámetro porque al estrenar el llavero se encadena
  // desde `alEstrenar`, y allí `llave` todavía es el estado viejo.
  const alCrearWallet = async (k: Llave | null = llave): Promise<void> => {
    if (!k) return;
    setOcupado(true);
    try {
      const { wallet, palabras } = await crearWallet(k, nombrePorDefecto());
      refrescar();
      setPaso({
        que: 'secreto',
        wallet,
        secreto: { tipo: 'palabras', texto: palabras.join(' ') },
        recien: true,
      });
    } catch {
      setError(T.llavero.noSePudoGuardar);
    } finally {
      setOcupado(false);
    }
  };

  const alVerSecreto = async (w: WalletGuardada): Promise<void> => {
    if (!llave) return;
    setAbierta(null);
    if (conHuella) {
      setError(null);
      setPaso({ que: 'pin', para: 'secreto', wallet: w });
      return;
    }
    setPaso({ que: 'secreto', wallet: w, secreto: await verSecreto(llave, w.id), recien: false });
  };

  /** El diálogo del sistema, en el idioma de la app. */
  const dialogo = { titulo: T.huella.dialogoTitulo, subtitulo: T.huella.dialogoTexto, cancelar: T.huella.usarPin };

  const alPonerElDedo = async (): Promise<void> => {
    const r = await huella.pin(dialogo);
    if ('pin' in r) {
      await alAbrir(r.pin, true);
      return;
    }
    if (r.fallo === 'invalidada') setError(T.huella.invalidada);
    else if (r.fallo === 'bloqueada') setError(T.huella.bloqueada);
    else if (r.fallo === 'fallo') setError(T.huella.fallo);
  };

  /**
   * Al llegar al candado con la huella activada, el diálogo sale solo: es a
   * lo que se viene. Una vez por candado; si se cancela, queda el teclado con
   * su tecla de huella.
   */
  const huellaLista = estadoHuella.disponible && estadoHuella.activada;
  const yaPedida = useRef(false);
  useEffect(() => {
    if (paso.que !== 'bloqueado' || !huellaLista) {
      yaPedida.current = false;
      return;
    }
    if (yaPedida.current || document.visibilityState === 'hidden') return;
    yaPedida.current = true;
    void alPonerElDedo();
    // Solo al entrar en el candado o al quedar lista la huella.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paso.que, huellaLista]);

  /** El PIN otra vez, estando dentro: para ver las palabras o para activar la huella. */
  const alConfirmarPin = async (pin: string): Promise<void> => {
    if (paso.que !== 'pin') return;
    setOcupado(true);
    await new Promise((r) => setTimeout(r, 30));
    const k = await abrir(pin);
    if (!k) {
      setOcupado(false);
      const espera = await esperaDelPin();
      setError(espera > 0 ? T.llavero.pinEspera(cuantoFalta(espera)) : T.llavero.pinMalo);
      return;
    }
    setError(null);
    if (paso.para === 'secreto') {
      const w = paso.wallet;
      const secreto = await verSecreto(k, w.id);
      setOcupado(false);
      setPaso({ que: 'secreto', wallet: w, secreto, recien: false });
      return;
    }
    setOcupado(false);
    setPaso({ que: 'abierto' });
    const r = await huella.activar(pin, {
      titulo: T.huella.activarTitulo,
      subtitulo: T.huella.activarTexto,
      cancelar: T.comun.cancelar,
    });
    if (r !== 'ok' && r !== 'cancelado') setError(T.huella.noSeActivo);
  };

  const alCambiarHuella = (): void => {
    if (estadoHuella.activada) {
      huella.desactivar();
      return;
    }
    setError(null);
    setPaso({ que: 'pin', para: 'huella' });
  };

  if (paso.que === 'estrenar') {
    return (
      <Teclado
        titulo={paso.primero === null ? T.llavero.pinTitulo : T.llavero.pinOtraVez}
        explicacion={paso.primero === null ? T.llavero.pinExplicacion : T.llavero.pinRepite}
        onCompleto={alEstrenar}
        error={error}
        ocupado={ocupado}
      />
    );
  }

  if (paso.que === 'pin') {
    return (
      <div className="flex min-h-0 grow flex-col">
        <div className="flex shrink-0 px-4 pt-3">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setPaso({ que: 'abierto' });
            }}
            className="pulsable redondo"
            aria-label={T.comun.cancelar}
          >
            <Icono nombre="atras" tamano={19} color={COLOR.tinta} grosor={2.1} className="-ml-0.5" />
          </button>
        </div>
        <Teclado
          titulo={T.huella.confirmaPin}
          explicacion={paso.para === 'secreto' ? T.huella.confirmaPinSecreto : T.huella.confirmaPinTexto}
          onCompleto={(pin) => void alConfirmarPin(pin)}
          error={error}
          ocupado={ocupado}
          pieza={paso.para === 'secreto' ? 'palabras' : 'huella'}
        />
      </div>
    );
  }

  if (paso.que === 'bloqueado') {
    return (
      <Teclado
        titulo={T.llavero.bloqueadoTitulo}
        explicacion={T.llavero.bloqueadoExplicacion}
        onCompleto={(pin) => void alAbrir(pin)}
        error={error}
        ocupado={ocupado}
        huella={huellaLista ? { onPulsar: () => void alPonerElDedo(), etiqueta: T.huella.boton } : null}
      />
    );
  }

  if (paso.que === 'secreto') {
    return (
      <SecretoEnPantalla
        wallet={paso.wallet}
        secreto={paso.secreto}
        recien={paso.recien}
        T={T}
        onListo={() => {
          if (paso.recien) marcarCopiada(paso.wallet.id);
          refrescar();
          setPaso({ que: 'abierto' });
          void terminarAlta(paso.wallet, llave);
        }}
      />
    );
  }

  return (
    <div className="relative flex min-h-0 grow flex-col">
      <CabeceraInterior
        titulo={<Frase texto={T.llavero.titulo} />}
        sub={wallets.length > 0 ? T.llavero.cuantas(wallets.length) : undefined}
        onVolver={volver}
      >
        {wallets.length > 0 && (
          <button type="button" onClick={saldos.refrescar} className="pulsable redondo" aria-label={T.llavero.refrescar}>
            <Icono nombre="recargar" tamano={17} color={COLOR.arena} grosor={1.9} className={saldos.cargando ? 'animate-spin' : ''} />
          </button>
        )}
        <button
          type="button"
          onClick={bloquear}
          className="pulsable redondo"
          aria-label={T.llavero.bloquear}
        >
          <Icono nombre="candado" tamano={17} color={COLOR.arena} grosor={1.9} />
        </button>
      </CabeceraInterior>

      <div className="en-cascada flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 pb-6 pt-1">
        {wallets.length === 0 && <Vacio pieza="llave" titulo={T.llavero.vacio} compacto />}

        {wallets.map((w) => {
          const s = saldos.por[w.direccion.toLowerCase()];
          const puesta = w.id === enUso;
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => setAbierta(w)}
              className={`pulsable shrink-0 p-4 text-left ${puesta ? 'tarjeta-monad' : 'tarjeta'}`}
            >
              <div className="flex items-center gap-3">
                <Hexagono semilla={w.direccion} inicial={w.nombre.slice(0, 1)} tamano={54} marco />
                <div className="min-w-0 grow">
                  <p className="nombre truncate leading-tight">{w.nombre}</p>
                  <p className="mt-1 font-mono text-[12px] text-ink-3">{corta(w.direccion)}</p>
                </div>
                {/* Con cuál se está pagando, aquí y no solo dentro de la ficha:
                    es la pregunta que trae a esta pantalla a quien tiene más de
                    una, y abrir cuatro fichas para averiguarlo no es contestarla. */}
                {puesta && (
                  <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-hondo px-2.5 py-1.5 text-[12px] font-semibold text-honey-clara">
                    <Icono nombre="check" tamano={12} color={COLOR.miel} grosor={3} />
                    {T.hojaWallet.enUso}
                  </span>
                )}
                <Icono nombre="atras" tamano={16} color={COLOR.miel} grosor={2.4} className="shrink-0 rotate-180" />
              </div>

              <div className="mt-3.5 grid grid-cols-2 gap-x-3 gap-y-3 border-t border-[rgba(183,168,252,.16)] pt-3.5">
                <Cifra simbolo="MON" valor={s?.mon} cargando={saldos.cargando} fallo={saldos.fallo} />
                <Cifra simbolo="$PANAL" valor={s?.panal} cargando={saldos.cargando} fallo={saldos.fallo} />
                {(s?.estables ?? [])
                  .filter((e) => e.valor > 0n)
                  .map((e) => (
                    <Cifra
                      key={e.simbolo}
                      simbolo={e.simbolo}
                      valor={e.valor}
                      decimales={e.decimales}
                      cargando={saldos.cargando}
                      fallo={saldos.fallo}
                    />
                  ))}
                {/* Lo de Base, si hay algo: ETH (su gas) y su USDC, que no es el de Monad. */}
                {(s?.base?.eth ?? 0n) > 0n && (
                  <Cifra simbolo="ETH" enBase valor={s?.base?.eth} cargando={saldos.cargando} fallo={saldos.fallo} />
                )}
                {(s?.base?.usdc ?? 0n) > 0n && (
                  <Cifra simbolo="USDC" enBase valor={s?.base?.usdc} decimales={6} cargando={saldos.cargando} fallo={saldos.fallo} />
                )}
              </div>

              {!w.copiada && (
                <p className="mt-3.5 flex items-center gap-2.5 rounded-[14px] border border-[rgba(255,137,92,.4)] bg-hondo px-2.5 py-1.5 text-[12.5px] font-medium text-terra-clara">
                  <Pieza nombre="palabras" tamano={34} />
                  {T.llavero.sinCopia}
                </p>
              )}
            </button>
          );
        })}

        {error && <Problema className="">{error}</Problema>}
        {saldos.fallo && wallets.length > 0 && <Problema className="">{T.llavero.noSePudoLeer}</Problema>}

        <div className="grid shrink-0 grid-cols-2 gap-3">
          <Anadir
            pieza="nuevo"
            titulo={ocupado ? T.llavero.creando : T.llavero.crear}
            pie={T.llavero.crearPie}
            onPulsar={() => void alCrearWallet()}
            disabled={ocupado}
          />
          <Anadir pieza="recibir" titulo={T.llavero.traer} pie={T.llavero.traerPie} onPulsar={() => setImportando(true)} />
        </div>

        {apartados.map((a) => (
          <Enlace
            key={a.clave}
            pieza="llave"
            tono="miel"
            titulo={T.llaveroCerrado.hayApartado}
            pie={T.llaveroCerrado.hayApartadoPie}
            onPulsar={() => setRecuperando(a)}
          />
        ))}

        {/* La huella, donde está lo que abre. Sale si el teléfono puede, o si
            ya estaba activada (para poder quitarla aunque se hayan borrado
            las huellas del teléfono). */}
        {(estadoHuella.disponible || estadoHuella.activada) && (
          <button
            type="button"
            role="switch"
            aria-checked={estadoHuella.activada}
            onClick={alCambiarHuella}
            className="tarjeta pulsable flex shrink-0 items-center gap-3 p-3.5 text-left"
          >
            <Pieza nombre="huella" tamano={52} className="-my-1" />
            <span className="min-w-0 grow">
              <span className="block text-[14.5px] font-semibold leading-snug">{T.huella.ajuste}</span>
              <span className="mt-0.5 block text-[12.5px] leading-[1.45] text-ink-2">
                {estadoHuella.activada ? T.huella.ajusteSi : T.huella.ajusteNo}
              </span>
            </span>
            <Interruptor encendido={estadoHuella.activada} />
          </button>
        )}

        {/* El límite, dicho donde se decide y no en letra pequeña. */}
        <div className="tarjeta shrink-0 p-4">
          <div className="flex items-center gap-3">
            <Pieza nombre="escudo" tamano={56} className="-my-1 -ml-1" />
            <p className="titulo-tarjeta min-w-0 grow">{T.llavero.hastaDonde}</p>
          </div>
          <p className="mt-2.5 text-[13px] leading-[1.6] text-ink-2">{T.llavero.hastaDondeTexto}</p>
        </div>
      </div>

      {abierta && (
        <Detalle
          wallet={abierta}
          saldo={saldos.por[abierta.direccion.toLowerCase()] ?? SIN_SALDO}
          sinLeer={saldos.cargando || saldos.fallo}
          enUso={abierta.id === enUso}
          onCerrar={() => setAbierta(null)}
          onVerSecreto={() => void alVerSecreto(abierta)}
          onUsar={() => {
            // La ficha se cierra antes: el PIN sale por encima de todo, y
            // dejarla debajo hace que al acabar reaparezca una hoja que habla
            // de la wallet que ya no es la de antes.
            setAbierta(null);
            cambiar(abierta);
          }}
          onRenombrar={(nombre) => {
            const puesto = renombrar(abierta.id, nombre);
            if (puesto === null) return;
            // Y en la sesión, si es la que firma: la guarda como copia, así
            // que sin esto el menú seguiría diciendo el nombre viejo.
            renombrarEnSesion(abierta.id, puesto);
            setAbierta({ ...abierta, nombre: puesto });
            refrescar();
          }}
          T={T}
          onEnviar={() => {
            setEnviando(abierta);
            setAbierta(null);
          }}
          onRecibir={() => {
            setRecibiendo(abierta);
            setAbierta(null);
          }}
          onCambiar={() => {
            setCambiando(abierta);
            setAbierta(null);
          }}
          onBorrar={() => {
            // Si es la que está firmando, primero se suelta. Sin esto, su clave
            // descifrada se quedaba en memoria y wagmi seguía anunciando
            // conectada la dirección de una wallet que ya no existe: la app
            // podía firmar con algo que el llavero ya no puede volver a abrir.
            if (abierta.id === enUso) soltar();
            borrar(abierta.id);
            setAbierta(null);
            refrescar();
          }}
        />
      )}

      {enviando && llave && (
        <HojaEnviar
          wallet={enviando}
          llave={llave}
          saldos={saldos.por[enviando.direccion.toLowerCase()] ?? SIN_SALDO}
          onCerrar={() => setEnviando(null)}
          onHecho={saldos.refrescar}
          T={T}
        />
      )}

      {cambiando && llave && (
        <HojaCambiar
          wallet={cambiando}
          llave={llave}
          saldos={saldos.por[cambiando.direccion.toLowerCase()] ?? SIN_SALDO}
          onCerrar={() => setCambiando(null)}
          onHecho={saldos.refrescar}
          T={T}
        />
      )}

      {recibiendo && (
        <HojaRecibir wallet={recibiendo} onCerrar={() => setRecibiendo(null)} T={T} />
      )}

      {recuperando && llave && (
        <HojaRecuperar
          apartado={recuperando}
          llave={llave}
          T={T}
          onCerrar={() => setRecuperando(null)}
          onHecho={() => {
            setRecuperando(null);
            refrescar();
            buscar();
          }}
        />
      )}

      {importando && llave && (
        <HojaImportar
          llave={llave}
          T={T}
          onCerrar={() => setImportando(false)}
          onHecho={(w) => {
            setImportando(false);
            refrescar();
            if (hacer) {
              void terminarAlta(w, llave);
              return;
            }
            setAbierta(w);
          }}
        />
      )}
    </div>
  );
}

/* ── un saldo dentro de la fila ──────────────────────────────────────────── */

/**
 * Cero y «no lo sé» son cosas distintas, y esa diferencia vale dinero: quien
 * ve un cero deja de mirar. Mientras la consulta está en marcha o ha fallado,
 * aquí no aparece un cero.
 */
function Cifra({
  simbolo,
  enBase = false,
  valor,
  cargando,
  fallo,
  decimales = 18,
}: {
  simbolo: string;
  /** Lo que está en Base lo dice: su USDC no es el de Monad. */
  enBase?: boolean;
  valor: bigint | undefined;
  cargando: boolean;
  fallo: boolean;
  /** 18 salvo en USDC y AUSD, que van con 6. */
  decimales?: number;
}): React.ReactElement {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Moneda simbolo={simbolo} tamano={36} className="-ml-0.5" />
      <div className="min-w-0">
        {valor === undefined ? (
          cargando ? (
            <span className="esqueleto my-0.5 block h-[18px] w-16 rounded" />
          ) : (
            <span className="block text-[17px] font-semibold leading-tight text-ink-3">{fallo ? '?' : '—'}</span>
          )
        ) : (
          <CifraJusta texto={conDecimales(valor, decimales)} tamano={17} hueco="50vw - 82px" className="block" />
        )}
        <NombreDeMoneda simbolo={simbolo} enBase={enBase} />
      </div>
    </div>
  );
}

function NombreDeMoneda({ simbolo, enBase }: { simbolo: string; enBase: boolean }): React.ReactElement {
  return (
    <p className="mt-0.5 text-[12px] font-semibold leading-tight" style={{ color: colorDeMoneda(simbolo) }}>
      {simbolo}
      {enBase && <span className="text-[#8FB0FF]"> · Base</span>}
    </p>
  );
}

/** Crear o traer: dos huecos del panal por llenar. */
function Anadir({
  pieza,
  titulo,
  pie,
  onPulsar,
  disabled,
}: {
  pieza: NombrePieza;
  titulo: string;
  pie: string;
  onPulsar: () => void;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onPulsar}
      disabled={disabled}
      className="ficha-opcion pulsable flex flex-col p-3.5 text-left disabled:opacity-50"
    >
      <Pieza nombre={pieza} tamano={60} className="-ml-1 -mt-0.5" />
      <span className="titulo-tarjeta mt-2 block !text-[15.5px]">{titulo}</span>
      <span className="mt-1 block text-[12.5px] leading-[1.42] text-ink-2">{pie}</span>
    </button>
  );
}

/* ── las doce palabras, o la clave ───────────────────────────────────────── */

function SecretoEnPantalla({
  wallet,
  secreto,
  recien,
  onListo,
  T,
}: {
  wallet: WalletGuardada;
  secreto: Secreto;
  recien: boolean;
  onListo: () => void;
  T: Textos;
}): React.ReactElement {
  // Nada de capturas mientras esto esté delante: es la wallet entera, y una
  // captura acaba en la galería y de ahí en la nube. Se destapa solo al salir.
  useSinCapturas();

  const palabras = secreto.tipo === 'palabras' ? secreto.texto.split(' ') : [];

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraPestana
        titulo={secreto.tipo === 'palabras' ? T.llavero.palabrasTitulo(palabras.length) : T.llavero.claveTitulo}
        sub={secreto.tipo === 'palabras' ? T.llavero.palabrasTexto(wallet.nombre) : T.llavero.claveTexto(wallet.nombre)}
      >
        <Pieza nombre={secreto.tipo === 'palabras' ? 'palabras' : 'llave'} tamano={68} className="posarse -my-2" />
      </CabeceraPestana>

      <div className="flex min-h-0 grow flex-col gap-4 overflow-y-auto px-4 pb-12">
        {secreto.tipo === 'palabras' ? (
          <div className="en-cascada grid shrink-0 grid-cols-2 gap-2.5">
            {palabras.map((p, i) => (
              <div key={p + i} className="tarjeta flex min-h-[50px] items-center gap-2.5 px-3">
                <Numero n={i + 1} tamano={30} />
                {/* Seleccionable pero sin botón de copiar: mandarlas al
                    portapapeles las deja donde puede leerlas cualquier cosa. */}
                <span className="seleccionable min-w-0 truncate text-[16px] font-semibold">{p}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="tarjeta shrink-0 p-4">
            <p className="seleccionable break-all font-mono text-[14px] leading-[1.7]">{secreto.texto}</p>
          </div>
        )}

        <Recado pieza="escudo" tono="terra">
          {T.llavero.peligro}
        </Recado>
      </div>

      <div className="con-barra-abajo barra-accion">
        <button type="button" onClick={onListo} className="pulsable boton boton-miel boton-grande">
          {recien ? T.llavero.yaApuntadas : T.comun.listo}
        </button>
      </div>
    </div>
  );
}

/* ── una wallet, de cerca ────────────────────────────────────────────────── */

function Detalle({
  wallet,
  saldo,
  sinLeer,
  enUso,
  onCerrar,
  onVerSecreto,
  onUsar,
  onRenombrar,
  onEnviar,
  onRecibir,
  onCambiar,
  onBorrar,
  T,
}: {
  wallet: WalletGuardada;
  saldo: Par;
  sinLeer: boolean;
  /** Si es ésta la que firma ahora mismo. */
  enUso: boolean;
  onCerrar: () => void;
  onVerSecreto: () => void;
  onUsar: () => void;
  onRenombrar: (nombre: string) => void;
  onEnviar: () => void;
  onRecibir: () => void;
  onCambiar: () => void;
  onBorrar: () => void;
  T: Textos;
}): React.ReactElement {
  const [copiado, setCopiado] = useState(false);
  const [seguro, setSeguro] = useState(false);
  /** El nombre a medio escribir, o `null` si no se está renombrando. */
  const [borrador, setBorrador] = useState<string | null>(null);

  const alCopiar = async (): Promise<void> => {
    if (await copiar(wallet.direccion)) {
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2200);
    }
  };

  // Las estables y lo de Base también cuentan: con solo eso ya hay algo que mandar.
  const vacia =
    !sinLeer &&
    saldo.mon === 0n &&
    saldo.panal === 0n &&
    saldo.estables.every((e) => e.valor === 0n) &&
    (!BASE_ENABLED || baseAceros(saldo.base));

  return (
    <Hoja abierta pieza="wallet" titulo={wallet.nombre} onCerrar={onCerrar}>
      <div className="mt-1.5 grid grid-cols-2 gap-2.5">
        <Saldo simbolo="MON" valor={saldo.mon} sinLeer={sinLeer} />
        <Saldo simbolo="$PANAL" valor={saldo.panal} sinLeer={sinLeer} />
        {saldo.estables
          .filter((e) => e.valor > 0n)
          .map((e) => (
            <Saldo key={e.simbolo} simbolo={e.simbolo} valor={e.valor} decimales={e.decimales} sinLeer={sinLeer} />
          ))}
        {(saldo.base?.eth ?? 0n) > 0n && <Saldo simbolo="ETH" enBase valor={saldo.base?.eth ?? 0n} sinLeer={sinLeer} />}
        {(saldo.base?.usdc ?? 0n) > 0n && <Saldo simbolo="USDC" enBase valor={saldo.base?.usdc ?? 0n} decimales={6} sinLeer={sinLeer} />}
      </div>

      {/* Lo que faltaba: pasar a pagar con ésta.
          Antes esta pantalla solo servía para mirar y para mandar dinero, así
          que una wallet creada aquí se quedaba fuera de la app —no se podía
          hablar con un agente ni encargarle nada desde ella— y no había ni un
          sitio donde eso se pudiera cambiar. */}
      {enUso ? (
        <p className="pozo mt-3 flex items-center gap-2.5 px-4 py-3 text-[13.5px] font-semibold text-honey-clara">
          <Icono nombre="check" tamano={17} color={COLOR.miel} grosor={2.8} className="shrink-0" />
          {T.llavero.esLaQueUsas}
        </p>
      ) : (
        <div className="mt-3">
          <Enlace pieza="llave" tono="monad" titulo={T.llavero.usarEsta} pie={T.llavero.usarEstaPie} onPulsar={onUsar} />
        </div>
      )}

      <Apartado titulo={T.comun.suDireccion} className="mb-2 mt-5" />
      <button
        type="button"
        onClick={() => void alCopiar()}
        aria-label={copiado ? T.comun.copiada : T.comun.copiarDireccion}
        className="pozo pulsable flex w-full items-center gap-3 px-3.5 py-3 text-left"
      >
        <span className="min-w-0 grow break-all font-mono text-[13px] leading-[1.55] text-ink-2">{wallet.direccion}</span>
        <Icono
          key={copiado ? 'si' : 'no'}
          nombre={copiado ? 'check' : 'copiar'}
          tamano={17}
          color={copiado ? COLOR.oliva : COLOR.miel}
          grosor={2}
          className={`shrink-0 ${copiado ? 'brotar' : ''}`}
        />
      </button>

      <div className="tarjeta mt-4 divide-y divide-[rgba(183,168,252,.14)] overflow-hidden">
        <Accion
          pieza={wallet.tipo === 'clave' ? 'llave' : 'palabras'}
          texto={wallet.tipo === 'clave' ? T.llavero.verClave : T.llavero.verPalabras}
          onPulsar={onVerSecreto}
        />
        {!SIN_PAGOS && !vacia && <Accion pieza="moneda" texto={T.intercambio.accion} onPulsar={onCambiar} />}
        {/* El nombre se podía poner al traer una wallet de fuera y nunca más.
            Las que nacen aquí se llamaban «Wallet 1» para siempre, que con una
            sola daba igual y con cuatro es la única forma de saber cuál es cuál
            antes de pagar. Se escribe donde se lee, sin salir de la ficha. */}
        {borrador === null ? (
          <Accion pieza="lapiz" texto={T.llavero.cambiarNombre} onPulsar={() => setBorrador(wallet.nombre)} />
        ) : (
          <div className="aparecer p-3.5">
            <label className="etiqueta" htmlFor="nombre-de-la-wallet">
              {T.importar.comoLaLlamas}
            </label>
            <input
              id="nombre-de-la-wallet"
              value={borrador}
              onChange={(e) => setBorrador(e.target.value)}
              maxLength={MAX_NOMBRE}
              autoFocus
              placeholder={wallet.nombre}
              className="campo mt-2 w-full px-3.5 py-3 text-[15px]"
            />
            <div className="mt-2.5 flex gap-2.5">
              <button type="button" onClick={() => setBorrador(null)} className="pulsable boton boton-linea grow basis-0">
                {T.comun.cancelar}
              </button>
              <button
                type="button"
                onClick={() => {
                  onRenombrar(borrador);
                  setBorrador(null);
                }}
                className="pulsable boton boton-miel grow basis-0"
              >
                {T.comun.guardar}
              </button>
            </div>
          </div>
        )}
        {!seguro && <Accion pieza="cancelado" peligro texto={T.llavero.borrarDelTelefono} onPulsar={() => setSeguro(true)} />}
      </div>

      {seguro && (
        <Recado
          pieza="aviso"
          tono="terra"
          alerta
          className="aparecer mt-3"
          titulo={wallet.copiada ? T.llavero.seguro : T.llavero.sinApuntar}
          acciones={
            <div className="flex gap-2.5">
              <button type="button" onClick={() => setSeguro(false)} className="pulsable boton boton-linea grow basis-0">
                {T.comun.ahoraNo}
              </button>
              <button type="button" onClick={onBorrar} className="pulsable boton boton-peligro grow basis-0">
                {T.comun.borrar}
              </button>
            </div>
          }
        >
          {wallet.copiada ? T.llavero.seguroTexto : T.llavero.sinApuntarTexto}
        </Recado>
      )}

      <div className="mt-4 flex flex-col gap-2 px-1 text-[12.5px] leading-[1.55] text-ink-3">
        <p>{wallet.importada ? T.llavero.importada : T.llavero.creadaAqui}</p>
        {/* De dónde sale (o por qué no hay) su protección poscuántica: lib/poscuantica.ts. */}
        <p>{wallet.tipo === 'clave' ? T.llavero.sinPoscuantica : T.llavero.conPoscuantica}</p>
      </div>

      {/* Sin nada que mandar, lo que toca es que llegue algo: la miel se muda. */}
      <Acciones nota={vacia ? T.llavero.vaciaPie : undefined}>
        <button type="button" onClick={onEnviar} disabled={vacia} className={`pulsable boton grow ${vacia ? 'boton-linea' : 'boton-miel'}`}>
          <Icono nombre="fuera" tamano={17} color="currentColor" grosor={2.2} />
          {T.llavero.mandar}
        </button>
        <button type="button" onClick={onRecibir} className={`pulsable boton grow ${vacia ? 'boton-miel' : 'boton-linea'}`}>
          <Icono nombre="bajar" tamano={17} color="currentColor" grosor={2.2} />
          {T.llavero.recibir}
        </button>
      </Acciones>
    </Hoja>
  );
}

/** Una cosa que se puede hacer con la wallet. */
function Accion({
  pieza,
  texto,
  peligro = false,
  onPulsar,
}: {
  pieza: NombrePieza;
  texto: string;
  peligro?: boolean;
  onPulsar: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onPulsar}
      className={`pulsable flex min-h-[60px] w-full items-center gap-3 px-3.5 py-2 text-left text-[14.5px] font-medium ${peligro ? 'text-terra-clara' : ''}`}
    >
      <Pieza nombre={pieza} tamano={44} />
      <span className="min-w-0 grow">{texto}</span>
      <Icono nombre="atras" tamano={15} color={peligro ? COLOR.terra : COLOR.miel} grosor={2.4} className="shrink-0 rotate-180" />
    </button>
  );
}

function Saldo({
  simbolo,
  enBase = false,
  valor,
  sinLeer,
  decimales = 18,
}: {
  simbolo: string;
  enBase?: boolean;
  valor: bigint;
  sinLeer: boolean;
  /** 18 salvo en USDC y AUSD, que van con 6. */
  decimales?: number;
}): React.ReactElement {
  return (
    <div className="tarjeta flex min-w-0 items-center gap-2.5 p-3">
      <Moneda simbolo={simbolo} tamano={42} className="-ml-0.5" />
      <div className="min-w-0">
        {sinLeer ? (
          <span className="esqueleto my-1 block h-5 w-16 rounded" />
        ) : (
          <CifraJusta texto={conDecimales(valor, decimales)} tamano={20} hueco="50vw - 98px" className="block" />
        )}
        <NombreDeMoneda simbolo={simbolo} enBase={enBase} />
      </div>
    </div>
  );
}

/* ── adornos ─────────────────────────────────────────────────────────────── */

function corta(dir: string): string {
  return `${dir.slice(0, 6)}…${dir.slice(-4)}`;
}
