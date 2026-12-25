/**
 * Panal — la dirección a la que se va a mandar, mirada antes de firmar.
 *
 * Un envío no se deshace, así que casi todos los robos sin código malicioso se
 * hacen aquí: basta con que la persona mande a otra dirección creyendo que es la
 * buena. Lo que se mira, sin red y sin pantalla:
 *
 *   - QUE ESTÉ BIEN ESCRITA. Una dirección con mayúsculas y minúsculas lleva
 *     dentro su propia comprobación (EIP-55): con una letra cambiada, no cuadra.
 *   - QUE NO IMITE A OTRA. Se fabrican direcciones con el principio y el final de
 *     una con la que la víctima ya trata, y se le manda algo de nada desde ahí
 *     para que salga en su historial y la copie («address poisoning»). En
 *     pantalla, `0xc384…1Fe0` y su imitación se leen igual.
 *   - QUE SEA DE ALGUIEN. Mandar USDC al contrato de USDC, o MON a un contrato
 *     de Panal, es perderlo.
 *
 * Lo cuarto, si la cuenta lleva dentro un programa que se lleva lo que recibe,
 * hay que preguntárselo a la cadena: `useBarredor`.
 */
import { getAddress, isAddress, type Address } from 'viem';
import { BASE_MAINNET, MAINNET_ADDRESSES, NAMES_V1_MAINNET, REGISTRY_V2_MAINNET, V2_5_MAINNET, x402Currencies } from '@panal/sdk';

/** La dirección, o `null` si no lo es o si le han cambiado una letra. */
export function leerDireccion(texto: string): Address | null {
  const t = texto.trim();
  if (!isAddress(t, { strict: false })) return null;
  const letras = t.slice(2);
  // Toda en minúsculas o toda en mayúsculas no lleva comprobación, y vale.
  const mezcla = letras !== letras.toLowerCase() && letras !== letras.toUpperCase();
  if (mezcla && !isAddress(t)) return null;
  if (/^0+$/.test(letras)) return null;
  return getAddress(t.toLowerCase());
}

/** Contratos que no son de nadie: ni las monedas ni los de Panal reciben dinero así. */
const DE_NADIE: ReadonlySet<string> = new Set(
  [
    ...x402Currencies().map((c) => c.address),
    BASE_MAINNET.usdc,
    BASE_MAINNET.escrow,
    BASE_MAINNET.tablon,
    BASE_MAINNET.reputation,
    BASE_MAINNET.bans,
    BASE_MAINNET.prices,
    BASE_MAINNET.currencies,
    BASE_MAINNET.registry,
    BASE_MAINNET.names,
    MAINNET_ADDRESSES.registry,
    MAINNET_ADDRESSES.escrow,
    MAINNET_ADDRESSES.panalToken,
    MAINNET_ADDRESSES.names,
    MAINNET_ADDRESSES.tablon,
    REGISTRY_V2_MAINNET,
    NAMES_V1_MAINNET,
    V2_5_MAINNET.escrow,
    V2_5_MAINNET.tablon,
    V2_5_MAINNET.reputation,
    V2_5_MAINNET.bans,
    V2_5_MAINNET.prices,
    V2_5_MAINNET.usdc,
    V2_5_MAINNET.currencies,
  ]
    .filter((a): a is Address => typeof a === 'string' && !/^0x0+$/.test(a))
    .map((a) => a.toLowerCase()),
);

/** ¿Es el contrato de una moneda o uno de Panal? */
export function esContratoConocido(direccion: string): boolean {
  return DE_NADIE.has(direccion.trim().toLowerCase());
}

/**
 * La que se parece a esta, de las que ya conoces, o `null`.
 *
 * Tres letras iguales al principio y tres al final. Por casualidad pasa una vez
 * de cada dieciséis millones; quien lo hace adrede iguala cuatro o cinco por
 * lado. Si la dirección ES una de las conocidas, no hay nada que decir.
 */
export function parecidaA(destino: string, conocidas: Iterable<string>): Address | null {
  const d = destino.trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(d)) return null;
  let parecida: Address | null = null;
  for (const c of conocidas) {
    const k = c.trim().toLowerCase();
    if (k === d) return null;
    if (!parecida && /^0x[0-9a-f]{40}$/.test(k) && k.slice(2, 5) === d.slice(2, 5) && k.slice(-3) === d.slice(-3)) {
      parecida = getAddress(k);
    }
  }
  return parecida;
}

const CLAVE = 'panal:destinos';
const TOPE = 80;

/** A quién se le ha mandado ya desde este dispositivo, de la última a la primera. */
export function destinosConocidos(): string[] {
  try {
    const lista = JSON.parse(localStorage.getItem(CLAVE) ?? '[]') as unknown;
    return Array.isArray(lista) ? lista.filter((x): x is string => typeof x === 'string' && isAddress(x, { strict: false })) : [];
  } catch {
    return [];
  }
}

/** Un envío que salió bien: a partir de ahora, esa dirección es conocida. */
export function recordarDestino(direccion: string): void {
  const nueva = leerDireccion(direccion);
  if (!nueva) return;
  try {
    const resto = destinosConocidos().filter((x) => x.toLowerCase() !== nueva.toLowerCase());
    localStorage.setItem(CLAVE, JSON.stringify([nueva, ...resto].slice(0, TOPE)));
  } catch {
    /* sin sitio donde guardarla, no se compara con ella */
  }
}
