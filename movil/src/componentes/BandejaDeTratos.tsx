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
import { Numero } from '~/componentes/Celda';
import Pieza, { Moneda } from '~/componentes/Pieza';
import Icono from '~/componentes/Icono';
import { Cargando } from '~/componentes/VistoBueno';
import { ID_LLAVERO } from '~/lib/conector';
import { falloDeTrato, firmaDeTrato } from '~/lib/tratos';
import { rutaDeTrato } from '~/lib/enlaceDeTrato';
import { tostar } from '~/lib/tostada';
import { useIdioma, useTextos, type Textos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';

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
      <Pieza nombre="recibir" tamano={54} className="-my-1" />
      <p className="titulo-tarjeta min-w-0 grow">{T.trato.bandeja.titulo}</p>
    </>
  );
  const recibir = <RecibirEnMiDireccion cuenta={cuenta} firmar={firmar} sola={delTelefono} T={T} />;

  if (!pedida && !delTelefono) {
    return (
      <div className="tarjeta shrink-0 p-4">
        <div className="flex items-center gap-3">{titulo}</div>
        {recibir}
        <p className="mt-2.5 text-[13px] leading-[1.5] text-ink-2">{T.trato.bandeja.pedirTexto}</p>
        <button
          type="button"
          onClick={() => void verBandeja()}
          disabled={pidiendo}
          className="pulsable boton boton-linea mt-3.5 w-full"
        >
          {pidiendo && <Cargando />}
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
    <div className={`shrink-0 p-4 ${pendientes.length > 0 ? 'tarjeta-miel' : 'tarjeta'}`}>
      <div className="flex items-center gap-3">
        {titulo}
        {pendientes.length > 0 && <Numero n={pendientes.length} tamano={32} color={COLOR.dorado} />}
      </div>
      {recibir}
      {consulta.isPending ? (
        <p className="mt-2.5 flex items-center gap-2 text-[13px] text-ink-3">
          <Cargando tamano={16} color={COLOR.miel} />
          {T.trato.cargando}
        </p>
      ) : consulta.isError && !bandeja ? (
        <div className="mt-1.5">
          <p className="text-[12.5px] text-ink-2">{T.trato.bandeja.error}</p>
          <button type="button" onClick={() => void verBandeja()} className="pulsable mt-1 tocable text-[13.5px] font-semibold text-honey-clara">
            {T.trato.reintentar}
          </button>
        </div>
      ) : pendientes.length === 0 ? (
        <p className="mt-2.5 text-[13px] leading-[1.5] text-ink-3">{T.trato.bandeja.vacia}</p>
      ) : (
        <div className="mt-3.5 flex flex-col gap-2.5">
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
              <div key={b} className="pozo flex items-center justify-between gap-3 px-3 py-2">
                <span className="font-mono text-[12px]">{corta(b)}</span>
                <button type="button" onClick={() => void desbloquear(b)} className="pulsable tocable text-[13px] font-semibold text-honey-clara">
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
    <div className="tarjeta-miel mt-3 p-3.5">
      <p className="titulo-tarjeta">{T.trato.bandeja.recibirTitulo}</p>
      <p className="mt-1 text-[12.5px] leading-[1.55] text-ink-2">{T.trato.bandeja.recibirTexto}</p>
      <button
        type="button"
        onClick={() => void activar(false)}
        disabled={activando}
        className="pulsable boton boton-miel mt-2.5 w-full"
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
    <div className="pozo p-3.5">
      <p className="text-[14px] font-medium leading-[1.45]">
        {contenido?.descripcion.replace(/\s+/g, ' ').slice(0, 120) ||
          (recibido ? T.trato.bandeja.deQuien(corta(otra)) : T.trato.bandeja.paraQuien(corta(otra)))}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-3">
        {oferta && (
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <Moneda simbolo={oferta.terminos.moneda} tamano={26} />
            <span className="cifra text-[17px]">{importeLegible(oferta.terminos, idioma)}</span>
          </span>
        )}
        {oferta && (
          <span className="flex items-center gap-1 whitespace-nowrap">
            <Icono nombre="reloj" tamano={12} color={COLOR.arena2} />
            {diasLegibles(oferta.terminos.plazoDias, idioma)}
          </span>
        )}
        <span className="font-mono text-[12px]">{recibido ? `← ${corta(otra)}` : `→ ${corta(otra)}`}</span>
      </div>

      {seguro ? (
        <div className="mt-2.5">
          <p className="text-[12px] leading-[1.5] text-ink-2">{T.trato.bandeja.bloquearConfirma(corta(otra))}</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setSeguro(false)} disabled={bloqueando} className="pulsable boton boton-linea boton-chico">
              {T.comun.atras}
            </button>
            <button
              type="button"
              onClick={() => void bloquear()}
              disabled={bloqueando}
              className="pulsable boton boton-peligro-linea boton-chico"
            >
              {bloqueando ? T.trato.firmando : T.trato.bandeja.bloquear}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex gap-2.5">
          {recibido && trato.estado === 'negociando' && (
            <button
              type="button"
              onClick={() => setSeguro(true)}
              className="pulsable boton boton-linea boton-chico"
            >
              {T.trato.bandeja.bloquear}
            </button>
          )}
          <button
            type="button"
            onClick={() => void abrir()}
            disabled={abriendo}
            className="pulsable boton boton-miel boton-chico grow"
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
