import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAccount, useSignMessage, useSwitchChain, useWriteContract } from 'wagmi';
import { useRecibo } from '~/lib/usarRecibo';
import { erc20Abi, formatUnits, keccak256, parseEventLogs, toBytes, type Address, type Hex } from 'viem';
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
import { CADENA_BASE, LARGE_FILE_THRESHOLD, REVISION_POR_DEFECTO_S, idDeBase, idDelV2_5, panalEscrowV2_5Abi, panalPricesAbi, type Destinatario } from '@panal/sdk';
import {
  importeEn,
  minimoDelEscrowV2_5,
  monedasParaContratar,
  tiemposDeEncargo,
  type DatosDelAgente,
  type PreciosPorMoneda,
} from '@/lib/monedasDeContratacion';
import { saveTaskBrief, saveTaskSobre } from '@/lib/taskBriefs';
import { clavePublicaDe, firmaSiempreIgual, miDestinatario, nombreEnBuzon, tengoSemilla } from '@/lib/cifrado';
import { cifradoDeQuienTrabaja, type CifradoDeQuienTrabaja } from '@/lib/cifradoDeQuienTrabaja';
import { firmaFijaConocida } from '@/lib/wallets';
import { ID_LLAVERO } from '~/lib/conector';
import { respondeElAgente } from '@/lib/reachability';
import { permitirEncargo } from '~/lib/signingPolicy';
import { useComisionBps } from '@/hooks/useComisionBps';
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
import { hashQuizaEnviado } from '@/lib/esperarRecibo';
import AvisoDeCuenta from '~/componentes/AvisoDeCuenta';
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
import Hoja, { Boton, Nota } from '~/componentes/Hoja';
import Dolares from '~/componentes/Dolares';
import RebajaDePrecio from '~/componentes/Rebaja';
import { useRebajasAqui } from '~/lib/usarRebajas';
import Icono from '~/componentes/Icono';
import { Acciones, Avance, Casilla, ElegirRed, FilaDeArchivo, HuecoDeArchivos, Problema } from '~/componentes/PiezasDeHoja';
import Segmentos from '~/componentes/Segmentos';
import VistoBueno from '~/componentes/VistoBueno';
import { ahoraS } from '~/componentes/tablon/util';
import { decimalesDeSimbolo, horaDe, monto } from '~/lib/formato';
import { etiquetaIdioma, useIdioma, useTextos } from '~/i18n/idiomas';
import { useAvisoDeRecibo } from '~/lib/tostada';
import { COLOR } from '~/lib/colores';
import { vibrar } from '~/lib/tacto';
import Frase from '~/componentes/Frase';
import { llana } from '~/lib/frase';
import { Marca, OpcionMoneda } from '~/componentes/Opciones';
import Pieza, { Abeja } from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { Escena } from '~/componentes/Vacio';
import { colorDeMoneda } from '~/lib/colorDeMoneda';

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
  const rebajaDe = useRebajasAqui();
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
   * Si el encargo puede ir cifrado y para quién: una persona, con que haya
   * publicado su clave; un agente con servidor propio, si además su ficha dice
   * que sabe abrirlo. `null` mientras se pregunta. «No se pudo comprobar» no es
   * un «no»: se dice, y no se paga hasta que se vuelve a mirar o se decide
   * mandarlo sin cifrar (ver src/lib/cifradoDeQuienTrabaja.ts).
   */
  const [cifrado, setCifrado] = useState<CifradoDeQuienTrabaja | null>(null);
  /** Lo mismo, para quien paga antes de que conteste: se espera la respuesta. */
  const cifradoPedido = useRef<Promise<CifradoDeQuienTrabaja> | null>(null);
  /** Quien recibe acepta cifrado, pero de este lado no se pudo preparar. */
  const [sinCifrado, setSinCifrado] = useState<'fallo' | 'wallet' | null>(null);
  /** Decidido a propósito: mandarlo sin cifrar. */
  const [enClaroAPosta, setEnClaroAPosta] = useState(false);
  const [vueltaCifrado, setVueltaCifrado] = useState(0);
  const cajaCifrado = useRef<HTMLDivElement>(null);
  /** Si en este teléfono está la semilla poscuántica de la wallet abierta (12 palabras). */
  const [conSemilla, setConSemilla] = useState(false);
  /**
   * La clave de quien contrata, si ya la publicó. Se pide al abrir para que
   * pagar no espere a nada: con una wallet de fuera, una firma que no nace del
   * toque se puede perder.
   */
  const [miClavePublicada, setMiClavePublicada] = useState<Destinatario | null>(null);
  /** Por qué no se pudo preparar el cifrado, antes de pagar nada. */
  const [avisoCifrado, setAvisoCifrado] = useState<string | null>(null);
  /** El encargo ya preparado —cifrado o no— al pulsar, antes de firmar ningún pago. */
  const preparado = useRef<{ anclado: string; enClaro: string } | null>(null);

  const { address, connected } = useWallet();
  const { connector } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();
  const { writeContract, data: hashMandado, isPending, reset: olvidarPago } = useWriteContract();
  const { writeContract: aprobar, data: hashAprobado, reset: olvidarApprove } = useWriteContract();
  /**
   * Con la wallet del teléfono, si la red se corta justo al mandar no se sabe
   * si salió: se trata como mandada y se espera a la cadena.
   */
  const [pagoQuiza, setPagoQuiza] = useState<Hex | undefined>();
  const [approveQuiza, setApproveQuiza] = useState<Hex | undefined>();
  const hashTx = hashMandado ?? pagoQuiza;
  const hashApprove = hashAprobado ?? approveQuiza;
  // Los recibos, en la cadena del encargo: en la otra no existen.
  const recibo = useRecibo({ hash: hashTx, chainId: cadena });
  useAvisoDeRecibo(recibo, hashTx, cadena);
  const reciboApprove = useRecibo({ hash: hashApprove, chainId: cadena });
  useAvisoDeRecibo({ isSuccess: false, isError: reciboApprove.isError }, hashApprove, cadena);

  /**
   * El cerrojo: desde el primer toque hasta que algo diga que NO se pagó (la
   * persona no firmó, o la cadena lo revirtió). Entre el toque y la firma hay
   * lecturas de red, y sin él dos toques seguidos eran dos encargos pagados.
   */
  const cerrojo = useRef(false);
  const [empezado, setEmpezado] = useState(false);
  const echarCerrojo = (): void => {
    cerrojo.current = true;
    setEmpezado(true);
  };
  const soltarCerrojo = (): void => {
    cerrojo.current = false;
    setEmpezado(false);
  };
  const noSePago = recibo.isError || reciboApprove.isError;
  useEffect(() => {
    if (noSePago) soltarCerrojo();
  }, [noSePago]);
  /** El approve que, al confirmarse, da paso al encargo. Uno por intento. */
  const approveEnCurso = useRef<Hex | null>(null);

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
  const comisionBps = useComisionBps(monedaPago, cadena);
  /** El nivel elegido, por su posición: el i de cada lista de PanalPrices es el nivel i. */
  const nivelIdx = elegido && !pregunta ? Math.max(0, niveles.findIndex((n) => n.wei === elegido.wei)) : 0;
  const precioDeNivel = (i: number, wei: bigint): bigint => importeEn(datosMoneda, monedaPago, i, wei) ?? wei;
  /** Lo que se bloquea, en la moneda elegida. */
  const precio = importeEn(datosMoneda, monedaPago, nivelIdx, precioRegistro) ?? precioRegistro;
  // La comisión sale del precio, no se suma: bloqueas el precio y el agente
  // cobra menos. Se lee del contrato (`useComisionBps`).
  const bps = BigInt(comisionBps);
  const comision = (precio * bps) / 10_000n;
  const pctComision = (Number(bps) / 100).toLocaleString(etiquetaIdioma(), { maximumFractionDigits: 1 });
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

  /** ¿Recibe en el buzón de Panal? Si no, tiene su propio servidor. */
  const enBuzon = esBuzon(datos?.botUrl);
  /** Para quién se cifra; null si va en claro o todavía no se sabe. */
  const claveCifrado = cifrado?.clave && !enClaroAPosta ? cifrado.clave : null;
  /** Hay que decidir antes de pagar. */
  const cifradoPorDecidir = (cifrado?.estado === 'sinComprobar' || sinCifrado !== null) && !enClaroAPosta;

  /** Mirarlo otra vez, desde cero: lo que se decidió antes ya no vale. */
  const comprobarCifradoOtraVez = (): void => {
    setCifrado(null);
    setSinCifrado(null);
    setEnClaroAPosta(false);
    setVueltaCifrado((n) => n + 1);
  };

  /**
   * Un agente con servidor propio que acepta adjuntos GRANDES (su ficha lo
   * anuncia): hasta cuánto, y su clave para cifrárselos. Van cifrados siempre,
   * solo para él y directos a su servidor, aunque el encargo vaya en claro.
   */
  const topeGrandeAgente = datos?.botUrl && !enBuzon ? (capacidades?.maxGrandeBytes ?? null) : null;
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
  const claveParaGrandes = enBuzon ? claveCifrado : topeGrandeAgente && claveGrandesAgente?.poscuantica ? claveGrandesAgente : null;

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

  const yaLeido = !!datos;
  useEffect(() => {
    const botUrl = datos?.botUrl;
    if (!yaLeido) return;
    let vigente = true;
    // Sin endpoint no hay tarjeta que preguntar. Los niveles de la cadena se
    // ven igual: se derivan arriba y no dependen de que nadie conteste, que es
    // justo el motivo de haberlos subido ahí.
    const ficha = botUrl
      ? // En el idioma de la app: los niveles se llaman «Un archivo» o «El
        // repositorio», y quien tiene el teléfono en chino no lee eso.
        leerCapacidades(botUrl, 6_000, idioma)
      : null;
    void ficha?.then((leidas) => {
      if (vigente) setCapacidades(leidas);
    });
    // Y si se le puede mandar cifrado: en el buzón basta con su clave; con
    // servidor propio lo dice su ficha. Se guarda la promesa para quien pague
    // antes de que conteste.
    const cuenta = agente as Address;
    const enSuBuzon = esBuzon(botUrl);
    const pedido = (async (): Promise<CifradoDeQuienTrabaja> => {
      if (!botUrl) return { estado: 'no', clave: null };
      if (enSuBuzon) return cifradoDeQuienTrabaja({ cuenta, enBuzon: true });
      const clave = clavePublicaDe(cuenta);
      const cifra = (await ficha)?.cifra;
      return cifradoDeQuienTrabaja({ cuenta, enBuzon: false, clave, ...(cifra === undefined ? {} : { anuncia: cifra }) });
    })().catch((): CifradoDeQuienTrabaja => ({ estado: 'sinComprobar', clave: null }));
    cifradoPedido.current = pedido;
    void pedido.then((d) => {
      if (vigente) setCifrado(d);
    });
    return () => {
      vigente = false;
    };
  }, [yaLeido, datos?.botUrl, idioma, agente, vueltaCifrado]);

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
  const topeSinCifrar = Math.min(capacidades?.maxAdjuntoBytes ?? MAX_ADJUNTO_BYTES, MAX_ADJUNTO_BYTES);
  // Cifrado ocupa unos kB más, y el tope de quien recibe cuenta lo que le llega.
  const topeArchivo = claveCifrado ? Math.min(topeSinCifrar, LARGE_FILE_THRESHOLD) : topeSinCifrar;

  /**
   * Quien contrata, listo para cifrar también para sí. Con la clave ya
   * publicada no se firma nada. La wallet del teléfono firma siempre igual; con
   * una de fuera que no se conozca se comprueba, porque de su firma sale la
   * clave: si firma distinto cada vez, la entrega cifrada no se podría abrir, y
   * eso se dice ANTES de pagar.
   */
  const yoParaCifrar = useCallback(async (): Promise<Destinatario> => {
    const cuenta = address as Address;
    const firmar = (mensaje: string) => signMessageAsync({ message: mensaje });
    // La que se pidió al abrir, si es de ESTA cuenta: se pudo cambiar de wallet.
    const publicada =
      miClavePublicada?.cuenta.toLowerCase() === cuenta.toLowerCase() ? miClavePublicada : await clavePublicaDe(cuenta);
    if (!publicada && connector?.id !== ID_LLAVERO && !(await firmaFijaConocida(connector)) && !(await firmaSiempreIgual(cuenta, firmar))) {
      throw new WalletQueFirmaDistinto();
    }
    const yo = await miDestinatario(cuenta, firmar, publicada);
    setMiClavePublicada(yo);
    return yo;
  }, [address, connector, miClavePublicada, signMessageAsync]);

  /**
   * Para quién se cifran los adjuntos grandes al elegirlos: quien lo hará y
   * quien lo pide. Solo si quien recibe tiene buzón de Panal y clave publicada
   * (`claveCifrado`). La primera vez, quien pide publica su clave: las mismas
   * dos firmas que al pagar.
   */
  const destinatariosGrandes = useMemo(
    () =>
      claveParaGrandes && address
        ? enBuzon
          ? async () => [{ ...claveParaGrandes, cuenta: agente as Address }, await yoParaCifrar()]
          : // Al agente, solo para él: quien paga ya tiene el original, y una parte
            // para una clave clásica bastaría para abrir el archivo entero.
            async () => [{ ...claveParaGrandes, cuenta: agente as Address }]
        : null,
    [claveParaGrandes, enBuzon, address, agente, yoParaCifrar],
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
  const preparar = async (clave: Destinatario | null): Promise<{ anclado: string; enClaro: string }> => {
    if (!clave || !address) {
      // Un grande solo viaja cifrado: sin clave no hay cómo mandarlo. A un
      // agente con servidor propio el encargo va en claro, como siempre, y sus
      // grandes cifrados solo para él, con su clave poscuántica.
      if (grandes.length > 0) {
        if (enBuzon || !claveGrandesAgente?.poscuantica) {
          setAvisoArchivo(T.encargar.grandesOtraVez);
          throw new Error('grandes sin cifrado');
        }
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
    const suya = { ...clave, cuenta: agente as Address };
    const para = [suya, await yoParaCifrar()];
    const cifrados = adjuntos.map((a) => {
      const bytes = new Uint8Array(cifrarArchivo(a.bytes, para));
      const hash = keccak256(bytes);
      return { ...a, bytes, hash, size: bytes.byteLength };
    });
    archivosASubir.current = cifrados.map((c) => ({ name: nombreEnBuzon(c.hash), visible: c.name, bytes: c.bytes }));
    // Los grandes ya se cifraron al elegirlos: en el buzón, para estos dos; a un
    // agente con servidor propio, solo para él (ver `destinatariosGrandes`).
    const paraGrandes = claveDePara(enBuzon ? para : [suya]);
    if (grandes.some((g) => g.para !== paraGrandes)) {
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
    const siNoSePaga = {
      onError: (err: unknown) => {
        const quiza = hashQuizaEnviado(err);
        if (quiza) {
          setPagoQuiza(quiza);
          return;
        }
        // No se firmó: la copia sobra —son megas en el teléfono— y se puede repetir.
        void olvidarPendientes(taskHash);
        soltarCerrojo();
      },
    };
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

  /** Lleva a quien iba a pagar a donde se decide: puede quedar por debajo de lo que se ve. */
  const pedirQueDecida = (): void => {
    vibrar('error');
    setTimeout(() => cajaCifrado.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 120);
  };

  const empezar = async () => {
    if (cerrojo.current || !datos || !brief.trim()) return;
    echarCerrojo();
    // Lo de un intento anterior que no llegó a pagarse, fuera: su approve ya
    // confirmado dispararía este encargo antes de tiempo.
    approveEnCurso.current = null;
    olvidarPago();
    olvidarApprove();
    setPagoQuiza(undefined);
    setApproveQuiza(undefined);
    let firmando = false;
    try {
      firmando = await prepararYFirmar();
    } finally {
      if (!firmando) soltarCerrojo();
    }
  };

  /** `true` si se llegó a pedir la firma; `false` si algo lo paró antes. */
  const prepararYFirmar = async (): Promise<boolean> => {
    if (!datos) return false;
    // Primero, si va cifrado: con la respuesta aún en camino, se espera. Si no
    // se pudo comprobar, lo decide la persona, nunca la app.
    const comoVa = (await cifradoPedido.current) ?? { estado: 'sinComprobar' as const, clave: null };
    if (!enClaroAPosta && (comoVa.estado === 'sinComprobar' || sinCifrado !== null)) {
      pedirQueDecida();
      return false;
    }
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
        return false;
      }
    }
    setPrecioCambiado(false);
    // En Base, los topes del escrow: por encima, el contrato lo rechazaría con el gas ya gastado.
    const fuera = await comprobarTopes(cadena, monedaPago, precio, simbolo === 'ETH' ? 'ETH' : 'USDC').catch(() => null);
    if (fuera) {
      setFueraDeTope(T.encargar.fueraDeTope(`${monto(fuera.cabe, simbolo)} ${simbolo}`));
      return false;
    }
    setFueraDeTope(null);
    // La wallet, en la cadena del agente: el escrow de la otra es otro contrato.
    if (!(await ensureChain({ connected, chainId: null, switchChainAsync }, cadena))) {
      setAvisoCifrado(T.encargar.otraRed(nombreDeCadena(cadena)));
      return false;
    }
    // Antes de cualquier pago, y en el mismo toque: con un token son dos
    // transacciones, y la segunda no puede depender de una firma más.
    try {
      preparado.current = await preparar(enClaroAPosta ? null : comoVa.clave);
    } catch (err) {
      // Sin cifrado preparado no se paga: mandárselo en claro a quien publicó
      // su clave sería lo contrario de lo que pidió. Si es de este lado —el
      // buzón no guarda la clave, la wallet firma distinto—, la persona puede
      // decidir mandarlo sin cifrar.
      const msg = err instanceof Error ? err.message.split('\n')[0]! : '';
      if (msg.startsWith('grandes ')) return false; // ya lo dijo `preparar`
      if (/reject|denied|user/i.test(msg)) {
        setAvisoCifrado(T.encargar.firmaCancelada);
        return false;
      }
      setSinCifrado(err instanceof WalletQueFirmaDistinto ? 'wallet' : 'fallo');
      pedirQueDecida();
      return false;
    }
    setAvisoCifrado(null);
    if (!esToken) {
      crear();
      return true;
    }
    aprobar(
      {
        address: monedaPago,
        abi: erc20Abi,
        functionName: 'approve',
        args: [ESCROW, precio],
        chainId: cadena,
      },
      {
        onSuccess: (hash) => {
          approveEnCurso.current = hash;
        },
        onError: (err) => {
          const quiza = hashQuizaEnviado(err);
          if (!quiza) return soltarCerrojo();
          approveEnCurso.current = quiza;
          setApproveQuiza(quiza);
        },
      },
    );
    return true;
  };

  // Encadenado: en cuanto el approve se mina, se crea la tarea. `crear` solo
  // manda una transaccion —un sistema externo—, no toca estado de React.
  useEffect(() => {
    if (!reciboApprove.isSuccess || !hashApprove || approveEnCurso.current !== hashApprove) return;
    // Se gasta al usarlo: un approve da paso a UN encargo.
    approveEnCurso.current = null;
    crear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reciboApprove.isSuccess, hashApprove]);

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
    // Los grandes, con la misma firma y cifrados igual que al prepararlos.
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
      setPorQue(datos ? T.encargar.sinEndpoint : T.comun.fichaIlegible);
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
      <Hoja abierta={abierta} titulo={<Frase texto={T.encargar.titulo} />} onCerrar={onCerrar}>
        <Nota tono="miel">{T.encargar.sinCanalAviso}</Nota>
        <Acciones>
          <Boton variante="secundario" onClick={onCerrar}>
            {T.comun.cerrar}
          </Boton>
        </Acciones>
      </Hoja>
    );
  }

  // La fase se DEDUCE de las transacciones, no se guarda aparte: dos copias del
  // mismo estado es como se quedan desincronizadas.
  const aprobando = reciboApprove.isLoading;
  const pagando = !recibo.isSuccess && (empezado || aprobando || isPending || recibo.isLoading);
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
      <Hoja abierta={abierta} titulo={<Frase texto={T.encargar.titulo} />} onCerrar={onCerrar}>
        <Nota tono="miel">{T.agente.pausadoAviso}</Nota>
        <Acciones>
          <Boton variante="secundario" onClick={onCerrar}>
            {T.comun.cerrar}
          </Boton>
        </Acciones>
      </Hoja>
    );
  }

  return (
    <Hoja
      abierta={abierta}
      pieza={pregunta ? 'chat' : esBuzon(datos.botUrl) ? 'persona' : 'agente'}
      titulo={<Frase texto={pregunta ? T.pregunta.titulo(datos?.nombre ?? '') : T.encargar.titulo} />}
      onCerrar={onCerrar}
      bloqueada={trabajando}
    >
      {!pagado && (
        <>
          <AvisoDeCuenta cuenta={agente} soloMarca className="mb-3" />
          {/* Niveles. Sólo si el agente vende alguno; casi ninguno lo hace. */}
          {niveles.length > 0 && !pregunta && (
            <>
              <p className="etiqueta mt-1">{T.encargar.nivel}</p>
              <ul className="mt-2 flex flex-col gap-2.5" role="radiogroup" aria-label={T.encargar.nivel}>
                {niveles.map((n, i) => {
                  const activo = elegido?.wei === n.wei;
                  const rebaja = rebajaDe({
                    wallet: agente,
                    moneda: simbolo,
                    precio: Number(formatUnits(precioDeNivel(i, n.wei), decimalesDeSimbolo(simbolo))),
                    nivel: i,
                    niveles: niveles.length,
                  });
                  return (
                    <li key={n.wei.toString()}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={activo}
                        onClick={() => setNivel(n)}
                        disabled={trabajando}
                        className={`pulsable w-full p-4 text-left disabled:opacity-40 ${activo ? 'ficha-opcion ficha-opcion-puesta' : 'ficha-opcion'}`}
                      >
                        <span className="flex items-start gap-3">
                          <Marca puesta={activo} />
                          {textoPendiente ? (
                            <span aria-hidden className="block min-w-0 grow py-1">
                              <span className="block h-3 w-24 esqueleto rounded" />
                              <span className="mt-1.5 block h-2.5 w-40 max-w-full esqueleto rounded" />
                            </span>
                          ) : (
                            <span className="titulo-tarjeta block min-w-0 grow">{n.name ?? llana(T.encargar.titulo)}</span>
                          )}
                          <span className="shrink-0 text-right">
                            <span className="cifra block text-[21px] leading-[1.1]">
                              {monto(precioDeNivel(i, n.wei), simbolo)}{' '}
                              <span className="unidad" style={{ color: colorDeMoneda(simbolo) }}>
                                {simbolo}
                              </span>
                            </span>
                            {rebaja && <RebajaDePrecio rebaja={rebaja} simbolo={simbolo} className="mt-1.5 justify-end" />}
                            <Dolares wei={precioDeNivel(i, n.wei)} simbolo={simbolo} className="block" />
                          </span>
                        </span>
                        {!textoPendiente && n.description !== null && (
                          <span className="mt-1.5 block text-[13.5px] leading-[1.5] text-ink-2">{n.description}</span>
                        )}
                        {!textoPendiente && (n.maxBriefChars !== null || n.maxAttachMB !== null) && (
                          <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-3">
                            {n.maxBriefChars !== null && (
                              <span className="inline-flex items-center gap-1.5">
                                <Icono nombre="hoja" tamano={13} color={COLOR.mielClara} grosor={2.1} />
                                {T.encargar.nivelTope(n.maxBriefChars)}
                              </span>
                            )}
                            {n.maxAttachMB !== null && (
                              <span className="inline-flex items-center gap-1.5">
                                <Icono nombre="clip" tamano={13} color={COLOR.mielClara} grosor={2.1} />
                                {T.encargar.nivelArchivos(tamanoLegible(n.maxAttachMB * 1024 * 1024))}
                              </span>
                            )}
                          </span>
                        )}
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
              <ElegirRed
                className="mt-5"
                cadenas={datos!.cadenas}
                valor={cadena}
                etiqueta={T.encargar.red}
                onElegir={onCadena}
                disabled={trabajando}
              />
              <p className="mt-2 text-[12px] leading-[1.45] text-ink-3">{T.encargar.redAyuda}</p>
            </>
          )}

          {/* En qué se paga: solo si el agente publica precio en más de una
              moneda (PanalPrices, escrow v2.5). */}
          {monedas.length > 1 && (
            <>
              <p className="etiqueta mb-2 mt-5">{T.encargar.moneda}</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={T.encargar.moneda}>
                {monedas.map((m) => (
                  <OpcionMoneda
                    key={m}
                    simbolo={simboloEn(m, cadena)}
                    puesta={m.toLowerCase() === monedaPago.toLowerCase()}
                    onElegir={() => setMoneda(m)}
                    disabled={trabajando}
                    className="grow"
                  />
                ))}
              </div>
            </>
          )}

          <label className="etiqueta mt-5" htmlFor="encargo-texto">
            {pregunta ? T.pregunta.tuPregunta : T.encargar.quePides}
          </label>
          <textarea
            id="encargo-texto"
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            rows={4}
            maxLength={pregunta ? MAX_PREGUNTA_CHARS : undefined}
            placeholder={pregunta ? T.pregunta.hueco : T.encargar.briefHueco}
            disabled={trabajando}
            className="campo seleccionable mt-2 w-full resize-none px-4 py-3.5 text-[15px] leading-[1.55] text-ink"
          />

          {/* Ideas del propio agente, solo con la caja vacía: al tocar una se
              copia para completarla con lo tuyo, y con algo escrito se
              esconden para no pisarlo. */}
          {ejemplos.length > 0 && !brief.trim() && !trabajando && !pregunta && (
            <>
              <p className="mt-3 text-[12.5px] text-ink-3">{T.encargar.ideasDe(datos?.nombre ?? '')}</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {ejemplos.map((ejemplo) => (
                  <button
                    key={ejemplo}
                    type="button"
                    onClick={() => setBrief(ejemplo)}
                    className="pulsable ficha-opcion px-3.5 py-2.5 text-left text-[13px] leading-[1.45] text-ink-2"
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
              <p className="etiqueta mb-2 mt-5">{T.encargar.archivos}</p>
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

              <div className="flex flex-col gap-2">
                {adjuntos.map((a) => (
                  <FilaDeArchivo
                    key={a.hash}
                    nombre={a.name}
                    tamano={tamanoLegible(a.size)}
                    onQuitar={() => quitarAdjunto(a.hash)}
                    quitar={T.encargar.quitarArchivo(a.name)}
                    disabled={trabajando}
                  />
                ))}
                {grandes.map((g) => (
                  <FilaDeArchivo
                    key={g.hash}
                    grande
                    nombre={g.name}
                    tamano={tamanoLegible(g.original)}
                    onQuitar={() => quitarAdjunto(g.hash)}
                    quitar={T.encargar.quitarArchivo(g.name)}
                    disabled={trabajando}
                  />
                ))}
                {!lleno && (
                  <HuecoDeArchivos
                    texto={T.encargar.anadirArchivo}
                    onPulsar={() => entradaArchivos.current?.click()}
                    disabled={trabajando || preparando !== null}
                    cargando={preparando !== null}
                  />
                )}
              </div>
              {preparando && (
                <div className="mt-2" aria-live="polite">
                  <p className="text-[12.5px] text-ink-2">{T.encargar.preparando(preparando.nombre, Math.floor(preparando.parte * 100))}</p>
                  <Avance parte={preparando.parte} className="mt-1.5" />
                </div>
              )}

              <p className="mt-2 text-[12px] leading-[1.45] text-ink-3">
                {T.encargar.archivosPie(MAX_ADJUNTOS, tamanoLegible(topeArchivo))}
              </p>
              {destinatariosGrandes && (
                <p className="mt-1 text-[12px] leading-[1.45] text-ink-3">
                  {topeGrandeAgente
                    ? T.encargar.grandesPieAgente(tamanoLegible(topeTotalEncargo ?? topeGrandeAgente))
                    : T.encargar.grandesPie}
                </p>
              )}
              {adjuntosDeMas && topeTotalEncargo !== null && (
                <Problema className="mt-2.5">{T.encargar.deMasParaElNivel(tamanoLegible(sumaAdjuntos), tamanoLegible(topeTotalEncargo))}</Problema>
              )}
              {avisoArchivo && <Problema className="mt-2.5">{avisoArchivo}</Problema>}
            </>
          )}

          {aceptaArchivos === 'no' && (
            <p className="mt-3 text-[12.5px] leading-[1.45] text-ink-3">
              {T.encargar.sinArchivos}
            </p>
          )}

          {pregunta ? (
            <p className="pozo mt-4 px-4 py-3.5 text-[13px] leading-[1.55] text-ink-2">
              {T.pregunta.plazo(datos?.nombre ?? '', PLAZO_DE_PREGUNTA_HORAS)}
            </p>
          ) : (
            <>
              <p className="etiqueta mb-2 mt-5">{T.encargar.plazo}</p>
              <Segmentos
                etiqueta={T.encargar.plazo}
                valor={horas}
                onElegir={setHoras}
                disabled={trabajando}
                opciones={PLAZOS.map((p) => ({ valor: p.horas, texto: T.encargar[p.unidad](p.cuantos) }))}
              />
              <p className="mt-2 text-[12px] leading-[1.45] text-ink-3">{T.encargar.plazoPie}</p>
            </>
          )}

          {/* Lo que se va a bloquear, en grande: es la cifra que se firma. */}
          <div className="cuadro mt-5 !px-4 !pb-3.5 !pt-4">
            <div className="flex items-center gap-2">
              <div className="min-w-0 grow">
                <p className="text-[13px] font-semibold text-honey-clara">{T.encargar.bloqueasAhora}</p>
                <p className="cifra mt-0.5 break-words text-[34px] leading-[1.1]">
                  {monto(precio, simbolo)}{' '}
                  <span className="unidad" style={{ color: colorDeMoneda(simbolo) }}>
                    {simbolo}
                  </span>
                </p>
                <Dolares wei={precio} simbolo={simbolo} avisarSinPrecio className="mt-0.5 block" />
              </div>
              <Pieza nombre="garantia" tamano={96} className="-my-2 -mr-1.5" />
            </div>
            <dl className="mt-3 flex flex-col gap-1.5 border-t border-[rgba(183,168,252,.22)] pt-3 text-[13px] text-ink-2">
              <div className="flex items-baseline justify-between gap-3">
                <dt>{T.encargar.precioAgente}</dt>
                <dd className="shrink-0 font-semibold tabular-nums text-ink">
                  {monto(precio, simbolo)} {simbolo}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt>{T.encargar.protocolo(pctComision)}</dt>
                <dd className="shrink-0 font-semibold tabular-nums text-ink-2">
                  {monto(comision, simbolo)} {simbolo}
                </dd>
              </div>
            </dl>
          </div>

          {/* Lo que impide encargar o lo cambia, en miel; lo que lo protege, junto
              y con su icono: eran cuatro notas grises iguales y no se leían. */}
          {responde === false ? (
            <Nota tono="miel">{T.encargar.noResponde}</Nota>
          ) : (
            bajoMinimo && <Nota tono="miel">{T.encargar.bajoMinimo(`${monto(minimo, simbolo)} ${simbolo}`)}</Nota>
          )}
          {avisoCifrado && <Nota tono="miel">{avisoCifrado}</Nota>}
          {precioCambiado && <Nota tono="miel">{T.encargar.precioCambiado}</Nota>}
          {fueraDeTope && <Nota tono="miel">{fueraDeTope}</Nota>}
          {responde !== false && (
            <ul className="tarjeta mt-3.5 divide-y divide-[rgba(183,168,252,.14)] overflow-hidden text-[13px] leading-[1.5] text-ink-2 empty:hidden">
              {!bajoMinimo && <Garantia pieza="escudo">{V2_5_ENABLED ? T.encargar.retenido25 : T.encargar.retenido}</Garantia>}
              {claveCifrado && !cifradoPorDecidir ? (
                <>
                  <Garantia pieza="candado">{enBuzon ? T.encargar.cifrado : T.encargar.cifradoAgente}</Garantia>
                  {/* Poscuántico entero solo si los dos lo son: quien trabaja publicó su
                      clave poscuántica y aquí está la semilla de esta wallet. */}
                  {claveCifrado.poscuantica && (
                    <Garantia pieza="llave">{conSemilla ? T.encargar.poscuantico : T.encargar.poscuanticoParcial}</Garantia>
                  )}
                </>
              ) : cifrado?.estado === 'no' && datos?.botUrl ? (
                <Garantia pieza="aviso">{enBuzon ? T.encargar.sinCifrar : T.encargar.sinCifrarAgente}</Garantia>
              ) : null}
            </ul>
          )}
          {/* No se pudo comprobar, o de este lado no se pudo preparar: lo decide la persona. */}
          {(cifrado?.estado === 'sinComprobar' || sinCifrado !== null) && (
            <div ref={cajaCifrado} role="alert" className="tarjeta-terra mt-3.5 overflow-hidden">
              <p className="px-3.5 pt-3 text-[13px] leading-[1.5] text-ink-2">
                {sinCifrado === 'wallet'
                  ? T.encargar.cifradoWallet
                  : sinCifrado === 'fallo'
                    ? T.encargar.cifradoFallo
                    : T.encargar.cifradoSinComprobar}
              </p>
              <div className="px-3.5 pt-2.5">
                <Boton variante="secundario" onClick={comprobarCifradoOtraVez} disabled={trabajando}>
                  {T.encargar.cifradoOtraVez}
                </Boton>
              </div>
              <Casilla puesta={enClaroAPosta} onCambiar={setEnClaroAPosta} titulo={T.encargar.cifradoEnClaro} disabled={trabajando} />
            </div>
          )}

          <Acciones>
            <Boton
              onClick={() => void empezar()}
              disabled={!brief.trim() || trabajando || responde === false || bajoMinimo || preparando !== null || adjuntosDeMas}
              cargando={trabajando}
            >
              {aprobando
                ? T.encargar.aprobandoToken
                : pagando
                  ? T.encargar.bloqueando
                  : T.encargar.bloquear(monto(precio, simbolo), simbolo)}
            </Boton>
          </Acciones>
        </>
      )}

      {/*
        Pagado. Lo que queda es que el encargo LLEGUE, y eso ya no depende de la
        cadena sino del servidor del agente. Se cuenta paso a paso porque cada
        uno puede fallar por su cuenta y el cliente tiene derecho a saber en
        cuál se quedó: el pago está bloqueado igual.
      */}
      {pagado && (
        <div className="flex flex-col items-center pb-2 pt-1 text-center" role="status">
          {entrega === 'hecho' ? (
            <VistoBueno pieza="avion" />
          ) : entrega === 'fallo' ? (
            <Escena pieza="garantia" tamano={128} />
          ) : (
            <Abeja tamano={128} className="flotar my-3" />
          )}
          <p className="mt-4 max-w-[330px] text-pretty text-[16px] font-semibold leading-[1.45]">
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
          {entrega === 'subiendo' && subiendoGrande && subiendoGrande.fase !== 'comprobando' && (
            <Avance parte={subiendoGrande.parte} className="mt-4 w-full" />
          )}
          {entrega === 'subiendo' && progreso && !subiendoGrande && (
            <div className="w-full">
              <BarraDeSubida progreso={progreso} />
            </div>
          )}

          {(entrega === 'subiendo' || entrega === 'fallo') && adjuntos.length + grandes.length > 0 && recuperarDesdeMs !== null && (
            <p className="mt-3 text-[12.5px] leading-[1.5] text-ink-3">{T.encargar.recuperarDesde(horaDe(recuperarDesdeMs))}</p>
          )}

          {entrega === 'fallo' && (
            <>
              {porQue && <Problema className="mt-4 w-full text-left">{porQue}</Problema>}
              <div className="w-full text-left">
                <Nota tono="miel">
                  {T.encargar.pagoASalvo}
                  {adjuntos.length > 0 && ` ${T.encargar.copiaEnTelefono}`}
                </Nota>
              </div>
              <div className="mt-5 flex w-full gap-2.5">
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

/** Una cosa que protege a quien paga, con su dibujo. */
/** La wallet da una firma distinta cada vez: de ella no puede salir una clave de cifrado. */
class WalletQueFirmaDistinto extends Error {}

function Garantia({ pieza, children }: { pieza: NombrePieza; children: React.ReactNode }): React.ReactElement {
  return (
    <li className="flex items-center gap-3 px-3.5 py-3">
      <Pieza nombre={pieza} tamano={48} className="-my-1" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}
