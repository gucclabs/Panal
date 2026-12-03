/**
 * La protección poscuántica en la app: de dónde sale la semilla y cuándo se
 * publica la clave.
 *
 * La semilla sale de las 12 palabras de la wallet abierta (`semillaDeLaSesion`)
 * y se le da al cifrado compartido con la web (`src/lib/cifrado.ts`). Con ella,
 * lo que esta wallet cifra para sí misma y lo que le cifran va envuelto con su
 * clave X-Wing además de la de siempre: un ordenador cuántico futuro no lo abre.
 * Ver «POSCUÁNTICO» en sdk/src/cifrado.ts.
 *
 * Quien ya tenía el cifrado activado (su clave de siempre publicada) recibe la
 * poscuántica sola al abrir la sesión: son mensajes de Panal que no mueven
 * dinero y que la wallet de la app firma sin preguntar (`firmaCifrado.ts`). Quien
 * no lo tenía, la publica con la otra la primera vez que la necesita.
 */
import type { Address } from 'viem';
import { clavePublicaDe, fijarFuenteDeSemillaPoscuantica, publicarMiClave } from '@/lib/cifrado';
import { clavePoscuanticaDeSemilla, type LlavesSelladas, type PartePoscuantica } from '@panal/sdk';
import { abrirPartesConSemilla } from '~/lib/abrirParaLaWeb';
import { alAbrirSesion, cuentaViva, semillaDeLaSesion } from '~/lib/sesion';

/** Una vez por cuenta y arranque: no se vuelve a mirar el buzón en cada desbloqueo. */
const yaMiradas = new Set<string>();

/**
 * Si esta cuenta ya recibe cifrado y el buzón no tiene su poscuántica (o tiene
 * otra), la publica. Callado: si falla, se reintenta la próxima vez.
 */
export async function ponerAlDiaLaPoscuantica(yo: Address): Promise<'activa' | 'sin-semilla' | 'sin-clave' | 'error'> {
  const semilla = semillaDeLaSesion(yo);
  if (!semilla) return 'sin-semilla';
  try {
    const publicada = await clavePublicaDe(yo);
    if (!publicada) return 'sin-clave';
    if (publicada.poscuantica === clavePoscuanticaDeSemilla(yo, semilla).publica) return 'activa';
    const c = cuentaViva();
    if (!c?.signMessage || c.address.toLowerCase() !== yo.toLowerCase()) return 'error';
    const r = await publicarMiClave(yo, (message) => c.signMessage!({ message }));
    return r.poscuantica ? 'activa' : 'error';
  } catch {
    return 'error';
  }
}

/**
 * Lo que la web conectada pide abrir (`panal_abrirPoscuantico`, lib/puente.ts),
 * ya aceptado en la hoja: la clave de contenido de cada parte (o null si no iba
 * envuelta para esta cuenta con esta semilla), selladas para la clave de un
 * solo uso de la web. Nunca sale la semilla ni el secreto de X-Wing: solo la
 * llave de cada sobre, que es lo que la web necesita para enseñarlo.
 */
export function abrirPartesConMiSemilla(cuenta: Address, partes: PartePoscuantica[], para: string): LlavesSelladas {
  const semilla = semillaDeLaSesion(cuenta);
  if (!semilla) throw new Error('esta wallet no tiene clave poscuántica: entró con su clave privada, sin 12 palabras');
  return abrirPartesConSemilla(cuenta, partes, semilla, para);
}

/** Al arrancar la app: la fuente de la semilla y la puesta al día en cada sesión. */
export function prepararPoscuantica(): void {
  fijarFuenteDeSemillaPoscuantica((cuenta) => semillaDeLaSesion(cuenta));
  alAbrirSesion((yo) => {
    const k = yo.toLowerCase();
    if (yaMiradas.has(k)) return;
    yaMiradas.add(k);
    void ponerAlDiaLaPoscuantica(yo).then((r) => {
      if (r === 'error') yaMiradas.delete(k);
    });
  });
}
