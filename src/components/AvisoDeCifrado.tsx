/**
 * Quién va a poder leer este encargo, dicho antes de pagar.
 *
 * Tres casos: va cifrado; no va cifrado porque quien lo recibe no lo acepta; y
 * no se pudo comprobar. En el tercero no se elige por la persona: puede volver
 * a mirar o mandarlo sin cifrar sabiéndolo. Ver lib/cifradoDeQuienTrabaja.ts.
 */
import { forwardRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Lock, LockOpen, RefreshCw, TriangleAlert } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import type { EstadoDelCifrado } from '@/lib/cifradoDeQuienTrabaja';

interface Props {
  nombre: string;
  /** ¿Recibe en el buzón de Panal? Si no, tiene su propio servidor. */
  enBuzon: boolean;
  /** `null` mientras se pregunta. */
  estado: EstadoDelCifrado | null;
  /** La parte de quien trabaja lleva además protección poscuántica. */
  poscuantico: boolean;
  /** Quien contrata aún no tiene clave: su wallet le pedirá firmas antes de pagar. */
  primeraVez: boolean;
  /** Quien recibe acepta cifrado, pero de este lado no se pudo preparar. */
  sinCifrado: 'fallo' | 'wallet' | null;
  /** Se decidió mandarlo sin cifrar. */
  enClaro: boolean;
  onEnClaro: (v: boolean) => void;
  onOtraVez: () => void;
}

const AvisoDeCifrado = forwardRef<HTMLDivElement, Props>(function AvisoDeCifrado(p, ref) {
  const { t } = useTranslation();
  const name = p.nombre;

  if (p.estado === 'sinComprobar' || p.sinCifrado !== null) {
    return (
      <div ref={ref} role="alert" className="tarjeta-terra flex flex-col gap-3 px-4 py-3">
        <p className="flex items-start gap-2.5 text-[0.8125rem] leading-relaxed text-ink-2">
          <TriangleAlert size={15} className="mt-0.5 shrink-0 text-terra" aria-hidden />
          <span>
            {t(p.sinCifrado === 'wallet' ? 'hire.cifrado.wallet' : p.sinCifrado === 'fallo' ? 'hire.cifrado.error' : 'hire.cifrado.sinComprobar', { name })}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <button type="button" onClick={p.onOtraVez} className="btn btn-s btn-linea">
            <RefreshCw size={13} aria-hidden />
            {t('hire.cifrado.otraVez')}
          </button>
          <label className="flex cursor-pointer items-center gap-2.5 text-[0.8125rem] text-ink-2">
            <Checkbox checked={p.enClaro} onCheckedChange={(v) => p.onEnClaro(v === true)} />
            {t('hire.cifrado.enClaro')}
          </label>
        </div>
      </div>
    );
  }

  if (p.estado === 'si') {
    return (
      <div ref={ref} className="flex flex-col gap-1.5">
        <p className="flex items-start gap-1.5 text-[0.75rem] leading-relaxed text-olive">
          <Lock size={13} className="mt-0.5 shrink-0" aria-hidden />
          {t(p.enBuzon ? 'hire.cifrado.si' : 'hire.cifrado.siAgente', { name })}
        </p>
        {/* La poscuántica, sin prometer de más: la parte de quien lo hace sí; la
            de quien paga desde el navegador, no (aquí no hay semilla: ver
            `miDestinatario` en src/lib/cifrado.ts). */}
        {p.poscuantico && (
          <p className="ps-[19px] text-[0.75rem] leading-relaxed text-ink-3">
            {t(p.enBuzon ? 'hire.cifrado.poscuanticoParcial' : 'hire.cifrado.poscuanticoAgente', { name })}
          </p>
        )}
        {p.primeraVez && <p className="ps-[19px] text-[0.75rem] leading-relaxed text-ink-3">{t('hire.cifrado.primeraVez')}</p>}
      </div>
    );
  }

  if (p.estado === 'no') {
    return (
      <p className="flex items-start gap-1.5 text-[0.75rem] leading-relaxed text-ink-3">
        <LockOpen size={13} className="mt-0.5 shrink-0" aria-hidden />
        {t(p.enBuzon ? 'hire.cifrado.no' : 'hire.cifrado.noAgente', { name })}
      </p>
    );
  }
  return null;
});

export default AvisoDeCifrado;
