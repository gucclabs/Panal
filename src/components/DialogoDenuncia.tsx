/**
 * Panal — la ventana de «Denunciar»: qué ha pasado, qué se manda y qué contestó el
 * buzón. Se monta una vez, en el Layout, y la abre `denuncia.poner` (ver
 * `lib/denuncias.ts`). La app tiene la suya en `HojaDenuncia.tsx`.
 */
import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { useSignMessage } from 'wagmi';
import type { Address } from 'viem';
import { MAX_NOTA_DE_DENUNCIA, MOTIVOS_DE_DENUNCIA, type MotivoDeDenuncia, type RespuestaDeDenuncia } from '@panal/sdk';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useWallet } from '@/hooks/useWallet';
import { claveDeFallo, denuncia, denunciar, type LoDenunciado } from '@/lib/denuncias';

export default function DialogoDenuncia() {
  const { t } = useTranslation();
  const que = useSyncExternalStore(denuncia.suscribir, denuncia.actual, denuncia.actual);
  const cerrar = () => denuncia.poner(null);
  return (
    <Dialog open={que !== null} onOpenChange={(abierto) => !abierto && cerrar()}>
      <DialogContent data-lenis-prevent className="flex max-h-[92dvh] flex-col">
        <DialogTitle pieza="escudo" className="pe-10">
          {t(que?.nombre ? 'denuncia.titulo' : 'denuncia.tituloCuenta')}
        </DialogTitle>
        <DialogDescription className="-mt-1 break-words text-start text-[0.875rem] text-ink-2">{que?.nombre ?? t('denuncia.pregunta')}</DialogDescription>
        <DialogBody>{que && <Formulario key={`${que.tarea} ${que.hash ?? ''}`} que={que} cerrar={cerrar} />}</DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function Formulario({ que, cerrar }: { que: LoDenunciado; cerrar: () => void }) {
  const { t } = useTranslation();
  const { address } = useWallet();
  const { signMessageAsync } = useSignMessage();
  const [motivo, setMotivo] = useState<MotivoDeDenuncia | null>(null);
  const [nota, setNota] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [hecha, setHecha] = useState<RespuestaDeDenuncia | null>(null);

  if (hecha) {
    return (
      <div className="flex flex-col gap-4" role="status">
        <p className="text-[0.9375rem] leading-relaxed text-ink">
          {hecha.repetida && `${t('denuncia.yaEstaba')} `}
          {hecha.estado === 'confirmada' ? t('denuncia.confirmada', { firma: hecha.firma ?? '' }) : t('denuncia.recibida')}
        </p>
        <button type="button" onClick={cerrar} className="btn btn-miel self-end">
          {t('revision.entendido')}
        </button>
      </div>
    );
  }

  const enviar = async () => {
    if (!address || !motivo) return;
    setEnviando(true);
    setFallo(null);
    try {
      setHecha(await denunciar({ que, yo: address as Address, firmar: (message) => signMessageAsync({ message }), motivo, nota }));
    } catch (err) {
      setFallo(claveDeFallo(err));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void enviar();
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className={que.nombre ? 'mb-2 text-[0.875rem] font-semibold text-ink' : 'sr-only'}>{t('denuncia.pregunta')}</legend>
        {MOTIVOS_DE_DENUNCIA.map((m) => (
          <label key={m} className="pozo flex cursor-pointer items-center gap-3 px-4 py-3 text-[0.875rem] leading-snug text-ink">
            <input type="radio" name="motivo" checked={motivo === m} onChange={() => setMotivo(m)} className="size-4 shrink-0 accent-[#E29A2E]" />
            {t(`denuncia.motivos.${m}`)}
          </label>
        ))}
      </fieldset>
      <textarea
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        maxLength={MAX_NOTA_DE_DENUNCIA}
        rows={3}
        placeholder={t('denuncia.nota')}
        aria-label={t('denuncia.nota')}
        className="campo w-full resize-y px-4 py-3 text-[0.9375rem] leading-relaxed text-ink"
      />
      <p className="text-[0.8125rem] leading-relaxed text-ink-2">{t(que.hash ? 'denuncia.seManda' : 'denuncia.seMandaCuenta')}</p>
      {fallo && (
        <p role="alert" className="text-[0.8125rem] text-terra">
          {t(`denuncia.${fallo}`)}
        </p>
      )}
      <button type="submit" disabled={!motivo || !address || enviando} className="btn btn-miel self-end">
        {enviando && <Loader2 size={15} className="animate-spin" aria-hidden />}
        {t(enviando ? 'denuncia.enviando' : 'denuncia.enviar')}
      </button>
    </form>
  );
}
