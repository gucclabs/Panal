/**
 * El aviso de un texto que ha escrito otro: a dónde llevan de verdad sus
 * enlaces, si pide algo que no se pide (tus 12 palabras, pagar por fuera) y si
 * trae un contrato que cik reconoce como una trampa (`lib/contratosEnTexto.ts`).
 *
 * Va debajo del texto —la descripción de un trato, un mensaje de la
 * conversación, una entrega— y no se pinta si no hay nada que decir. La
 * revisión es la del SDK (`revisarTexto`, en `sdk/src/enlaces.ts`): se hace
 * aquí, en el navegador, porque esos textos van cifrados y el buzón no los
 * puede leer. Los enlaces siguen sin poderse pulsar; esto es para quien los va
 * a copiar. La app tiene el mismo aviso en `movil/src/componentes/AvisoDeTexto.tsx`.
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link2, ShieldAlert } from 'lucide-react';
import { revisarTexto } from '@panal/sdk';
import { useContratosDelTexto } from '@/hooks/useContratosDelTexto';
import { shortAddress } from '@/hooks/useWallet';
import { cn } from '@/lib/utils';

/** Los enlaces que se enseñan uno a uno; del resto se dice cuántos hay. */
const A_LA_VISTA = 5;

export default function AvisoDeTexto({
  texto,
  nombre,
  soloPeligro,
  className,
}: {
  texto: string;
  /** El nombre que dice tener quien lo escribe, si lo hay (el de un trato). */
  nombre?: string;
  /** Sin decir nada de un texto que solo lleva enlaces: en el chat con un agente es lo normal. */
  soloPeligro?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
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
      className={cn(
        'mt-3 px-3.5 py-2.5 text-start text-[0.8125rem] leading-relaxed',
        sospechoso ? 'tarjeta-terra text-ink' : 'pozo text-ink-2',
        className,
      )}
    >
      <p className="flex items-center gap-1.5 font-semibold">
        {sospechoso ? (
          <ShieldAlert size={14} className="shrink-0 text-terra" aria-hidden />
        ) : (
          <Link2 size={14} className="shrink-0 text-ink-3" aria-hidden />
        )}
        {t(sospechoso ? 'enlaces.tituloSospechoso' : 'enlaces.tituloEnlaces')}
      </p>
      {r.motivos.length > 0 && (
        <ul className="mt-1.5 flex flex-col gap-1">
          {r.motivos.map((m) => (
            <li key={m}>· {t(`enlaces.texto.${m}`)}</li>
          ))}
        </ul>
      )}
      {contratos.map((c) => (
        <p key={c.direccion} className="mt-1.5 min-w-0">
          <bdi dir="ltr" className="font-mono text-[0.75rem] font-semibold text-terra">
            {shortAddress(c.direccion)}
          </bdi>
          <span className="block">{c.aviso === 'barredor' ? t('wallet.sweeper') : t(`enlaces.contratos.${c.aviso}`)}</span>
        </p>
      ))}
      {vistos.length > 0 && (
        <ul className="mt-1.5 flex flex-col gap-1.5">
          {vistos.map((e) => (
            <li key={`${e.dominio}|${e.texto}`} className="min-w-0">
              {/* El dominio de verdad, que es lo que hay que mirar: con `xn--` si engaña con las letras. */}
              <span className={cn('break-all font-mono text-[0.75rem]', e.peligroso ? 'font-semibold text-terra' : 'text-ink')}>
                {e.dominio}
              </span>
              {e.motivos.map((m) => (
                <span key={m.codigo} className="block text-[0.75rem] text-ink-2">
                  · {t(`enlaces.motivos.${m.codigo}`, { detalle: m.detalle ?? '' })}
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
      {resto > 0 && <p className="mt-1 text-[0.75rem] text-ink-3">{t('enlaces.mas', { n: resto })}</p>}
      {(r.enlaces.length > 0 || r.motivos.includes('pideSecretos')) && (
        <p className="mt-1.5 text-[0.75rem] text-ink-3">{t('enlaces.nota')}</p>
      )}
    </div>
  );
}
