/**
 * La bandeja: los tratos que alguien dirigió a esta cuenta pegando su
 * dirección, y los que esta dirigió desde otro dispositivo.
 *
 * Solo enseña los que todavía no se han abierto en este navegador: al abrir
 * uno, su clave queda guardada aquí y pasa a «Tus tratos», como uno que llegó
 * con su enlace. Los cancelados y los caducados no se enseñan.
 *
 * Verla pide una firma que vale un día (`leerBandeja`): sin ella, cualquiera
 * sabría quién le propone qué a quién. Mientras vale, se mira sola cada
 * minuto. Abrir un trato pide la clave de cifrado de la cuenta (una
 * firma por sesión en la web; nada en la app).
 *
 * Desde aquí se puede bloquear a quien manda: el buzón no le deja dirigirte
 * más tratos y los que tenga desaparecen de la bandeja.
 *
 * Y si la cuenta no tiene todavía su clave de cifrado publicada, nadie puede
 * dirigirle un trato: arriba sale un aviso con el botón para publicarla (dos
 * firmas, una vez). Solo va la pública; las privadas no salen de la wallet.
 */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSignMessage } from 'wagmi';
import { toast } from 'sonner';
import type { Address } from 'viem';
import { Ban, ChevronRight, Inbox, KeyRound, Loader2 } from 'lucide-react';
import { descifrarOferta, ofertaVigente } from '@panal/sdk';
import EtiquetaDeEstado from '@/components/tratos/EtiquetaDeEstado';
import {
  abrirInvitacion,
  bloquearCuenta,
  claveGuardada,
  diasLegibles,
  hayFirmaDeBandeja,
  importeLegible,
  leerBandeja,
  type TratoLeido,
} from '@/lib/tratos';
import { esRechazoDeFirma, mensajeDeFallo } from '@/lib/fallosDeTrato';
import { publicarMiClave, tieneClavePublicada } from '@/lib/cifrado';
import { cn } from '@/lib/utils';

const corta = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const igual = (a: string | null | undefined, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

export default function BandejaDeTratos({ cuenta, className }: { cuenta: Address; className?: string }) {
  const { t } = useTranslation();
  const { signMessageAsync } = useSignMessage();
  const queryClient = useQueryClient();
  const firmar = (message: string) => signMessageAsync({ message });
  const [pedida, setPedida] = useState(() => hayFirmaDeBandeja(cuenta));
  const [pidiendo, setPidiendo] = useState(false);
  const clave = ['bandeja-de-tratos', cuenta.toLowerCase()];
  const consulta = useQuery({
    queryKey: clave,
    queryFn: () => leerBandeja(cuenta),
    enabled: pedida,
    staleTime: 15_000,
    refetchInterval: 60_000,
    retry: 1,
  });

  const verBandeja = async () => {
    setPidiendo(true);
    try {
      queryClient.setQueryData(clave, await leerBandeja(cuenta, firmar));
      setPedida(true);
    } catch (err) {
      toast.error(mensajeDeFallo(t, err));
    } finally {
      setPidiendo(false);
    }
  };

  const desbloquear = async (otra: Address) => {
    try {
      await bloquearCuenta(cuenta, otra, false, firmar);
      await queryClient.invalidateQueries({ queryKey: clave });
      toast(t('trato.bandeja.desbloqueadoToast'));
    } catch (err) {
      toast.error(mensajeDeFallo(t, err));
    }
  };

  const titulo = (
    <>
      <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold text-ink">
        <Inbox size={17} className="text-honey-deep" aria-hidden />
        {t('trato.bandeja.titulo')}
      </h2>
      <RecibirEnMiDireccion cuenta={cuenta} firmar={firmar} />
    </>
  );

  if (!pedida) {
    return (
      <section className={cn('rounded-2xl border border-line bg-paper p-5', className)}>
        {titulo}
        <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-ink-2">{t('trato.bandeja.pedirTexto')}</p>
        <button
          type="button"
          onClick={() => void verBandeja()}
          disabled={pidiendo}
          className="mt-3 inline-flex items-center gap-2 rounded-full border border-honey px-4 py-2 text-[0.8125rem] font-semibold text-honey-deep transition-colors hover:bg-honey/10 disabled:opacity-60"
        >
          {pidiendo && <Loader2 size={14} className="animate-spin" aria-hidden />}
          {t('trato.bandeja.ver')}
        </button>
      </section>
    );
  }

  const bandeja = consulta.data;
  // Solo lo que sigue vivo y no se ha abierto ya aquí (eso está en «Tus tratos»).
  const pendientes = (bandeja?.tratos ?? []).filter(
    (x) => x.estado !== 'cancelado' && x.estado !== 'caducado' && !claveGuardada(x.id),
  );

  return (
    <section className={cn('rounded-2xl border border-line bg-paper p-5', className)}>
      {titulo}
      {consulta.isPending ? (
        <p className="mt-3 flex items-center gap-2 text-[0.8125rem] text-ink-3">
          <Loader2 size={14} className="animate-spin" aria-hidden />
          {t('trato.cargando')}
        </p>
      ) : consulta.isError && !bandeja ? (
        <p className="mt-2 text-[0.8125rem] text-ink-2">
          {t('trato.bandeja.error')}{' '}
          <button type="button" onClick={() => void verBandeja()} className="font-semibold text-honey-deep underline underline-offset-4">
            {t('trato.reintentar')}
          </button>
        </p>
      ) : pendientes.length === 0 ? (
        <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-ink-2">{t('trato.bandeja.vacia')}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {pendientes.map((x) => (
            <li key={x.id}>
              <Fila trato={x} cuenta={cuenta} firmar={firmar} alBloquear={() => void queryClient.invalidateQueries({ queryKey: clave })} />
            </li>
          ))}
        </ul>
      )}

      {bandeja && bandeja.bloqueados.length > 0 && (
        <details className="mt-4 text-[0.8125rem] text-ink-2">
          <summary className="cursor-pointer font-medium">{t('trato.bandeja.bloqueados', { n: bandeja.bloqueados.length })}</summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {bandeja.bloqueados.map((b) => (
              <li key={b} className="flex items-center justify-between gap-3 rounded-lg bg-cream px-3 py-2">
                <span className="font-mono text-[0.75rem]">{corta(b)}</span>
                <button type="button" onClick={() => void desbloquear(b)} className="text-[0.75rem] font-semibold text-honey-deep hover:underline">
                  {t('trato.bandeja.desbloquear')}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/**
 * Sin clave publicada, nadie puede dirigirle un trato a esta cuenta: se le dice
 * y se le deja publicarla. Solo si el buzón dice que no tiene (404); si no se pudo leer,
 * no se enseña nada (no se sabe).
 */
function RecibirEnMiDireccion({ cuenta, firmar }: { cuenta: Address; firmar: (m: string) => Promise<`0x${string}`> }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const clave = ['tiene-clave', cuenta.toLowerCase()];
  const publicada = useQuery({ queryKey: clave, queryFn: () => tieneClavePublicada(cuenta), staleTime: 5 * 60_000, retry: 1 });
  const [activando, setActivando] = useState(false);
  if (publicada.data !== false) return null;

  const activar = async () => {
    setActivando(true);
    try {
      await publicarMiClave(cuenta, firmar);
      await queryClient.invalidateQueries({ queryKey: clave });
      toast.success(t('trato.bandeja.recibirHecho'));
    } catch (err) {
      if (!esRechazoDeFirma(err)) toast.error(t('trato.bandeja.recibirError'));
    } finally {
      setActivando(false);
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-honey/40 bg-honey/10 px-4 py-3">
      <p className="flex items-center gap-2 text-[0.875rem] font-semibold text-ink">
        <KeyRound size={15} className="text-honey-deep" aria-hidden />
        {t('trato.bandeja.recibirTitulo')}
      </p>
      <p className="mt-1 text-[0.8125rem] leading-relaxed text-ink-2">{t('trato.bandeja.recibirTexto')}</p>
      <button
        type="button"
        onClick={() => void activar()}
        disabled={activando}
        className="mt-2.5 inline-flex items-center gap-2 rounded-full bg-honey px-4 py-1.5 text-[0.8125rem] font-semibold text-ink transition-opacity hover:opacity-90 disabled:opacity-60"
      >
        {activando && <Loader2 size={14} className="animate-spin" aria-hidden />}
        {t('trato.bandeja.recibirBoton')}
      </button>
    </div>
  );
}

function Fila({
  trato,
  cuenta,
  firmar,
  alBloquear,
}: {
  trato: TratoLeido;
  cuenta: Address;
  firmar: (m: string) => Promise<`0x${string}`>;
  alBloquear: () => void;
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [abriendo, setAbriendo] = useState(false);
  const [bloqueando, setBloqueando] = useState(false);
  const recibido = !igual(trato.creador, cuenta);
  const otra = recibido ? trato.creador : (trato.otra ?? trato.creador);
  const oferta = ofertaVigente(trato);

  const abrir = async () => {
    setAbriendo(true);
    try {
      const k = await abrirInvitacion(trato, cuenta, firmar);
      if (k) navigate(`/trato/${trato.id}#k=${k}`);
      else toast.error(t('trato.bandeja.noAbre'));
    } catch (err) {
      toast.error(mensajeDeFallo(t, err));
    } finally {
      setAbriendo(false);
    }
  };

  const bloquear = async () => {
    if (!window.confirm(t('trato.bandeja.bloquearConfirma', { quien: corta(otra) }))) return;
    setBloqueando(true);
    try {
      await bloquearCuenta(cuenta, otra as Address, true, firmar);
      toast(t('trato.bandeja.bloqueadoToast'));
      alBloquear();
    } catch (err) {
      toast.error(mensajeDeFallo(t, err));
    } finally {
      setBloqueando(false);
    }
  };

  // Si la clave ya estuviera aquí (otra pestaña), se ve la descripción sin abrir nada.
  const k = claveGuardada(trato.id);
  const contenido = k && oferta ? descifrarOferta(oferta.sobre, k, trato.id) : null;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line px-4 py-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-[0.875rem] leading-snug text-ink">
          {contenido?.descripcion.replace(/\s+/g, ' ').slice(0, 120) ||
            t(recibido ? 'trato.bandeja.deQuien' : 'trato.bandeja.paraQuien', { quien: corta(otra) })}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.75rem] text-ink-3">
          <EtiquetaDeEstado estado={trato.estado} className="px-2.5 py-0.5 text-[0.6875rem]" />
          {oferta && (
            <span className="whitespace-nowrap">
              <span className="font-mono font-medium text-ink-2">{importeLegible(oferta.terminos, i18n.language)}</span>
              {' · '}
              {diasLegibles(oferta.terminos.plazoDias, i18n.language)}
            </span>
          )}
          <span className="font-mono">{recibido ? `← ${corta(otra)}` : `→ ${corta(otra)}`}</span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {recibido && trato.estado === 'negociando' && (
          <button
            type="button"
            onClick={() => void bloquear()}
            disabled={bloqueando}
            title={t('trato.bandeja.bloquear')}
            className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[0.75rem] text-ink-3 transition-colors hover:border-terra hover:text-terra disabled:opacity-60"
          >
            <Ban size={13} aria-hidden />
            {t('trato.bandeja.bloquear')}
          </button>
        )}
        <button
          type="button"
          onClick={() => void abrir()}
          disabled={abriendo}
          className="inline-flex items-center gap-1 rounded-full bg-honey px-3.5 py-1.5 text-[0.8125rem] font-semibold text-ink transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {abriendo ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null}
          {t('trato.bandeja.abrir')}
          <ChevronRight size={14} aria-hidden />
        </button>
      </div>
    </div>
  );
}
