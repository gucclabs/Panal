import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Loader2, RefreshCw } from 'lucide-react';
import type { Address } from 'viem';
import { EstadoTablon, leerTipo } from '@panal/sdk';
import { CADENA_BASE, BASE_MAINNET } from '@panal/sdk';
import { PANAL_TABLON_ADDRESS, PANAL_TABLON_V2_5_ADDRESS, V2_5_ENABLED, V2_ENABLED, explorerAddressEn, nombreDeCadena } from '@/contracts/config';
import { InsigniaDeCadena } from '@/components/Cadenas';
import { useWallet } from '@/hooks/useWallet';
import { useMyAgentProfile } from '@/hooks/useMyAgentProfile';
import { usePermisosEnElTablon, useReglasDelTablon, useSituacionEnElTablon, useTablonReglas } from '@/hooks/useTablonReglas';
import { useTiraALaVista } from '@/hooks/useTiraALaVista';
import { useTituloDePagina } from '@/hooks/useTituloDePagina';
import { CADENAS_CON_TABLON, CADENA_PARA_PUBLICAR, simboloDe } from '@/lib/tablonReglas';
import { cn } from '@/lib/utils';
import FormPublicar from '@/components/tablon/FormPublicar';
import ListaAbiertos from '@/components/tablon/ListaAbiertos';
import MiTrabajo from '@/components/tablon/MiTrabajo';
import MisEncargos from '@/components/tablon/MisEncargos';
import TablonAnterior from '@/components/tablon/TablonAnterior';
import { cantidad } from '@/components/tablon/util';
import Ambiente from '@/components/piezas/Ambiente';
import Pieza from '@/components/piezas/Pieza';
import { Pinta } from '@/components/piezas/Pinta';
import { tintaDeMoneda } from '@/components/piezas/tintas';
import Frase from '@/components/piezas/Frase';

/**
 * Panal — el tablón: encargos publicados sin dueño, con reglas.
 *
 * Desde el 13 de octubre de 2026 va sobre PanalTablon (contracts/BOARD.md): el
 * dinero espera en el contrato y la tarea del escrow nace ya asignada al agente
 * que pasa las reglas —nivel según su reputación, cupo diario, categorías,
 * sanciones—. Así el bot más rápido deja de quedarse con todo.
 *
 * TRES PESTAÑAS PORQUE SON TRES PERSONAS. Quien busca trabajo (lo abierto),
 * quien publicó (lo suyo: elegir, aprobar, recuperar) y quien trabaja (su
 * nivel, sus categorías, lo que tiene que entregar). Lo que firma cada una
 * está en `lib/tablonReglas.ts`, que comparte con la app.
 *
 * DOS TEXTOS, Y NO ES REDUNDANCIA. El ANUNCIO se lee sin coger nada; el
 * ENCARGO lo leen solo el cliente y el agente que lo tenga. A la cadena van sus
 * keccak256 y el buzón solo acepta los textos que los dan.
 *
 * Lo que quede del tablón anterior (`createTask(worker = 0)` en el escrow) se
 * sigue enseñando abajo mientras haya algo que coger: está pagado.
 */

type Pestana = 'abiertos' | 'mios' | 'trabajo';
const PESTANAS: Pestana[] = ['abiertos', 'mios', 'trabajo'];

/** La pestaña del enlace (`/tablon#trabajo`), leída una vez al llegar. */
function pestanaDelEnlace(): Pestana {
  const h = typeof window === 'undefined' ? '' : window.location.hash.replace('#', '');
  return (PESTANAS as string[]).includes(h) ? (h as Pestana) : 'abiertos';
}

/** La cadena del enlace (`/tablon?cadena=monad`), o la principal. */
function cadenaDelEnlace(): number {
  const c = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('cadena');
  return CADENAS_CON_TABLON.find((x) => nombreDeCadena(x).toLowerCase() === c) ?? CADENA_PARA_PUBLICAR;
}

/** Cuántos hay en una pestaña. */
function CuentaDePestana({ n }: { n: number }) {
  return (
    <span className="ms-1.5 inline-flex h-[1.25rem] min-w-[1.25rem] items-center justify-center rounded-full bg-[#141120] px-1.5 text-[0.6875rem] font-bold leading-none tabular-nums text-honey">{n}</span>
  );
}

export default function Tablon() {
  useTituloDePagina('tablon.metaTitle');
  const { t } = useTranslation();
  const { address, connected } = useWallet();
  /**
   * El tablón de qué cadena: Base o Monad, cada uno con sus encargos, sus
   * reglas y su nivel. La principal por defecto; la otra a un toque.
   */
  const [cadena, setCadena] = useState<number>(cadenaDelEnlace);
  const perfil = useMyAgentProfile(cadena);
  const yo = (connected && address ? address : null) as Address | null;
  const esAgente = perfil.isAgent && perfil.isActive;
  // Persona o programa, según su ficha: decide qué encargos puede coger.
  const miTipo = perfil.agent ? leerTipo(perfil.agent.metadataURI) : null;

  const [pestana, setPestana] = useState<Pestana>(pestanaDelEnlace);
  useEffect(() => {
    // Que el enlace diga dónde se está, sin apilar historial.
    window.history.replaceState(null, '', pestana === 'abiertos' ? window.location.pathname : `#${pestana}`);
  }, [pestana]);

  const { data: datos, isLoading, isError, refetch } = useTablonReglas(yo, cadena);
  const { data: reglas, isPending: leyendoReglas } = useReglasDelTablon(cadena);
  const { data: situacion } = useSituacionEnElTablon(esAgente ? yo : null, cadena);

  const publicados = useMemo(
    () => (datos?.encargos ?? []).filter((j) => j.estado === EstadoTablon.Publicado).map((j) => j.id),
    [datos],
  );
  const { data: permisos } = usePermisosEnElTablon(esAgente ? yo : null, publicados);

  const cuentas = useMemo(() => {
    const lista = datos?.encargos ?? [];
    const yoLc = yo?.toLowerCase();
    return {
      mios: yoLc
        ? lista.filter(
            (j) =>
              j.cliente.toLowerCase() === yoLc && (j.estado === EstadoTablon.Publicado || j.estado === EstadoTablon.Asignado),
          ).length
        : 0,
      trabajo: yoLc ? lista.filter((j) => j.estado === EstadoTablon.Asignado && j.agente.toLowerCase() === yoLc).length : 0,
    };
  }, [datos, yo]);
  // También al llegar los contadores, que ensanchan la tira.
  const tiraDePestanas = useTiraALaVista(`${pestana}|${cuentas.mios}|${cuentas.trabajo}`);

  /** Los topes de la beta, en una línea: «500 MON o 2.066.000 $PANAL por encargo». */
  const beta = useMemo(() => {
    if (!reglas) return null;
    const partes = Object.entries(reglas.topes)
      .filter(([, tope]) => tope.porEncargo !== 0n)
      .map(([moneda, tope]) => {
        const simbolo = simboloDe(moneda as Address, cadena);
        return [`${cantidad(tope.porEncargo, moneda)} ${simbolo}`, tintaDeMoneda(simbolo, cadena)] as const;
      });
    return partes.length ? { texto: partes.map(([p]) => p).join(` ${t('tablon.o')} `), partes } : null;
  }, [reglas, t, cadena]);

  if (!V2_ENABLED) {
    return (
      <div className="container-hive py-20">
        <p className="text-[0.9375rem] text-ink-2">{t('tablon.soloV2')}</p>
      </div>
    );
  }

  const conFormulario = pestana !== 'trabajo';

  return (
    <div className="con-ambiente con-columna">
      <header className="relative">
        <Ambiente pieza="tablon" />
        <div className="alto-de-la-pieza container-hive relative pb-6 pt-8 md:pt-10">
          <h1 className="titulo-pagina"><Frase texto={t('tablon.titulo')} /></h1>
          <p className="mt-3 max-w-2xl text-[1rem] leading-[1.6] text-ink-2">{t('tablon.sub')}</p>
          <p className="mt-3 max-w-2xl text-[0.8125rem] leading-relaxed text-ink-3">
            {/* Mientras se leen los topes, su hueco: al llegar no empujan lo de abajo. */}
            {leyendoReglas && <span className="block h-[2.9rem] sm:h-[1.45rem]" aria-hidden />}
            {beta && <Pinta texto={t('tablon.beta', { topes: beta.texto })} trozos={beta.partes} />}{' '}
            <a
              href={explorerAddressEn(
                cadena,
                cadena === CADENA_BASE ? BASE_MAINNET.tablon : V2_5_ENABLED ? PANAL_TABLON_V2_5_ADDRESS : PANAL_TABLON_ADDRESS,
              )}
              target="_blank"
              rel="noreferrer"
              className="enlace"
            >
              PanalTablon
            </a>
          </p>
        </div>
      </header>

      <div className="container-hive flex flex-wrap items-center gap-3 pb-6">
        {/* La cadena del tablón: cada una tiene el suyo (la principal primero). */}
        {CADENAS_CON_TABLON.length > 1 && (
          <div className="segmentos inline-flex max-w-full items-center gap-1" role="radiogroup" aria-label={t('tablon.red')}>
            {CADENAS_CON_TABLON.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={cadena === c}
                onClick={() => {
                  setCadena(c);
                  const url = new URL(window.location.href);
                  if (c === CADENA_PARA_PUBLICAR) url.searchParams.delete('cadena');
                  else url.searchParams.set('cadena', nombreDeCadena(c).toLowerCase());
                  window.history.replaceState(null, '', url);
                }}
                className={cn(
                  'min-h-[36px] rounded-full px-3 py-1.5 text-[0.75rem] font-semibold transition-colors sm:px-4 sm:text-[0.8125rem]',
                  cadena === c ? 'segmento-puesto text-ink' : 'text-ink-3 hover:text-ink-2',
                )}
              >
                <InsigniaDeCadena cadena={c} suelta />
              </button>
            ))}
          </div>
        )}
        <div ref={tiraDePestanas} className="segmentos relative inline-flex max-w-full overflow-x-auto" role="tablist" aria-label={t('tablon.eyebrow')}>
          {PESTANAS.map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={pestana === p}
              onClick={() => setPestana(p)}
              className={cn(
                'relative z-10 inline-flex min-h-[36px] items-center whitespace-nowrap rounded-full px-2.5 py-1.5 text-[0.75rem] font-semibold transition-colors sm:px-4 sm:text-[0.8125rem]',
                pestana === p ? 'puesta text-ink' : 'text-ink-3 hover:text-ink-2',
              )}
            >
              {pestana === p && (
                <motion.span
                  layoutId="tablon-pestana"
                  className="segmento-puesto absolute inset-0 -z-10 rounded-full"
                  transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                />
              )}
              {t(`tablon.pestana.${p}`)}
              {p === 'mios' && cuentas.mios > 0 && <CuentaDePestana n={cuentas.mios} />}
              {p === 'trabajo' && cuentas.trabajo > 0 && <CuentaDePestana n={cuentas.trabajo} />}
            </button>
          ))}
        </div>
      </div>

      {/*
        El `min-w-0` de las columnas no es adorno: una columna de rejilla mide
        al menos su contenido mínimo, y un anuncio con una url larga sin sitio
        por donde partir estiraba la página más que el teléfono.
      */}
      <div className={cn('container-hive grid gap-8 pb-20', conFormulario && 'lg:grid-cols-[minmax(0,1fr)_24rem]')}>
        <div className="min-w-0">
          {isLoading ? (
            <p className="mt-2 inline-flex items-center gap-2 text-[0.875rem] text-ink-3">
              <Loader2 size={14} className="animate-spin" aria-hidden />
              {t('tablon.cargando')}
            </p>
          ) : isError || !datos ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-[0.9375rem] text-ink-2">{t('tablon.errorCarga')}</p>
              <button
                type="button"
                onClick={() => void refetch()}
                className="btn btn-s btn-linea"
              >
                <RefreshCw size={13} aria-hidden /> {t('tasks.retry')}
              </button>
            </div>
          ) : pestana === 'abiertos' ? (
            <ListaAbiertos
              datos={datos}
              yo={yo}
              esAgente={esAgente}
              misCategorias={situacion?.categorias ?? []}
              miTipo={miTipo}
              permisos={permisos}
              onCogido={() => setPestana('trabajo')}
            />
          ) : !yo ? (
            <div className="tarjeta flex flex-col items-center gap-3 px-6 py-10 text-center">
              <Pieza nombre="wallet" ancho={150} className="w-32" />
              <p className="max-w-md text-[0.9375rem] leading-relaxed text-ink-2">{t('tablon.conecta')}</p>
            </div>
          ) : pestana === 'mios' ? (
            <MisEncargos datos={datos} yo={yo} cadena={cadena} />
          ) : (
            <MiTrabajo datos={datos} yo={yo} esAgente={esAgente} persona={miTipo === 'persona'} cadena={cadena} />
          )}

          {/* El tablón v2, de antes del V3: solo existe en Monad. */}
          {pestana === 'abiertos' && cadena !== CADENA_BASE && <TablonAnterior esAgente={esAgente} />}
        </div>

        {conFormulario && (
          <aside className="tarjeta h-fit min-w-0 p-5 md:p-6">
            <h2 className="titulo-seccion">{t('tablon.publicar')}</h2>
            <FormPublicar cadena={cadena} onPublicado={() => setPestana('mios')} />
          </aside>
        )}
      </div>
    </div>
  );
}
