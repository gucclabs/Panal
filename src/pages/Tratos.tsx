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
import Celda, { Numero } from '@/components/piezas/Celda';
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
    <div className="relative">
      <div className="ambiente" aria-hidden />
      <div className="container-hive relative max-w-2xl py-8 md:py-10">
      <div className="mb-8 flex items-start gap-4">
        <Celda Icono={Handshake} tamano={48} className="hidden sm:inline-flex" />
        <div className="space-y-2">
          <h1 className="titulo-pagina">{t('trato.nuevo.titulo')}</h1>
          <p className="text-[0.9375rem] leading-relaxed text-ink-2">{t('trato.nuevo.intro')}</p>
        </div>
      </div>

      {/* Qué va a pasar, antes de pedirle nada. */}
      <ol className="pozo mb-6 grid gap-4 p-4 text-[0.8125rem] leading-relaxed text-ink-2 sm:grid-cols-3 sm:p-5">
        {(['uno', 'dos', 'tres'] as const).map((paso, i) => (
          <li key={paso} className="flex items-start gap-3 sm:flex-col sm:gap-2">
            <Numero n={i + 1} tamano={30} />
            <span className="min-w-0">{t(`trato.nuevo.pasos.${paso}`)}</span>
          </li>
        ))}
      </ol>

      {/* Abrir el que te mandaron: no hace falta wallet para verlo. */}
      <form onSubmit={abrirPegado} className="tarjeta mb-6 p-5">
        <label htmlFor="enlace-de-trato" className="titulo-ficha con-icono gap-2.5">
          <Link2 size={16} className="text-monad-mist" aria-hidden />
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
            className="campo min-w-0 grow px-3 py-2.5 font-mono text-[0.8125rem] text-ink"
          />
          <div className="flex shrink-0 gap-2">
            {puedePegar && (
              <button
                type="button"
                onClick={() => void alPegar()}
                className="btn btn-linea grow sm:grow-0"
              >
                <ClipboardPaste size={15} aria-hidden />
                {t('trato.abrirEnlace.pegar')}
              </button>
            )}
            <button
              type="submit"
              disabled={!pegado}
              className="btn btn-violeta grow sm:grow-0"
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
        <div className="tarjeta flex flex-col items-center gap-4 px-6 py-10 text-center">
          <Celda Icono={Wallet} tamano={52} />
          <p className="max-w-sm text-[0.9375rem] leading-relaxed text-ink-2">{t('trato.nuevo.conecta')}</p>
          <button type="button" onClick={connect} className="btn btn-miel">
            {t('nav.connect')}
          </button>
        </div>
      ) : (
        <div className="tarjeta p-5 sm:p-6">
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
      </div>
    </div>
  );
}
