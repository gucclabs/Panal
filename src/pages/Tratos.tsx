/**
 * `/tratos` — empezar un trato con otra persona, y los de este navegador.
 *
 * Un trato es acordar con alguien concreto un trabajo, un precio y un plazo,
 * y pagarlo por el escrow como cualquier encargo. Aquí se firma la primera
 * oferta y sale el enlace para mandárselo a la otra persona. La descripción
 * va cifrada con una clave que solo está en ese enlace (ver `lib/tratos.ts`).
 *
 * Y se puede pegar el enlace que te mandaron. Tocarlo ya abre el trato, pero a
 * veces llega a otro dispositivo (al teléfono, y se quiere abrir en el
 * ordenador) o a un sitio donde no se puede tocar: pegarlo aquí no falla.
 *
 * Si la otra persona ya usa Panal, en vez del enlace se puede pegar su
 * dirección: el trato le llega a su bandeja (`ElegirDestino`). Y aquí está la
 * tuya, con los que te dirigieron a ti (`BandejaDeTratos`).
 */

import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSignMessage } from 'wagmi';
import { toast } from 'sonner';
import { ClipboardPaste, Handshake, Link2, Wallet } from 'lucide-react';
import { enlaceDeTrato, nuevaClaveDeTrato, nuevoIdDeTrato } from '@panal/sdk';
import type { Address } from 'viem';
import { useWallet } from '@/hooks/useWallet';
import FormularioDeOferta, { type OfertaEscrita } from '@/components/tratos/FormularioDeOferta';
import MisTratos from '@/components/tratos/MisTratos';
import BandejaDeTratos from '@/components/tratos/BandejaDeTratos';
import ElegirDestino from '@/components/tratos/ElegirDestino';
import { useDestinoDeTrato, type ModoDeTrato } from '@/hooks/useDestinoDeTrato';
import { crearTrato, tratoDeEnlace, tratosGuardados } from '@/lib/tratos';
import { mensajeDeFallo } from '@/lib/fallosDeTrato';

export default function Tratos() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { connected, connect, address } = useWallet();
  const { signMessageAsync } = useSignMessage();
  const [enviando, setEnviando] = useState(false);
  const [mios] = useState(() => tratosGuardados());
  const [enlace, setEnlace] = useState('');
  const pegado = tratoDeEnlace(enlace);
  const [modo, setModo] = useState<ModoDeTrato>('enlace');
  const [direccion, setDireccion] = useState('');
  const destino = useDestinoDeTrato(direccion, address as Address | undefined);
  const faltaDestino = modo === 'direccion' && destino.tipo !== 'lista';
  // Leer el portapapeles lo dejan Chrome, Edge, Safari y Firefox reciente; donde
  // no, el botón no sale y se pega a mano en el campo.
  const puedePegar = typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function';

  useEffect(() => {
    document.title = t('trato.metaTitle');
  }, [t]);

  const crear = async (o: OfertaEscrita) => {
    if (!address || faltaDestino) return;
    const para = modo === 'direccion' && destino.tipo === 'lista' ? destino.destino : undefined;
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
        para,
      });
      if (para) toast(t('trato.destino.enviado'));
      // La ruta con su clave detrás de la `#`: es el enlace que se comparte.
      const enlace = new URL(enlaceDeTrato(window.location.origin, id, clave));
      navigate(`${enlace.pathname}${enlace.hash}`, { state: { recienCreado: true } });
    } catch (err) {
      toast.error(mensajeDeFallo(t, err));
      setEnviando(false);
    }
  };

  const abrirPegado = (e?: FormEvent) => {
    e?.preventDefault();
    if (pegado) navigate(`/trato/${pegado.id}#k=${pegado.clave}`);
  };

  const alPegar = async () => {
    try {
      const texto = (await navigator.clipboard.readText()).trim();
      if (!texto) return;
      setEnlace(texto);
      // Si lo pegado ya es un enlace entero, se abre sin otro clic.
      const trato = tratoDeEnlace(texto);
      if (trato) navigate(`/trato/${trato.id}#k=${trato.clave}`);
    } catch {
      toast.info(t('trato.abrirEnlace.sinPermiso'));
      document.getElementById('enlace-de-trato')?.focus();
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

      {/* Abrir el que te mandaron: no hace falta wallet para verlo. */}
      <form onSubmit={abrirPegado} className="mb-6 rounded-2xl border border-line bg-paper p-4 sm:p-5">
        <label htmlFor="enlace-de-trato" className="flex items-center gap-2 text-[0.875rem] font-semibold text-ink">
          <Link2 size={16} className="text-honey-deep" aria-hidden />
          {t('trato.abrirEnlace.titulo')}
        </label>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            id="enlace-de-trato"
            value={enlace}
            onChange={(e) => setEnlace(e.target.value)}
            placeholder="https://panal.lat/trato/…"
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            className="min-w-0 grow rounded-xl border border-line bg-cream px-3 py-2.5 font-mono text-[0.8125rem] text-ink outline-none placeholder:text-ink-3 focus:border-honey"
          />
          <div className="flex shrink-0 gap-2">
            {puedePegar && (
              <button
                type="button"
                onClick={() => void alPegar()}
                className="inline-flex grow items-center justify-center gap-1.5 rounded-xl border border-line px-3.5 py-2.5 text-[0.8125rem] text-ink-2 transition-colors hover:bg-cream sm:grow-0"
              >
                <ClipboardPaste size={15} aria-hidden />
                {t('trato.abrirEnlace.pegar')}
              </button>
            )}
            <button
              type="submit"
              disabled={!pegado}
              className="grow rounded-xl border border-honey px-4 py-2.5 text-[0.8125rem] font-semibold text-honey-deep transition-colors hover:bg-honey/10 disabled:opacity-40 disabled:hover:bg-transparent sm:grow-0"
            >
              {t('trato.abrirEnlace.abrir')}
            </button>
          </div>
        </div>
        {enlace.trim() && !pegado && <p className="mt-2 text-[0.75rem] leading-relaxed text-terra">{t('trato.abrirEnlace.malo')}</p>}
      </form>

      {/* Lo que te mandaron a tu dirección, y luego los tuyos: quien vuelve a
          /tratos casi siempre viene a abrir uno. */}
      {connected && address && <BandejaDeTratos cuenta={address as Address} className="mb-6" />}
      {mios.length > 0 && <MisTratos tratos={mios} className="mb-8" />}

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
          <ElegirDestino
            modo={modo}
            alCambiarModo={setModo}
            direccion={direccion}
            alCambiarDireccion={setDireccion}
            estado={destino}
          />
          <FormularioDeOferta
            textoBoton={modo === 'direccion' ? t('trato.destino.crear') : t('trato.nuevo.crear')}
            enviando={enviando}
            bloqueado={faltaDestino}
            onEnviar={crear}
          />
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

    </div>
  );
}
