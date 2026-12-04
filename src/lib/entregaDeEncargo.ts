/**
 * Leer lo que te han pedido y entregar un encargo, por el buzón.
 *
 * Lo usan el panel de la web (`TasksSection`) y la hoja de entregar de la app:
 * es la parte que cifra, y cifrar en dos sitios con dos copias del mismo código
 * es la forma de que un día una de las dos cifre para quien no toca.
 *
 * Solo el buzón: firmar en la cadena (`acceptTask`, `deliverResult`) lo hace
 * quien llama, con `llamadaDeEscrow`, y DESPUÉS de esto. El orden importa: si
 * el envío falla no se ha anclado nada y se puede reintentar; al revés, el
 * cliente tendría una entrega anclada que no puede bajarse.
 */

import { keccak256, type Address } from 'viem';
import { cifrarArchivo, cifrarTexto, descifrarTexto, esTextoCifrado, type Destinatario } from '@panal/sdk';
import {
  credencialDeEncargo,
  credencialDeEntrega,
  dejarEntregaEnBuzon,
  descargarArchivoDelBuzon,
  leerEncargoDelBuzon,
  subirArchivoDeEntrega,
  urlDeBuzon,
  type Credencial,
} from '@/lib/botEndpoint';
import { clavePublicaDe, comoDestinatarioAqui, miClave, nombreEnBuzon, pedirPartesALaApp, abrirBytes } from '@/lib/cifrado';
import { appendFilesManifest, type DeliveredFile } from '@/lib/deliveredFiles';
import type { Adjunto } from '@/lib/adjuntos';
import { GrandesSinClave, credencialQueSeRenueva, subirGrandes, type Grande, type ProgresoDeArchivoGrande } from '@/lib/archivosGrandes';

type Firmar = (mensaje: string) => Promise<string>;

const CERO = '0x0000000000000000000000000000000000000000' as Address;

export interface LoPedido {
  /** `null`: no está en el buzón (el cliente no lo mandó, o se borró). */
  texto: string | null;
  cifrado: boolean;
  /** La misma firma abre los archivos que traiga: se guarda para no pedir otra. */
  cred: Credencial;
}

/**
 * Baja del buzón lo que le han pedido a esta cuenta, y lo descifra si va cifrado.
 *
 * Primero en su buzón; si no está, en el del tablón: un encargo cogido del
 * tablón se quedó bajo la dirección cero, donde esperaba cuando su cliente lo
 * publicó. La firma vale para los dos, así que mirar el segundo no cuesta otra.
 */
export async function leerLoPedido(p: { botUrl: string; taskId: bigint; yo: Address; firmar: Firmar }): Promise<LoPedido> {
  const cred = await credencialDeEncargo(p.taskId, p.firmar);
  const texto =
    (await leerEncargoDelBuzon(p.botUrl, p.taskId, p.yo, cred)) ??
    (await leerEncargoDelBuzon(urlDeBuzon(CERO), p.taskId, p.yo, cred).catch(() => null));
  if (texto !== null && esTextoCifrado(texto)) {
    // Cifrado para esta cuenta: se abre aquí, con su clave. El texto en claro
    // no sale del dispositivo.
    const clave = await miClave(p.yo, p.firmar);
    await pedirPartesALaApp(p.yo, [texto]);
    return { texto: descifrarTexto(texto, p.yo, clave), cifrado: true, cred };
  }
  return { texto, cifrado: false, cred };
}

/**
 * Baja un archivo que el cliente adjuntó al encargo, con la firma con que se
 * leyó (`LoPedido.cred`).
 *
 * El buzón comprueba los bytes contra el hash anunciado en el encargo, que
 * cuadra con el `taskHash` firmado al pagar. Cifrado, el archivo se guardó con
 * un nombre opaco y lo que baja son los bytes cifrados: se comprueban y luego
 * se abren aquí, con la clave de esta cuenta.
 */
export async function bajarArchivoDelEncargo(p: {
  botUrl: string;
  taskId: bigint;
  archivo: { name: string; size: number; hash: string; mime?: string };
  cifrado: boolean;
  cred: Credencial;
  yo: Address;
  firmar: Firmar;
}): Promise<Uint8Array<ArrayBuffer>> {
  const pedido = p.cifrado ? { ...p.archivo, name: nombreEnBuzon(p.archivo.hash) } : p.archivo;
  const bajado = new Uint8Array(await (await descargarArchivoDelBuzon(p.botUrl, p.taskId, pedido, p.yo, p.cred)).arrayBuffer());
  if (!p.cifrado) return bajado;
  return new Uint8Array(await abrirBytes(bajado, p.yo, p.firmar));
}

/**
 * Deja la entrega en el buzón: los archivos y el texto, con UNA firma.
 *
 * Cifrada si el cliente publicó su clave —para él y para quien entrega, que
 * tiene que poder releerla—; si no la publicó, como siempre. Devuelve el texto
 * que hay que anclar con `deliverResult`: el de la entrega con el manifiesto de
 * los archivos dentro (así el hash de cada archivo queda respaldado por la
 * cadena) y, si va cifrada, ya cifrado, que es lo que se guardó.
 */
export async function entregarEnBuzon(p: {
  botUrl: string;
  taskId: bigint;
  cliente: Address;
  yo: Address;
  texto: string;
  adjuntos: Adjunto[];
  /**
   * Los de más de 25 MB (`lib/archivosGrandes.ts`): van cifrados a R2, así que
   * solo se pueden entregar si el cliente publicó su clave.
   */
  grandes?: Grande[];
  alProgresar?: (p: { nombre: string; fase: ProgresoDeArchivoGrande['fase']; parte: number }) => void;
  firmar: Firmar;
}): Promise<string> {
  // Lleva la caducidad dentro: reusarla para todos los archivos no la alarga.
  // Con archivos grandes la subida puede durar más que la firma: entonces se
  // pide otra (`credencialQueSeRenueva`).
  const renovable = credencialQueSeRenueva(p.yo, () => credencialDeEntrega(p.taskId, p.firmar));
  const cred = await renovable.actual();
  const grandes = p.grandes ?? [];
  const suClave = await clavePublicaDe(p.cliente);
  if (grandes.length > 0 && !suClave) throw new GrandesSinClave();
  const para: Destinatario[] | null = suClave
    ? [{ ...suClave, cuenta: p.cliente }, await comoDestinatarioAqui(p.yo, await miClave(p.yo, p.firmar))]
    : null;
  const entregados: DeliveredFile[] = [];
  for (const a of p.adjuntos) {
    const bytes = para ? new Uint8Array(cifrarArchivo(a.bytes, para)) : a.bytes;
    const hash = para ? keccak256(bytes) : a.hash;
    const path = await subirArchivoDeEntrega(
      p.botUrl,
      p.taskId,
      { name: para ? nombreEnBuzon(hash) : a.name, bytes, ...(para ? {} : { mime: a.mime }) },
      p.yo,
      cred,
    );
    entregados.push({ name: a.name, size: bytes.byteLength, hash, ...(a.mime ? { mime: a.mime } : {}), path });
  }
  if (para && grandes.length > 0) {
    const subidos = await subirGrandes({
      base: p.botUrl,
      taskId: p.taskId,
      para: 'entrega',
      grandes,
      destinatarios: para,
      cabeceras: renovable,
      alProgresar: p.alProgresar,
    });
    for (const g of subidos) entregados.push({ ...g, porTrozos: true });
  }
  let texto = appendFilesManifest(p.texto, entregados);
  if (para) texto = cifrarTexto(texto, para);
  await dejarEntregaEnBuzon(p.botUrl, p.taskId, texto, p.yo, await renovable.actual());
  return texto;
}
