import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAccount, useSignMessage } from 'wagmi';
import type { Address } from 'viem';
import { descifrarOferta, ofertaVigente } from '@panal/sdk';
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
import { publicarMiClave, tieneClavePublicada } from '@/lib/cifrado';
import { esRechazoDeFirma } from '@/lib/fallosDeTrato';
import Icono from '~/componentes/Icono';
import { ID_LLAVERO } from '~/lib/conector';
import { falloDeTrato, firmaDeTrato } from '~/lib/tratos';
import { rutaDeTrato } from '~/lib/enlaceDeTrato';
import { tostar } from '~/lib/tostada';
import { useIdioma, useTextos, type Textos } from '~/i18n/idiomas';

/**
 * La bandeja: los tratos que alguien dirigió a esta cuenta pegando su
 * dirección, y los que esta dirigió desde otro aparato.
 *
 * Solo enseña los que no se han abierto todavía en este teléfono: al abrir
 * uno, su clave queda guardada y pasa a «Tus tratos», como uno que llegó con
 * su enlace. Los cancelados y los caducados no salen.
 *
 * Verla pide una firma que vale un día (`leerBandeja`). Con la wallet del
 * teléfono no se nota: la política de firmas la deja pasar sola, porque solo
 * lee la lista de esta cuenta (`signingPolicy.ts`), y la bandeja se carga al
 * entrar. Con una wallet de fuera, firma ella con su pantalla, así que se pide
 * con un botón.
 *
 * Bloquear a quien manda va como una oferta: la pantalla arma el texto exacto
 * justo antes de firmarlo (`firmaDeTrato`).
 *
 * Sin clave de cifrado publicada nadie puede dirigirle un trato a esta cuenta.
 * Con la wallet del teléfono se publica sola al entrar aquí (las firmas de la
 * clave de su propia cuenta pasan solas, `firmaCifrado.ts`); con una de fuera,
 * o si falla, sale un aviso con el botón. Solo va la pública.
 */
export default function BandejaDeTratos({ cuenta }: { cuenta: Address }): React.ReactElement {
  const T = useTextos();
  const { connector } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const queryClient = useQueryClient();
  const delTelefono = connector?.id === ID_LLAVERO;
  const firmar = (message: string): Promise<`0x${string}`> => signMessageAsync({ message });
  const [pedida, setPedida] = useState(() => delTelefono || hayFirmaDeBandeja(cuenta));
  const [pidiendo, setPidiendo] = useState(false);
  const clave = ['bandeja-de-tratos', cuenta.toLowerCase()];
  const consulta = useQuery({
    queryKey: clave,
    // Con la wallet del teléfono, la firma sale sola si hace falta otra.
    queryFn: () => leerBandeja(cuenta, delTelefono ? firmar : undefined),
    enabled: pedida || delTelefono,
    staleTime: 15_000,
    refetchInterval: 60_000,
    retry: 1,
  });

  const verBandeja = async (): Promise<void> => {
    setPidiendo(true);
    try {
      queryClient.setQueryData(clave, await leerBandeja(cuenta, firmar));
      setPedida(true);
    } catch (err) {
      const texto = falloDeTrato(T, err);
      if (texto) tostar({ texto, tipo: 'error' });
    } finally {
      setPidiendo(false);
    }
  };

  const desbloquear = async (otra: Address): Promise<void> => {
    try {
      await bloquearCuenta(cuenta, otra, false, firmaDeTrato(firmar));
      await queryClient.invalidateQueries({ queryKey: clave });
      tostar({ texto: T.trato.bandeja.desbloqueadoToast, tipo: 'exito' });
    } catch (err) {
      const texto = falloDeTrato(T, err);
      if (texto) tostar({ texto, tipo: 'error' });
    }
  };

  const titulo = (
    <>
      <p className="flex items-center gap-2 text-[14.5px] font-semibold">
        <Icono nombre="apreton" tamano={16} color="#E8B04B" />
        {T.trato.bandeja.titulo}
      </p>
      <RecibirEnMiDireccion cuenta={cuenta} firmar={firmar} sola={delTelefono} T={T} />
    </>
  );

  if (!pedida && !delTelefono) {
    return (
      <div className="shrink-0 rounded-[14px] border border-line p-3.5">
        {titulo}
        <p className="mt-1.5 text-[12.5px] leading-[1.55] text-ink-2">{T.trato.bandeja.pedirTexto}</p>
        <button
          type="button"
          onClick={() => void verBandeja()}
          disabled={pidiendo}
          className="pulsable tocable mt-2.5 w-full rounded-full border border-honey py-2.5 text-[14px] font-semibold text-honey disabled:opacity-40"
        >
          {pidiendo ? T.trato.firmando : T.trato.bandeja.ver}
        </button>
      </div>
    );
  }

  const bandeja = consulta.data;
  // Solo lo que sigue vivo y no se ha abierto ya aquí (eso está en «Tus tratos»).
  const pendientes = (bandeja?.tratos ?? []).filter(
    (x) => x.estado !== 'cancelado' && x.estado !== 'caducado' && !claveGuardada(x.id),
  );

  return (
    <div className="shrink-0 rounded-[14px] border border-line p-3.5">
      {titulo}
      {consulta.isPending ? (
        <p className="mt-2 flex items-center gap-2 text-[12.5px] text-ink-3">
          <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-line border-t-monad" />
          {T.trato.cargando}
        </p>
      ) : consulta.isError && !bandeja ? (
        <div className="mt-1.5">
          <p className="text-[12.5px] text-ink-2">{T.trato.bandeja.error}</p>
          <button type="button" onClick={() => void verBandeja()} className="pulsable mt-1 text-[12.5px] font-semibold text-honey underline underline-offset-2">
            {T.trato.reintentar}
          </button>
        </div>
      ) : pendientes.length === 0 ? (
        <p className="mt-1.5 text-[12.5px] leading-[1.55] text-ink-2">{T.trato.bandeja.vacia}</p>
      ) : (
        <div className="mt-2.5 flex flex-col gap-2">
          {pendientes.map((x) => (
            <Fila
              key={x.id}
              trato={x}
              cuenta={cuenta}
              firmar={firmar}
              alBloquear={() => void queryClient.invalidateQueries({ queryKey: clave })}
              T={T}
            />
          ))}
        </div>
      )}

      {bandeja && bandeja.bloqueados.length > 0 && (
        <details className="mt-3 text-[12.5px] text-ink-2">
          <summary className="cursor-pointer py-1">{T.trato.bandeja.bloqueados(bandeja.bloqueados.length)}</summary>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {bandeja.bloqueados.map((b) => (
              <div key={b} className="flex items-center justify-between gap-3 rounded-[10px] bg-sand px-3 py-2">
                <span className="font-mono text-[11.5px]">{corta(b)}</span>
                <button type="button" onClick={() => void desbloquear(b)} className="pulsable text-[12px] font-semibold text-honey">
                  {T.trato.bandeja.desbloquear}
                </button>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

/**
 * La clave de cifrado de esta cuenta en el buzón. `false` es «no tiene»: con la
 * wallet del teléfono se publica sola, una vez; si no, o si falla, se pide con
 * un botón. Si no se pudo leer, no se enseña nada (no se sabe).
 */
function RecibirEnMiDireccion({
  cuenta,
  firmar,
  sola,
  T,
}: {
  cuenta: Address;
  firmar: (m: string) => Promise<`0x${string}`>;
  sola: boolean;
  T: Textos;
}): React.ReactElement | null {
  const queryClient = useQueryClient();
  const clave = ['tiene-clave', cuenta.toLowerCase()];
  const publicada = useQuery({ queryKey: clave, queryFn: () => tieneClavePublicada(cuenta), staleTime: 5 * 60_000, retry: 1 });
  const [activando, setActivando] = useState(false);
  const [fallo, setFallo] = useState(false);
  const intentada = useRef(false);

  const activar = async (callada: boolean): Promise<void> => {
    setActivando(true);
    try {
      await publicarMiClave(cuenta, firmar);
      await queryClient.invalidateQueries({ queryKey: clave });
      if (!callada) tostar({ texto: T.trato.bandeja.recibirHecho, tipo: 'exito' });
    } catch (err) {
      setFallo(true);
      if (!callada && !esRechazoDeFirma(err)) tostar({ texto: T.trato.bandeja.recibirError, tipo: 'error' });
    } finally {
      setActivando(false);
    }
  };

  // Con la wallet del teléfono, sola y una vez por pantalla.
  const falta = publicada.data === false;
  useEffect(() => {
    if (!falta || !sola || intentada.current) return;
    intentada.current = true;
    void activar(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [falta, sola]);

  if (!falta || (sola && !fallo)) return null;
  return (
    <div className="mt-2.5 rounded-[12px] border border-honey/40 bg-honey/10 px-3.5 py-3">
      <p className="text-[13px] font-semibold">{T.trato.bandeja.recibirTitulo}</p>
      <p className="mt-1 text-[12.5px] leading-[1.55] text-ink-2">{T.trato.bandeja.recibirTexto}</p>
      <button
        type="button"
        onClick={() => void activar(false)}
        disabled={activando}
        className="pulsable tocable mt-2.5 w-full rounded-full bg-miel py-2.5 text-[14px] font-semibold text-noche disabled:opacity-60"
      >
        {activando ? T.trato.firmando : T.trato.bandeja.recibirBoton}
      </button>
    </div>
  );
}

function Fila({
  trato,
  cuenta,
  firmar,
  alBloquear,
  T,
}: {
  trato: TratoLeido;
  cuenta: Address;
  firmar: (m: string) => Promise<`0x${string}`>;
  alBloquear: () => void;
  T: Textos;
}): React.ReactElement {
  const idioma = useIdioma();
  const navegar = useNavigate();
  const [abriendo, setAbriendo] = useState(false);
  const [seguro, setSeguro] = useState(false);
  const [bloqueando, setBloqueando] = useState(false);
  const recibido = trato.creador.toLowerCase() !== cuenta.toLowerCase();
  const otra = (recibido ? trato.creador : (trato.otra ?? trato.creador)) as Address;
  const oferta = ofertaVigente(trato);

  const abrir = async (): Promise<void> => {
    setAbriendo(true);
    try {
      const k = await abrirInvitacion(trato, cuenta, firmar);
      if (k) navegar(rutaDeTrato(trato.id, k));
      else tostar({ texto: T.trato.bandeja.noAbre, tipo: 'error' });
    } catch (err) {
      const texto = falloDeTrato(T, err);
      if (texto) tostar({ texto, tipo: 'error' });
    } finally {
      setAbriendo(false);
    }
  };

  const bloquear = async (): Promise<void> => {
    setBloqueando(true);
    try {
      await bloquearCuenta(cuenta, otra, true, firmaDeTrato(firmar));
      tostar({ texto: T.trato.bandeja.bloqueadoToast, tipo: 'exito' });
      alBloquear();
    } catch (err) {
      const texto = falloDeTrato(T, err);
      if (texto) tostar({ texto, tipo: 'error' });
    } finally {
      setBloqueando(false);
      setSeguro(false);
    }
  };

  // Si la clave ya estuviera aquí, se ve la descripción sin abrir nada.
  const k = claveGuardada(trato.id);
  const contenido = k && oferta ? descifrarOferta(oferta.sobre, k, trato.id) : null;

  return (
    <div className="rounded-[12px] border border-line px-3.5 py-3">
      <p className="text-[13px] leading-[1.45]">
        {contenido?.descripcion.replace(/\s+/g, ' ').slice(0, 120) ||
          (recibido ? T.trato.bandeja.deQuien(corta(otra)) : T.trato.bandeja.paraQuien(corta(otra)))}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-ink-3">
        <span className="rounded-full bg-sand px-2 py-0.5 text-[10.5px] font-semibold text-ink-2">{T.trato.estado[trato.estado]}</span>
        {oferta && (
          <span className="whitespace-nowrap font-mono text-ink-2">
            {importeLegible(oferta.terminos, idioma)} · {diasLegibles(oferta.terminos.plazoDias, idioma)}
          </span>
        )}
        <span className="font-mono">{recibido ? `← ${corta(otra)}` : `→ ${corta(otra)}`}</span>
      </div>

      {seguro ? (
        <div className="mt-2.5">
          <p className="text-[12px] leading-[1.5] text-ink-2">{T.trato.bandeja.bloquearConfirma(corta(otra))}</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setSeguro(false)} disabled={bloqueando} className="pulsable rounded-full border border-line py-2 text-[12.5px] text-ink-2">
              {T.comun.atras}
            </button>
            <button
              type="button"
              onClick={() => void bloquear()}
              disabled={bloqueando}
              className="pulsable rounded-full border border-terra py-2 text-[12.5px] font-semibold text-terra disabled:opacity-40"
            >
              {bloqueando ? T.trato.firmando : T.trato.bandeja.bloquear}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 flex gap-2">
          {recibido && trato.estado === 'negociando' && (
            <button
              type="button"
              onClick={() => setSeguro(true)}
              className="pulsable rounded-full border border-line px-3.5 py-2 text-[12.5px] text-ink-3"
            >
              {T.trato.bandeja.bloquear}
            </button>
          )}
          <button
            type="button"
            onClick={() => void abrir()}
            disabled={abriendo}
            className="pulsable tocable grow rounded-full bg-miel py-2 text-[13px] font-semibold text-noche disabled:opacity-60"
          >
            {abriendo ? T.trato.cargando : T.trato.bandeja.abrir}
          </button>
        </div>
      )}
    </div>
  );
}

function corta(a: string): string {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}
