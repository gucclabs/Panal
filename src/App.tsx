import { lazy } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Layout from '@/components/Layout';
import Home from '@/pages/Home';

/**
 * Las rutas, cada una en su propio trozo — menos la portada.
 *
 * POR QUÉ LA PORTADA NO. Es donde aterriza casi todo el mundo, y hacerla
 * perezosa mete un viaje de ida y vuelta EXTRA justo ahí: primero el armazón,
 * y solo entonces se pide la página. Con buena conexión no se nota; con la
 * mala —que es de quien salió todo esto— un viaje de más puede costar segundos
 * y lo único que se gana es ver la cabecera antes.
 *
 * Las otras quince sí: quien entra en el mercado no tiene por qué descargarse el
 * panel, el protocolo y la hoja de ruta para verlo. El límite de `Suspense`
 * está en `Layout`, alrededor del `Outlet`, así que la cabecera y el pie no se
 * van mientras llega la página.
 */
const Marketplace = lazy(() => import('@/pages/Marketplace'));
const Tablon = lazy(() => import('@/pages/Tablon'));
const AgentDetail = lazy(() => import('@/pages/AgentDetail'));
// Donde abre el enlace que prepara un asistente con el MCP remoto (mcp.panal.lat).
const Contratar = lazy(() => import('@/pages/Contratar'));
const Tratos = lazy(() => import('@/pages/Tratos'));
const Trato = lazy(() => import('@/pages/Trato'));
const Chat = lazy(() => import('@/pages/Chat'));
const Chats = lazy(() => import('@/pages/Chats'));
const Eventos = lazy(() => import('@/pages/Eventos'));
const Archivo = lazy(() => import('@/pages/Archivo'));
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const EnVivo = lazy(() => import('@/pages/EnVivo'));
const CrearAgente = lazy(() => import('@/pages/CrearAgente'));
const Protocolo = lazy(() => import('@/pages/Protocolo'));
const HojaDeRuta = lazy(() => import('@/pages/HojaDeRuta'));
const Token = lazy(() => import('@/pages/Token'));
const Cik = lazy(() => import('@/pages/Cik'));
const Descargar = lazy(() => import('@/pages/Descargar'));
const Nosotros = lazy(() => import('@/pages/Nosotros'));
const Privacidad = lazy(() => import('@/pages/Privacidad'));
const Terminos = lazy(() => import('@/pages/Terminos'));

/**
 * `/market` → `/mercado`, con la búsqueda y el ancla que traiga.
 *
 * La dirección en inglés del mercado. La imprime `npm run register` en todas
 * las versiones del generador de agentes («Ya apareces en
 * https://panal.lat/market») y es la que teclea quien habla inglés, pero daba
 * un 404. Lleva a `/mercado` sin recargar en vez de pintar el mercado en las
 * dos: así hay una sola dirección para los buscadores (cada página declara la
 * suya como canónica) y el menú marca «Mercado» como en cualquier visita.
 */
function AlMercado() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: '/mercado', search, hash }} replace />;
}

/**
 * Una dirección que no es de ninguna página. Antes decía «Esta página está en
 * construcción», que era el texto del molde provisional y prometía algo que no
 * iba a llegar; ahora dice lo que pasa y da dos salidas.
 */
function NoEncontrada() {
  const { t } = useTranslation();
  return (
    <div className="container-hive flex min-h-[60vh] flex-col items-center justify-center gap-5 py-32 text-center">
      <p className="eyebrow text-ink-3">Panal</p>
      <h1 className="display-l text-ink">{t('common.notFound')}</h1>
      <p className="max-w-md leading-relaxed text-ink-2">{t('common.notFoundText')}</p>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
        <Link to="/" className="btn-monad group inline-flex px-6 py-3 text-[0.9375rem] font-semibold">
          {t('common.goHome')}
          <ArrowRight size={17} className="transition-transform duration-200 group-hover:translate-x-1 rtl:-scale-x-100" />
        </Link>
        <Link
          to="/mercado"
          className="inline-flex items-center rounded-full border border-line px-6 py-3 text-[0.9375rem] font-medium text-ink-2 transition-colors hover:border-honey hover:text-ink"
        >
          {t('home.hero.ctaMarket')}
        </Link>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="mercado" element={<Marketplace />} />
        <Route path="market" element={<AlMercado />} />
        <Route path="tablon" element={<Tablon />} />
        <Route path="agente/:id" element={<AgentDetail />} />
        <Route path="contratar/:id" element={<Contratar />} />
        <Route path="tratos" element={<Tratos />} />
        <Route path="trato/nuevo" element={<Tratos />} />
        <Route path="trato/:id" element={<Trato />} />
        <Route path="chats" element={<Chats />} />
        <Route path="chat/:id" element={<Chat />} />
        <Route path="eventos" element={<Eventos />} />
        <Route path="archivo" element={<Archivo />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="en-vivo" element={<EnVivo />} />
        <Route path="crear-agente" element={<CrearAgente />} />
        <Route path="protocolo" element={<Protocolo />} />
        <Route path="hoja-de-ruta" element={<HojaDeRuta />} />
        <Route path="token" element={<Token />} />
        <Route path="cik" element={<Cik />} />
        {/* `/app` y no `/descargar`: es la ruta que se dice en voz alta y
            la que alguien teclea de memoria en el móvil. */}
        <Route path="app" element={<Descargar />} />
        <Route path="nosotros" element={<Nosotros />} />
        <Route path="privacy" element={<Privacidad />} />
        {/* La primera dirección que tuvo; se mantiene por si alguien la guardó. */}
        <Route path="privacidad" element={<Privacidad />} />
        <Route path="terms" element={<Terminos />} />
        {/* La dirección en español, por si alguien la teclea así. */}
        <Route path="terminos" element={<Terminos />} />
        <Route path="*" element={<NoEncontrada />} />
      </Route>
    </Routes>
  );
}
