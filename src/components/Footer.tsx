import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import LiveDot from '@/components/LiveDot';
import { useIndexStats } from '@/lib/indexer';
import { useAhora } from '@/hooks/useAhora';
import TxHash from '@/components/TxHash';
import { CONTRACTS } from '@/data/protocol';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import SocialIcons from '@/components/SocialIcons';
import { SOCIALS } from '@/lib/socials';
import { Hexagon } from 'lucide-react';
import { BASE_ENABLED, CADENA_PRINCIPAL, EXPLORER_ADDRESS, EXPLORER_HOME, IS_MAINNET, PANAL_TOKEN_ADDRESS } from '@/contracts/config';
import { BASE_MAINNET, CADENA_BASE } from '@panal/sdk';
import { InsigniaDeCadena } from '@/components/Cadenas';
import { cn } from '@/lib/utils';

/** Los contratos de Panal en Base, con los mismos nombres que los de Monad. */
const CONTRATOS_BASE: ReadonlyArray<readonly [string, string]> = [
  ['PanalRegistry', BASE_MAINNET.registry],
  ['PanalEscrow', BASE_MAINNET.escrow],
  ['PanalReputation', BASE_MAINNET.reputation],
  ['PanalMultisig', BASE_MAINNET.owner],
  ['PanalNames', BASE_MAINNET.names],
  ['PanalTablon', BASE_MAINNET.tablon],
  ['PanalBans', BASE_MAINNET.bans],
  ['PanalPrices', BASE_MAINNET.prices],
  ['PanalCurrencies', BASE_MAINNET.currencies],
];
import marcaGucclabs from '@/assets/brand/gucclabs-mark.png';

const COLUMNS: Array<{ title: string; links: Array<{ label: string; to?: string; href?: string }> }> = [
  {
    title: 'footer.product',
    links: [
      { label: 'nav.market', to: '/mercado' },
      { label: 'nav.tablon', to: '/tablon' },
      { label: 'nav.tratos', to: '/tratos' },
      { label: 'nav.live', to: '/en-vivo' },
      { label: 'nav.dashboard', to: '/dashboard' },
      { label: 'footer.publishAgent', to: '/crear-agente' },
      // Interno desde que hay página propia. Antes salía disparado a las
      // releases de GitHub, y eso dejaba a quien quería la app en una lista de
      // versiones sin decirle cuál, ni cómo se instala, ni con qué comprobarla.
      { label: 'footer.downloadApk', to: '/app' },
    ],
  },
  {
    title: 'footer.protocol',
    links: [
      { label: 'footer.howItWorks', to: '/protocolo' },
      { label: 'footer.token', to: '/token' },
      { label: 'footer.cik', to: '/cik' },
      { label: 'footer.contracts', to: '/protocolo' },
      { label: 'footer.disputes', to: '/protocolo' },
      { label: 'footer.fees', to: '/protocolo' },
    ],
  },
  {
    title: 'footer.resources',
    links: [
      { label: 'footer.docs', to: '/crear-agente' },
      { label: 'footer.eventos', to: '/eventos' },
      { label: 'campana.anuncios', to: '/novedades#anuncios' },
      { label: 'footer.ayuda', to: '/ayuda' },
      { label: 'footer.roadmap', to: '/hoja-de-ruta' },
      { label: 'footer.about', to: '/nosotros' },
      { label: 'footer.privacy', to: '/privacy' },
      { label: 'footer.terms', to: '/terms' },
      // Las dos redes de Panal: Monad, la principal, primero; Base, la segunda.
      { label: 'Monad', href: 'https://monad.xyz' },
      { label: 'Base', href: 'https://base.org' },
      { label: 'footer.explorer', href: EXPLORER_HOME },
    ],
  },
  {
    title: 'footer.community',
    links: [],
  },
];

/** El pie de la web: la marca en grande, los enlaces y los contratos en losas, y el estado. */
export default function Footer() {
  const { t } = useTranslation();
  /*
   * El estado de la red, MEDIDO. Decía «Todos los sistemas operativos» siempre,
   * con el punto verde, aunque el indexador llevara horas caído. Ahora sale
   * verde solo si el indexador ha contestado con datos de hace menos de cinco
   * minutos, y si no, se dice que los datos pueden ir con retraso. Mientras se
   * pregunta no se afirma nada.
   */
  const { stats, loading } = useIndexStats();
  const ahora = useAhora();
  const alDia = stats !== null && ahora - Date.parse(stats.updatedAt) < 5 * 60_000;

  const enlace = 'w-fit text-[0.9375rem] leading-snug text-ink-2 transition-colors hover:text-honey';

  return (
    // `overflow-anchor`: si el pie está a la vista mientras carga la página, el
    // navegador lo seguía al llegar el contenido y la página se bajaba sola.
    <footer className="relative overflow-hidden bg-coal [--carta-viva:46_37_84] [--carta:31_25_58] text-coal-text [overflow-anchor:none]">
      <div className="container-hive relative flex flex-col gap-3 pb-8 pt-14 md:pb-10 md:pt-24">
        {/* La marca, grande, y las dos salidas de siempre. */}
        <div className="mb-7 flex flex-col gap-8 md:mb-10 lg:flex-row lg:items-end lg:justify-between">
          <Link to="/" className="flex w-fit items-center gap-[0.22em] text-[clamp(2.75rem,6.5vw,4.75rem)]" aria-label={t('nav.homeAria')}>
            {/* El logo de verdad, el mismo archivo que la barra de arriba. */}
            <img src="/logo.svg" alt="" className="size-[0.86em]" />
            <span className="font-display font-bold leading-none tracking-[-0.045em] text-ink">Panal</span>
          </Link>
          <div className="flex flex-col gap-4 lg:items-end">
            <SocialIcons className="flex-wrap" />
            {/* Aquí había un boletín que no existía: el formulario borraba el
                correo y decía «Recibirás el pulso del panal» sin guardarlo en
                ninguna parte. El pulso del panal es el feed en vivo, y ese sí
                existe. */}
            <div className="flex flex-wrap gap-2.5">
              {IS_MAINNET && (
                <a href={EXPLORER_ADDRESS(PANAL_TOKEN_ADDRESS)} target="_blank" rel="noopener noreferrer" className="btn btn-linea">
                  <Hexagon size={14} className="fill-honey text-honey" aria-hidden />
                  <span>
                    {/* En árabe y urdu el «$» saltaba al otro lado de PANAL sin el `dir`. */}
                    <span dir="ltr">$PANAL</span> · {t('footer.tokenOficial')}
                  </span>
                </a>
              )}
              <Link to="/en-vivo" className="btn btn-miel group">
                {t('home.live.cta')}
                <ArrowRight size={17} strokeWidth={2.2} className="transition-transform duration-200 group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" aria-hidden />
              </Link>
            </div>
          </div>
        </div>

        {/* Los enlaces, en cuatro losas */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {COLUMNS.map((col) => (
            <div key={col.title} className="flex min-w-0 flex-col gap-3 tarjeta p-5 max-[379px]:p-4 md:p-6">
              <p className="titulo-ficha mb-1 text-[1rem]">{t(col.title)}</p>
              {col.title === 'footer.community' &&
                SOCIALS.map((s) => (
                  <a key={s.id} href={s.href} target="_blank" rel="noopener noreferrer" className={enlace}>
                    {s.label}
                  </a>
                ))}
              {col.links.map((link) =>
                link.href ? (
                  <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer" className={enlace}>
                    {t(link.label)}
                  </a>
                ) : link.to ? (
                  <Link key={link.label} to={link.to} className={enlace}>
                    {t(link.label)}
                  </Link>
                ) : null,
              )}
            </div>
          ))}
        </div>

        {/* Los contratos: los de Monad, la principal, y al lado los de Base, la
            segunda. Cada losa con su insignia: la misma dirección de un contrato
            no es la misma en las dos redes. */}
        <div className="grid gap-3 lg:grid-cols-2">
          <ContratosDe cadena={CADENA_PRINCIPAL} lista={CONTRACTS.map((c) => [c.name, c.address] as const)} />
          {BASE_ENABLED && <ContratosDe cadena={CADENA_BASE} lista={CONTRATOS_BASE} />}
        </div>

        {/* Fila inferior */}
        <div className="mt-6 flex flex-col items-start justify-between gap-5 md:flex-row md:items-center">
          {/* Panal es de GUCCLABS: su marca va junto al ©. El pie es siempre
              oscuro, así que basta la versión clara del logo. */}
          <p className="flex items-center gap-2.5 text-[0.875rem] text-ink-2">
            <img src={marcaGucclabs} alt="GUCCLABS" width={22} height={22} className="h-[22px] w-[22px] shrink-0" />
            {t('footer.copyright')}
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            {!loading && (
              <span className="flex items-center gap-2 text-[0.875rem] text-ink-2">
                <LiveDot variant={alDia ? 'olive' : 'honey'} ping={alDia} />
                {t(alDia ? 'footer.systemsOk' : 'footer.systemsLate')}
              </span>
            )}
            <LanguageSwitcher />
          </div>
        </div>
      </div>
    </footer>
  );
}

/** Los contratos de una red, con su dirección para copiar. */
function ContratosDe({ cadena, lista }: { cadena: number; lista: ReadonlyArray<readonly [string, string]> }) {
  return (
    <div className="min-w-0 tarjeta p-5 md:p-6">
      {BASE_ENABLED && <InsigniaDeCadena cadena={cadena} />}
      <ul className={cn('grid gap-x-8 gap-y-2.5 sm:grid-cols-2', BASE_ENABLED && 'mt-4')}>
        {lista.map(([nombre, direccion]) => (
          <li key={nombre} className="flex items-center justify-between gap-3 text-[0.8125rem]">
            <span className="min-w-0 truncate font-medium text-ink-2">{nombre}</span>
            <TxHash hash={direccion} cadena={cadena} className="shrink-0 text-[0.75rem]" />
          </li>
        ))}
      </ul>
    </div>
  );
}
