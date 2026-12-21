import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSignMessage, useSwitchChain, useWriteContract, useWaitForTransactionReceipt } from 'wagmi';
import { erc20Abi, keccak256, parseEventLogs, toBytes, type Address } from 'viem';
import {
  PANAL_ESCROW_V2_ADDRESS,
  NATIVE_CURRENCY,
  V2_5_ENABLED,
  decimalesDe,
  activeChain,
  clienteDe,
  escrowV3De,
  nombreDeCadena,
  preciosDe,
  simboloEn,
} from '@/contracts/config';
import { ensureChain } from '@/lib/ensureChain';
import { comprobarTopes } from '@/lib/pagarTrato';
import { panalEscrowV2Abi } from '@/contracts/abis';
import { CADENA_BASE, FEE_BPS_V2_5, REVISION_POR_DEFECTO_S, idDeBase, idDelV2_5, panalEscrowV2_5Abi, panalPricesAbi, type Destinatario } from '@panal/sdk';
import {
  importeEn,
  minimoDelEscrowV2_5,
  monedasParaContratar,
  tiemposDeEncargo,
  type DatosDelAgente,
  type PreciosPorMoneda,
} from '@/lib/monedasDeContratacion';
import { saveTaskBrief, saveTaskSobre } from '@/lib/taskBriefs';
import { clavePublicaDe, miDestinatario, nombreEnBuzon, tengoSemilla } from '@/lib/cifrado';
import { respondeElAgente } from '@/lib/reachability';
import { permitirEncargo } from '~/lib/signingPolicy';
import {
  briefSignMessage,
  buildBriefUrl,
  enviarBriefConReintento,
  esBuzon,
  leerCapacidades,
  type CapacidadesAgente,
} from '@/lib/botEndpoint';
import { MAX_ADJUNTOS, MAX_ADJUNTO_BYTES, appendAttachmentsManifest, tamanoLegible } from '@/lib/adjuntos';
import { claveDePara, subirAdjuntosGrandes, type ProgresoDeArchivoGrande } from '@/lib/archivosGrandes';
import { useAdjuntosDelEncargo, type AvisoDeAdjuntos } from '@/hooks/useAdjuntosDelEncargo';
import { textoDelFallo, textoDelFalloAlSubir, textoDelFalloDeSubida } from '~/lib/guardarGrande';
import { cuerpoDe, segunElAgente, subirAdjuntos, type ArchivoASubir, type ProgresoDeSubida } from '@/lib/subidaDeAdjuntos';
import { guardarPendientes, marcarSubido, olvidarPendientes } from '@/lib/adjuntosPendientes';
import BarraDeSubida from '~/componentes/BarraDeSubida';
import {
  MAX_PREGUNTA_CHARS,
  PLAZO_DE_PREGUNTA_HORAS,
  cifrarArchivo,
  cifrarTexto,
  conEjemplosDeLaFicha,
  conTextoDeLaFicha,
  precioAWei,
  type Nivel,
} from '@panal/sdk';
import { useWallet } from '@/hooks/useWallet';
import type { DatosAgente } from '~/lib/agente';
import Hoja, { Boton, Fila, Nota, Tarjeta } from '~/componentes/Hoja';
import Dolares from '~/componentes/Dolares';
import Icono from '~/componentes/Icono';
import { ahoraS } from '~/componentes/tablon/util';
import { horaDe, monto } from '~/lib/formato';
import { useIdioma, useTextos } from '~/i18n/idiomas';
import { useAvisoDeRecibo } from '~/lib/tostada';

/**
 * El escrow donde se contrata: el v2.5 donde está desplegado (24-nov-2026),
 * como la web. Ahí el agente acepta (o rechaza) y hay una revisión de 72 h
 * tras la entrega; pasada sin aprobar ni disputar, el agente cobra sin nota.
 */
/** El escrow al que se paga: el V3 de la cadena del agente (Base o Monad). */
function escrowDe(cadena: number): `0x${string}` {
  return V2_5_ENABLED || cadena === CADENA_BASE ? escrowV3De(cadena) : PANAL_ESCROW_V2_ADDRESS;
}

/** El número y su unidad van aparte: en chino «6 h» se escribe «6 小时». */
const PLAZOS: { horas: number; unidad: 'horas' | 'dias'; cuantos: number }[] = [
  { horas: 6, unidad: 'horas', cuantos: 6 },
  { horas: 24, unidad: 'horas', cuantos: 24 },
  { horas: 72, unidad: 'dias', cuantos: 3 },
  { horas: 168, unidad: 'dias', cuantos: 7 },
];

/** En qué punto va el encargo DESPUÉS de que el pago esté bloqueado. */
type Entrega = 'nada' | 'enviando' | 'subiendo' | 'hecho' | 'fallo';

/**
 * Encargar un trabajo: escrow.
 *
 * Lo que viaja por la cadena es el HASH del brief, no el texto. Así que hay dos
 * mitades, y las dos hacen falta:
 *
 *   1. `createTask` bloquea el pago y ancla `keccak256(brief)`.
 *   2. Un POST firmado al bot del agente le lleva el TEXTO, y detrás los bytes
 *      de los archivos que el encargo anunciaba.
 *
 * LA SEGUNDA MITAD NO EXISTÍA. Esta hoja guardaba el brief en el teléfono y se
 * cerraba: el agente veía aparecer una tarea con un hash y nada más. El texto
 * no se puede sacar de un hash, así que un encargo hecho desde el móvil no
 * llegaba a ninguna parte y el cliente no veía un solo error — el pago salía
 * bien, la tarea existía. De ahí que ahora la hoja se quede abierta hasta que
 * el agente confirme que lo tiene, y que diga en voz alta cuando no.
 *
 * LOS ARCHIVOS van dentro del encargo antes de pagar, como hashes:
 *
 *     [panal-attach/1]
 *     name: contrato.pdf
 *     hash: 0x8f3a…
 *
 * Ese bloque forma parte del texto que se hashea, así que el escrow los cubre
 * y el agente puede rechazar cualquier byte que su encargo no anuncie. Por eso
 * los bytes pueden subirse DESPUÉS, por una ruta aparte, sin que nadie pueda
 * colarle nada por ella.
 *
 * Y por eso se pregunta antes si el agente sabe recibirlos: uno con la
 * plantilla anterior aceptaría el encargo igual —el manifiesto es texto y el
 * hash cuadra—, trabajaría sin el archivo, entregaría y cobraría. Nadie vería
 * un error; solo el resultado ignoraría la mitad de lo que se pidió.
 *
 * En $PANAL o USDC hacen falta DOS transacciones —aprobar y crear— porque un
 * ERC-20 no se puede mandar dentro de la llamada como el MON nativo. Se
 * encadenan solas: al minarse el approve se dispara createTask.
 *
 * LA MONEDA. En el escrow v2.5 se puede pagar en la moneda del registro del
 * agente o en las que publique en PanalPrices, una lista por moneda con un
 * precio por nivel. La misma regla que la web: `lib/monedasDeContratacion.ts`.
 */
export default function HojaEncargar({
  abierta,
  agente,
  datos,
  onCerrar,
  onHecho,
  pregunta = false,
  onCadena,
}: {
  abierta: boolean;
  agente: string;
  datos: DatosAgente | null;
  onCerrar: () => void;
  onHecho: () => void;
  /**
   * Una pregunta de pago antes de contratar, no un encargo: su precio sale de
   * `pregunta:` en la ficha, el plazo es fijo y la caja se queda en mil
   * caracteres. Ver `sdk/src/pregunta.ts`.
   */
  pregunta?: boolean;
  /** Si el agente está en Base y en Monad: cambiar la cadena en la que se contrata. */
  onCadena?: (cadena: number) => void;
}): React.ReactElement | null {
  // La cadena de la ficha que se contrata: su escrow, sus monedas y sus precios.
  const cadena = datos?.cadena ?? activeChain.id;
  const enBase = cadena === CADENA_BASE;
  const ESCROW = escrowDe(cadena);
  const [brief, setBrief] = useState('');
  const [horas, setHoras] = useState<number>(pregunta ? PLAZO_DE_PREGUNTA_HORAS : 24);
  const [avisoArchivo, setAvisoArchivo] = useState<string | null>(null);
  /** Cómo va la subida de un adjunto grande después de pagar. */
  const [subiendoGrande, setSubiendoGrande] = useState<{ nombre: string; fase: ProgresoDeArchivoGrande['fase']; parte: number } | null>(null);
  /** Los grandes que ya subieron: un reintento solo sube los que faltan. */
  const grandesSubidos = useRef<Set<string>>(new Set());
  /** Por qué no subió el último grande que falló, para decirlo con sus palabras. */
  const falloGrande = useRef<unknown>(null);
  /** Cómo va la subida de los archivos de siempre: megas, velocidad, reintentos. */
  const [progreso, setProgreso] = useState<ProgresoDeSubida | null>(null);
  /** Los de siempre que el agente ya confirmó: un reintento solo sube los que faltan. */
  const subidosChicos = useRef<Set<string>>(new Set());
  /** El `taskHash` de lo que se pagó: la clave de la copia guardada de los archivos. */
  const hashDelEncargo = useRef<string | null>(null);
  /**
   * La firma de `Panal brief #<id>`. Es la misma para el texto y los archivos,
   * y para cada reintento: el mensaje no cambia, así que pedirla otra vez solo
   * sería otra confirmación para quien ya pagó.
   */
  const firmaDelEncargo = useRef<string | null>(null);
  /**
   * Lo que su tarjeta dice que sabe hacer. `null` = todavía no ha contestado.
   *
   * Se guarda la respuesta y se DEDUCE de ella lo que enseña la pantalla, en
   * vez de guardar aparte «acepta/no acepta»: dos copias del mismo hecho es
   * como se quedan desincronizadas.
   */
  const [capacidades, setCapacidades] = useState<CapacidadesAgente | null>(null);
  const [nivel, setNivel] = useState<Nivel | null>(null);
  /** Sus precios en PanalPrices (v2.5). `null` = sin leer, o no se pudo: solo la del registro. */
  const [precios25, setPrecios25] = useState<PreciosPorMoneda | null>(null);
  /** La moneda elegida. `null` = la del registro, que es la de siempre. */
  const [moneda, setMoneda] = useState<Address | null>(null);
  /** El precio cambió en PanalPrices entre abrir la hoja y pagar. */
  const [precioCambiado, setPrecioCambiado] = useState(false);
  const entradaArchivos = useRef<HTMLInputElement>(null);

  const [entrega, setEntrega] = useState<Entrega>('nada');
  const [porQue, setPorQue] = useState<string | null>(null);
  /**
   * El encargo TAL Y COMO se hasheó al contratar.
   *
   * Lo que se le manda al agente tiene que ser ESTE texto, no el que compondría
   * el estado de ahora: si difieren en un solo byte, el `keccak256` no cuadra
   * con el `taskHash` que la cadena ancló, el agente rechaza el encargo y el
   * cliente se queda con el pago bloqueado hasta que venza el plazo.
   */
  const briefFirmado = useRef<string | null>(null);
  /**
   * Lo que se sube después de pagar, tal y como se anunció: cifrado y con
   * nombre opaco si el encargo va cifrado. Fijado al crear, como el texto:
   * cifrar es aleatorio y otra vuelta daría otros bytes.
   */
  const archivosASubir = useRef<ArchivoASubir[] | null>(null);
  /**
   * La clave de quien recibe, si recibe en el buzón de Panal y la publicó; y la
   * de quien contrata, si ya la publicó. Se piden al abrir para que pagar no
   * espere a nada: con la wallet del teléfono, una firma que no nace del toque
   * se puede perder.
   */
  const [claveDelAgente, setClaveDelAgente] = useState<Destinatario | null | undefined>(undefined);
  /** Si en este teléfono está la semilla poscuántica de la wallet abierta (12 palabras). */
  const [conSemilla, setConSemilla] = useState(false);
  const [miClavePublicada, setMiClavePublicada] = useState<Destinatario | null>(null);
  /** Por qué no se pudo preparar el cifrado, antes de pagar nada. */
  const [avisoCifrado, setAvisoCifrado] = useState<string | null>(null);
  /** El encargo ya preparado —cifrado o no— al pulsar, antes de firmar ningún pago. */
  const preparado = useRef<{ anclado: string; enClaro: string } | null>(null);

  const { address, connected } = useWallet();
  const { switchChainAsync } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();
  const { writeContract, data: hashTx, isPending } = useWriteContract();
  const { writeContract: aprobar, data: hashApprove } = useWriteContract();
  // Los recibos, en la cadena del encargo: en la otra no existen.
  const recibo = useWaitForTransactionReceipt({ hash: hashTx, chainId: cadena });
  useAvisoDeRecibo(recibo, hashTx, cadena);
  const reciboApprove = useWaitForTransactionReceipt({ hash: hashApprove, chainId: cadena });

  /** Los niveles que vende este agente. Vacío es lo normal. */
  /**
   * El precio de la CADENA, el texto de la ficha.
   *
   * Se derivan en vez de guardarse: el importe es lo único que se bloquea de
   * verdad y no puede depender de que una respuesta llegue —con el bot caído
   * se ofrecería el precio del nivel pequeño para el encargo grande—, pero el
   * nombre sí sale de la ficha, que es donde puede estar traducido. El porqué
   * entero está en `conTextoDeLaFicha` del SDK.
   */
  const niveles = datos?.niveles?.length
    ? conTextoDeLaFicha(datos.niveles, capacidades?.niveles ?? [])
    : (capacidades?.niveles ?? []);
  /**
   * Los encargos de ejemplo del PROPIO agente, con la misma regla: los de la
   * cadena, con el texto de la tarjeta si viene traducido y cuadra.
   */
  const ejemplos = conEjemplosDeLaFicha(datos?.ejemplos ?? [], capacidades?.ejemplos ?? []);
  /**
   * El elegido. Sin tocar nada es el más barato, que debería costar lo mismo
   * que su precio registrado: quien no elija bloquea lo de siempre.
   */
  // La pregunta va en la moneda del registro, con sus decimales (USDC lleva 6).
  const weiPregunta = pregunta && datos?.pregunta ? precioAWei(datos.pregunta, decimalesDe(datos.moneda)) : null;
  const elegido: Nivel | null =
    weiPregunta !== null
      ? { name: null, description: null, wei: weiPregunta, maxBriefChars: MAX_PREGUNTA_CHARS, maxAttachChars: null, maxAttachCharsTotal: null, maxAttachMB: null }
      : (nivel ?? niveles[0] ?? null);
  /**
   * ¿Se sabe ya cómo se llaman?
   *
   * El precio y el tamaño salen de la CADENA y están desde el primer pintado.
   * El nombre no: puede venir traducido en la ficha, que tarda. Pintar el de la
   * cadena y cambiarlo cuando llega la ficha hace que el nombre de cada nivel
   * cambie solo, un segundo después de abrir la hoja y con el dedo encima.
   *
   * Así que mientras no se sepa se deja el hueco. Lo que NO espera a nadie es
   * el precio: es lo que se bloquea, y el total de abajo no puede moverse
   * porque una tarjeta tarde en contestar.
   */
  const textoPendiente = Boolean(datos?.botUrl) && capacidades === null;
  /**
   * Lo que se bloquea: el nivel elegido, o el precio del registro.
   *
   * Es el único número que le dice al agente qué se compró, porque es el que
   * queda en la cadena. Lo que ponga el encargo no cuenta: lo escribe el
   * cliente.
   */
  const precioRegistro = elegido?.wei ?? datos?.precioTarea ?? 0n;
  /**
   * En qué se puede pagar: la moneda del registro y, en el v2.5, las que el
   * agente publique en PanalPrices cuadrando con sus niveles. Una pregunta de
   * pago va siempre en la del registro: su precio sale de la ficha.
   */
  const registro = (datos?.moneda ?? NATIVE_CURRENCY) as Address;
  const datosMoneda: DatosDelAgente = {
    registro,
    precios: precios25,
    nivelesEnCadena: datos?.niveles?.length ?? 0,
    nivelesVisibles: niveles.length,
  };
  const monedas = (V2_5_ENABLED || enBase) && !pregunta ? monedasParaContratar(datosMoneda, cadena) : [registro];
  const monedaPago =
    moneda && monedas.some((m) => m.toLowerCase() === moneda.toLowerCase()) ? moneda : registro;
  /** Con un token (approve + createTask) y no con MON. */
  const esToken = monedaPago.toLowerCase() !== NATIVE_CURRENCY.toLowerCase();
  const simbolo = simboloEn(monedaPago, cadena);
  /** El nivel elegido, por su posición: el i de cada lista de PanalPrices es el nivel i. */
  const nivelIdx = elegido && !pregunta ? Math.max(0, niveles.findIndex((n) => n.wei === elegido.wei)) : 0;
  const precioDeNivel = (i: number, wei: bigint): bigint => importeEn(datosMoneda, monedaPago, i, wei) ?? wei;
  /** Lo que se bloquea, en la moneda elegida. */
  const precio = importeEn(datosMoneda, monedaPago, nivelIdx, precioRegistro) ?? precioRegistro;
  // La comisión sale del precio, no se suma: bloqueas el precio y el agente
  // cobra menos. En el v2.5 es del 1,5 % en $PANAL y del 2,5 % en MON y USDC.
  const bps = V2_5_ENABLED && !enBase && simbolo === '$PANAL' ? BigInt(FEE_BPS_V2_5.panal) : 250n;
  const comision = (precio * bps) / 10_000n;
  const pctComision = (Number(bps) / 100).toLocaleString(undefined, { maximumFractionDigits: 1 });
  /** El v2.5 no admite menos de 0,001 MON, 1 $PANAL o 0,01 USDC: el contrato lo rechazaría. */
  const minimo = minimoDelEscrowV2_5(monedaPago, cadena);
  const bajoMinimo = (V2_5_ENABLED || enBase) && precio > 0n && precio < minimo;
  /** Base tiene topes por encargo y en total: si no cabe, se dice antes de firmar. */
  const [fueraDeTope, setFueraDeTope] = useState<string | null>(null);
  // Al cambiar de cadena, los precios, la moneda y el tope de la otra no valen
  // aquí. Se ajusta durante el render (el patrón de React para «cuando cambia
  // una prop»), no en un efecto: así no se pinta ni un fotograma con lo viejo.
  const [cadenaDeLosPrecios, setCadenaDeLosPrecios] = useState(cadena);
  if (cadenaDeLosPrecios !== cadena) {
    setCadenaDeLosPrecios(cadena);
    setPrecios25(null);
    setMoneda(null);
    setFueraDeTope(null);
  }

  const T = useTextos();
  const idioma = useIdioma();

  /* ── ¿contesta? ───────────────────────────────────────────────────────── */

  /**
   * Si su servidor contesta, preguntado desde el teléfono al abrir la hoja.
   *
   * «Activo» en la cadena no lo garantiza: lo pone su dueño y se queda puesto
   * aunque el servidor lleve semanas apagado, y bloquear el dinero para un
   * encargo que no va a llegar a nadie es justo lo que esta hoja tiene que
   * evitar. `null` mientras se pregunta; solo `false` corta.
   */
  const [responde, setResponde] = useState<boolean | null>(null);
  useEffect(() => {
    const botUrl = datos?.botUrl;
    if (!botUrl) return;
    let vigente = true;
    void respondeElAgente(botUrl).then((r) => {
      if (vigente) setResponde(r);
    });
    return () => {
      vigente = false;
    };
  }, [datos?.botUrl]);

  /* ── ¿en qué más cobra? ──────────────────────────────────────────────── */

  useEffect(() => {
    // Sus precios en otras monedas. Sin ellos se paga en la del registro, como
    // siempre: no es motivo para no dejar contratar.
    if (!abierta || !(V2_5_ENABLED || enBase) || pregunta) return;
    let vigente = true;
    void clienteDe(cadena)
      .readContract({
        address: preciosDe(cadena),
        abi: panalPricesAbi,
        functionName: 'getAllPrices',
        args: [agente as Address],
      })
      .then((r) => {
        const [mon, panal, usdc] = r as readonly [readonly bigint[], readonly bigint[], readonly bigint[]];
        if (vigente) setPrecios25({ mon, panal, usdc });
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [abierta, agente, pregunta, cadena, enBase]);

  /* ── ¿se le puede escribir cifrado? ───────────────────────────────────── */

  useEffect(() => {
    const botUrl = datos?.botUrl;
    if (!botUrl) return;
    // Un servidor propio ya es quien lo lee: solo se pregunta por el buzón.
    if (!esBuzon(botUrl)) return;
    let vigente = true;
    void clavePublicaDe(agente as Address).then((c) => {
      if (vigente) setClaveDelAgente(c);
    });
    return () => {
      vigente = false;
    };
  }, [datos?.botUrl, agente]);

  /** La que vale: solo si recibe en el buzón; con servidor propio, ninguna. */
  const claveCifrado = esBuzon(datos?.botUrl) ? claveDelAgente : null;

  /**
   * Un agente con servidor propio que acepta adjuntos GRANDES (su ficha lo
   * anuncia): hasta cuánto, y su clave para cifrárselos. El encargo le sigue
   * llegando en claro, como siempre; solo los grandes van cifrados, por el
   * buzón de Panal, porque es el único camino que tienen.
   */
  const topeGrandeAgente = datos?.botUrl && !esBuzon(datos.botUrl) ? (capacidades?.maxGrandeBytes ?? null) : null;
  // Con el agente al que pertenece: la de otro nunca vale para este.
  const [claveGrandes, setClaveGrandes] = useState<{ de: string; clave: Destinatario | null } | null>(null);
  const claveGrandesAgente = claveGrandes?.de === agente ? claveGrandes.clave : null;
  useEffect(() => {
    if (!topeGrandeAgente) return;
    let vigente = true;
    void clavePublicaDe(agente as Address).then((c) => {
      if (vigente) setClaveGrandes({ de: agente, clave: c });
    });
    return () => {
      vigente = false;
    };
  }, [topeGrandeAgente, agente]);
  /**
   * Para quién se cifran los grandes: el agente del buzón, o el que los acepta
   * en su ficha, y a este solo con su clave POSCUÁNTICA: sus grandes van
   * cifrados únicamente para él, con X-Wing. Sin ella, no se le ofrecen.
   */
  const claveParaGrandes = claveCifrado ?? (topeGrandeAgente && claveGrandesAgente?.poscuantica ? claveGrandesAgente : null);

  useEffect(() => {
    if (!address || !claveCifrado) return;
    let vigente = true;
    void clavePublicaDe(address as Address).then((c) => {
      if (vigente) setMiClavePublicada(c);
    });
    void tengoSemilla(address as Address).then((s) => {
      if (vigente) setConSemilla(s);
    });
    return () => {
      vigente = false;
    };
  }, [address, claveCifrado]);

  /* ── ¿acepta archivos? ¿vende niveles? ─────────────────────────────────── */

  useEffect(() => {
    const botUrl = datos?.botUrl;
    // Sin endpoint no hay tarjeta que preguntar. Los niveles de la cadena se
    // ven igual: se derivan arriba y no dependen de que nadie conteste, que es
    // justo el motivo de haberlos subido ahí.
    if (!botUrl) return;
    let vigente = true;
    void (async () => {
      // En el idioma de la app: los niveles se llaman «Un archivo» o «El
      // repositorio», y quien tiene el teléfono en chino no lee eso.
      const leidas = await leerCapacidades(botUrl, 6_000, idioma);
      if (vigente) setCapacidades(leidas);
    })();
    return () => {
      vigente = false;
    };
  }, [datos?.botUrl, idioma]);

  /**
   * ¿Este agente sabe recibir archivos?
   *
   * Falla CERRADO: sin endpoint publicado, o con una tarjeta que no contesta,
   * no se ofrece el clip. Descubrirlo subiendo sería descubrirlo con el pago
   * ya bloqueado.
   */
  const aceptaArchivos: 'mirando' | 'si' | 'no' = !datos?.botUrl
    ? 'no'
    : capacidades === null
      ? 'mirando'
      : capacidades.adjuntos
        ? 'si'
        : 'no';
  /** El tope del AGENTE si lo anuncia, y nunca por encima del nuestro. */
  const topeArchivo = Math.min(capacidades?.maxAdjuntoBytes ?? MAX_ADJUNTO_BYTES, MAX_ADJUNTO_BYTES);

  /**
   * Para quién se cifran los adjuntos grandes al elegirlos: quien lo hará y
   * quien lo pide. Solo si quien recibe tiene buzón de Panal y clave publicada
   * (`claveCifrado`). La primera vez, quien pide publica su clave: las mismas
   * dos firmas que al pagar.
   */
  const destinatariosGrandes = useMemo(
    () =>
      claveParaGrandes && address
        ? claveCifrado
          ? async () => {
              const yo = await miDestinatario(address as Address, (mensaje) => signMessageAsync({ message: mensaje }), miClavePublicada);
              setMiClavePublicada(yo);
              return [{ ...claveParaGrandes, cuenta: agente as Address }, yo];
            }
          : // Al agente, solo para él: quien paga ya tiene el original, y una parte
            // para una clave clásica bastaría para abrir el archivo entero.
            async () => [{ ...claveParaGrandes, cuenta: agente as Address }]
        : null,
    [claveParaGrandes, claveCifrado, address, agente, miClavePublicada, signMessageAsync],
  );
  const avisarDeAdjuntos = useCallback(
    (a: AvisoDeAdjuntos) => {
      if (a.tipo === 'demasiados') setAvisoArchivo(T.encargar.archivosDemasiados(a.max));
      else if (a.tipo === 'muyGrande') setAvisoArchivo(T.encargar.archivoGrande(a.nombre, tamanoLegible(a.max)));
      else if (a.tipo === 'nombre') setAvisoArchivo(T.encargar.archivoSinNombre(a.nombre));
      else if (a.tipo === 'noSeLee') setAvisoArchivo(T.encargar.archivoNoSeLee(a.nombre));
      else if (a.tipo === 'preparar') setAvisoArchivo(textoDelFallo(T, a.error));
      else if (a.tipo === 'total') setAvisoArchivo(T.encargar.archivosDeMasTotal(a.nombre, tamanoLegible(a.max)));
      else if (!/reject|denied|user/i.test(a.error instanceof Error ? a.error.message : '')) setAvisoArchivo(T.encargar.cifradoFallo);
    },
    [T],
  );
  /**
   * Los archivos: sus hashes viajan DENTRO del encargo y se calculan al
   * elegirlos, antes de pagar, porque es lo que hace que el escrow los cubra.
   * El tope de los pequeños es el del AGENTE, que puede ser menor que el
   * nuestro; los grandes, solo cifrados: a una persona hasta 300 MB, a un
   * agente hasta lo que diga su dueño.
   */
  /**
   * Lo más que acepta este encargo en archivos, todos juntos: el del nivel
   * elegido (`maxAttachMB`) y, en un agente que recibe grandes, el suyo; el
   * menor. `null`, sin tope de suma (los de siempre).
   */
  const topesDeSuma = [elegido?.maxAttachMB ? elegido.maxAttachMB * 1024 * 1024 : null, topeGrandeAgente].filter(
    (n): n is number => n !== null,
  );
  const topeTotalEncargo = topesDeSuma.length > 0 ? Math.min(...topesDeSuma) : null;
  const {
    adjuntos,
    grandes,
    preparando,
    lleno,
    suma: sumaAdjuntos,
    anadir: anadirDeVerdad,
    quitar: quitarAdjunto,
  } = useAdjuntosDelEncargo({
    tope: topeArchivo,
    destinatarios: destinatariosGrandes,
    // A un agente, hasta lo que anuncie; en el buzón, hasta 300 MB.
    ...(topeGrandeAgente ? { topeGrande: topeGrandeAgente } : {}),
    topeTotal: topeTotalEncargo,
    avisar: avisarDeAdjuntos,
  });
  /** Lo elegido ya no cabe (se cambió a un nivel más pequeño): no se paga hasta quitar algo. */
  const adjuntosDeMas = topeTotalEncargo !== null && sumaAdjuntos > topeTotalEncargo;
  const anadirArchivos = (lista: FileList | null): void => {
    setAvisoArchivo(null);
    void anadirDeVerdad(lista);
  };

  /**
   * El encargo, tal y como se va a hashear. Se compone AQUÍ y en ningún otro
   * sitio: dos sitios que lo compongan son dos textos que pueden separarse.
   */
  const componer = useCallback(
    (): string => appendAttachmentsManifest(brief.trim(), [...adjuntos, ...grandes]),
    [brief, adjuntos, grandes],
  );

  /**
   * Los archivos de siempre tal y como se suben: los cifrados, fijados al
   * preparar; si no va cifrado, los elegidos.
   */
  const archivosParaSubir = (): ArchivoASubir[] =>
    archivosASubir.current ?? adjuntos.map((a) => ({ name: a.name, bytes: a.bytes }));

  /* ── pagar ─────────────────────────────────────────────────────────────── */

  /**
   * El encargo que se ancla, cifrado si quien lo recibe publicó su clave: para
   * él y para quien lo pide. La primera vez, quien pide publica también la
   * suya (dos firmas, una sola vez).
   */
  const preparar = async (): Promise<{ anclado: string; enClaro: string }> => {
    const claveDelAgente = claveCifrado;
    if (!claveDelAgente || !address) {
      // Un grande solo viaja cifrado: sin clave no hay cómo mandarlo. A un
      // agente con servidor propio el encargo va en claro, como siempre, y sus
      // grandes cifrados solo para él, con su clave poscuántica.
      if (grandes.length > 0) {
        if (!topeGrandeAgente || !claveGrandesAgente?.poscuantica) throw new Error('grandes sin cifrado');
        const para = [{ ...claveGrandesAgente, cuenta: agente as Address }];
        if (grandes.some((g) => g.para !== claveDePara(para))) {
          setAvisoArchivo(T.encargar.grandesOtraVez);
          throw new Error('grandes para otros');
        }
      }
      archivosASubir.current = null;
      const texto = componer();
      return { anclado: texto, enClaro: texto };
    }
    const yo = await miDestinatario(address as Address, (mensaje) => signMessageAsync({ message: mensaje }), miClavePublicada);
    setMiClavePublicada(yo);
    const para = [{ ...claveDelAgente, cuenta: agente as Address }, yo];
    const cifrados = adjuntos.map((a) => {
      const bytes = new Uint8Array(cifrarArchivo(a.bytes, para));
      const hash = keccak256(bytes);
      return { ...a, bytes, hash, size: bytes.byteLength };
    });
    archivosASubir.current = cifrados.map((c) => ({ name: nombreEnBuzon(c.hash), visible: c.name, bytes: c.bytes }));
    // Los grandes ya se cifraron al elegirlos; tienen que haberse cifrado para estos dos.
    if (grandes.some((g) => g.para !== claveDePara(para))) {
      setAvisoArchivo(T.encargar.grandesOtraVez);
      throw new Error('grandes para otros');
    }
    const enClaro = appendAttachmentsManifest(brief.trim(), [...cifrados, ...grandes]);
    return { anclado: cifrarTexto(enClaro, para), enClaro };
  };

  const crear = () => {
    const listo = preparado.current;
    if (!datos || !listo) return;
    const texto = listo.anclado;
    const taskHash = keccak256(toBytes(texto));

    // Se guarda AQUÍ, antes de pedir la firma del pago, y no al entregarlo:
    // entre una cosa y la otra hay dos firmas y un viaje al navegador de la
    // wallet, y cualquiera de esos pasos puede llevarse la pantalla por
    // delante. Lo que se ancla en la cadena es este hash, así que el texto que
    // se guarda es exactamente el que el agente va a aceptar; si no, no habría
    // servido de nada. Lo lee `Expediente` para poder reenviarlo.
    saveTaskBrief(taskHash, listo.enClaro);
    if (texto !== listo.enClaro) saveTaskSobre(taskHash, texto);
    briefFirmado.current = texto;
    // Y los archivos, por lo mismo: se suben DESPUÉS de pagar, con la conexión
    // que haya, y si esta hoja se cierra a mitad el expediente los sube desde
    // esta copia. Son los bytes exactos que se anuncian —cifrados, si va
    // cifrado—, porque otros bytes tendrían otro hash y el agente no los
    // aceptaría.
    hashDelEncargo.current = taskHash;
    if (adjuntos.length > 0) void guardarPendientes(taskHash, archivosParaSubir());
    // Si al final no se paga, la copia sobra: son megas en el teléfono.
    const siNoSePaga = { onError: () => void olvidarPendientes(taskHash) };
    const enMoneda = monedaPago;

    // Lo que esta hoja enseña y la persona ha confirmado. Con la wallet del
    // teléfono, es lo único que el conector acepta firmar como `createTask`.
    permitirEncargo({ worker: agente as `0x${string}`, amount: precio, currency: enMoneda, cadena });
    if (V2_5_ENABLED || enBase) {
      // Los tiempos se cuentan desde ahora (tras el approve, si lo hubo): el
      // contrato mira el reloj al minarse. Aceptar, hasta 15 min antes del plazo.
      const t = tiemposDeEncargo(ahoraS(), horas, REVISION_POR_DEFECTO_S / 3600);
      writeContract({
        address: escrowV3De(cadena),
        abi: panalEscrowV2_5Abi,
        functionName: 'createTask',
        args: [
          {
            worker: agente as `0x${string}`,
            taskHash,
            deadline: t.deadline,
            acceptWindow: t.acceptWindow,
            reviewWindow: t.reviewWindow,
            currency: enMoneda,
            amount: precio,
          },
        ],
        ...(esToken ? {} : { value: precio }),
        chainId: cadena,
      }, siNoSePaga);
      return;
    }
    const plazo = BigInt(ahoraS() + horas * 3600);
    writeContract({
      address: PANAL_ESCROW_V2_ADDRESS,
      abi: panalEscrowV2Abi,
      functionName: 'createTask',
      args: [agente as `0x${string}`, taskHash, plazo, enMoneda, precio],
      ...(esToken ? {} : { value: precio }),
      chainId: activeChain.id,
    }, siNoSePaga);
  };

  const empezar = async () => {
    if (!datos || !brief.trim()) return;
    // En otra moneda, que su precio no haya cambiado desde que se abrió la
    // hoja: lo que se bloquea tiene que ser lo que la persona ha visto.
    if (monedaPago.toLowerCase() !== registro.toLowerCase()) {
      const lista = (await clienteDe(cadena)
        .readContract({
          address: preciosDe(cadena),
          abi: panalPricesAbi,
          functionName: 'getPrices',
          args: [agente as Address, monedaPago],
        })
        .catch(() => null)) as readonly bigint[] | null;
      if (lista !== null && lista[Math.min(nivelIdx, lista.length - 1)] !== precio) {
        setPrecioCambiado(true);
        setPrecios25(null);
        setMoneda(null);
        return;
      }
    }
    setPrecioCambiado(false);
    // En Base, los topes del escrow: por encima, el contrato lo rechazaría con el gas ya gastado.
    const fuera = await comprobarTopes(cadena, monedaPago, precio, simbolo === 'ETH' ? 'ETH' : 'USDC').catch(() => null);
    if (fuera) {
      setFueraDeTope(T.encargar.fueraDeTope(`${monto(fuera.cabe, simbolo)} ${simbolo}`));
      return;
    }
    setFueraDeTope(null);
    // La wallet, en la cadena del agente: el escrow de la otra es otro contrato.
    if (!(await ensureChain({ connected, chainId: null, switchChainAsync }, cadena))) {
      setAvisoCifrado(T.encargar.otraRed(nombreDeCadena(cadena)));
      return;
    }
    // Antes de cualquier pago, y en el mismo toque: con un token son dos
    // transacciones, y la segunda no puede depender de una firma más.
    try {
      preparado.current = await preparar();
    } catch (err) {
      // Sin cifrado preparado no se paga: mandárselo en claro a quien publicó
      // su clave sería lo contrario de lo que pidió.
      const msg = err instanceof Error ? err.message : String(err);
      setAvisoCifrado(/reject|denied|user/i.test(msg) ? T.encargar.firmaCancelada : T.encargar.cifradoFallo);
      return;
    }
    setAvisoCifrado(null);
    if (!esToken) return crear();
    aprobar({
      address: monedaPago,
      abi: erc20Abi,
      functionName: 'approve',
      args: [ESCROW, precio],
      chainId: cadena,
    });
  };

  // Encadenado: en cuanto el approve se mina, se crea la tarea. `crear` solo
  // manda una transaccion —un sistema externo—, no toca estado de React.
  useEffect(() => {
    if (reciboApprove.isSuccess && !hashTx) crear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reciboApprove.isSuccess, hashTx]);

  /* ── llevarle el encargo al agente ─────────────────────────────────────── */

  /**
   * El número que le tocó a la tarea, sacado del `TaskCreated` del recibo.
   *
   * Se deduce del recibo en vez de guardarse: es el mismo dato mirado de otra
   * manera. Y se calcula durante el render para poder decidir con él —sin
   * este número no hay a dónde mandar el encargo— antes de tocar la red.
   */
  const idDeTarea = useMemo(() => {
    if (!recibo.data) return undefined;
    if (V2_5_ENABLED || enBase) {
      const [creada] = parseEventLogs({
        abi: panalEscrowV2_5Abi,
        eventName: 'TaskCreated',
        logs: recibo.data.logs.filter((l) => l.address.toLowerCase() === escrowV3De(cadena).toLowerCase()),
      });
      const n = (creada?.args as { taskId?: bigint } | undefined)?.taskId;
      // El número de fuera de la cadena: +2e9 en Base, +1e9 en el V3 de Monad.
      return n === undefined ? undefined : enBase ? idDeBase(n) : idDelV2_5(n);
    }
    const [creada] = parseEventLogs({
      abi: panalEscrowV2Abi,
      eventName: 'TaskCreated',
      logs: recibo.data.logs,
    });
    return creada?.args?.taskId;
  }, [recibo.data, cadena, enBase]);

  /**
   * Desde cuándo se puede recuperar el dinero si el agente no acepta: el
   * `acceptBy` del mismo `TaskCreated`. Se enseña mientras suben los archivos,
   * porque es lo que importa saber cuando la subida no termina: el pago no se
   * queda atrapado, y esta es la hora. El escrow viejo no lo tiene.
   */
  const recuperarDesdeMs = useMemo(() => {
    if (!recibo.data || !(V2_5_ENABLED || enBase)) return null;
    const [creada] = parseEventLogs({
      abi: panalEscrowV2_5Abi,
      eventName: 'TaskCreated',
      logs: recibo.data.logs.filter((l) => l.address.toLowerCase() === escrowV3De(cadena).toLowerCase()),
    });
    const s = (creada?.args as { acceptBy?: bigint } | undefined)?.acceptBy;
    return s === undefined ? null : Number(s) * 1000;
  }, [recibo.data, cadena, enBase]);

  /**
   * Sube los bytes de cada archivo, uno a uno.
   *
   * Va DESPUÉS del brief y no puede ir antes: el agente solo acepta lo que su
   * encargo anuncia, y hasta tener el encargo no sabe cuáles son.
   *
   * Se firma con la MISMA firma que abrió el encargo. No es un atajo: lo que
   * decide qué entra es el manifiesto que la cadena ya cubre, no la firma.
   * Pedir una por archivo serían tres confirmaciones más a alguien que acaba
   * de pagar.
   *
   * El nombre va percent-encoded porque una cabecera HTTP no admite caracteres
   * fuera de latin-1, y «recibo ñ.png» es un nombre perfectamente normal.
   */
  const subir = async (botUrl: string, taskId: bigint, firma: string, quien: string): Promise<string | null> => {
    let fallo: string | null = null;
    const archivos = archivosParaSubir();
    if (archivos.length > 0) {
      // Con su barra y sus reintentos: con internet lento, un audio de 12 MB
      // son minutos, y la señal se corta. Cada uno que el agente confirma se
      // apunta al momento en la copia guardada, para no subirlo otra vez.
      const r = await subirAdjuntos({
        botUrl,
        taskId,
        quien,
        firma,
        archivos,
        yaSubidos: subidosChicos.current,
        alProgresar: setProgreso,
        alSubir: (nombre) => {
          subidosChicos.current.add(nombre);
          if (hashDelEncargo.current) void marcarSubido(hashDelEncargo.current, nombre);
        },
      });
      setProgreso(null);
      if (r.fallidos.length > 0) fallo = textoDelFalloDeSubida(T, r.fallidos);
    }
    // Los grandes, a R2 por el buzón, con la misma firma: cifrados igual que al
    // prepararlos. A un agente con servidor propio, por SU buzón de Panal: de
    // ahí los baja él.
    if (grandes.length > 0) {
      // A una persona, por su buzón; a un agente, directos a su servidor y por
      // partes que siguen donde se quedaron si se corta.
      const r = await subirAdjuntosGrandes({
        base: botUrl,
        alAgente: !esBuzon(botUrl),
        taskId,
        grandes,
        cabeceras: async () => ({ 'x-panal-address': quien, 'x-panal-signature': firma }),
        yaSubidos: grandesSubidos.current,
        alProgresar: setSubiendoGrande,
      });
      setSubiendoGrande(null);
      grandesSubidos.current = r.subidos;
      const faltan = grandes.filter((g) => !r.subidos.has(g.hash)).length;
      falloGrande.current = r.fallo ?? null;
      if (r.fallo) console.warn(`[panal] no se pudo subir un adjunto grande: ${r.fallo instanceof Error ? r.fallo.message : r.fallo}`);
      if (faltan > 0) {
        const porQue = r.fallo ? textoDelFalloAlSubir(T, r.fallo) : '';
        fallo = [fallo ?? T.encargar.archivosFallaron(faltan), porQue].filter(Boolean).join(' ');
      }
    }
    return fallo;
  };

  /**
   * Le lleva el encargo al agente: primero el texto, luego los archivos.
   *
   * Si algo falla, el encargo NO se pierde: el pago sigue bloqueado, la tarea
   * existe y el texto está guardado en este teléfono —de verdad, en
   * `saveTaskBrief`, desde que se creó la tarea—. Lo que se pierde es el
   * tiempo hasta que se reintente, y por eso se dice en pantalla en vez de
   * cerrarse como si todo hubiera ido bien.
   *
   * El botón de aquí solo existe mientras esta hoja siga abierta. Si se cerró,
   * el reenvío está en el expediente del encargo, que para eso se guarda.
   */
  const entregar = useCallback(async (): Promise<void> => {
    const taskId = idDeTarea;
    const botUrl = datos?.botUrl;
    // Los dos casos sin salida —sin número de tarea, sin endpoint— ya se
    // decidieron antes de llamar aquí: esta función solo se usa cuando hay a
    // dónde mandarlo.
    if (taskId === undefined || !botUrl || !address) return;
    try {
      const texto = briefFirmado.current ?? componer();
      const firma = firmaDelEncargo.current ?? (await signMessageAsync({ message: briefSignMessage(taskId) }));
      firmaDelEncargo.current = firma;
      const res = await enviarBriefConReintento(buildBriefUrl(botUrl, taskId), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ brief: texto, address, signature: firma }),
      });
      if (!res.ok) {
        setEntrega('fallo');
        setPorQue(T.encargar.agenteRespondio(res.status));
        return;
      }

      if (adjuntos.length + grandes.length > 0) {
        // Lo que el agente ya tiene, según él, no se sube otra vez: en un
        // reintento puede que la subida entrara y se perdiera solo la respuesta.
        const quedan = archivosParaSubir().filter((a) => !subidosChicos.current.has(a.name));
        for (const nombre of segunElAgente(quedan, await cuerpoDe(res)).yaLosTiene) {
          subidosChicos.current.add(nombre);
          if (hashDelEncargo.current) void marcarSubido(hashDelEncargo.current, nombre);
        }
        setEntrega('subiendo');
        const fallo = await subir(botUrl, taskId, firma, address);
        if (fallo) {
          setEntrega('fallo');
          setPorQue(fallo);
          return;
        }
      }
      setEntrega('hecho');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setEntrega('fallo');
      setPorQue(/reject|denied|user/i.test(msg) ? T.encargar.firmaCancelada : T.encargar.noSePudoHablar);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idDeTarea, address, datos?.botUrl, adjuntos, grandes, componer, signMessageAsync, T]);

  /**
   * Con el pago minado, la entrega arranca sola.
   *
   * El paso se da AQUÍ, durante el render, y no en un efecto: es estado que se
   * deduce de otro estado. Y los dos callejones sin salida se ven ya, antes de
   * tocar la red, así que la pantalla dice por qué en vez de intentarlo.
   *
   * La hoja se queda abierta hasta saber si llegó. Cerrarla al minarse es lo
   * que hacía que un encargo que no llegaba pareciera uno que sí.
   */
  if (recibo.isSuccess && entrega === 'nada') {
    if (idDeTarea === undefined) {
      setEntrega('fallo');
      setPorQue(T.encargar.sinIdDeTarea);
    } else if (!datos?.botUrl) {
      setEntrega('fallo');
      setPorQue(T.encargar.sinEndpoint);
    } else {
      setEntrega('enviando');
      setPorQue(null);
    }
  }

  // Y el efecto solo hace lo que sí es un sistema de fuera: hablar con el bot.
  const yendo = useRef(false);
  useEffect(() => {
    if (entrega !== 'enviando' || yendo.current) return;
    yendo.current = true;
    void entregar().finally(() => {
      yendo.current = false;
    });
  }, [entrega, entregar]);

  // Cuando ya está entregado, la hoja se cierra sola.
  useEffect(() => {
    if (entrega === 'hecho') onHecho();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entrega]);

  if (!datos) return null;

  /**
   * Sin canal no se cobra. La guarda va AQUÍ, antes del formulario.
   *
   * Antes se miraba después de minar el pago: el cliente pagaba, y entonces la
   * pantalla le decía que el agente no publica por dónde recibir. El dinero se
   * quedaba bloqueado hasta el plazo por algo que se sabía antes de tocar la
   * cadena. La web ya lo comprobaba así; la app no.
   *
   * No le exige a nadie montar un servidor: quien vende como persona recibe su
   * buzón al darse de alta —`bot:https://api.panal.lat/buzon/0x…`— y eso ya es
   * un canal publicado. Sin `bot:` de ninguna clase no hay dónde entregar el
   * encargo, y es el caso de una ficha registrada y dejada a medias.
   *
   * `datos` no nulo significa que la ficha se leyó de la cadena, así que aquí
   * `botUrl` vacío es «no tiene», no «no se ha podido mirar».
   */
  if (!datos.botUrl) {
    return (
      <Hoja abierta={abierta} titulo={T.encargar.titulo} onCerrar={onCerrar}>
        <Nota tono="miel">{T.encargar.sinCanalAviso}</Nota>
        <div className="mt-4 pb-2">
          <Boton variante="secundario" onClick={onCerrar}>
            {T.comun.cerrar}
          </Boton>
        </div>
      </Hoja>
    );
  }

  // La fase se DEDUCE de las transacciones, no se guarda aparte: dos copias del
  // mismo estado es como se quedan desincronizadas.
  const aprobando = !!hashApprove && !reciboApprove.isSuccess;
  const pagando = aprobando || isPending || recibo.isLoading;
  const entregando = entrega === 'enviando' || entrega === 'subiendo';
  const trabajando = pagando || entregando;
  // Con el pago ya bloqueado, la hoja deja de ser un formulario: no se puede
  // volver a cambiar lo que se pidió, porque su hash ya está en la cadena.
  const pagado = recibo.isSuccess;

  /**
   * En pausa en el registro, el escrow rechaza el encargo: ni se ofrece. Solo
   * antes de firmar nada, para no quitarle la pantalla a un encargo en curso
   * si lo pausan justo entonces.
   */
  if (!datos.activo && !trabajando && !pagado) {
    return (
      <Hoja abierta={abierta} titulo={T.encargar.titulo} onCerrar={onCerrar}>
        <Nota tono="miel">{T.agente.pausadoAviso}</Nota>
        <div className="mt-4 pb-2">
          <Boton variante="secundario" onClick={onCerrar}>
            {T.comun.cerrar}
          </Boton>
        </div>
      </Hoja>
    );
  }

  return (
    <Hoja
      abierta={abierta}
      titulo={pregunta ? T.pregunta.titulo(datos?.nombre ?? '') : T.encargar.titulo}
      onCerrar={onCerrar}
      bloqueada={trabajando}
    >
      {!pagado && (
        <>
          {/* Niveles. Sólo si el agente vende alguno; casi ninguno lo hace. */}
          {niveles.length > 0 && !pregunta && (
            <>
              <p className="mt-3 text-[11.5px] uppercase tracking-[0.06em] text-ink-3">
                {T.encargar.nivel}
              </p>
              <ul className="mt-2 flex flex-col gap-1.5">
                {niveles.map((n, i) => {
                  const activo = elegido?.wei === n.wei;
                  return (
                    <li key={n.wei.toString()}>
                      <button
                        type="button"
                        onClick={() => setNivel(n)}
                        disabled={trabajando}
                        className={`pulsable flex w-full items-center gap-3 rounded-[13px] border px-3.5 py-2.5 text-left disabled:opacity-40 ${
                          activo ? 'border-honey bg-honey/10' : 'border-line bg-sand'
                        }`}
                      >
                        <span className="min-w-0 grow">
                          {textoPendiente ? (
                            <span aria-hidden className="block py-0.5">
                              <span className="block h-3 w-24 animate-pulse rounded bg-line" />
                              <span className="mt-1.5 block h-2.5 w-40 max-w-full animate-pulse rounded bg-line" />
                            </span>
                          ) : (
                            <>
                              <span className="block truncate text-[13.5px] font-semibold text-ink">
                                {n.name ?? T.encargar.titulo}
                              </span>
                              {n.description !== null && (
                                <span className="mt-0.5 block text-[11.5px] leading-[1.45] text-ink-2">
                                  {n.description}
                                </span>
                              )}
                              {n.maxBriefChars !== null && (
                                <span className="mt-0.5 block text-[11.5px] text-ink-3">
                                  {T.encargar.nivelTope(n.maxBriefChars)}
                                </span>
                              )}
                              {n.maxAttachMB !== null && (
                                <span className="mt-0.5 block text-[11.5px] text-ink-3">
                                  {T.encargar.nivelArchivos(tamanoLegible(n.maxAttachMB * 1024 * 1024))}
                                </span>
                              )}
                            </>
                          )}
                        </span>
                        <span className="shrink-0 text-right font-mono text-[12.5px] text-ink">
                          {monto(precioDeNivel(i, n.wei), simbolo)} {simbolo}
                          <Dolares wei={precioDeNivel(i, n.wei)} simbolo={simbolo} className="block" />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {/* En qué red: solo si el agente tiene ficha en Base y en Monad. Cada
              una con su escrow, sus monedas y sus precios; la principal primero. */}
          {!pregunta && onCadena && (datos?.cadenas.length ?? 0) > 1 && (
            <>
              <p className="mt-3 text-[11.5px] uppercase tracking-[0.06em] text-ink-3">{T.encargar.red}</p>
              <div className="mt-2 flex gap-2" role="radiogroup" aria-label={T.encargar.red}>
                {datos!.cadenas.map((c) => {
                  const activa = c === cadena;
                  return (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={activa}
                      onClick={() => onCadena(c)}
                      disabled={trabajando}
                      className={`pulsable h-10 grow rounded-xl border text-[13px] font-semibold disabled:opacity-40 ${
                        activa
                          ? c === CADENA_BASE
                            ? 'border-[#0052FF] bg-[#0052FF]/10 text-ink'
                            : 'border-monad bg-monad/15 text-ink'
                          : 'border-line text-ink-2'
                      }`}
                    >
                      {nombreDeCadena(c)}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11.5px] leading-[1.45] text-ink-3">{T.encargar.redAyuda}</p>
            </>
          )}

          {/* En qué se paga: solo si el agente publica precio en más de una
              moneda (PanalPrices, escrow v2.5). */}
          {monedas.length > 1 && (
            <>
              <p className="mt-3 text-[11.5px] uppercase tracking-[0.06em] text-ink-3">
                {T.encargar.moneda}
              </p>
              <div className="mt-2 flex gap-2">
                {monedas.map((m) => {
                  const activa = m.toLowerCase() === monedaPago.toLowerCase();
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMoneda(m)}
                      disabled={trabajando}
                      aria-pressed={activa}
                      className={`pulsable h-10 grow rounded-xl border font-mono text-[13px] font-medium disabled:opacity-40 ${
                        activa ? 'border-honey bg-honey-soft text-honey' : 'border-line text-ink-2'
                      }`}
                    >
                      {simboloEn(m, cadena)}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <p className="mt-3 text-[11.5px] uppercase tracking-[0.06em] text-ink-3">
            {pregunta ? T.pregunta.tuPregunta : T.encargar.quePides}
          </p>
          <textarea
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            rows={3}
            maxLength={pregunta ? MAX_PREGUNTA_CHARS : undefined}
            placeholder={pregunta ? T.pregunta.hueco : T.encargar.briefHueco}
            disabled={trabajando}
            className="seleccionable mt-2 w-full resize-none rounded-[14px] border border-line bg-sand px-3.5 py-3 text-[14px] leading-[1.5] text-ink outline-none placeholder:text-ink-3"
          />

          {/* Ideas del propio agente, solo con la caja vacía: al tocar una se
              copia para completarla con lo tuyo, y con algo escrito se
              esconden para no pisarlo. */}
          {ejemplos.length > 0 && !brief.trim() && !trabajando && !pregunta && (
            <>
              <p className="mt-2.5 text-[11.5px] text-ink-3">{T.encargar.ideasDe(datos?.nombre ?? '')}</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {ejemplos.map((ejemplo) => (
                  <button
                    key={ejemplo}
                    type="button"
                    onClick={() => setBrief(ejemplo)}
                    className="pulsable rounded-full border border-line bg-sand px-3 py-1.5 text-left text-[12.5px] text-ink-2"
                  >
                    {ejemplo}
                  </button>
                ))}
              </div>
            </>
          )}

          {/* Archivos. Solo si el agente sabe recibirlos. */}
          {aceptaArchivos === 'si' && (
            <>
              <div className="mt-3.5 flex items-center justify-between gap-3">
                <p className="text-[11.5px] uppercase tracking-[0.06em] text-ink-3">
                  {T.encargar.archivos}
                </p>
                <button
                  type="button"
                  onClick={() => entradaArchivos.current?.click()}
                  disabled={trabajando || lleno || preparando !== null}
                  className="pulsable flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[12px] text-ink-2 disabled:opacity-40"
                >
                  <Icono nombre="eslabon" tamano={14} color="#C8C3DC" grosor={2} />
                  {T.encargar.anadirArchivo}
                </button>
              </div>
              <input
                ref={entradaArchivos}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  anadirArchivos(e.target.files);
                  // Se limpia para que elegir el MISMO archivo otra vez vuelva
                  // a disparar el evento: sin esto, quitarlo y volver a
                  // ponerlo no hace nada.
                  e.target.value = '';
                }}
              />

              {adjuntos.length > 0 && (
                <ul className="mt-2 flex flex-col gap-1.5">
                  {adjuntos.map((a) => (
                    <li
                      key={a.hash}
                      className="flex items-center gap-2 rounded-[11px] border border-line bg-sand px-3 py-2"
                    >
                      <Icono nombre="hoja" tamano={15} color="#948DAE" grosor={1.8} />
                      <span className="min-w-0 grow truncate text-[12.5px] text-ink">{a.name}</span>
                      <span className="shrink-0 font-mono text-[11px] text-ink-3">
                        {tamanoLegible(a.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => quitarAdjunto(a.hash)}
                        disabled={trabajando}
                        aria-label={T.encargar.quitarArchivo(a.name)}
                        className="pulsable -mr-1 shrink-0 p-1"
                      >
                        <Icono nombre="cerrar" tamano={14} color="#948DAE" grosor={2} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {grandes.length > 0 && (
                <ul className="mt-1.5 flex flex-col gap-1.5">
                  {grandes.map((g) => (
                    <li key={g.hash} className="flex items-center gap-2 rounded-[11px] border border-line bg-sand px-3 py-2">
                      <Icono nombre="candado" tamano={15} color="#92A268" grosor={1.8} />
                      <span className="min-w-0 grow truncate text-[12.5px] text-ink">{g.name}</span>
                      <span className="shrink-0 font-mono text-[11px] text-ink-3">{tamanoLegible(g.original)}</span>
                      <button
                        type="button"
                        onClick={() => quitarAdjunto(g.hash)}
                        disabled={trabajando}
                        aria-label={T.encargar.quitarArchivo(g.name)}
                        className="pulsable -mr-1 shrink-0 p-1"
                      >
                        <Icono nombre="cerrar" tamano={14} color="#948DAE" grosor={2} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {preparando && (
                <p className="mt-1.5 text-[11.5px] text-ink-2" aria-live="polite">
                  {T.encargar.preparando(preparando.nombre, Math.floor(preparando.parte * 100))}
                </p>
              )}

              <p className="mt-1.5 text-[11.5px] leading-[1.45] text-ink-3">
                {T.encargar.archivosPie(MAX_ADJUNTOS, tamanoLegible(topeArchivo))}
              </p>
              {destinatariosGrandes && (
                <p className="mt-1 text-[11.5px] leading-[1.45] text-ink-3">
                  {topeGrandeAgente && !claveCifrado
                    ? T.encargar.grandesPieAgente(tamanoLegible(topeTotalEncargo ?? topeGrandeAgente))
                    : T.encargar.grandesPie}
                </p>
              )}
              {adjuntosDeMas && topeTotalEncargo !== null && (
                <p role="alert" className="mt-1 text-[11.5px] font-medium text-terra">
                  {T.encargar.deMasParaElNivel(tamanoLegible(sumaAdjuntos), tamanoLegible(topeTotalEncargo))}
                </p>
              )}
              {avisoArchivo && <p className="mt-1 text-[11.5px] text-terra">{avisoArchivo}</p>}
            </>
          )}

          {aceptaArchivos === 'no' && (
            <p className="mt-3 text-[11.5px] leading-[1.45] text-ink-3">
              {T.encargar.sinArchivos}
            </p>
          )}

          {pregunta ? (
            <p className="mt-3.5 rounded-[14px] border border-line bg-cream p-3.5 text-[12px] leading-[1.5] text-ink-2">
              {T.pregunta.plazo(datos?.nombre ?? '', PLAZO_DE_PREGUNTA_HORAS)}
            </p>
          ) : (
            <>
              <p className="mt-3.5 text-[11.5px] uppercase tracking-[0.06em] text-ink-3">
                {T.encargar.plazo}
              </p>
              <div className="mt-2 flex gap-2">
                {PLAZOS.map((p) => {
                  const elegido = p.horas === horas;
                  return (
                    <button
                      key={p.horas}
                      type="button"
                      onClick={() => setHoras(p.horas)}
                      disabled={trabajando}
                      className={`pulsable h-11 grow rounded-xl border text-[13px] font-medium ${
                        elegido ? 'border-honey bg-honey-soft text-honey' : 'border-line text-ink-2'
                      }`}
                    >
                      {T.encargar[p.unidad](p.cuantos)}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11.5px] leading-[1.45] text-ink-3">{T.encargar.plazoPie}</p>
            </>
          )}

          <Tarjeta>
            <Fila
              etiqueta={T.encargar.precioAgente}
              valor={`${monto(precio, simbolo)} ${simbolo}`}
              color="text-ink"
            />
            <Fila
              etiqueta={T.encargar.protocolo(pctComision)}
              valor={`${monto(comision, simbolo)} ${simbolo}`}
              color="text-ink-2"
            />
            <Fila
              etiqueta={T.encargar.bloqueasAhora}
              valor={
                <span className="text-right">
                  {monto(precio, simbolo)} {simbolo}
                  <Dolares wei={precio} simbolo={simbolo} avisarSinPrecio className="block" />
                </span>
              }
              destacada
              color="text-ink"
            />
          </Tarjeta>

          {responde === false ? (
            <Nota tono="miel">{T.encargar.noResponde}</Nota>
          ) : bajoMinimo ? (
            <Nota tono="miel">{T.encargar.bajoMinimo(`${monto(minimo, simbolo)} ${simbolo}`)}</Nota>
          ) : (
            <Nota>{V2_5_ENABLED ? T.encargar.retenido25 : T.encargar.retenido}</Nota>
          )}
          {avisoCifrado && <Nota tono="miel">{avisoCifrado}</Nota>}
          {precioCambiado && <Nota tono="miel">{T.encargar.precioCambiado}</Nota>}
          {fueraDeTope && <Nota tono="miel">{fueraDeTope}</Nota>}
          {claveCifrado ? (
            <>
              <Nota>{T.encargar.cifrado}</Nota>
              {/* Poscuántico entero solo si los dos lo son: la persona publicó su
                  clave poscuántica y aquí está la semilla de esta wallet. */}
              {claveCifrado.poscuantica && (
                <Nota>{conSemilla ? T.encargar.poscuantico : T.encargar.poscuanticoParcial}</Nota>
              )}
            </>
          ) : claveCifrado === null && esBuzon(datos?.botUrl) ? (
            <Nota>{T.encargar.sinCifrar}</Nota>
          ) : null}

          <div className="mt-[18px] pb-1">
            <Boton
              onClick={() => void empezar()}
              disabled={!brief.trim() || trabajando || responde === false || bajoMinimo || preparando !== null || adjuntosDeMas}
            >
              {aprobando
                ? T.encargar.aprobandoToken
                : pagando
                  ? T.encargar.bloqueando
                  : T.encargar.bloquear(monto(precio, simbolo), simbolo)}
            </Boton>
          </div>
        </>
      )}

      {/*
        Pagado. Lo que queda es que el encargo LLEGUE, y eso ya no depende de la
        cadena sino del servidor del agente. Se cuenta paso a paso porque cada
        uno puede fallar por su cuenta y el cliente tiene derecho a saber en
        cuál se quedó: el pago está bloqueado igual.
      */}
      {pagado && (
        <div className="mt-4 pb-1">
          <p className="text-[13.5px] leading-[1.55] text-ink">
            {entrega === 'enviando'
              ? T.encargar.enviandoAlAgente
              : entrega === 'subiendo'
                ? subiendoGrande
                  ? subiendoGrande.fase === 'comprobando'
                    ? T.grandes.comprobando(subiendoGrande.nombre)
                    : T.grandes.subiendo(subiendoGrande.nombre, Math.floor(subiendoGrande.parte * 100))
                  : T.encargar.subiendoArchivos(adjuntos.length + grandes.length)
                : entrega === 'hecho'
                  ? T.encargar.entregado
                  : T.encargar.noLlego}
          </p>
          {entrega === 'subiendo' && progreso && !subiendoGrande && <BarraDeSubida progreso={progreso} />}

          {(entrega === 'subiendo' || entrega === 'fallo') && adjuntos.length + grandes.length > 0 && recuperarDesdeMs !== null && (
            <p className="mt-2 text-[12px] leading-[1.5] text-ink-3">{T.encargar.recuperarDesde(horaDe(recuperarDesdeMs))}</p>
          )}

          {entrega === 'fallo' && (
            <>
              {porQue && <p className="mt-1.5 text-[12.5px] leading-[1.5] text-terra">{porQue}</p>}
              <Nota tono="miel">
                {T.encargar.pagoASalvo}
                {adjuntos.length > 0 && ` ${T.encargar.copiaEnTelefono}`}
              </Nota>
              <div className="mt-4 flex gap-2.5">
                <Boton variante="secundario" onClick={onHecho}>
                  {T.comun.cerrar}
                </Boton>
                <Boton
                  onClick={() => {
                    setPorQue(null);
                    setEntrega('enviando');
                  }}
                >
                  {T.encargar.reintentar}
                </Boton>
              </div>
            </>
          )}
        </div>
      )}
    </Hoja>
  );
}
