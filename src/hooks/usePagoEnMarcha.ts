/**
 * Una transacción firmada que la cadena todavía no ha confirmado, vista desde
 * una pantalla. Mientras `enCurso` tenga algo no se ofrece volver a firmar.
 * Lo guardado vive en `lib/pagosEnCurso.ts`; aquí solo se mira y se repinta.
 * Lo usan la web y la app.
 */
import { useCallback, useEffect, useState } from 'react';
import { TARDA_MS } from '@/lib/esperarRecibo';
import { apuntarEnCurso, leerEnCurso, olvidarEnCurso, type PagoEnCurso } from '@/lib/pagosEnCurso';

export interface PagoEnMarchaVisto {
  clave: string;
  enCurso: PagoEnCurso | null;
  /** Lleva más de lo normal: se dice, sin que eso signifique que falló. */
  tarda: boolean;
  /** La red contestó que no conoce la transacción: ya se puede ofrecer otra. */
  noAparece: boolean;
  /** Recién firmada: se apunta con la hora de ahora. */
  apuntar: (p: Omit<PagoEnCurso, 'ts'>) => void;
  releer: () => void;
  olvidar: () => void;
  noAparecio: () => void;
  /** Volver a esperar la misma, sin firmar otra. */
  volverAMirar: () => void;
}

export function usePagoEnMarcha(clave: string): PagoEnMarchaVisto {
  const [visto, setVisto] = useState<{ clave: string; p: PagoEnCurso | null }>(() => ({ clave, p: leerEnCurso(clave) }));
  /** La hora de la que ya tarda, para que una nueva no nazca tarde. */
  const [tardo, setTardo] = useState<number | null>(null);
  const [noAparece, setNoAparece] = useState(false);
  // Otra cuenta u otro trato: lo suyo, no lo de antes.
  const enCurso = visto.clave === clave ? visto.p : leerEnCurso(clave);

  const releer = useCallback(() => setVisto({ clave, p: leerEnCurso(clave) }), [clave]);

  const desde = enCurso?.ts;
  useEffect(() => {
    if (desde === undefined) return;
    const id = setTimeout(() => setTardo(desde), Math.max(0, desde + TARDA_MS - Date.now()));
    return () => clearTimeout(id);
  }, [desde]);

  return {
    clave,
    enCurso,
    tarda: enCurso !== null && tardo === enCurso.ts,
    noAparece: noAparece && enCurso !== null,
    apuntar: useCallback(
      (p) => {
        apuntarEnCurso(clave, { ...p, ts: Date.now() });
        setNoAparece(false);
        releer();
      },
      [clave, releer],
    ),
    releer,
    olvidar: useCallback(() => {
      olvidarEnCurso(clave);
      setNoAparece(false);
      releer();
    }, [clave, releer]),
    noAparecio: useCallback(() => setNoAparece(true), []),
    volverAMirar: useCallback(() => setNoAparece(false), []),
  };
}
