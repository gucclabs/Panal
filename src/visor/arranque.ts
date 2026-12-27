/**
 * El único código del marco: crea el obrero o pone el vídeo. Fuera de un origen
 * `null` no hace nada, para que su huella no le valga a nadie en la página.
 *
 * Su huella va en tres sitios: `public/_headers`, `worker/cabeceras.ts` y, en la
 * app, `movil/src/lib/politica.ts`. Lo comprueban `scripts/test-csp.ts` y
 * `movil/test/csp.test.mjs`.
 */
export const ARRANQUE =
  "if(self.origin==='null')addEventListener('message',function(e){" +
  'if(e.source!==parent)return;' +
  'var d=e.data,o;' +
  "if(d.obrero){o=new Worker(URL.createObjectURL(new Blob([d.obrero],{type:'text/javascript'})));o.postMessage({},[e.ports[0]])}" +
  "else if(d.medio){o=document.createElement(d.video?'video':'audio');o.controls=true;o.preload='metadata';" +
  "o.style.cssText='display:block;box-sizing:border-box;width:100%;height:100%;outline:0';document.body.style.cssText='margin:0;height:100vh;background:#0B0917';" +
  "o.src=URL.createObjectURL(new Blob([d.medio],{type:d.mime}));document.body.appendChild(o)}" +
  '});';
export const HUELLA = 'sha256-vRk43ulMH1FLUd19Mj9YMDKZdaICFNpyaPIF37Ilios=';
