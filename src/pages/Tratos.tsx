/**
 * `/tratos` — empezar un trato con otra persona, y los de este navegador.
 *
 * Un trato es acordar con alguien concreto un trabajo, un precio y un plazo,
 * y pagarlo por el escrow como cualquier encargo. Aquí se firma la primera
 * oferta y sale el enlace para mandárselo a la otra persona. La descripción
 * va cifrada con una clave que solo está en ese enlace (ver `lib/tratos.ts`).
 */

import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSignMessage } from 'wagmi';
import { toast } from 'sonner';
import { Handshake, Wallet } from 'lucide-react';
import { enlaceDeTrato, nuevaClaveDeTrato, nuevoIdDeTrato } from '@panal/sdk';
import type { Address } from 'viem';
import { useWallet } from '@/hooks/useWallet';
import FormularioDeOferta, { type OfertaEscrita } from '@/components/tratos/FormularioDeOferta';
import { crearTrato, tratosGuardados } from '@/lib/tratos';
import { mensajeDeFallo } from '@/lib/fallosDeTrato';

export default function Tratos() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { connected, connect, address } = useWallet();
  const { signMessageAsync } = useSignMessage();
  const [enviando, setEnviando] = useState(false);
  const [mios] = useState(() => tratosGuardados());

  useEffect(() => {
    document.title = t('trato.metaTitle');
  }, [t]);

  const crear = async (o: OfertaEscrita) => {
    if (!address) return;
    setEnviando(true);
    const id = nuevoIdDeTrato();
    const clave = nuevaClaveDeTrato();
    try {
      await crearTrato({
        id,
        clave,
        de: address as Address,
        rol: o.rol,
        terminos: o.terminos,
        contenido: o.contenido,
        firmar: (message) => signMessageAsync({ message }),
      });
      // La ruta con su clave detrás de la `#`: es el enlace que se comparte.
      const enlace = new URL(enlaceDeTrato(window.location.origin, id, clave));
      navigate(`${enlace.pathname}${enlace.hash}`, { state: { recienCreado: true } });
    } catch (err) {
      toast.error(mensajeDeFallo(t, err));
      setEnviando(false);
    }
  };

  return (
    <div className="container-hive max-w-2xl py-10">
      <div className="mb-8 flex items-start gap-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-honey/15 text-honey-deep">
          <Handshake size={22} aria-hidden />
        </span>
        <div className="space-y-2">
          <h1 className="display-m text-ink">{t('trato.nuevo.titulo')}</h1>
          <p className="text-[0.9375rem] leading-relaxed text-ink-2">{t('trato.nuevo.intro')}</p>
        </div>
      </div>

      {!connected ? (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-line bg-cream px-6 py-12 text-center">
          <Wallet className="size-7 text-ink-3" aria-hidden />
          <p className="max-w-sm text-[0.9375rem] leading-relaxed text-ink-2">{t('trato.nuevo.conecta')}</p>
          <button type="button" onClick={connect} className="btn-monad inline-flex px-6 py-3 text-[0.9375rem] font-semibold">
            {t('nav.connect')}
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-line bg-paper p-5 sm:p-6">
          <FormularioDeOferta textoBoton={t('trato.nuevo.crear')} enviando={enviando} onEnviar={crear} />
        </div>
      )}

      <ol className="mt-8 grid gap-3 text-[0.8125rem] leading-relaxed text-ink-2 sm:grid-cols-3">
        {(['uno', 'dos', 'tres'] as const).map((paso, i) => (
          <li key={paso} className="rounded-xl border border-line px-4 py-3">
            <span className="mb-1 block font-mono text-[0.6875rem] text-honey-deep">{i + 1}</span>
            {t(`trato.nuevo.pasos.${paso}`)}
          </li>
        ))}
      </ol>

      {mios.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 text-[0.9375rem] font-semibold text-ink">{t('trato.mios')}</h2>
          <ul className="flex flex-col gap-1.5">
            {mios.map((m) => (
              <li key={m.id}>
                <Link
                  to={`/trato/${m.id}#k=${m.clave}`}
                  className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-cream"
                >
                  <span className="font-mono text-[0.8125rem] text-ink-2">{m.id.slice(0, 8)}…</span>
                  <span className="text-[0.75rem] text-ink-3">
                    {new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(m.ts)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
