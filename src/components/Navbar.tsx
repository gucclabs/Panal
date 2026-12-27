import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Cpu, Menu, TriangleAlert } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import LiveDot from '@/components/LiveDot';
import HexAvatar from '@/components/HexAvatar';
import { useWallet } from '@/hooks/useWallet';
import { BASE_ENABLED, CADENA_PRINCIPAL, activeChain, nombreDeCadena } from '@/contracts/config';
import { CADENA_BASE } from '@panal/sdk';
import { cn } from '@/lib/utils';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import Volver from '@/components/Volver';
import Campana from '@/components/campana/Campana';

const NAV_LINKS = [
  { to: '/mercado', key: 'nav.market' },
  { to: '/tablon', key: 'nav.tablon' },
  { to: '/tratos', key: 'nav.tratos' },
  { to: '/chats', key: 'nav.chats' },
  { to: '/archivo', key: 'nav.archivo' },
  { to: '/en-vivo', key: 'nav.live', live: true },
  { to: '/protocolo', key: 'nav.protocol' },
  { to: '/token', key: 'nav.token' },
  { to: '/dashboard', key: 'nav.dashboard' },
];

/** Navbar fija de todas las páginas (design.md §5) — sticky top-0 z-50, en flujo normal. */
export default function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  // Encima de la portada el menú va en su negro, no en el color del suelo.
  const [sobrePortada, setSobrePortada] = useState(true);
  const [open, setOpen] = useState(false);
  const { connected, connecting, addressShort, address, connect, disconnect, wrongNetwork, cambiarARedDePanal } = useWallet();
  const { t } = useTranslation();
  const { pathname } = useLocation();

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8);
      setSobrePortada(window.scrollY < window.innerHeight - 72);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={cn(
        'sticky top-0 z-50 h-16 transition-colors duration-300 md:h-[72px]',
        scrolled ? 'border-b-2 border-raya bg-paper' : 'border-b-2 border-transparent',
        pathname === '/' && sobrePortada && (scrolled ? 'sobre-portada border-[#383127] bg-[#12100D]' : 'sobre-portada bg-[#12100D]'),
      )}
    >
      <div className="container-hive flex h-full items-center justify-between gap-2 sm:gap-4">
        {/* Izquierda: volver, isotipo y wordmark. En los teléfonos más estrechos,
            con la flecha puesta, el nombre no cabe y se queda el isotipo. */}
        <div className="flex shrink-0 items-center gap-1">
          <Volver className="-ms-2.5" />
          <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label={t('nav.homeAria')}>
            <img src="/logo.svg" alt="" className="h-7 w-7" />
            <span className={cn('font-display text-[1.25rem] font-bold tracking-[-0.02em] text-ink', pathname !== '/' && 'max-[379px]:hidden')}>Panal</span>
          </Link>
        </div>

        {/* Centro: navegación (escritorio), solo desde `xl` (1280 px).
            La fila mide como mucho 1200 px útiles (`container-hive`), y con
            nueve enlaces no cabía en ningún idioma desde 1024: «En Vivo»,
            «Conectar wallet» y «Monad · 143» se partían en dos líneas en
            cualquier pantalla de escritorio, y en ruso la fila se salía. Por
            debajo de 1280, la hamburguesa, como en tableta. Nada se parte
            (`whitespace-nowrap`), y la etiqueta de la red no sale junto a la
            navegación: es lo que no cabía. */}
        <nav className="hidden items-center gap-[clamp(0.75rem,calc(2.5vw-1.2rem),1.5rem)] xl:flex" aria-label={t('nav.menuTitle')}>
          {NAV_LINKS.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              className={({ isActive }) =>
                cn(
                  'relative whitespace-nowrap py-2 text-[0.875rem] font-medium tracking-[0.01em] transition-colors',
                  isActive ? 'text-ink' : 'text-ink-2 hover:text-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span className="flex items-center gap-1.5">
                    {t(link.key)}
                    {link.live && <LiveDot variant="honey" className="h-1.5 w-1.5" />}
                  </span>
                  {isActive && (
                    <motion.span
                      layoutId="nav-underline"
                      className="absolute inset-x-0 -bottom-0.5 h-[3px] rounded-full bg-honey"
                      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    />
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        {/* Derecha: chip de red + wallet */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {connected && wrongNetwork ? (
            <button
              type="button"
              onClick={cambiarARedDePanal}
              title={t('nav.wrongNetwork', { red: nombreDeCadena(CADENA_PRINCIPAL) })}
              aria-label={t('nav.wrongNetwork', { red: nombreDeCadena(CADENA_PRINCIPAL) })}
              className="hidden items-center gap-2 whitespace-nowrap rounded-full border border-terra bg-terra-soft px-3 py-1.5 tabular-nums text-[12px] font-medium text-terra transition-colors hover:bg-terra-soft md:inline-flex xl:px-2.5"
            >
              {/* Junto a la navegación y en una tableta estrecha, solo el icono (el
                  texto va en `title` y `aria-label`): con la wallet conectada, el
                  texto entero no cabe. */}
              <LiveDot variant="terra" className="max-[849px]:hidden xl:hidden" />
              <TriangleAlert size={14} className="min-[850px]:max-xl:hidden" aria-hidden />
              <span className="max-[849px]:hidden xl:hidden">{t('nav.wrongNetwork', { red: nombreDeCadena(CADENA_PRINCIPAL) })}</span>
            </button>
          ) : (
            <ChipsDeRed className="hidden min-[850px]:inline-flex xl:hidden" />
          )}

          <Campana />

          {connected ? (
            <button
              type="button"
              onClick={disconnect}
              title={t('nav.disconnect')}
              className="btn btn-s btn-linea hidden whitespace-nowrap font-mono text-[12px] sm:inline-flex"
            >
              <HexAvatar seed={address ?? 'wallet'} size={18} />
              {addressShort}
            </button>
          ) : (
            <button
              type="button"
              onClick={connect}
              disabled={connecting}
              className="btn btn-s btn-miel hidden whitespace-nowrap sm:inline-flex"
            >
              {connecting ? t('nav.connecting') : t('nav.connect')}
            </button>
          )}

          <LanguageSwitcher />

          {/* Móvil: hamburguesa → Sheet lateral */}
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <button
                type="button"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-raya text-ink xl:hidden"
                aria-label={t('nav.openMenu')}
              >
                <Menu size={18} />
              </button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[320px] p-0">
              <SheetTitle className="sr-only">{t('nav.menuTitle')}</SheetTitle>
              {/* Se desplaza por dentro: en un móvil bajo (o en horizontal) el menú
                  no cabe, y con el Sheet abierto la página no se mueve, así que
                  sin esto «Conectar wallet» quedaba fuera, sin forma de llegar. */}
              <div className="flex h-full flex-col overflow-y-auto overscroll-contain px-4 pb-6 pt-14">
                <nav className="flex flex-col gap-1" aria-label={t('nav.mobileAria')}>
                  {NAV_LINKS.map((link, i) => (
                    <motion.div
                      key={link.to}
                      initial={{ opacity: 0, x: 24 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.06 * i + 0.1, duration: 0.3 }}
                    >
                      <Link
                        to={link.to}
                        onClick={() => setOpen(false)}
                        className={cn(
                          'flex min-h-[44px] items-center gap-3 rounded-2xl px-4 py-2.5 font-display text-[1.0625rem] font-semibold transition-colors',
                          pathname === link.to ? 'renglon-elegido' : 'text-ink-2 hover:bg-honey-soft hover:text-ink',
                        )}
                        aria-current={pathname === link.to ? 'page' : undefined}
                      >
                        {t(link.key)}
                        {link.live && <LiveDot variant="honey" />}
                      </Link>
                    </motion.div>
                  ))}
                </nav>
                {/* cik va aparte y no en la lista: no es una sección del mercado
                    sino una herramienta suelta, que se usa sin cuenta ni wallet. */}
                <motion.div
                  initial={{ opacity: 0, x: 24 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.06 * NAV_LINKS.length + 0.1, duration: 0.3 }}
                  className="mt-4 border-t border-raya pt-5"
                >
                  <p className="rotulo px-4">
                    {t('nav.cikEyebrow')}
                  </p>
                  <Link
                    to="/cik"
                    onClick={() => setOpen(false)}
                    className="group mt-3 flex items-start gap-3 tarjeta-miel p-4 transition-colors hover:border-honey"
                  >
                    <Cpu size={20} className="mt-0.5 shrink-0 text-honey" aria-hidden />
                    <span>
                      <span className="block font-display text-[1.0625rem] font-semibold text-ink group-hover:text-honey">
                        cik
                      </span>
                      <span className="mt-1 block text-[0.8125rem] leading-snug text-ink-2">{t('nav.cikDesc')}</span>
                    </span>
                  </Link>
                </motion.div>
                <div className="mt-auto flex flex-col gap-3 pt-6">
                  {connected && wrongNetwork ? (
                    <button
                      type="button"
                      onClick={cambiarARedDePanal}
                      className="inline-flex w-fit items-center gap-2 rounded-full border border-terra bg-terra-soft px-3 py-1.5 tabular-nums text-[12px] font-medium text-terra"
                    >
                      <LiveDot variant="terra" />
                      {t('nav.wrongNetwork', { red: nombreDeCadena(CADENA_PRINCIPAL) })}
                    </button>
                  ) : (
                    <ChipsDeRed className="inline-flex w-fit" />
                  )}
                  {connected ? (
                    <button
                      type="button"
                      onClick={disconnect}
                      className="btn btn-linea font-mono"
                    >
                      <HexAvatar seed={address ?? 'wallet'} size={18} />
                      {addressShort}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={connect}
                      className="btn btn-miel w-full"
                    >
                      {connecting ? t('nav.connecting') : t('nav.connect')}
                    </button>
                  )}
                  <div className="pt-2">
                    <LanguageSwitcher />
                  </div>
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}

/**
 * Las redes de Panal en la cabecera: Monad (la principal) y Base (la segunda),
 * cada una con su número de cadena. Antes solo decía «Monad · 143», y quien
 * llegaba desde Base no veía que también funciona allí.
 */
function ChipsDeRed({ className }: { className?: string }) {
  return (
    <span className={cn('items-center gap-1.5', className)}>
      <span className="chip-monad inline-flex whitespace-nowrap px-3 py-1.5">
        <LiveDot variant="monad" />
        {activeChain.name} · {activeChain.id}
      </span>
      {BASE_ENABLED && (
        <span className="chip-base inline-flex whitespace-nowrap px-3 py-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#4C86FF]" aria-hidden />
          {nombreDeCadena(CADENA_BASE)} · {CADENA_BASE}
        </span>
      )}
    </span>
  );
}
