/**
 * La subida de adjuntos con internet malo, y su copia guardada.
 *
 *     npx tsx scripts/test-subida-adjuntos.ts
 *
 * Con un `XMLHttpRequest` de mentira que hace lo que hace una conexión mala de
 * verdad: cortarse, quedarse quieta sin dar error, contestar «ahora no», o
 * tardar más de lo que el agente espera. Lo que se comprueba es qué se repite
 * y qué no, que la barra avanza con bytes reales, que lo ya subido no se sube
 * otra vez y que la copia se borra sola cuando el agente lo tiene todo.
 */
import { keccak256 } from 'viem';
import {
  cuadraConElEncargo,
  adjuntosAnunciados,
  segunElAgente,
  motivoPrincipal,
  subirAdjuntos,
  type ArchivoASubir,
  type Entorno,
  type ProgresoDeSubida,
} from '../src/lib/subidaDeAdjuntos.js';
import {
  guardarPendientes,
  leerPendientes,
  marcarSubido,
  olvidarPendientes,
  usarAlmacen,
  type Almacen,
} from '../src/lib/adjuntosPendientes.js';
import { appendAttachmentsManifest } from '../src/lib/adjuntos.js';

let fallos = 0;
const check = (nombre: string, ok: boolean, detalle = ''): void => {
  console.log(`${ok ? '✅' : '❌'} ${nombre}${ok ? '' : ` — ${detalle}`}`);
  if (!ok) fallos++;
};

/* ── la conexión de mentira ─────────────────────────────────────────────── */

/** El reloj de la prueba: avanza cuando el guion quiere, no solo. */
let reloj = 1_000_000;

type Guion = (x: XhrFalso, bytes: number) => void;
let guiones: Guion[] = [];
const enviados: { url: string; cabeceras: Record<string, string>; bytes: number }[] = [];

class XhrFalso {
  upload: { onprogress: ((e: { loaded: number }) => void) | null; onload: (() => void) | null } = {
    onprogress: null,
    onload: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  status = 0;
  responseText = '';
  url = '';
  cabeceras: Record<string, string> = {};
  abortado = false;
  open(_m: string, url: string): void {
    this.url = url;
  }
  setRequestHeader(k: string, v: string): void {
    this.cabeceras[k] = v;
  }
  send(cuerpo: Blob): void {
    enviados.push({ url: this.url, cabeceras: { ...this.cabeceras }, bytes: cuerpo.size });
    const g = guiones.shift() ?? ok(202);
    // Asíncrono, como de verdad.
    setTimeout(() => g(this, cuerpo.size), 0);
  }
  abort(): void {
    if (this.abortado) return;
    this.abortado = true;
    this.onabort?.();
  }
}

/** Sube a dos tiempos y contesta `status`. */
function ok(status: number, cuerpo = '{"ok":true}'): Guion {
  return (x, n) => {
    x.upload.onprogress?.({ loaded: Math.floor(n / 2) });
    x.upload.onprogress?.({ loaded: n });
    x.upload.onload?.();
    x.status = status;
    x.responseText = cuerpo;
    x.onload?.();
  };
}
const red: Guion = (x) => x.onerror?.();
/** Sube un poco y se queda quieta: ni error ni nada. El vigía tiene que cortarla. */
const atasco: Guion = (x, n) => {
  x.upload.onprogress?.({ loaded: Math.floor(n / 10) });
  reloj += 61_000;
};
/** Sube despacio durante 280 s y el servidor la corta (el requestTimeout de Node). */
const cortadaPorTiempo: Guion = (x, n) => {
  x.upload.onprogress?.({ loaded: Math.floor(n / 3) });
  reloj += 280_000;
  x.onerror?.();
};
/** Sube a 10 KB/s medidos por el reloj de la prueba, y entra. */
const despacio: Guion = (x, n) => {
  for (let b = 0; b < n; b += 10_000) {
    reloj += 1_000;
    x.upload.onprogress?.({ loaded: Math.min(b + 10_000, n) });
  }
  x.upload.onload?.();
  x.status = 202;
  x.responseText = '{}';
  x.onload?.();
};

/**
 * Como Chrome con poca señal: los primeros 16 KB «salen» de golpe (van al
 * búfer del sistema) y luego avanza a 3 KB/s de verdad, a trozos de 16 KB.
 * Medido desde el cero daba el doble y no avisaba de que iba lento.
 */
const conRafaga: Guion = (x) => {
  reloj += 100;
  x.upload.onprogress?.({ loaded: 16_384 });
  for (let b = 16_384 * 2; b <= 16_384 * 5; b += 16_384) {
    reloj += Math.round((16_384 / 3_000) * 1000);
    x.upload.onprogress?.({ loaded: b });
  }
  x.status = 0;
  x.onerror?.();
};

const entorno: Partial<Entorno> = {
  crearXhr: () => new XhrFalso() as unknown as XMLHttpRequest,
  ahora: () => reloj,
  dormir: async () => {},
  vigilarCadaMs: 5,
  atascoMs: 60_000,
  respuestaMs: 120_000,
  esperasS: [3, 10, 30, 60],
};
// El vigía mira el reloj de la prueba, que solo avanza cuando el guion quiere:
// el atasco lo adelanta un minuto sin subir nada, y eso es lo que se corta.

const archivo = (name: string, n: number, visible?: string): ArchivoASubir => ({
  name,
  ...(visible ? { visible } : {}),
  bytes: new Uint8Array(n).fill(name.length) as Uint8Array<ArrayBuffer>,
});

const base = { botUrl: 'https://vocly.example/', taskId: 1000000010n, quien: '0xabc', firma: '0xfirma' };

try {
  /* 1. A la primera, dos archivos */
  guiones = [ok(202), ok(202)];
  enviados.length = 0;
  let progresos: ProgresoDeSubida[] = [];
  const apuntados: string[] = [];
  let r = await subirAdjuntos({
    ...base,
    archivos: [archivo('nota de voz ñ.m4a', 1000), archivo('b.pdf', 500)],
    alProgresar: (p) => progresos.push(p),
    alSubir: (n) => apuntados.push(n),
    entorno,
  });
  check('dos archivos suben a la primera', r.subidos.length === 2 && r.fallidos.length === 0, JSON.stringify(r));
  check('una petición por archivo', enviados.length === 2, `${enviados.length}`);
  check('a /upload/<id> sin doble barra', enviados[0]!.url === 'https://vocly.example/upload/1000000010', enviados[0]!.url);
  check(
    'con la firma, quien paga y el nombre codificado',
    enviados[0]!.cabeceras['x-panal-signature'] === '0xfirma' &&
      enviados[0]!.cabeceras['x-panal-address'] === '0xabc' &&
      enviados[0]!.cabeceras['x-panal-filename'] === encodeURIComponent('nota de voz ñ.m4a'),
    JSON.stringify(enviados[0]!.cabeceras),
  );
  const ultimo = progresos.at(-1)!;
  check('la barra llega al total del lote', ultimo.enviados === 1500 && ultimo.total === 1500, `${ultimo.enviados}/${ultimo.total}`);
  check('la barra nunca retrocede dentro de un archivo', progresos.every((p, i) => i === 0 || p.enviados >= progresos[i - 1]!.enviados));
  check('cada confirmado se apunta al momento', apuntados.join() === 'nota de voz ñ.m4a,b.pdf', apuntados.join());

  /* 2. Lo ya subido no se repite */
  guiones = [ok(202)];
  enviados.length = 0;
  r = await subirAdjuntos({ ...base, archivos: [archivo('a', 10), archivo('b', 10)], yaSubidos: new Set(['a']), entorno });
  check('un reintento solo sube lo que falta', enviados.length === 1 && r.subidos.join() === 'b', `${enviados.length} ${r.subidos}`);

  /* 3. Un corte de red se repite solo */
  guiones = [red, red, ok(202)];
  enviados.length = 0;
  progresos = [];
  r = await subirAdjuntos({ ...base, archivos: [archivo('audio.m4a', 100)], alProgresar: (p) => progresos.push(p), entorno });
  check('dos cortes y entra al tercero', r.subidos.length === 1 && enviados.length === 3, `${enviados.length} intentos`);
  check(
    'avisa del reintento que viene y cuándo',
    progresos.some((p) => p.reintento?.intento === 2 && p.reintento.enS === 3) && progresos.some((p) => p.reintento?.intento === 3),
    JSON.stringify(progresos.map((p) => p.reintento)),
  );

  /* 4. Un «no» firme no se repite */
  guiones = [ok(403, '{"error":"la firma no es del cliente de esta tarea"}')];
  enviados.length = 0;
  r = await subirAdjuntos({ ...base, archivos: [archivo('x', 10)], entorno });
  check('un 403 no se reintenta', enviados.length === 1, `${enviados.length}`);
  check(
    'y se dice el motivo del agente',
    r.fallidos[0]?.motivo === 'rechazado' && r.fallidos[0].status === 403 && r.fallidos[0].detalle === 'la firma no es del cliente de esta tarea',
    JSON.stringify(r.fallidos),
  );

  /* 5. «Ahora no» todo el rato: cinco intentos y para */
  guiones = [ok(503, '{}'), ok(503, '{}'), ok(503, '{}'), ok(503, '{}'), ok(503, '{}'), ok(202)];
  enviados.length = 0;
  r = await subirAdjuntos({ ...base, archivos: [archivo('x', 10)], entorno });
  check('un 503 persistente para en 5 intentos', enviados.length === 5 && r.fallidos[0]?.motivo === 'red', `${enviados.length} ${JSON.stringify(r.fallidos)}`);
  guiones = [];

  /* 6. Atascada sin error: el vigía la corta y se repite */
  guiones = [atasco, ok(202)];
  enviados.length = 0;
  r = await subirAdjuntos({ ...base, archivos: [archivo('foto.jpg', 1000)], entorno });
  check('una subida quieta se corta y se repite', r.subidos.length === 1 && enviados.length === 2, `${enviados.length} intentos`);

  /* 7. Cortada por el tiempo del agente: es «lento», no «red» */
  guiones = [cortadaPorTiempo, cortadaPorTiempo, cortadaPorTiempo, cortadaPorTiempo, cortadaPorTiempo];
  r = await subirAdjuntos({ ...base, archivos: [archivo('video.mp4', 3000)], entorno });
  check('cortada tras casi 5 min se explica como lenta', r.fallidos[0]?.motivo === 'lento', JSON.stringify(r.fallidos));
  check('motivoPrincipal la elige', motivoPrincipal(r.fallidos) === 'lento');

  /* 8. La velocidad se mide y avisa si no va a caber */
  guiones = [despacio];
  progresos = [];
  r = await subirAdjuntos({ ...base, archivos: [archivo('audio grande.m4a', 4_000_000)], alProgresar: (p) => progresos.push(p), entorno });
  const medido = progresos.filter((p) => p.velocidad !== null);
  check('mide la velocidad', medido.length > 0 && Math.abs(medido.at(-1)!.velocidad! - 10_000) < 500, `${medido.at(-1)?.velocidad}`);
  check('avisa de que va lento (4 MB a 10 KB/s son ~7 min)', medido.some((p) => p.lento), '');
  check('y calcula lo que falta', medido.some((p) => p.faltanS !== null && p.faltanS > 60), `${medido.at(5)?.faltanS}`);
  check('aunque lenta, entra', r.subidos.length === 1);

  /* 8b. La ráfaga del principio no cuenta como velocidad */
  guiones = [conRafaga];
  progresos = [];
  await subirAdjuntos({ ...base, archivos: [archivo('audio.m4a', 1_000_000)], alProgresar: (p) => progresos.push(p), entorno: { ...entorno, esperasS: [] } });
  const conVelocidad = progresos.filter((p) => p.velocidad !== null);
  check(
    'sin la ráfaga del búfer: 3 KB/s medidos como 3 KB/s',
    conVelocidad.length > 0 && Math.abs(conVelocidad.at(-1)!.velocidad! - 3_000) < 150,
    `${conVelocidad.at(-1)?.velocidad}`,
  );
  check('y 1 MB a 3 KB/s (unos 5,5 min) avisa de lento', conVelocidad.some((p) => p.lento));

  /* 9. Cancelar: lo de ahora y lo que faltaba quedan como cancelados */
  const parar = new AbortController();
  guiones = [atasco];
  const xs = [archivo('uno', 10), archivo('dos', 10)];
  setTimeout(() => parar.abort(), 1);
  r = await subirAdjuntos({ ...base, archivos: xs, senal: parar.signal, entorno: { ...entorno, atascoMs: 1e12, respuestaMs: 1e12 } });
  check(
    'cancelar deja los dos como cancelados',
    r.fallidos.length === 2 && r.fallidos.every((f) => f.motivo === 'cancelado'),
    JSON.stringify(r.fallidos),
  );

  /* 10. El nombre opaco no se enseña */
  guiones = [ok(202)];
  progresos = [];
  await subirAdjuntos({ ...base, archivos: [archivo('0xopaco', 10, 'contrato.pdf')], alProgresar: (p) => progresos.push(p), entorno });
  check('la barra enseña el nombre de verdad, no el opaco', progresos.every((p) => p.nombre === 'contrato.pdf'));

  /* 11. Volver a elegir el mismo archivo */
  const audio = new Uint8Array([1, 2, 3, 4, 5]) as Uint8Array<ArrayBuffer>;
  const brief = appendAttachmentsManifest('Transcribir este audio', [
    { name: 'audio.m4a', size: 5, hash: keccak256(audio), mime: 'audio/x-m4a' },
  ]);
  const anunciados = adjuntosAnunciados(brief);
  check('lee lo que anuncia el encargo', anunciados.length === 1 && anunciados[0]!.name === 'audio.m4a');
  const elegido = cuadraConElEncargo(anunciados, audio, 'otro nombre.m4a');
  check('el mismo archivo con otro nombre cuadra, con el nombre anunciado', elegido?.name === 'audio.m4a', JSON.stringify(elegido?.name));
  check('otro archivo no cuadra', cuadraConElEncargo(anunciados, new Uint8Array([9]) as Uint8Array<ArrayBuffer>, 'audio.m4a') === null);
  check('sin texto no hay anunciados', adjuntosAnunciados(null).length === 0);

  /* 11b. Lo que dice el agente que le falta */
  const dos = [archivo('uno', 3), archivo('dosdos', 4)];
  let s = segunElAgente(dos, { ok: true, faltanAdjuntos: [{ name: 'dosdos', size: 4, hash: keccak256(dos[1]!.bytes).toUpperCase() }] });
  check('solo sube lo que el agente dice que falta', s.archivos.length === 1 && s.archivos[0]!.name === 'dosdos' && s.yaLosTiene.join() === 'uno', JSON.stringify(s.yaLosTiene));
  s = segunElAgente(dos, { ok: true, faltanAdjuntos: [] });
  check('si no le falta nada, no se sube nada', s.archivos.length === 0 && s.yaLosTiene.length === 2);
  s = segunElAgente(dos, { ok: true });
  check('si no lo dice (buzón, agente viejo), se suben todos', s.archivos.length === 2 && s.yaLosTiene.length === 0);
  s = segunElAgente(dos, null);
  check('sin cuerpo, también todos', s.archivos.length === 2);

  /* 12. La copia guardada */
  const m = new Map<string, Parameters<Almacen['escribir']>[0]>();
  usarAlmacen({
    leer: async (k) => m.get(k),
    escribir: async (x) => void m.set(x.taskHash, x),
    borrar: async (k) => void m.delete(k),
    viejos: async (limite) => [...m.values()].filter((x) => x.guardado < limite).map((x) => x.taskHash),
  });
  const hash = '0xABCDEF';
  await guardarPendientes(hash, [archivo('a', 3), archivo('b', 4, 'b visible')]);
  let p = await leerPendientes(hash);
  check('se guarda la copia con sus bytes', p?.faltan === 2 && p.archivos[1]!.visible === 'b visible' && p.archivos[1]!.bytes.length === 4);
  check('la clave no distingue mayúsculas', (await leerPendientes('0xabcdef')) !== null);
  await marcarSubido(hash, 'a');
  p = await leerPendientes(hash);
  check('apunta lo subido y cuenta lo que falta', p?.faltan === 1 && p.subidos.has('a'));
  check('lo que se devuelve es solo lo que falta', p?.archivos.length === 1 && p.archivos[0]!.name === 'b');
  await marcarSubido(hash, 'b');
  p = await leerPendientes(hash);
  check('con todo subido queda «completo»: nada que subir', p?.faltan === 0 && p.archivos.length === 0 && p.subidos.size === 2, JSON.stringify(p));
  check('y sin los bytes, que son megas', m.get('0xabcdef')!.archivos.every((x) => x.bytes.byteLength === 0));
  await guardarPendientes('0x1', [archivo('a', 1)]);
  await olvidarPendientes('0x1');
  check('olvidar la borra', (await leerPendientes('0x1')) === null);
  m.set('0xvieja', { taskHash: '0xvieja', guardado: Date.now() - 11 * 24 * 3_600_000, archivos: [], subidos: [] });
  await guardarPendientes('0x2', [archivo('a', 1)]);
  check('guardar limpia las de hace más de diez días', !m.has('0xvieja') && m.has('0x2'));
  check('sin archivos no se guarda nada', (await guardarPendientes('0x3', []), !m.has('0x3')));
} catch (err) {
  console.error(err);
  fallos++;
}

console.log(fallos === 0 ? '\nTodo bien.' : `\n${fallos} fallo(s).`);
process.exit(fallos === 0 ? 0 : 1);
