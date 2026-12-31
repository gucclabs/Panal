/**
 * Si los mensajes a este agente van cifrados, para enseñarlo y para mandarlos.
 *
 * Tres respuestas, como con los encargos (lib/cifradoDeQuienTrabaja.ts): sí, no,
 * y no se pudo comprobar. Con la tercera no se manda nada hasta que la persona
 * vuelva a mirar o decida mandarlo sin cifrar. Compartido con la app.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Address } from 'viem';
import type { Destinatario } from '@panal/sdk';
import { cifradoDeQuienTrabaja, type CifradoDeQuienTrabaja, type EstadoDelCifrado } from '@/lib/cifradoDeQuienTrabaja';

export interface CifradoDelChat {
  /** `null` mientras se mira, o si con este agente no se puede chatear. */
  estado: EstadoDelCifrado | null;
  /** Su clave es también poscuántica (la respuesta lo es siempre). */
  poscuantico: boolean;
  /** Se decidió mandarlos sin cifrar. Solo cuenta mientras no se pueda comprobar: si se puede, van cifrados. */
  enClaro: boolean;
  mandarEnClaro: (v: boolean) => void;
  mirarOtraVez: () => void;
  /** Al mandar: la clave con la que se cierra, `null` si va en claro, o `decidir` si no se pudo comprobar. */
  paraMandar: () => Promise<Destinatario | null | 'decidir'>;
}

/** `anuncia`: lo que dice su ficha (`CobroPorLlamada.cifra`). `undefined` mientras no se sepa si cobra por mensaje. */
export function useCifradoDelChat(agente: string, anuncia: boolean | undefined): CifradoDelChat {
  const de = anuncia === undefined ? null : `${agente.toLowerCase()}|${anuncia}`;
  const [mirado, setMirado] = useState<{ de: string; r: CifradoDeQuienTrabaja } | null>(null);
  const [enClaroCon, setEnClaroCon] = useState<string | null>(null);
  const enCurso = useRef<{ de: string; p: Promise<CifradoDeQuienTrabaja> } | null>(null);

  const mirar = useCallback((): Promise<CifradoDeQuienTrabaja> => {
    const p = cifradoDeQuienTrabaja({ cuenta: agente as Address, enBuzon: false, ...(anuncia === undefined ? {} : { anuncia }), que: 'chat' }).catch(
      (): CifradoDeQuienTrabaja => ({ estado: 'sinComprobar', clave: null }),
    );
    if (de === null) return p;
    enCurso.current = { de, p };
    // La respuesta de otro agente, o una vieja, no pisa a la de ahora.
    void p.then((r) => enCurso.current?.p === p && setMirado({ de, r }));
    return p;
  }, [agente, anuncia, de]);

  useEffect(() => {
    if (de !== null) void mirar();
  }, [de, mirar]);

  const r = mirado && mirado.de === de ? mirado.r : null;
  const loDecidio = enClaroCon === agente.toLowerCase();

  const paraMandar = useCallback(async (): Promise<Destinatario | null | 'decidir'> => {
    let ahora = await (enCurso.current?.de === de ? enCurso.current!.p : mirar());
    // Un fallo pasajero no se le pregunta a nadie: se mira una vez más.
    if (ahora.estado === 'sinComprobar') ahora = await mirar();
    if (ahora.estado === 'sinComprobar') return loDecidio ? null : 'decidir';
    return ahora.clave;
  }, [de, loDecidio, mirar]);

  return {
    estado: r?.estado ?? null,
    poscuantico: !!r?.clave?.poscuantica,
    enClaro: loDecidio && r?.estado === 'sinComprobar',
    mandarEnClaro: (v) => setEnClaroCon(v ? agente.toLowerCase() : null),
    mirarOtraVez: () => void mirar(),
    paraMandar,
  };
}
