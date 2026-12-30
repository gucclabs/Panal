import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { obrerosDelVisor } from "./vite.visor"
import { ETIQUETAS, metaDeTrato, reescribirHtml, sinIndexar } from "./worker/vista-previa"

/**
 * SEO: inyecta la URL pública del sitio (%SITE_URL% en index.html) y emite
 * robots.txt + sitemap.xml en el build. VITE_SITE_URL se configura en el panel
 * del servidor; sin ella se usa https://panal.lat.
 */
const SITE_URL = (process.env.VITE_SITE_URL ?? "https://panal.lat").replace(/\/$/, "");
/**
 * Solo las rutas que un desconocido puede leer enteras.
 *
 * `/archivo` y `/dashboard` NO estan aqui a proposito: las dos vuelven
 * temprano si no hay wallet conectada, asi que lo que ve un rastreador —que
 * nunca la tiene— es una pagina vacia. Pedir que la indexen es pedir que
 * indexen el vacio, y esas dos paginas compiten contra las que si tienen algo
 * que decir. Se siguen visitando por su enlace; no aparecen en el mapa.
 */
const ROUTES = [
  "/",
  "/mercado",
  "/tablon",
  "/crear-agente",
  "/en-vivo",
  "/protocolo",
  "/token",
  "/hoja-de-ruta",
  // Los eventos (la Navidad, y los que vengan): se buscan por su nombre.
  "/eventos",
  // Lo mismo de la campana, con los anuncios que ve cualquiera.
  "/novedades",
  // Se busca por su nombre: «panal support», «panal ayuda».
  "/ayuda",
  // La descarga de la app. Entra en el mapa porque es de las pocas paginas que
  // alguien busca por su cuenta —«panal apk», «panal android»— y porque es la
  // que hay que encontrar antes de instalar nada: si no aparece, se llega al
  // APK por un enlace de terceros, que es justo como se reparte una copia
  // manipulada.
  "/app",
  "/nosotros",
  // La pide Google Play como URL pública, y tiene que poder encontrarse.
  "/privacy",
  // Las reglas de uso: también se enlazan desde la app y desde el encargo.
  "/terms",
];

function seoPlugin(): Plugin {
  return {
    name: "panal-seo",
    transformIndexHtml(html) {
      return html.replaceAll("%SITE_URL%", SITE_URL);
    },
    generateBundle() {
      const lastmod = new Date().toISOString().slice(0, 10);
      const urls = ROUTES.map(
        (r) =>
          `  <url><loc>${SITE_URL}${r}</loc><lastmod>${lastmod}</lastmod><changefreq>weekly</changefreq><priority>${r === "/" ? "1.0" : "0.8"}</priority></url>`
      ).join("\n");
      this.emitFile({
        type: "asset",
        fileName: "sitemap.xml",
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      });
      this.emitFile({
        type: "asset",
        fileName: "robots.txt",
        source: `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`,
      });
    },
  };
}

/**
 * `/.well-known/security.txt` (RFC 9116): a quién avisa quien encuentra un fallo
 * de seguridad. Es el primer sitio donde mira; sin él, el aviso acaba en una red
 * social o en nadie.
 *
 * Se escribe en el build porque caduca: la norma pide una fecha y que falte
 * menos de un año, para que nadie escriba a un buzón abandonado. Así la renueva
 * cada despliegue.
 */
function seguridadPlugin(): Plugin {
  return {
    name: "panal-security-txt",
    generateBundle() {
      const caduca = new Date(Date.now() + 360 * 24 * 60 * 60 * 1000);
      caduca.setUTCHours(0, 0, 0, 0);
      this.emitFile({
        type: "asset",
        fileName: ".well-known/security.txt",
        source: [
          "Contact: mailto:support@panal.lat",
          "Contact: https://github.com/gucclabs/Panal/security/advisories/new",
          `Expires: ${caduca.toISOString().replace(".000Z", "Z")}`,
          "Preferred-Languages: es, en",
          `Canonical: ${SITE_URL}/.well-known/security.txt`,
          "Policy: https://github.com/gucclabs/Panal/security/policy",
          "",
        ].join("\n"),
      });
    },
  };
}

/**
 * Las dos páginas que son la de siempre con otras etiquetas, escritas al compilar:
 *
 *   - `/vista-previa/trato.html`, con la vista previa de un trato, que es lo que
 *     ve quien pega su enlace en WhatsApp o Telegram. Se sirve en `/trato/*`
 *     (`public/_redirects`). Es igual para todos los tratos, así que se escribe
 *     una vez y no en cada visita desde el Worker.
 *   - `/404.html`, que Cloudflare sirve con un 404 en lo que no existe. En el
 *     navegador pinta «404 — Página no encontrada», como cualquier dirección que
 *     la web no conoce, y no la guardan los buscadores.
 */
function paginasPlugin(): Plugin {
  return {
    name: "panal-paginas",
    generateBundle: {
      // Después de Vite, que es quien pone en index.html los nombres de los archivos.
      order: "post",
      handler(_, bundle) {
        const pagina = bundle["index.html"];
        if (pagina?.type !== "asset") this.error("no está index.html: los tratos y los 404 se quedarían sin página");
        const original = String(pagina.source);
        const { html, cambiadas } = reescribirHtml(original, metaDeTrato());
        const faltan = ETIQUETAS.filter((e) => !cambiadas.includes(e));
        if (faltan.length) this.error(`a index.html le faltan etiquetas para la vista previa: ${faltan.join(", ")}`);
        this.emitFile({ type: "asset", fileName: "vista-previa/trato.html", source: html });
        this.emitFile({ type: "asset", fileName: "404.html", source: sinIndexar(original) });
      },
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  base: '/',  // rutas absolutas: enlaces profundos (/agente/:id) en frío no rompen los assets
  plugins: [react(), seoPlugin(), seguridadPlugin(), paginasPlugin()],
  worker: obrerosDelVisor,
  server: {
    port: 3000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
