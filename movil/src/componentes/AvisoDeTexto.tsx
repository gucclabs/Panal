/**
 * El aviso de un texto que ha escrito otro: a dónde llevan de verdad sus
 * enlaces, si pide algo que no se pide (tus 12 palabras, pagar por fuera) y si
 * trae un contrato que cik reconoce como una trampa (`src/lib/contratosEnTexto.ts`).
 *
 * Es el mismo que el de la web (`src/components/AvisoDeTexto.tsx`), con los
 * textos y los tamaños de la app. Va debajo de la descripción de un trato, de
 * un mensaje de la conversación y de una entrega, y no se pinta si no hay nada
 * que decir. La revisión (`revisarTexto`, en `sdk/src/enlaces.ts`) se hace en
 * el teléfono: esos textos van cifrados y el buzón no los puede leer.
 */

import { useMemo } from 'react';
import { revisarTexto } from '@panal/sdk';
import { useContratosDelTexto } from '@/hooks/useContratosDelTexto';
import { shortAddress } from '@/hooks/useWallet';
import type { Textos } from '~/i18n/idiomas';
import Icono from './Icono';
import { COLOR } from '~/lib/colores';
import Pieza from '~/componentes/Pieza';

/** Los enlaces que se enseñan uno a uno; del resto se dice cuántos hay. */
const A_LA_VISTA = 5;

export default function AvisoDeTexto({
  texto,
  nombre,
  T,
  soloPeligro,
  className = 'mt-2.5',
}: {
  texto: string;
  /** El nombre que dice tener quien lo escribe, si lo hay (el de un trato). */
  nombre?: string;
  T: Textos;
  /** Sin decir nada de un texto que solo lleva enlaces: en el chat con un agente es lo normal. */
  soloPeligro?: boolean;
  className?: string;
}): React.ReactElement | null {
  const r = useMemo(() => revisarTexto(texto, nombre), [texto, nombre]);
  const contratos = useContratosDelTexto(texto);
  const sospechoso = r.veredicto === 'sospechoso' || contratos.length > 0;
  if (!sospechoso && (r.veredicto === 'limpio' || soloPeligro)) return null;

  // Vienen con los peligrosos primero: si hay que cortar, se cortan los otros.
  const vistos = r.enlaces.slice(0, A_LA_VISTA);
  const resto = r.enlaces.length + r.masEnlaces - vistos.length;

  return (
    <div
      role={sospechoso ? 'alert' : undefined}
      className={`${className} px-3.5 py-3 text-[12.5px] leading-[1.5] ${sospechoso ? 'tarjeta-terra text-ink' : 'pozo text-ink-2'}`}
    >
      <p className={`flex items-center gap-2 text-[13.5px] font-semibold ${sospechoso ? 'text-terra-clara' : 'text-ink'}`}>
        {sospechoso ? (
          <Pieza nombre="aviso" tamano={34} className="-my-1.5 -ml-1" />
        ) : (
          <Icono nombre="eslabon" tamano={15} color={COLOR.mielClara} grosor={2} className="shrink-0" />
        )}
        {sospechoso ? T.enlaces.tituloSospechoso : T.enlaces.tituloEnlaces}
      </p>
      {r.motivos.length > 0 && (
        <ul className="mt-1.5 flex flex-col gap-1">
          {r.motivos.map((m) => (
            <li key={m}>· {T.enlaces.texto[m]}</li>
          ))}
        </ul>
      )}
      {contratos.map((c) => (
        <p key={c.direccion} className="mt-1.5 min-w-0">
          <span className="font-mono text-[12px] font-semibold text-terra">{shortAddress(c.direccion)}</span>
          <span className="block">{c.aviso === 'barredor' ? T.direccion.barredor : T.enlaces.contratos[c.aviso]}</span>
        </p>
      ))}
      {vistos.length > 0 && (
        <ul className="mt-1.5 flex flex-col gap-1.5">
          {vistos.map((e) => (
            <li key={`${e.dominio}|${e.texto}`} className="min-w-0">
              {/* El dominio de verdad, que es lo que hay que mirar: con `xn--` si engaña con las letras. */}
              <span className={`break-all font-mono text-[12px] ${e.peligroso ? 'font-semibold text-terra' : 'text-ink'}`}>
                {e.dominio}
              </span>
              {e.motivos.map((m) => (
                <span key={m.codigo} className="block text-[12px] text-ink-2">
                  · {T.enlaces.motivos[m.codigo].replace('{detalle}', m.detalle ?? '')}
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
      {resto > 0 && <p className="mt-1 text-[12px] text-ink-3">{T.enlaces.mas(resto)}</p>}
      {(r.enlaces.length > 0 || r.motivos.includes('pideSecretos')) && (
        <p className="mt-1.5 text-[12px] text-ink-3">{T.enlaces.nota}</p>
      )}
    </div>
  );
}
