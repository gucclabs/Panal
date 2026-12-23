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
import { ClipboardPaste } from 'lucide-react';
import { enlaceDeTrato, nuevaClaveDeTrato, nuevoIdDeTrato } from '@panal/sdk';
import type { Address } from 'viem';
import { useWallet } from '@/hooks/useWallet';
import FormularioDeOferta, { type OfertaEscrita } from '@/components/tratos/FormularioDeOferta';
import { Numero } from '@/components/piezas/Celda';
import Losa from '@/components/piezas/Losa';
import MisTratos from '@/components/tratos/MisTratos';
import BandejaDeTratos from '@/components/tratos/BandejaDeTratos';
import ElegirDestino from '@/components/tratos/ElegirDestino';
import { useDestinoDeTrato, type ModoDeTrato } from '@/hooks/useDestinoDeTrato';
import { crearTrato, tratoDeEnlace, tratosGuardados } from '@/lib/tratos';
import { mensajeDeFallo } from '@/lib/fallosDeTrato';
import Ambiente from '@/components/piezas/Ambiente';

/** Los tres pasos, cada uno con su dibujo: se escribe, se habla y se deja en garantía. */
const PASOS = [
  { paso: 'uno', pieza: 'archivo', fondo: 'carbon' },
  { paso: 'dos', pieza: 'chat', fondo: 'negro' },
  { paso: 'tres', pieza: 'garantia', fondo: 'miel' },
] as const;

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
    <div className="con-ambiente relative pb-20 md:pb-28">
      <Ambiente pieza="trato" />
      <header className="container-hive relative pb-6 pt-8 md:pb-10 md:pt-14">
        <h1 className="display-l max-w-[13ch]">{t('trato.nuevo.titulo')}</h1>
        <p className="mt-4 max-w-xl text-[1.0625rem] leading-[1.6] text-ink-2">{t('trato.nuevo.intro')}</p>
      </header>

      <div className="container-hive relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-8">
        <div className="flex min-w-0 flex-col gap-6">
          {/* Qué va a pasar, antes de pedirle nada. */}
          <ol className="grid gap-3 sm:max-lg:grid-cols-3 xl:grid-cols-3">
            {PASOS.map(({ paso, pieza, fondo }, i) => (
              <li key={paso} className="min-w-0">
                <Losa
                  fondo={fondo}
                  pieza={pieza}
                  suelta
                  anchoPieza={112}
                  clasePieza="bottom-1/2 end-1 w-20 translate-y-1/2 [--fuera:0.5rem] [--fuera-lado:-0.25rem] sm:max-lg:esquina-dibujo sm:max-lg:w-28 sm:max-lg:translate-y-0 lg:max-xl:w-24 xl:esquina-dibujo xl:w-28 xl:translate-y-0"
                  className="h-full pe-24 sm:max-lg:min-h-[15.5rem] sm:max-lg:pe-[--p] lg:max-xl:pe-32 xl:min-h-[15.5rem] xl:pe-[--p]"
                >
                  <Numero n={i + 1} tamano={34} color={fondo === 'carbon' ? undefined : '#17110A'} tinta={fondo === 'carbon' ? undefined : '#FFC53A'} />
                  <span className="mt-3 text-[0.9375rem] font-medium leading-[1.45] text-ink">{t(`trato.nuevo.pasos.${paso}`)}</span>
                </Losa>
              </li>
            ))}
          </ol>

          {/* Abrir el que te mandaron: no hace falta wallet para verlo. */}
          <form onSubmit={abrirPegado} className="tarjeta p-5 md:p-6">
            <label htmlFor="enlace-de-trato" className="titulo-ficha">
              {t('trato.abrirEnlace.titulo')}
            </label>
            <div className="mt-3.5 flex flex-col gap-2 sm:flex-row">
              <input
                id="enlace-de-trato"
                value={enlace}
                onChange={(e) => setEnlace(e.target.value)}
                placeholder="https://panal.lat/trato/…"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                className="campo min-w-0 grow px-4 py-2.5 font-mono text-[0.8125rem] text-ink"
              />
              <div className="flex shrink-0 gap-2">
                {puedePegar && (
                  <button
                    type="button"
                    onClick={() => void alPegar()}
                    className="btn btn-oro grow sm:grow-0"
                  >
                    <ClipboardPaste size={16} aria-hidden />
                    {t('trato.abrirEnlace.pegar')}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={!pegado}
                  className="btn btn-miel grow sm:grow-0"
                >
                  {t('trato.abrirEnlace.abrir')}
                </button>
              </div>
            </div>
            {enlace.trim() && !pegado && <p className="mt-2 text-[0.8125rem] leading-relaxed text-terra">{t('trato.abrirEnlace.malo')}</p>}
          </form>

          {/* Lo que te mandaron a tu dirección, y luego los tuyos: quien vuelve a
              /tratos casi siempre viene a abrir uno. */}
          {connected && address && <BandejaDeTratos cuenta={address as Address} />}
          {mios.length > 0 && <MisTratos tratos={mios} className="mt-2" />}
        </div>

        <aside className="min-w-0">
          {!connected ? (
            <Losa
              fondo="miel"
              pieza="wallet"
              anchoPieza={190}
              clasePieza="w-36 md:w-44 [--fuera:1.25rem]"
              className="min-h-[19rem] [--p:1.5rem] md:[--p:1.75rem]"
              pie={
                <button type="button" onClick={connect} className="btn btn-l btn-linea">
                  {t('nav.connect')}
                </button>
              }
            >
              <p className="titulo-seccion max-w-[16rem]">{t('trato.nuevo.conecta')}</p>
            </Losa>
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
        </aside>
      </div>
    </div>
  );
}
