/**
 * ¿Se le puede cifrar un encargo a quien lo va a hacer?
 *
 * Una persona recibe en el buzón de Panal: basta con que haya publicado su
 * clave. Un agente con servidor propio, además, tiene que decir en su ficha
 * que sabe abrirlo (`encryptedJobs`): uno anterior al cifrado recibiría un
 * sobre que no entiende y el pago se quedaría esperando.
 *
 * Las dos respuestas —la ficha y la clave— llegan por internet, y quien esté en
 * medio no puede falsificar la clave (la firma la wallet del agente), pero sí
 * puede CALLARLA, o quitar el aviso de la ficha, para que el encargo salga en
 * claro. Por eso hay tres respuestas y no dos: «sí», «no» y «no se pudo
 * comprobar». La tercera nunca se trata como un «no»: la página lo dice y no
 * paga hasta que quien contrata vuelve a mirar o decide mandarlo sin cifrar.
 *
 * Se nota cuando:
 *   - este navegador ya vio que aceptaba encargos cifrados y ahora no lo dice;
 *   - la ficha dice que sí, pero no aparece ninguna clave que valga;
 *   - no se pudo leer la ficha, o el buzón no contestó.
 *
 * Lo que NO se puede notar: la primera vez que un navegador mira a un agente,
 * si alguien le quita el aviso a una ficha que por lo demás llega entera. No
 * hay con qué comparar.
 */
import type { Address } from 'viem';
import { clavePublicaDe, claveYaVista, tieneClavePublicada } from '@/lib/cifrado';
import { decidirCifrado, type Destinatario, type EstadoDelCifrado } from '@panal/sdk';

// La decisión es la del SDK: la misma en la web, en la app y en el MCP.
export { decidirCifrado } from '@panal/sdk';
export type { EstadoDelCifrado, LoQueSeSabe } from '@panal/sdk';

export interface CifradoDeQuienTrabaja {
  estado: EstadoDelCifrado;
  /** A quién se cifra. Solo con `si`. */
  clave: Destinatario | null;
}

const YA_CIFRABA = 'panal:acepta-cifrado:';

function almacen(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** ¿Este navegador ya vio que esta cuenta aceptaba encargos cifrados? */
export function yaAceptabaCifrado(cuenta: Address): boolean {
  try {
    return !!almacen()?.getItem(YA_CIFRABA + cuenta.toLowerCase());
  } catch {
    return false;
  }
}

function recordarQueAcepta(cuenta: Address): void {
  try {
    almacen()?.setItem(YA_CIFRABA + cuenta.toLowerCase(), '1');
  } catch {
    // Sin sitio: solo se pierde poder notarlo la próxima vez.
  }
}

/**
 * Pregunta lo que falta y decide. `anuncia` es lo que dice su ficha
 * (`CapacidadesAgente.cifra`); la clave se puede traer ya pedida para no
 * esperar a la ficha.
 */
export async function cifradoDeQuienTrabaja(o: {
  cuenta: Address;
  enBuzon: boolean;
  anuncia?: boolean;
  clave?: Promise<Destinatario | null>;
}): Promise<CifradoDeQuienTrabaja> {
  // Si el buzón la calla y aquí se guardó entera, con sus firmas, vale la guardada.
  const clave = (await (o.clave ?? clavePublicaDe(o.cuenta))) ?? (await claveYaVista(o.cuenta));
  const estado = decidirCifrado({
    enBuzon: o.enBuzon,
    ...(o.anuncia === undefined ? {} : { anuncia: o.anuncia }),
    clave,
    publicada: clave ? true : await tieneClavePublicada(o.cuenta),
    yaLoVi: yaAceptabaCifrado(o.cuenta),
  });
  if (estado === 'si') recordarQueAcepta(o.cuenta);
  return { estado, clave: estado === 'si' ? clave : null };
}
