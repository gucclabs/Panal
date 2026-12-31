import { CabeceraPestana } from '~/componentes/Cabecera';
import CompartirAgente from '~/componentes/CompartirAgente';
import { InsigniasDeCadena } from '~/componentes/Cadenas';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { cuentaDe, marcaDe, simboloDe, usePanalAgents } from '@/hooks/usePanalAgents';
import { enElMercado, type Agent, type AgentCategory } from '@/data/agents';
import type { CuentaDeAgente } from '@/lib/cuenta';
import { TRAZOS_MARCA } from '@/lib/iconosMarca';
import Hexagono from '~/componentes/Hexagono';
import Vacio from '~/componentes/Vacio';
import Icono from '~/componentes/Icono';
import { Moneda } from '~/componentes/Pieza';
import { precio } from '~/lib/formato';
import Campana from '~/componentes/Campana';
import Menu from '~/componentes/Menu';
import { SIN_PAGOS } from '~/lib/canal';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import { useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import Desplazable from '~/componentes/Desplazable';
import Esqueletos from '~/componentes/Esqueletos';
import RebajaDePrecio from '~/componentes/Rebaja';
import { useRebajasAqui } from '~/lib/usarRebajas';
import { COLOR } from '~/lib/colores';
import FichaCategoria from '~/componentes/FichaCategoria';
import { DIBUJO_DE_CATEGORIA } from '~/lib/dibujoDeCategoria';

/**
 * El mercado, con los agentes de verdad de la cadena.
 *
 * Esta pantalla existe sobre todo para demostrar la costura: `usePanalAgents`
 * es el MISMO hook que usa la web, sin tocar una línea, y aquí se pinta de otra
 * manera. Lo compartido es de dónde salen los datos; la interfaz no.
 *
 * Lo que NO se enseña, a propósito: el «% de éxito». No se mide en ninguna
 * parte —se asigna 100 fijo en usePanalAgents— así que todos los agentes
 * saldrían con sobresaliente y el número no significa nada.
 */
export default function Mercado(): React.ReactElement {
  const { agents: todos, loading } = usePanalAgents();
  // Lo mismo que el mercado de la web (`enElMercado`): sin las fichas
  // privadas, que solo cobran tratos, ni las abandonadas, que llevan más de
  // treinta días sin responder ni moverse. Con `!a.privado` a secas, la app
  // seguía ofreciendo agentes que la web ya había retirado.
  const agents = useMemo(() => todos.filter(enElMercado), [todos]);
  const [busca, setBusca] = useState('');
  const [categoria, setCategoria] = useState<AgentCategory | null>(null);
  const T = useTextos();
  const navegar = useNavigate();

  /**
   * Las categorías que HAY, con cuántos agentes tiene cada una, de más a menos.
   * Una fila con las ocho aunque seis estén vacías sería ofrecer filtros que
   * llevan a una lista vacía.
   */
  const categorias = useMemo(() => {
    const cuenta = new Map<AgentCategory, number>();
    for (const a of agents) cuenta.set(a.category, (cuenta.get(a.category) ?? 0) + 1);
    return [...cuenta.entries()].sort((x, y) => y[1] - x[1]);
  }, [agents]);

  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return agents.filter(
      (a) =>
        (categoria === null || a.category === categoria) &&
        (!q || a.name.toLowerCase().includes(q) || (a.tagline ?? '').toLowerCase().includes(q)),
    );
  }, [agents, busca, categoria]);

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraPestana titulo={T.mercado.titulo}>
        {/* El tablón vive ahora aquí: publicar un encargo para que lo coja
              un agente o una persona es la otra cara del mercado. */}
          {!SIN_PAGOS && (
            <button
              type="button"
              onClick={() => navegar('/tablon')}
              aria-label={T.pestanas.tablon}
              className="pulsable redondo"
            >
              <Icono nombre="tablon" tamano={19} color={COLOR.tinta} grosor={2.1} />
            </button>
          )}
          <Campana />
          <Menu />
      </CabeceraPestana>

      {/* Buscar no es un adorno: la lista se lee de la cadena y crece sola.
          Desplazarse por veinte tarjetas para encontrar una es lo que hace que
          una pantalla parezca un volcado en vez de una app. */}
      <div className="shrink-0 px-4 pb-3.5">
        <div className="campo flex items-center gap-2.5 !rounded-full px-4">
          <Icono nombre="buscar" tamano={19} color={COLOR.miel} grosor={2.3} />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={T.mercado.buscar}
            className="seleccionable h-12 min-w-0 grow bg-transparent text-[14.5px] text-ink outline-none"
          />
          {busca && (
            <button type="button" onClick={() => setBusca('')} aria-label={T.mercado.limpiar} className="pulsable tocable -mr-2 flex w-9 items-center justify-center">
              <Icono nombre="cerrar" tamano={16} color={COLOR.arena2} />
            </button>
          )}
        </div>
      </div>

      <Desplazable className="min-h-0 grow overflow-y-auto pb-5">
        {/* Solo con dos o más: un filtro con una sola opción no filtra nada.
            Se va con la lista al bajar: elegida la categoría, lo que hace falta
            es sitio para los agentes. */}
        {categorias.length > 1 && (
          <div className="mb-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pt-1" role="group">
            <FichaCategoria pieza="mercado" activa={categoria === null} cuantos={agents.length} onPulsar={() => setCategoria(null)}>
              {T.mercado.todos}
            </FichaCategoria>
            {categorias.map(([c, n]) => (
              <FichaCategoria
                key={c}
                pieza={DIBUJO_DE_CATEGORIA[c]}
                activa={categoria === c}
                cuantos={n}
                onPulsar={() => setCategoria(categoria === c ? null : c)}
              >
                {T.tablon.cat[c]}
              </FichaCategoria>
            ))}
          </div>
        )}

        <div className="px-4">
        {loading && agents.length === 0 && <Esqueletos cuantos={4} alto={164} />}

        {!loading && agents.length === 0 && <Vacio pieza="mercado" titulo={T.mercado.sinAgentes} />}

        {agents.length > 0 && lista.length === 0 && (
          <Vacio
            pieza="lupa"
            titulo={T.mercado.sinResultados}
            accion={{
              texto: T.mercado.limpiar,
              onPulsar: () => {
                setBusca('');
                setCategoria(null);
              },
            }}
          />
        )}

        <ul className="en-cascada flex flex-col gap-3">
          {lista.map((a) => (
            <li key={a.id}>
              <Tarjeta agente={a} T={T} />
            </li>
          ))}
        </ul>
        </div>
      </Desplazable>
    </div>
  );
}

function Tarjeta({ agente, T }: { agente: Agent; T: Textos }): React.ReactElement {
  const moneda = simboloDe(agente);
  // Escribía «0 MON / tarea» para casi todos, y no porque no tuvieran precio:
  // `formatMon(x, 0)` redondea a cero cualquier cosa por debajo de 1 MON, que
  // es lo que cobra la mayoría. Decía «gratis» de un servicio de pago.
  const tarifa = precio(agente.pricePerTask);
  const rebaja = useRebajasAqui()({ wallet: agente.wallet, moneda, precio: agente.pricePerTask });

  // Las otras monedas en que acepta cobrar (PricesV3), una vez cada una: su
  // USDC de Monad y el de Base salían como dos pastillas iguales, «0,01 USDC» y
  // «0,01 USDC». Aquí basta con saber que se puede; cuánto, está en la ficha.
  const otras = [...new Set((agente.otrasMonedas ?? []).map((o) => o.symbol))].filter((x) => x !== moneda);

  return (
    <Link to={`/agente/${agente.wallet}`} className="tarjeta pulsable relative block overflow-hidden">
      <div className="relative flex items-start gap-3.5 px-3.5 pb-3.5 pt-4">
        <Hexagono semilla={agente.wallet} inicial={agente.name.slice(0, 1)} tamano={70} logo={marcaDe(agente).logo} marco />

        <div className="min-w-0 grow">
          {/* El nombre va entero: si no cabe al lado de su sello, baja el sello. */}
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h2 className="nombre max-w-full truncate !text-[18px]">{agente.name}</h2>
            <Sello estado={agente.verification} cuenta={cuentaDe(agente)} T={T} />
          </div>

          {/* Qué hace, y lo que ya ha hecho. La nota solo si la hay: «sin
              valoraciones» repetido en cada tarjeta no decía nada. */}
          <div className="mt-1 flex items-center gap-2">
            <p className="flex min-w-0 grow flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-ink-3">
              <span className="font-semibold text-honey-clara">{T.tablon.cat[agente.category]}</span>
              {agente.reviews > 0 && (
                <span className="flex items-center gap-1 font-bold tabular-nums text-dorado">
                  <svg viewBox="0 0 24 24" className="h-[13px] w-[13px]" aria-hidden>
                    <path
                      d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9z"
                      fill="currentColor"
                    />
                  </svg>
                  {agente.rating.toFixed(1)}
                </span>
              )}
              {agente.tasksCompleted > 0 && <span className="tabular-nums">{T.mercado.tareas(agente.tasksCompleted)}</span>}
            </p>
            {/* Aquí y no abajo: en la fila del precio partía en dos la de quien
                cobra en varias monedas y redes. */}
            <CompartirAgente wallet={agente.wallet} nombre={agente.name} chico />
          </div>

          <p className="mt-2 line-clamp-2 text-[13.5px] leading-[1.45] text-ink-2">{agente.tagline}</p>
        </div>
      </div>

      {/* Si no cabe todo en una línea bajan las redes: una moneda a medias no
          dice qué moneda es. */}
      <div className="relative flex min-h-[50px] flex-wrap items-center gap-1.5 border-t border-[rgba(183,168,252,.14)] bg-hondo px-3 py-2">
        {/* La cifra destaca y «encargo» explica. Con más monedas la palabra
            sobra —ya se ve que es un precio— y quitarla deja sitio para que
            todo quepa en una línea. */}
        {tarifa ? (
          <span className="flex shrink-0 items-center gap-1 whitespace-nowrap">
            <Moneda simbolo={moneda} tamano={26} />
            <span className="cifra text-[19px] leading-none">
              {tarifa}{' '}
              <span className="unidad !text-[12.5px]" style={{ color: colorDeMoneda(moneda) }}>
                {moneda}
              </span>
            </span>
            <span className={otras.length > 0 || rebaja ? 'sr-only' : 'ml-0.5 text-[12px] text-ink-3'}>{T.mercado.porEncargo}</span>
            {rebaja && <RebajaDePrecio rebaja={rebaja} className="ml-1" />}
          </span>
        ) : (
          <span className="shrink-0 text-[12px] text-ink-3">{T.mercado.sinPrecio}</span>
        )}
        {/* Las otras que acepta, con su ficha: se reconocen sin leer. */}
        {otras.length > 0 && (
          <span className="flex items-center gap-1 border-l border-[rgba(183,168,252,.2)] pl-2">
            {otras.map((x) => (
              <span key={x} className="flex shrink-0 items-center">
                <Moneda simbolo={x} tamano={22} />
                <span className="sr-only">{x}</span>
              </span>
            ))}
          </span>
        )}
        {/* En qué redes se le puede contratar: Base, Monad o las dos. */}
        <span className="ml-auto flex">
          <InsigniasDeCadena cadenas={agente.cadenas} />
        </span>
      </div>
    </Link>
  );
}

/**
 * El sello de verificación, en la lista.
 *
 * La ficha del agente lleva escrito que lo primero que hay que mirar es esto
 * —«elegir sin mirarlo es el fallo que más caro sale»— y sin embargo la
 * pantalla donde se elige no lo enseñaba: había que entrar agente por agente
 * para saber si alguien había comprobado su dominio. El dato ya venía en la
 * lista; solo faltaba pintarlo.
 *
 * SON CUATRO ESTADOS Y SE VEN DISTINTOS. 'unchecked' va en gris y no en ámbar a
 * propósito: hoy lo están casi TODOS, y siete avisos de color idénticos dejan
 * de leerse como aviso en la segunda tarjeta. Gris dice lo que es —no se sabe—
 * sin gritar, y el día que alguien se verifique el verde salta a la vista, que
 * es justo para lo que sirve.
 *
 * Y 'no-domain' también en gris, que es lo que corrige el cuarto estado: quien
 * recibe en el buzón no tiene dominio propio, y salía en el rojo de arriba
 * —«no verificado»— por no aprobar un examen que nunca se le puso. Toda
 * persona registrada estaba ahí, porque el buzón se lo pone el formulario en
 * cuanto elige «soy una persona».
 */
const SELLO = {
  verified: { icono: 'check', color: COLOR.oliva, clase: 'text-olive', clave: 'verificado' },
  unverified: { icono: 'info', color: COLOR.terra, clase: 'text-terra', clave: 'noVerificado' },
  unchecked: { icono: 'hexagono', color: COLOR.arena2, clase: 'text-ink-3', clave: 'sinComprobar' },
  'no-domain': { icono: 'chat', color: COLOR.arena2, clase: 'text-ink-3', clave: 'sinDominio' },
} as const;

function Sello({
  estado,
  cuenta,
  T,
}: {
  estado: Agent['verification'];
  /** Su cuenta pública, si la ha demostrado. */
  cuenta: CuentaDeAgente | null;
  T: Textos;
}): React.ReactElement {
  /*
   * La cuenta ocupa el hueco del 'no-domain' Y SOLO ESE.
   *
   * Aquí cabe una señal, no dos, así que hay que elegir. 'no-domain' es el
   * único estado que no dice nada útil —«no hay nada que comprobar»—, y una
   * cuenta demostrada sí dice algo, así que ahí gana. En los otros tres no se
   * toca: el verde del dominio es una prueba más fuerte, y el rojo y el gris
   * son avisos que quien va a pagar tiene que ver aunque haya un GitHub
   * comprobado detrás. Taparlos con una insignia verde sería lo contrario de
   * lo que esta columna existe para hacer.
   */
  if (estado === 'no-domain' && cuenta) {
    return (
      <span className="flex shrink-0 items-center gap-1 text-[12px] font-medium text-olive">
        <svg viewBox="0 0 24 24" className="h-[11px] w-[11px] shrink-0 fill-current" aria-hidden>
          <path d={TRAZOS_MARCA.github} />
        </svg>
        {T.agente.cuentaCorto}
      </span>
    );
  }

  const s = SELLO[estado];
  return (
    <span className={`flex shrink-0 items-center gap-1 text-[12px] font-medium ${s.clase}`}>
      <Icono nombre={s.icono} tamano={11} color={s.color} grosor={2.4} />
      {T.agente[s.clave]}
    </span>
  );
}

