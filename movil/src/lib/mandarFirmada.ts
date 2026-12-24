/**
 * Panal — mandar al nodo una transacción firmada aquí, sin repetirla nunca.
 *
 * El peor momento para un corte es justo después de que el nodo la acepte: la
 * transferencia ha salido y la respuesta no llega. Si eso se cuenta como «sin
 * red», el segundo intento es otra transferencia, con otro nonce.
 *
 * Firmar y mandar van separados, y eso lo arregla: el hash se conoce ANTES de
 * mandar, así que después de un corte se puede preguntar por él y volver a
 * mandar LA MISMA. Reenviar los mismos bytes no paga dos veces —mismo nonce,
 * mismo hash—; firmar otra vez, sí.
 *
 * Si ni así se sabe, se lanza `QuizaEnviada` con el hash. Quien llama la trata
 * como enviada y espera a la cadena; nunca vuelve a firmar.
 */
import { keccak256, type Hex, type WalletClient } from 'viem';
import { txAparece } from '@/lib/esperarRecibo';

/** Se firmó y se intentó mandar, y no se sabe si el nodo la tiene. */
export class QuizaEnviada extends Error {
  /** Lo busca `hashQuizaEnviado` por la cadena de causas: wagmi y viem envuelven el error. */
  readonly hashQuizaEnviado: Hex;
  constructor(hash: Hex, causa: unknown) {
    super(`la red se cortó al mandar ${hash}: puede haber salido`, { cause: causa });
    this.name = 'QuizaEnviada';
    this.hashQuizaEnviado = hash;
  }
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Todo lo que dice un error de viem, con sus causas. */
function textoDe(err: unknown): string {
  const partes: string[] = [];
  let e: unknown = err;
  for (let i = 0; i < 8 && e; i++) {
    if (e instanceof Error) partes.push(e.name, e.message, String((e as { details?: unknown }).details ?? ''));
    else partes.push(String(e));
    e = (e as { cause?: unknown }).cause;
  }
  return partes.join(' ').toLowerCase();
}

/** El nodo CONTESTÓ que ya la tiene. */
const YA_LA_TIENE = /already known|known transaction|already imported|transaction already exists/;
/**
 * El nodo CONTESTÓ que no la quiere, por algo de la transacción. Lo demás —un
 * corte, un 429, un 502, un límite— no dice nada de si entró.
 */
const LA_RECHAZA =
  /insufficient funds|exceeds the balance|insufficient balance|intrinsic gas|exceeds block gas|gas limit|underpriced|fee cap|max fee|nonce too (low|high)|nonce is too|invalid sender|invalid signature|chain ?id|reserve balance|oversized|not supported/;

interface Opciones {
  /** Para las pruebas. */
  pausaMs?: number;
}

/**
 * Prepara, firma y manda. Devuelve el hash en cuanto el nodo lo acepta o lo
 * conoce. Un rechazo del nodo sale tal cual: esa no salió y se puede corregir.
 */
export async function mandarFirmada(
  cliente: WalletClient,
  peticion: Record<string, unknown>,
  cadena: number,
  { pausaMs = 1_200 }: Opciones = {},
): Promise<Hex> {
  // Con el nonce y la tarifa puestos: hasta aquí, un fallo es que no se firmó.
  const preparada = await cliente.prepareTransactionRequest(peticion as never);
  const firmada = await cliente.signTransaction(preparada as never);
  const hash = keccak256(firmada as Hex);

  let ultimo: unknown;
  for (let intento = 0; intento < 4; intento++) {
    if (intento > 0) await dormir(pausaMs * intento);
    try {
      return await cliente.sendRawTransaction({ serializedTransaction: firmada as never });
    } catch (err) {
      ultimo = err;
      const texto = textoDe(err);
      if (YA_LA_TIENE.test(texto)) return hash;
      const visto = await txAparece(cadena, hash).catch(() => 'noSeSabe' as const);
      if (visto === 'si') return hash;
      // «nonce too low» en el primer intento es otra transacción por delante;
      // tras un corte puede ser ESTA, ya minada, que el nodo aún no enseña.
      if (LA_RECHAZA.test(texto) && !(intento > 0 && /nonce too low/.test(texto))) {
        if (intento === 0) throw err;
        // Ya se había intentado mandar antes: solo es un «no» si nadie la tiene.
        if (visto === 'no') throw err;
      }
    }
  }
  throw new QuizaEnviada(hash, ultimo);
}
