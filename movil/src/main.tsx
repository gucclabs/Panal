// EL PRIMERO, y tiene que seguir siéndolo: parchea lo que le falta al WebView
// de un móvil viejo antes de que se cargue nada que lo use. Ver `compat.ts`.
import '~/compat';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { WagmiProvider } from 'wagmi';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { wagmiConfig } from '@/contracts/config';
import ProveedorWallet from '~/ProveedorWallet';
import App from '~/App';
import { prepararLlavero } from '~/lib/llavero';
import { prepararPoscuantica } from '~/lib/poscuantica';
import { limpiarLaCache } from '~/lib/cacheTemporal';
import { traerAnunciosDe } from '@/lib/anunciosRemotos';
import { heredarElInterruptor } from '~/lib/avisos';
import { anunciosDeLaRed } from '~/lib/vigia';
import { cerrarScripts } from '~/lib/politica';
import { vigilarTeclado } from '@/lib/tecladoDelMovil';
import '~/estilos.css';

cerrarScripts();
// La app no se desliza entera nunca, solo las listas de dentro: si al sacar el
// teclado algo la corre, vuelve a su sitio.
vigilarTeclado(() => {
  const raiz = document.getElementById('root');
  for (const el of [document.documentElement, document.body, raiz, raiz?.firstElementChild]) if (el?.scrollTop) el.scrollTop = 0;
});

const cola = new QueryClient({
  defaultOptions: {
    queries: {
      // En un móvil la red se va y vuelve. Reintentar en silencio evita que la
      // pantalla parpadee a "error" cada vez que se pasa por un ascensor.
      retry: 2,
      staleTime: 30_000,
    },
  },
});

// El llavero se saca del chip seguro ANTES de pintar: la pantalla lo lee de
// forma síncrona. Si algo falla, `prepararLlavero` deja el de siempre, así
// que se pinta igual.
// La semilla poscuántica sale de la sesión: la fuente se pone antes de abrir ninguna.
prepararPoscuantica();
// Los anuncios salen por la parte nativa: `panal.lat` es aquí la propia app.
traerAnunciosDe(anunciosDeLaRed);
heredarElInterruptor();
// Lo que se compartió hace más de una hora no se queda en la caché.
void limpiarLaCache();
void prepararLlavero().finally(() => pintar());

function pintar(): void {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <WagmiProvider config={wagmiConfig}>
        <QueryClientProvider client={cola}>
          {/* El router por fuera del proveedor de wallet: la hoja de conectar
              ofrece crear una wallet aquí mismo, y para eso necesita navegar. */}
          <BrowserRouter>
            <ProveedorWallet>
              <App />
            </ProveedorWallet>
          </BrowserRouter>
        </QueryClientProvider>
      </WagmiProvider>
    </StrictMode>,
  );
}
