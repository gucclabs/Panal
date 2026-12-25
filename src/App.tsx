import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import Cartel from '@/components/piezas/Cartel';
import { useTranslation } from 'react-i18next';
import Layout from '@/components/Layout';
import Home from '@/pages/Home';
import { useTituloDePagina } from '@/hooks/useTituloDePagina';
import { pagina } from '@/lib/pagina';
import { Pinta } from '@/components/piezas/Pinta';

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
 *
 * Con `pagina` y no con `lazy` a secas: si el trozo no llega, lo pide otra vez.
 */
const Marketplace = pagina(() => import('@/pages/Marketplace'));
const Tablon = pagina(() => import('@/pages/Tablon'));
const AgentDetail = pagina(() => import('@/pages/AgentDetail'));
// Donde abre el enlace que prepara un asistente con el MCP remoto (mcp.panal.lat).
const Contratar = pagina(() => import('@/pages/Contratar'));
const Tratos = pagina(() => import('@/pages/Tratos'));
const Trato = pagina(() => import('@/pages/Trato'));
const Chat = pagina(() => import('@/pages/Chat'));
const Chats = pagina(() => import('@/pages/Chats'));
const Eventos = pagina(() => import('@/pages/Eventos'));
const Novedades = pagina(() => import('@/pages/Novedades'));
const Ayuda = pagina(() => import('@/pages/Ayuda'));
const Archivo = pagina(() => import('@/pages/Archivo'));
const Dashboard = pagina(() => import('@/pages/Dashboard'));
const EnVivo = pagina(() => import('@/pages/EnVivo'));
const CrearAgente = pagina(() => import('@/pages/CrearAgente'));
const Protocolo = pagina(() => import('@/pages/Protocolo'));
const HojaDeRuta = pagina(() => import('@/pages/HojaDeRuta'));
const Token = pagina(() => import('@/pages/Token'));
const Cik = pagina(() => import('@/pages/Cik'));
const Descargar = pagina(() => import('@/pages/Descargar'));
const Nosotros = pagina(() => import('@/pages/Nosotros'));
const Privacidad = pagina(() => import('@/pages/Privacidad'));
const Terminos = pagina(() => import('@/pages/Terminos'));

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
  useTituloDePagina('common.notFound');
  return (
    <div className="container-hive py-8 md:py-14">
      <Cartel portada pieza="vacio" titulo={<Pinta texto={t('common.notFound')} trozos={[['404', 'text-honey']]} />} texto={t('common.notFoundText')}>
        <Link to="/" className="btn btn-l btn-miel group">
          {t('common.goHome')}
          <ArrowRight size={18} className="transition-transform duration-200 group-hover:translate-x-1 rtl:-scale-x-100" aria-hidden />
        </Link>
        <Link to="/mercado" className="btn btn-l btn-miel">
          {t('home.hero.ctaMarket')}
        </Link>
      </Cartel>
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
        <Route path="novedades" element={<Novedades />} />
        <Route path="ayuda" element={<Ayuda />} />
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
