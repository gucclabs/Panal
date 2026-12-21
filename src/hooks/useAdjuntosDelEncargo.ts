/**
 * Los archivos que quien paga adjunta a su encargo, pequeños y grandes, antes
 * de pagar. Compartido por la web (contratar, pagar un trato) y la app.
 *
 * Los pequeños (hasta el tope de quien recibe, 25 MB como mucho) se leen y se
 * hashean al elegirlos, como siempre (`describirArchivo`). Los grandes (de 25
 * MB a 300 MB) solo si `destinatarios` dice para quién cifrarlos: quien recibe
 * en el buzón de Panal con su clave publicada, y quien paga. Esos se cifran
 * enteros una vez al elegirlos para saber su hash (`prepararAdjuntoGrande`),
 * que es lo que se anuncia en el encargo; después de pagar se suben cifrados
 * igual (`subirAdjuntosGrandes`).
 *
 * Los dos cuentan juntos para el máximo de cinco. Lo que no cabe o no vale se
 * dice con `avisar`, y cada pantalla lo cuenta con sus textos.
 */

import { useCallback, useState } from 'react';
import type { Destinatario } from '@panal/sdk';
import { MAX_ADJUNTOS, describirArchivo, limpiarNombre, type Adjunto } from '@/lib/adjuntos';
import { MAX_AGENT_LARGE_FILE_BYTES } from '@panal/sdk';
import { MAX_GRANDE_BYTES, esArchivoGrande, prepararAdjuntoGrande, type AdjuntoGrande } from '@/lib/archivosGrandes';

export type AvisoDeAdjuntos =
  | { tipo: 'demasiados'; max: number }
  | { tipo: 'muyGrande'; nombre: string; max: number }
  /** Con este, los del encargo pasarían de lo que acepta (el nivel o el agente), todos juntos. */
  | { tipo: 'total'; nombre: string; max: number }
  /** Un nombre que se queda en nada al limpiarlo. */
  | { tipo: 'nombre'; nombre: string }
  /** No se deja leer: en un móvil, uno de Drive que aún no está en el teléfono. */
  | { tipo: 'noSeLee'; nombre: string }
  /** No se pudo preparar un grande (`claveDelFallo` lo traduce). */
  | { tipo: 'preparar'; nombre: string; error: unknown }
  /** No se pudo saber para quién cifrar: firma rechazada o sin clave. */
  | { tipo: 'cifrado'; error: unknown };

export interface AdjuntosDelEncargo {
  adjuntos: Adjunto[];
  grandes: AdjuntoGrande[];
  /** El grande que se está preparando y cuánto va (0 a 1). Mientras, no se paga. */
  preparando: { nombre: string; parte: number } | null;
  /** Si ya no cabe ninguno más. */
  lleno: boolean;
  /** Lo que suman los elegidos (sin cifrar): para ver si caben en otro nivel. */
  suma: number;
  anadir: (lista: FileList | File[] | null) => Promise<void>;
  quitar: (hash: string) => void;
  vaciar: () => void;
}

export function useAdjuntosDelEncargo(o: {
  /** El tope de un archivo pequeño: el de quien recibe, 25 MB como mucho. */
  tope: number;
  /**
   * Para quién se cifran los grandes, si se admiten: puede pedir firmas (la
   * primera vez, publicar la clave de quien paga). `null`, sin grandes.
   */
  destinatarios: (() => Promise<Destinatario[]>) | null;
  /**
   * El tope de un grande: el del buzón (300 MB) si no se dice; el que anuncie
   * un agente que los recibe en su servidor (lo decide su dueño).
   */
  topeGrande?: number;
  /**
   * Lo más que acepta el encargo, todos los archivos juntos: el del nivel
   * elegido o el del agente, el menor. `null` o sin decir: sin tope de suma.
   */
  topeTotal?: number | null;
  avisar: (a: AvisoDeAdjuntos) => void;
}): AdjuntosDelEncargo {
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  const [grandes, setGrandes] = useState<AdjuntoGrande[]>([]);
  const [preparando, setPreparando] = useState<{ nombre: string; parte: number } | null>(null);
  const ocupados = adjuntos.length + grandes.length;
  const { tope, destinatarios, avisar } = o;
  const topeGrande = Math.min(o.topeGrande ?? MAX_GRANDE_BYTES, MAX_AGENT_LARGE_FILE_BYTES);
  const topeTotal = o.topeTotal ?? null;

  const anadir = useCallback(
    async (lista: FileList | File[] | null): Promise<void> => {
      if (!lista || lista.length === 0) return;
      let libres = MAX_ADJUNTOS - ocupados;
      // Lo que ya suman, para no pasar del tope del encargo con el siguiente.
      let suma = adjuntos.reduce((s, a) => s + a.size, 0) + grandes.reduce((s, g) => s + g.original, 0);
      const nuevos: Adjunto[] = [];
      const porPreparar: File[] = [];
      for (const file of Array.from(lista)) {
        if (libres <= 0) {
          avisar({ tipo: 'demasiados', max: MAX_ADJUNTOS });
          break;
        }
        if (topeTotal !== null && suma + file.size > topeTotal) {
          avisar({ tipo: 'total', nombre: file.name, max: topeTotal });
          continue;
        }
        if (destinatarios && esArchivoGrande(file.size) && file.size <= topeGrande) {
          porPreparar.push(file);
          libres--;
          suma += file.size;
          continue;
        }
        // Rechazarlo aquí evita que se descubra subiendo, con el pago ya bloqueado.
        if (file.size > tope || (destinatarios && esArchivoGrande(file.size))) {
          // El tope que se ha pasado: el de los grandes si lo era, si no el de quien recibe.
          avisar({ tipo: 'muyGrande', nombre: file.name, max: destinatarios && esArchivoGrande(file.size) ? topeGrande : tope });
          continue;
        }
        // El nombre se comprueba APARTE de leer los bytes, y no es lo mismo: uno
        // llamado «...» no tiene nombre que anunciar, y uno de Drive que aún no
        // está en el teléfono sí lo tiene pero no se deja leer. Con un solo
        // aviso, el segundo caso —el normal en un móvil— acusaba al nombre.
        try {
          limpiarNombre(file.name);
        } catch {
          avisar({ tipo: 'nombre', nombre: file.name });
          continue;
        }
        try {
          nuevos.push(await describirArchivo(file));
          libres--;
          suma += file.size;
        } catch {
          avisar({ tipo: 'noSeLee', nombre: file.name });
        }
      }
      if (nuevos.length > 0) {
        setAdjuntos((previos) => {
          // Por hash: el mismo archivo elegido dos veces es un adjunto, no dos.
          const porHash = new Map(previos.map((a) => [a.hash, a]));
          for (const a of nuevos) if (!porHash.has(a.hash)) porHash.set(a.hash, a);
          return [...porHash.values()];
        });
      }
      if (porPreparar.length === 0 || !destinatarios) return;
      let para: Destinatario[];
      try {
        para = await destinatarios();
      } catch (error) {
        avisar({ tipo: 'cifrado', error });
        return;
      }
      try {
        for (const file of porPreparar) {
          setPreparando({ nombre: file.name, parte: 0 });
          try {
            const g = await prepararAdjuntoGrande(file, para, (parte) => setPreparando({ nombre: file.name, parte }), topeGrande);
            setGrandes((previos) => [...previos, g]);
          } catch (error) {
            avisar({ tipo: 'preparar', nombre: file.name, error });
          }
        }
      } finally {
        setPreparando(null);
      }
    },
    [tope, topeGrande, topeTotal, destinatarios, avisar, ocupados, adjuntos, grandes],
  );

  const quitar = useCallback((hash: string) => {
    setAdjuntos((p) => p.filter((a) => a.hash !== hash));
    setGrandes((p) => p.filter((g) => g.hash !== hash));
  }, []);

  const vaciar = useCallback(() => {
    setAdjuntos([]);
    setGrandes([]);
  }, []);

  const suma = adjuntos.reduce((s, a) => s + a.size, 0) + grandes.reduce((s, g) => s + g.original, 0);
  return { adjuntos, grandes, preparando, lleno: ocupados >= MAX_ADJUNTOS, suma, anadir, quitar, vaciar };
}
