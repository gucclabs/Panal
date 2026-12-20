/**
 * Panal — confirmar y firmar un mensaje del chat.
 *
 * Lo que se enseña aquí es la COTIZACIÓN recién pedida, no lo que decía la
 * tarjeta del agente: entre una cosa y la otra el precio puede haber cambiado,
 * y el número que ve la persona tiene que ser el que va a firmar.
 *
 * Y dice en voz alta lo que un chat NO da, porque es lo que distingue esto de
 * un encargo: no queda constancia del contenido en la cadena, así que no hay
 * entrega verificable ni derecho a disputa. Quien quiera eso, encarga.
 */

import { useTranslation } from 'react-i18next';
import { formatUnits } from 'viem';
import { Check, Gift, Paperclip, ShieldQuestion } from 'lucide-react';
import { X402_NATIVE_SCHEME, isGiftAccept, networkOfChain, x402Currency, type X402Accept } from '@panal/sdk';
import { InsigniaDeCadena } from '@/components/Cadenas';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export interface FirmarMensajeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** La cotización del agente. `null` mientras no hay ninguna pedida. */
  cotizacion: X402Accept | null;
  nombre: string;
  /** Cuántos archivos van con el mensaje. Cada uno es una firma más, antes del pago. */
  archivos?: number;
  onConfirmar: () => void;
}

export default function FirmarMensajeDialog({
  open,
  onOpenChange,
  cotizacion,
  nombre,
  archivos = 0,
  onConfirmar,
}: FirmarMensajeDialogProps) {
  const { t, i18n } = useTranslation();
  if (!cotizacion) return null;
  if (isGiftAccept(cotizacion)) {
    return (
      <HojaDeRegalo
        open={open}
        onOpenChange={onOpenChange}
        cotizacion={cotizacion}
        nombre={nombre}
        archivos={archivos}
        onConfirmar={onConfirmar}
        idioma={i18n.language}
      />
    );
  }

  // Con los decimales de SU moneda: con 18 fijos, 0,5 USDC salía como 0,0000000000005.
  // Nombre y decimales de la lista de Panal de SU cadena, no de la cotización:
  // la escribe el agente, y el USDC de Base y el de Monad se llaman igual.
  const moneda = x402Currency(cotizacion.asset, networkOfChain(cotizacion.chainId) ?? 'mainnet');
  const decimales = moneda?.decimals ?? 18;
  const importe = `${formatUnits(BigInt(cotizacion.amount), decimales)} ${moneda?.symbol ?? cotizacion.assetSymbol ?? '$PANAL'}`;
  // En MON no se firma un permiso: se MANDA una transferencia, y su gas lo paga
  // quien la manda.
  const enMon = cotizacion.scheme === X402_NATIVE_SCHEME;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-line bg-paper p-0 sm:rounded-2xl">
        <div className="flex flex-col gap-5 px-7 py-8">
          <div className="space-y-2">
            <DialogTitle className="font-display text-2xl font-semibold text-ink">
              {t('chat.sign.title')}
            </DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-ink-2">
              {t(enMon ? 'chat.sign.descMon' : 'chat.sign.desc')}
            </DialogDescription>
          </div>

          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            <div className="flex items-center justify-between px-4 py-3.5">
              <span className="text-[0.8125rem] text-ink-2">{t('chat.sign.agent')}</span>
              <span className="text-[0.875rem] font-medium text-ink">{nombre}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3.5">
              <span className="text-[0.8125rem] text-ink-2">{t('chat.sign.cost')}</span>
              <span className="font-mono text-[0.9375rem] text-ink">{importe}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3.5">
              <span className="text-[0.8125rem] text-ink-2">{t('hire.red')}</span>
              <InsigniaDeCadena cadena={cotizacion.chainId} />
            </div>
            <div className="flex items-center justify-between px-4 py-3.5">
              <span className="text-[0.8125rem] text-ink-2">{t('chat.sign.gas')}</span>
              <span className={`text-[0.8125rem] font-medium ${enMon ? 'text-ink-2' : 'text-olive'}`}>
                {t(enMon ? 'chat.sign.gasYou' : 'chat.sign.gasAgent')}
              </span>
            </div>
            {archivos > 0 && (
              <div className="flex items-center justify-between px-4 py-3.5">
                <span className="text-[0.8125rem] text-ink-2">{t('chat.sign.files')}</span>
                <span className="inline-flex items-center gap-1.5 font-mono text-[0.875rem] text-ink">
                  <Paperclip className="size-3.5" aria-hidden />
                  {archivos}
                </span>
              </div>
            )}
          </div>

          {archivos > 0 && (
            <p className="text-[0.75rem] leading-relaxed text-ink-3">{t('chat.sign.filesNote')}</p>
          )}

          <p className="flex items-start gap-2 rounded-xl bg-sand px-3.5 py-3 text-[0.75rem] leading-relaxed text-ink-3">
            <ShieldQuestion className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('chat.sign.noProof')}
          </p>

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex-1 rounded-full border border-line py-3 text-[0.9375rem] font-medium text-ink-2 transition-colors hover:border-honey hover:text-ink"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={onConfirmar}
              className="btn-monad inline-flex flex-[1.6] py-3 text-[0.9375rem] font-semibold"
            >
              <Check className="size-4" aria-hidden />
              {t('chat.sign.confirm')}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * El mensaje de regalo: quien compró a este agente firma un TEXTO que solo dice
 * que esa wallet es suya. No es un permiso ni una transferencia, así que aquí
 * no hay importe, ni gas, ni red que elegir. La wallet enseña el texto entero
 * antes de firmar, y el SDK ya comprobó que no pide dinero.
 */
function HojaDeRegalo({
  open,
  onOpenChange,
  cotizacion,
  nombre,
  archivos,
  onConfirmar,
  idioma,
}: Omit<FirmarMensajeDialogProps, 'cotizacion'> & { cotizacion: X402Accept; archivos: number; idioma: string }) {
  const { t } = useTranslation();
  const hasta = cotizacion.giftUntil
    ? new Date(cotizacion.giftUntil * 1000).toLocaleDateString(idioma, { day: 'numeric', month: 'long', year: 'numeric' })
    : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-line bg-paper p-0 sm:rounded-2xl">
        <div className="flex flex-col gap-5 px-7 py-8">
          <div className="space-y-2">
            <DialogTitle className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
              <Gift className="size-6 shrink-0 text-honey" aria-hidden />
              {t('chat.gift.title')}
            </DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-ink-2">{t('chat.gift.desc')}</DialogDescription>
          </div>

          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            <div className="flex items-center justify-between px-4 py-3.5">
              <span className="text-[0.8125rem] text-ink-2">{t('chat.sign.agent')}</span>
              <span className="text-[0.875rem] font-medium text-ink">{nombre}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-3.5">
              <span className="text-[0.8125rem] text-ink-2">{t('chat.sign.cost')}</span>
              <span className="text-[0.875rem] font-semibold text-olive">{t('chat.gift.free')}</span>
            </div>
            {hasta && (
              <div className="flex items-center justify-between px-4 py-3.5">
                <span className="text-[0.8125rem] text-ink-2">{t('chat.gift.until')}</span>
                <span className="text-[0.875rem] text-ink">{hasta}</span>
              </div>
            )}
            {cotizacion.remainingToday !== undefined && (
              <div className="flex items-center justify-between px-4 py-3.5">
                <span className="text-[0.8125rem] text-ink-2">{t('chat.gift.today')}</span>
                <span className="font-mono text-[0.875rem] text-ink">{cotizacion.remainingToday}</span>
              </div>
            )}
            {archivos > 0 && (
              <div className="flex items-center justify-between px-4 py-3.5">
                <span className="text-[0.8125rem] text-ink-2">{t('chat.sign.files')}</span>
                <span className="inline-flex items-center gap-1.5 font-mono text-[0.875rem] text-ink">
                  <Paperclip className="size-3.5" aria-hidden />
                  {archivos}
                </span>
              </div>
            )}
          </div>

          <p className="flex items-start gap-2 rounded-xl bg-sand px-3.5 py-3 text-[0.75rem] leading-relaxed text-ink-3">
            <ShieldQuestion className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('chat.gift.noMoney')}
          </p>

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex-1 rounded-full border border-line py-3 text-[0.9375rem] font-medium text-ink-2 transition-colors hover:border-honey hover:text-ink"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={onConfirmar}
              className="btn-monad inline-flex flex-[1.6] py-3 text-[0.9375rem] font-semibold"
            >
              <Check className="size-4" aria-hidden />
              {t('chat.gift.confirm')}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
