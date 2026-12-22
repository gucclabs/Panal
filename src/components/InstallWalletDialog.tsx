/**
 * Panal — Diálogo "Necesitas una wallet".
 * Se abre desde WalletProvider cuando el usuario pulsa "Conectar wallet"
 * sin tener ninguna wallet EVM inyectada (móvil o desktop sin extensión).
 * Ofrece instalar MetaMask o Trust Wallet y, en móvil, abrir la dapp dentro
 * del navegador de cada app vía deep link.
 */

import { useTranslation } from 'react-i18next';
import { ExternalLink, Smartphone, Wallet } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import Celda from '@/components/piezas/Celda';

export interface InstallWalletDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const IS_MOBILE =
  typeof navigator !== 'undefined' && /Android|iPhone|iPad/i.test(navigator.userAgent);

/** window.open siempre con noopener/noreferrer (la pestaña nueva queda aislada). */
function openExternal(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer');
}

export default function InstallWalletDialog({ open, onOpenChange }: InstallWalletDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md p-0">
        <div className="flex flex-col items-center gap-5 px-7 py-9 text-center">
          <Celda Icono={Wallet} tamano={64} />
          <div className="space-y-2">
            <DialogTitle className="titulo-seccion">
              {t('wallet.needWallet')}
            </DialogTitle>
            <DialogDescription className="text-sm leading-relaxed text-ink-2">
              {t('wallet.needWalletDesc')}
            </DialogDescription>
          </div>
          <div className="flex w-full flex-col gap-3">
            {IS_MOBILE ? (
              <>
                <button
                  type="button"
                  className="btn btn-l btn-miel w-full"
                  onClick={() =>
                    openExternal(`https://metamask.app.link/dapp/${window.location.host}`)
                  }
                >
                  <Smartphone className="size-4" aria-hidden />
                  {t('wallet.openInMetamask')}
                </button>
                <button
                  type="button"
                  className="btn btn-l btn-linea w-full"
                  onClick={() =>
                    openExternal(
                      `https://link.trustwallet.com/open_url?coin_id=60&url=${encodeURIComponent(window.location.href)}`,
                    )
                  }
                >
                  <Smartphone className="size-4" aria-hidden />
                  {t('wallet.openInTrust')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-l btn-miel w-full"
                  onClick={() => openExternal('https://metamask.io/download')}
                >
                  <ExternalLink className="size-4" aria-hidden />
                  {t('wallet.installMetamask')}
                </button>
                <button
                  type="button"
                  className="btn btn-l btn-linea w-full"
                  onClick={() => openExternal('https://trustwallet.com/download')}
                >
                  <ExternalLink className="size-4" aria-hidden />
                  {t('wallet.installTrust')}
                </button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
