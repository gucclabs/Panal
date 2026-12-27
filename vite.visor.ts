import type { Plugin } from 'vite';

/**
 * Los obreros del visor («Ver sin abrir», `src/visor/`), para la web y para la app.
 *
 * Salen en una sola pieza cada uno: la página los baja como texto y se los pasa al
 * cuarto aislado, que no tiene red para ir a buscar un trozo que falte.
 *
 * Por eso hay que tocar una línea de PDF.js. Sus dos lectores de documentos
 * escaneados (JBIG2 y JPEG 2000) los pide con un `import()` cuando hacen falta;
 * aquí van dentro desde el principio. Si al subir PDF.js esa línea cambia, la
 * compilación se para en vez de dejar en blanco los escaneados.
 */
const PIDE_EL_LECTOR = /await import\(\s*\/\*webpackIgnore: true\*\/\s*\/\*@vite-ignore\*\/\s*`\$\{WasmImage\.#wasmUrl\}\$\{this\._noWasmFilename\}`\)/;

function pdfDeUnaPieza(): Plugin {
  return {
    name: 'panal-pdf-de-una-pieza',
    enforce: 'pre',
    transform(codigo, id) {
      if (!id.split('?')[0].endsWith('pdfjs-dist/legacy/build/pdf.worker.mjs')) return null;
      if (!PIDE_EL_LECTOR.test(codigo)) throw new Error('PDF.js ya no pide sus lectores como antes: mira `_noWasmFilename` en pdf.worker.mjs y ajusta vite.visor.ts');
      return {
        code:
          "import lectorJbig2 from 'pdfjs-dist/wasm/jbig2_nowasm_fallback.js';\nimport lectorJpeg2000 from 'pdfjs-dist/wasm/openjpeg_nowasm_fallback.js';\n" +
          codigo.replace(PIDE_EL_LECTOR, "({ default: { 'jbig2_nowasm_fallback.js': lectorJbig2, 'openjpeg_nowasm_fallback.js': lectorJpeg2000 }[this._noWasmFilename] })"),
        map: null,
      };
    },
  };
}

/** Para poner en `worker` de la configuración de Vite. */
export const obrerosDelVisor = { format: 'iife' as const, plugins: () => [pdfDeUnaPieza()] };
