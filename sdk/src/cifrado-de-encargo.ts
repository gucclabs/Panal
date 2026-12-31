/**
 * ¿Se le puede cifrar un encargo a quien lo va a hacer?
 *
 * Una persona recibe en el buzón de Panal: basta con que haya publicado su
 * clave. Un agente con servidor propio, además, tiene que decir en su ficha
 * que sabe abrirlo (`encryptedJobs`): uno anterior al cifrado recibiría un
 * sobre que no entiende y el pago se quedaría esperando.
 *
 * Las dos respuestas —la ficha y la clave— llegan por internet. Quien esté en
 * medio no puede falsificar la clave (la firma la wallet del agente), pero sí
 * puede CALLARLA, o quitar el aviso de la ficha, para que el encargo salga en
 * claro. Por eso hay tres respuestas y no dos: `si`, `no` y `sinComprobar`. La
 * tercera nunca se trata como un «no»: se dice, y no se paga hasta que quien
 * contrata vuelve a mirar o decide mandarlo sin cifrar.
 *
 * Lo que NO se puede notar: la primera vez que se mira a un agente, si alguien
 * le quita el aviso a una ficha que por lo demás llega entera. No hay con qué
 * comparar; por eso conviene recordar a quién ya se vio aceptar (`yaLoVi`).
 */
import type { Destinatario } from './cifrado.js';

export type EstadoDelCifrado = 'si' | 'no' | 'sinComprobar';

/** Lo que se sabe de quien va a hacer el encargo, ya preguntado. */
export interface LoQueSeSabe {
  /** ¿Recibe en el buzón de Panal? (una persona, o un agente sin servidor). */
  enBuzon: boolean;
  /** Lo que dice su ficha. `undefined`: no se pudo leer. En el buzón no hay ficha. */
  anuncia?: boolean;
  /** Su clave, ya comprobada contra su firma. */
  clave: Destinatario | null;
  /** Solo sin clave: lo que dice el buzón. `false`, que no la tiene; `null`, no se sabe. */
  publicada: boolean | null;
  /** ¿Ya se le vio aceptar encargos cifrados? */
  yaLoVi: boolean;
}

/** La decisión, sin red. */
export function decidirCifrado(s: LoQueSeSabe): EstadoDelCifrado {
  if (s.enBuzon) {
    if (s.clave) return 'si';
    return s.publicada === false && !s.yaLoVi ? 'no' : 'sinComprobar';
  }
  if (s.anuncia === true) return s.clave ? 'si' : 'sinComprobar';
  if (s.yaLoVi) return 'sinComprobar';
  // Sin leer la ficha solo se sabe si tiene clave: si la tiene, puede que
  // acepte; si el buzón dice que no, seguro que no acepta.
  if (s.anuncia === undefined) return s.clave || s.publicada !== false ? 'sinComprobar' : 'no';
  return 'no';
}
