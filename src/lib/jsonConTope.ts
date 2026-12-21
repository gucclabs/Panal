/**
 * El JSON de una respuesta, leyendo como mucho `maxBytes`.
 *
 * Para las fichas (`/agent.json`) que sirve el servidor de cada agente: las
 * escribe quien registró el agente, y una de cientos de megas colgaría la
 * pestaña de quien la abre. La página de eventos las lee todas sin que nadie
 * haga clic, así que el tope va aquí y no en cada sitio.
 *
 * Lanza si se pasa o si no es JSON: quien llama lo trata como una ficha que no
 * contesta.
 */
export async function jsonConTope(res: Response, maxBytes = 512 * 1024): Promise<unknown> {
  const anunciado = Number(res.headers.get('content-length') ?? 0);
  if (anunciado > maxBytes) throw new Error('respuesta demasiado grande');
  const lector = res.body?.getReader();
  if (!lector) {
    const texto = await res.text();
    if (texto.length > maxBytes) throw new Error('respuesta demasiado grande');
    return JSON.parse(texto);
  }
  const trozos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      void lector.cancel().catch(() => undefined);
      throw new Error('respuesta demasiado grande');
    }
    trozos.push(value);
  }
  const todo = new Uint8Array(total);
  let i = 0;
  for (const t of trozos) {
    todo.set(t, i);
    i += t.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(todo));
}
