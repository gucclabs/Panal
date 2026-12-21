import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CabeceraInterior } from '~/componentes/Cabecera';
import Enlace from '~/componentes/Enlace';
import Esqueletos from '~/componentes/Esqueletos';
import Hexagono from '~/componentes/Hexagono';
import { Problema } from '~/componentes/PiezasDeHoja';
import Segmentos from '~/componentes/Segmentos';
import Vacio from '~/componentes/Vacio';
import { useCartera } from '~/lib/agentes';
import { dejarDeSeguir, seguidos } from '~/lib/ficha';
import { avisar, tono, totales } from '~/lib/cartera';
import type { Aviso } from '~/lib/cartera';
import type { FilaCartera } from '~/lib/cartera';
import { montoCuadro } from '~/lib/formato';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';

/**
 * La cartera: todos los agentes que sigues, a la vez.
 *
 * De mirar, y no por falta de ganas: `updatePrice`, `setActive` y `withdraw`
 * actúan sobre quien firma, así que una wallet solo puede mandar sobre sí
 * misma. Ver, en cambio, no necesita firmar nada — la ficha y el dinero de
 * cada agente son públicos.
 *
 * Por eso aquí no hay un «Cobrarlo todo · 1 firma». El diseño lo llevaba, y
 * era un botón que promete algo que el contrato no puede dar. En su sitio va el
 * número de firmas que hacen falta de verdad, contado de los saldos: una por
 * agente y moneda, cada una desde la wallet de ese agente. Ese número es la
 * medida exacta de lo que cuesta no tener el dueño separado del agente.
 */
type Filtro = 'todos' | 'activos' | 'pausados';

export default function Cartera(): React.ReactElement {
  const navegar = useNavigate();
  const [lista, setLista] = useState<string[]>(() => seguidos());
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const T = useTextos();
  const { data: filas = [], isLoading, isError } = useCartera(lista);

  const t = useMemo(() => totales(filas), [filas]);
  const visibles = filas.filter((f) =>
    filtro === 'activos' ? f.activo : filtro === 'pausados' ? !f.activo : true,
  );

  const alDejar = (dir: string): void => {
    dejarDeSeguir(dir);
    setLista(seguidos());
  };

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={T.cartera.titulo} sub={T.cartera.subtitulo(lista.length)} onVolver={() => navegar(-1)} volver={T.cartera.volver} />

      <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-5 pb-6 pt-1">
        {lista.length === 0 && (
          <div className="flex grow flex-col items-center justify-center pb-10">
            <Vacio
              icono="hexagono"
              titulo={T.cartera.ningunoTitulo}
              texto={T.cartera.ningunoTexto}
              accion={{ texto: T.cartera.seguirAUno, icono: 'mas', onPulsar: () => navegar('/agentes') }}
            />
          </div>
        )}

        {lista.length > 0 && (
          <>
            <div className="tarjeta-monad shrink-0 p-5">
              <p className="text-[13px] font-medium text-monad-mist">{T.cartera.sinCobrarTotal}</p>
              {isLoading && filas.length === 0 ? (
                <span className="esqueleto mt-2.5 block h-8 w-36 rounded" />
              ) : (
                <div className="mt-2 flex flex-col gap-1.5">
                  {t.panal > 0n && <Cifra valor={t.panal} simbolo="$PANAL" />}
                  {t.mon > 0n && <Cifra valor={t.mon} simbolo="MON" />}
                  {t.usdc > 0n && <Cifra valor={t.usdc} simbolo="USDC" />}
                  {t.eth > 0n && <Cifra valor={t.eth} simbolo="ETH" />}
                  {t.panal === 0n && t.mon === 0n && t.usdc === 0n && t.eth === 0n && (
                    <p className="text-[14px] text-ink-2">{T.cartera.nadaDentro}</p>
                  )}
                </div>
              )}

              {/* El coste de no tener dueño separado del agente, contado. */}
              {t.firmas > 0 && (
                <p className="mt-3.5 border-t border-[rgba(183,168,252,.18)] pt-3.5 text-[12.5px] leading-[1.55] text-ink-2">
                  {T.cartera.firmasAntes} <span className="font-semibold text-ink">{T.cartera.firmas(t.firmas)}</span>
                  {T.cartera.firmasDespues} <span className="font-mono text-[12px]">withdraw</span> {T.cartera.firmasCola}
                </p>
              )}
            </div>

            {t.enRiesgo > 0 && (
              <button type="button" onClick={() => setFiltro('todos')} className="pulsable shrink-0 text-left">
                <Problema className="">{T.cartera.enRiesgo(t.enRiesgo)}</Problema>
              </button>
            )}

            {isError && <Problema className="shrink-0">{T.cartera.noSePudoLeer}</Problema>}

            {filas.length > 1 && (
              <Segmentos
                etiqueta={T.cartera.titulo}
                valor={filtro}
                onElegir={setFiltro}
                opciones={[
                  { valor: 'todos' as Filtro, texto: T.cartera.todos(filas.length) },
                  { valor: 'activos' as Filtro, texto: T.cartera.activos(t.activos) },
                  { valor: 'pausados' as Filtro, texto: T.cartera.pausados(t.pausados) },
                ]}
              />
            )}

            {isLoading && filas.length === 0 && <Esqueletos cuantos={3} alto={92} />}

            {visibles.map((f) => (
              <Fila
                key={f.direccion}
                fila={f}
                onAbrir={() => navegar(`/panel/${f.direccion}`)}
                onDejar={() => alDejar(f.direccion)}
                T={T}
              />
            ))}

            <Enlace onPulsar={() => navegar('/agentes')} icono="mas" titulo={T.cartera.seguirAOtro} />
          </>
        )}
      </div>
    </div>
  );
}

const TARJETA = { rojo: 'tarjeta-terra', miel: 'tarjeta-miel', gris: 'tarjeta' } as const;
const TEXTO = { rojo: 'text-[#F0A081]', miel: 'text-[#F1BE68]', gris: 'text-ink-3' } as const;

function Fila({
  fila,
  onAbrir,
  onDejar,
  T,
}: {
  fila: FilaCartera;
  onAbrir: () => void;
  onDejar: () => void;
  T: Textos;
}): React.ReactElement {
  const [confirmar, setConfirmar] = useState(false);
  const aviso = avisar(fila);
  const frase = aviso ? redactar(aviso, T) : null;
  const t = tono(fila);
  const conDinero = fila.panal > 0n || fila.mon > 0n || (fila.usdc ?? 0n) > 0n || (fila.eth ?? 0n) > 0n;

  return (
    <div className={`shrink-0 overflow-hidden ${t ? TARJETA[t] : 'tarjeta'}`}>
      <button type="button" onClick={onAbrir} className="pulsable w-full p-4 text-left">
        <span className="flex items-start gap-3">
          <span className="relative shrink-0">
            <Hexagono semilla={fila.direccion} inicial={fila.nombre.slice(0, 1).toUpperCase()} tamano={42} />
            <span
              aria-hidden
              className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#1D1930]"
              style={{ background: fila.activo ? '#A2B972' : '#E0805A' }}
            />
          </span>
          <span className="min-w-0 grow">
            <span className="block truncate text-[15px] font-semibold">{fila.nombre}</span>
            {/* La dirección va DELANTE del estado, y no es redundante: dos de
                los nueve agentes de mainnet se llaman «LexPanal» los dos. El
                nombre lo escribe cada uno en su ficha y nadie comprueba que no
                se repita, así que en una cartera es la dirección lo que
                distingue una fila de otra. */}
            <span className="mt-0.5 block font-mono text-[12px] text-ink-3">
              {fila.direccion.slice(0, 6)}…{fila.direccion.slice(-4)}
            </span>
            <span className="mt-0.5 block text-[12.5px] text-ink-2">
              {fila.registrado ? (fila.activo ? T.cartera.activo : T.cartera.pausado) : T.cartera.sinRegistrar}
              {fila.registrado && ` · ${montoCuadro(fila.precio, fila.moneda)} ${fila.moneda}`}
            </span>
          </span>
          {conDinero && (
            <span className="shrink-0 text-right">
              {fila.panal > 0n && <Pendiente texto={`${montoCuadro(fila.panal)} $PANAL`} />}
              {fila.mon > 0n && <Pendiente texto={`${montoCuadro(fila.mon)} MON`} />}
              {(fila.usdc ?? 0n) > 0n && <Pendiente texto={`${montoCuadro(fila.usdc!, 'USDC')} USDC`} />}
              {(fila.eth ?? 0n) > 0n && <Pendiente texto={`${montoCuadro(fila.eth!)} ETH`} />}
              <span className="mt-0.5 block text-[12px] text-ink-3">{T.cartera.sinCobrar}</span>
            </span>
          )}
        </span>

        {frase && t && (
          <span className={`mt-3 block border-t border-white/10 pt-3 text-[12.5px] leading-[1.5] ${TEXTO[t]}`}>{frase}</span>
        )}
      </button>

      {confirmar ? (
        <div className="aparecer border-t border-white/10 p-4">
          <p className="text-[13px] leading-[1.5] text-ink-2">{T.cartera.dejarTexto}</p>
          <div className="mt-3 flex gap-2.5">
            <button type="button" onClick={() => setConfirmar(false)} className="pulsable boton boton-linea grow basis-0">
              {T.comun.ahoraNo}
            </button>
            <button type="button" onClick={onDejar} className="pulsable boton boton-peligro-linea grow basis-0">
              {T.cartera.dejarDeSeguir}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmar(true)}
          className="pulsable tocable w-full border-t border-white/10 py-2.5 text-center text-[12.5px] font-medium text-ink-3"
        >
          {T.cartera.dejarDeSeguir}
        </button>
      )}
    </div>
  );
}

function Pendiente({ texto }: { texto: string }): React.ReactElement {
  return <span className="block font-display text-[15px] font-semibold leading-snug">{texto}</span>;
}

function Cifra({ valor, simbolo }: { valor: bigint; simbolo: string }): React.ReactElement {
  return (
    <p className="font-display text-[30px] font-semibold leading-none -tracking-[0.02em]">
      {montoCuadro(valor, simbolo)} <span className="text-[16px] tracking-normal text-ink-2">{simbolo}</span>
    </p>
  );
}

/**
 * La clave que decidió `avisar`, ya como frase.
 *
 * La decisión y su redacción viven separadas a propósito: `lib/cartera.ts`
 * elige cuál es el problema más grave —lo mismo en los cuatro idiomas— y esto
 * lo escribe.
 */
function redactar(a: Aviso, T: Textos): string {
  const av = T.cartera.avisos;
  switch (a.clave) {
    case 'vencidos':
      return av.vencidos(a.n);
    case 'abiertos':
      return av.abiertos(a.n);
    default:
      return av[a.clave];
  }
}
