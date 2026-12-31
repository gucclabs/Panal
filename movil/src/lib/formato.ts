import { formatUnits } from 'viem';
import { etiquetaIdioma, textos } from '~/i18n/idiomas';

/**
 * Cuántos decimales necesita una cantidad para no mentir.
 *
 * ESTO ARREGLA UN FALLO DE VERDAD. Antes cada sitio elegía su número fijo y el
 * más repetido era CERO —`dinero(importe, 0)`— en la tarjeta del encargo, en el
 * botón de bloquear el dinero, en el de aprobar el pago y en los avisos del
 * teléfono. Con un encargo de 0,5 MON eso ponía «Bloquear 1 MON»: no es que se
 * viera feo, es que decía otra cantidad que la que se iba a firmar. Y con 0,4
 * ponía «Bloquear 0 MON».
 *
 * Por debajo de 1 hacen falta cuatro decimales: una comisión del 2,5 % sobre
 * 0,5 son 0,0125, y con dos saldría 0,01. De 1 en adelante bastan dos.
 *
 * NO hay un tramo «grande, sin decimales». Lo probé y lo quité: con él un
 * encargo de 1.284,5 salía como «1.285», medio MON de más en la pantalla donde
 * se firma. Da igual que la desviación relativa sea ridícula —medio MON es
 * medio MON— y ahorrar dos caracteres no compra nada.
 *
 * `minimumFractionDigits: 0` remata: 100 se escribe «100», no «100,00».
 */
function decimalesPara(n: number): number {
  return n >= 1 ? 2 : 4;
}

function escribir(n: number): string {
  return n.toLocaleString(etiquetaIdioma(), {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimalesPara(n),
  });
}

/** Los decimales de una moneda por su símbolo: 6 en USDC y AUSD, 18 en las demás. */
export function decimalesDeSimbolo(simbolo: string): number {
  const s = simbolo.replace('$', '').toUpperCase();
  return s === 'USDC' || s === 'AUSD' ? 6 : 18;
}

/**
 * Una cantidad de dinero en unidades mínimas, como la escribe un español y sin
 * redondearla a algo que no es.
 *
 * Nunca devuelve «0» para algo que no es cero: por debajo de lo que se puede
 * escribir dice «menos de», porque un cero delante de alguien que está a punto
 * de firmar es peor que un número largo.
 */
export function monto(wei: bigint | string, decimales: number | string = 18): string {
  // 18 en MON, $PANAL y GHO; 6 en USDC y AUSD. Se puede pasar el símbolo en
  // vez de los decimales: desde el escrow v2.5 (24-nov-2026) un encargo puede
  // ir en USDC, y con 18 un dólar salía como «<0,0001».
  const d = typeof decimales === 'string' ? decimalesDeSimbolo(decimales) : decimales;
  const n = Number(formatUnits(typeof wei === 'string' ? BigInt(wei) : wei, d));
  if (n === 0) return '0';
  if (n < 0.0001) return `<${separar('0', '0001')}`;
  return escribir(n);
}

/**
 * Lo mismo, pero para una COLUMNA de cifras.
 *
 * `monto` sigue el es-ES de Intl, que no agrupa los números de cuatro dígitos:
 * es lo correcto para una cantidad suelta y lo que recomienda la RAE. En una
 * cascada de cuentas produce esto:
 *
 *     Facturado           110.050
 *     Comisión de Panal   2188,75      ← se sale de la columna
 *     Tuyo                85.361,25
 *
 * Ahí el separador deja de ser ortografía y pasa a ser alineación, que es
 * justo el caso en que sí se pone. Solo para tablas: en un botón de firmar se
 * usa `monto`, que es el que decide toda la app.
 */
export function montoCuadro(wei: bigint | string, decimales: number | string = 18): string {
  const d = typeof decimales === 'string' ? decimalesDeSimbolo(decimales) : decimales;
  const n = Number(formatUnits(typeof wei === 'string' ? BigInt(wei) : wei, d));
  if (n === 0) return '0';
  if (n < 0.0001) return `<${separar('0', '0001')}`;
  return n.toLocaleString(etiquetaIdioma(), {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimalesPara(n),
    useGrouping: 'always',
  });
}

/**
 * «hace un momento», «17:42», «ayer», «mar».
 *
 * La bandeja necesita que la hora quepa en un hueco estrecho y que se entienda
 * de un vistazo; una fecha completa no cumple ni lo uno ni lo otro.
 */
export function cuando(ms: number, ahora = Date.now()): string {
  const seg = Math.floor((ahora - ms) / 1000);
  if (seg < 60) return textos().tiempo.ahora;
  const dia = new Date(ms);
  const hoy = new Date(ahora);
  const mismoDia = dia.toDateString() === hoy.toDateString();
  if (mismoDia) return dia.toLocaleTimeString(etiquetaIdioma(), { hour: '2-digit', minute: '2-digit' });
  const ayer = new Date(ahora - 86_400_000);
  if (dia.toDateString() === ayer.toDateString()) return textos().tiempo.ayer;
  if (seg < 7 * 86_400) return dia.toLocaleDateString(etiquetaIdioma(), { weekday: 'short' }).slice(0, 3);
  return dia.toLocaleDateString(etiquetaIdioma(), { day: '2-digit', month: '2-digit' });
}

/** Una espera corta, para leer de un vistazo: «30 s», «5 min». */
export function cuantoFalta(ms: number): string {
  const seg = Math.max(1, Math.ceil(ms / 1000));
  return seg < 60 ? `${seg} s` : `${Math.ceil(seg / 60)} min`;
}

/**
 * Lo que queda para que el escrow se libere solo.
 *
 * Existe porque callarse NO es neutral: a los tres días de la entrega
 * `autoRelease` lo cobra cualquiera y deja un 5 registrado. Si la app no
 * cuenta ese tiempo, no lo cuenta nadie.
 */
export const AUTO_RELEASE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Lo que queda de revisión. `revisionMs`: la del encargo en el escrow v2.5,
 * que la elige el cliente al contratar (24 h a 7 días); sin ella, las 72 h
 * del v2.
 */
export function restante(entregadoMs: number, ahora = Date.now(), revisionMs = AUTO_RELEASE_MS): string {
  const queda = entregadoMs + revisionMs - ahora;
  const T = textos().tiempo;
  if (queda <= 0) return T.yaSePuedeLiberar;
  const h = Math.floor(queda / 3_600_000);
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return T.dias(d, h - d * 24);
  }
  if (h >= 1) return T.horas(h);
  return T.minutos(Math.max(1, Math.floor(queda / 60_000)));
}

/**
 * Un precio en MON o en $PANAL, sin redondear a cero.
 *
 * `formatMon(x, 0)` —lo que se usaba— hace `toFixed(0)`, así que un agente que
 * cobra 0,5 MON por tarea salía en el mercado como «0 MON / tarea»: gratis. Y
 * no era un agente: eran cuatro de los cinco que hay, porque casi todos cobran
 * menos de 1.
 *
 * Los decimales dependen del tamaño, que es como se escriben los precios: tres
 * por debajo de 1 (0,005 tiene que poder verse), dos hasta 100, ninguno por
 * encima. Devuelve `null` cuando de verdad no hay precio, para que quien lo
 * pinta diga eso y no un número.
 */
export function precio(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n < 0.0001) return `<${separar('0', '0001')}`;
  return escribir(n);
}

/**
 * La cantidad EXACTA, sin redondear ni una cifra.
 *
 * Existe por un fallo que se vio en una foto: la pantalla de confirmar decía
 * «2,00 MON» cuando lo que se iba a firmar eran 1,995 —lo que deja el botón
 * «Todo» tras apartar el gas—. `monto` redondea a dos decimales de 1 en
 * adelante, que está bien para leer un precio y está MAL para lo último que
 * alguien mira antes de mandar dinero. Aquí no se redondea nada: se enseñan
 * todas las cifras que tenga.
 */
export function exacto(wei: bigint, decimales = 18): string {
  const [entera, decimal] = formatUnits(wei, decimales).split('.');
  return separar(entera!, decimal ?? '');
}

/**
 * Una dirección en grupos de cuatro.
 *
 * Es como se comprueba una dirección a ojo sin perder el sitio, y además
 * parte por los grupos al llegar al borde en vez de dejar una cifra suelta
 * en la línea siguiente.
 */
export function troceada(dir: string): string {
  return `0x ${dir.slice(2).replace(/(.{4})/g, '$1 ').trim()}`;
}

/**
 * Un saldo se lee de un vistazo o no se lee.
 *
 * Dos decimales para las cantidades normales; cuatro solo cuando con dos
 * saldría «0,00» teniendo algo, que es peor que un número largo: parece que no
 * tienes nada.
 *
 * SE CORTA, NO SE REDONDEA. `toLocaleString` redondea al más cercano, y eso
 * hacía que 1,995 MON se enseñaran como «2,00»: la pantalla decía que tienes
 * más de lo que tienes, y al escribir esa cifra saltaba un «no hay tanto» que
 * parece un fallo de la app. Un saldo puede quedarse corto; no puede pasarse.
 *
 * Los miles se agrupan a mano porque el español NO agrupa cuatro cifras por
 * defecto: sin eso, mil salía «1000,00» y diez mil «10.000,00», y los saldos
 * del llavero —uno debajo de otro, MON al lado de $PANAL— quedaban
 * desalineados justo donde hay que comparar dos cantidades de un vistazo.
 */
export function conDecimales(bruto: bigint, decimales: number): string {
  if (bruto === 0n) return '0';
  const [entera, decimal = ''] = formatUnits(bruto, decimales).split('.');
  const cuantos = Number(`${entera}.${decimal}`) < 0.01 ? 4 : 2;
  const cortada = decimal.slice(0, cuantos).padEnd(cuantos, '0');
  // Algo que existe pero no cabe ni en cuatro decimales no es un cero.
  if (entera === '0' && /^0+$/.test(cortada)) return `<${separar('0', '0001')}`;
  return separar(entera, cortada);
}

/**
 * Una cantidad con las cifras que de verdad dicen algo, para un cambio de
 * monedas: «188.994,27», «16,4477», «0,006078».
 *
 * `conDecimales` corta a dos decimales, y 0,0161 ETH salía «0,01»: un tercio
 * menos de lo que se iba a recibir. Aquí se cuentan cuatro cifras desde la
 * primera que no es cero. También se corta sin redondear: un «recibes al menos»
 * no puede pasarse. `haciaArriba` es para lo que se paga, que no puede quedarse
 * corto.
 */
export function cifras(bruto: bigint, decimales: number, haciaArriba = false): string {
  if (bruto === 0n) return '0';
  const partir = (x: bigint): [string, string] => {
    const [e, d = ''] = formatUnits(x, decimales).split('.');
    return [e!, d];
  };
  let [entera, decimal] = partir(bruto);
  const cuantos = entera !== '0' ? Math.max(2, 6 - entera.length) : decimal.search(/[1-9]/) + 4;
  if (haciaArriba && decimal.length > cuantos) {
    const paso = 10n ** BigInt(decimales - cuantos);
    [entera, decimal] = partir((bruto / paso + 1n) * paso);
  }
  return separar(entera, decimal.slice(0, cuantos).replace(/0+$/, ''));
}

/**
 * Pone los separadores del idioma a un número YA cortado.
 *
 * No se usa `toLocaleString` directamente porque redondearía, y el motivo de
 * cortar a mano era justo ese: un saldo no puede pasarse hacia arriba. Así que
 * el corte se hace con cadenas y los separadores se le piden a `Intl`, que es
 * quien sabe que el inglés escribe «1,000.00» donde el español «1.000,00».
 */
function separar(entera: string, decimal: string): string {
  const partes = new Intl.NumberFormat(etiquetaIdioma()).formatToParts(1000.1);
  const miles = partes.find((p) => p.type === 'group')?.value ?? '.';
  const coma = partes.find((p) => p.type === 'decimal')?.value ?? ',';
  // El separador de miles va desde la derecha, de tres en tres.
  const conMiles = entera.replace(/\B(?=(\d{3})+(?!\d))/g, miles);
  return decimal ? `${conMiles}${coma}${decimal}` : conMiles;
}

/**
 * «08:08» si es hoy; «17 dic, 08:08» si no. Para decir desde cuándo se puede
 * hacer algo, como recuperar el dinero de un encargo que no llegó.
 */
export function horaDe(ms: number, ahora = Date.now()): string {
  const d = new Date(ms);
  const hora = d.toLocaleTimeString(etiquetaIdioma(), { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date(ahora).toDateString()) return hora;
  return `${d.toLocaleDateString(etiquetaIdioma(), { day: 'numeric', month: 'short' })}, ${hora}`;
}

/** Megas con un decimal, en el idioma de la app: «4,2». */
export function megasDe(bytes: number): string {
  return (bytes / 1_048_576).toLocaleString(etiquetaIdioma(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}
