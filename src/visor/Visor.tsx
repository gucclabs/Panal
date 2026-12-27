/**
 * Panal — «Ver sin abrir»: lo que hay dentro de un archivo, sin ejecutarlo.
 *
 * Lo comparten la web y la app; cada una pone su ventana, sus textos y cómo se
 * guarda. Aquí no se interpreta el archivo: lo lee el cuarto aislado
 * (`cuarto.ts`) y a esta página solo llegan píxeles y texto, ya comprobados.
 *
 * El malware conocido no se enseña ni aquí: sale su aviso, el mismo que al guardar.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { fuenteDeBlob, type RevisionDeArchivo } from '@panal/sdk';
import { avisarDeRevision, esMalwareConocido, revisarGrandeDelTodo } from '@/lib/revisionDeArchivos';
import type { ArchivoParaVer } from '@/lib/visor';
import { copiaDeDocumento, copiaDeHojas, copiaDeImagen, copiaDePdf, copiaDeTexto, letraDeColumna, sinMarcas, type Copia } from './copia';
import { crearMarco, Cuarto } from './cuarto';
import { FalloAlVer, leerEntradaSuelta, leerMapa, leerTextoDePdf, leerVista, TOPES, type Bloque, type HojaDeCalculo, type MotivoDeNo, type Trozo, type Vista } from './tipos';
import './visor.css';

export interface TextosDelVisor {
  cuarto: string;
  abriendo: string;
  volver: string;
  ver: string;
  nadaRaro: string;
  pagina: (n: number, total: number) => string;
  cortado: string;
  raros: string;
  primerCuadro: string;
  imagenesSinLeer: string;
  distinto: string;
  dentro: (n: number) => string;
  vista: string;
  codigo: string;
  copiaLimpia: string;
  copiaLimpiaNota: string;
  haciendoCopia: (n: number, total: number) => string;
  copiaHasta: (n: number) => string;
  original: string;
  no: Record<MotivoDeNo, string>;
}

export interface VisorProps {
  que: ArchivoParaVer;
  T: TextosDelVisor;
  /** Los motivos de la revisión, con el aspecto de cada plataforma. */
  motivos: (r: RevisionDeArchivo) => ReactNode;
  /** El aviso de un texto con enlaces raros o peticiones de estafa. */
  avisoDeTexto: (texto: string) => ReactNode;
  /** Guardar en el equipo; el original vuelve a pasar por el aviso de siempre. */
  guardar: (nombre: string, archivo: Blob, mime?: string) => Promise<unknown>;
  cerrar: () => void;
  /** El botón de denunciar, si el archivo salió de un encargo. */
  denunciar?: ReactNode;
  clases: { miel: string; linea: string };
}

/** Las páginas que lleva como mucho la copia limpia de un PDF. */
const MAX_PAGINAS_COPIA = 100;

/**
 * Lo que se está mirando: el archivo y, si es un comprimido, los que se van
 * abriendo de dentro. Los de atrás siguen puestos, escondidos: al volver, la lista
 * está donde se dejó.
 */
export default function Visor({ que, ...resto }: VisorProps) {
  const [pila, setPila] = useState<ArchivoParaVer[]>([que]);
  return pila.map((archivo, i) => (
    <Mirador
      key={i}
      {...resto}
      que={archivo}
      oculto={i < pila.length - 1}
      volver={i > 0 ? () => setPila((p) => p.slice(0, i)) : undefined}
      entrar={(e) => setPila((p) => [...p.slice(0, i + 1), e])}
    />
  ));
}

interface MiradorProps extends VisorProps {
  oculto: boolean;
  volver?: () => void;
  entrar: (e: ArchivoParaVer) => void;
}

/** Los textos que lee una persona: el código ya lo mira la revisión del archivo. */
const ES_PARA_LEER = /\.(?:txt|text|md|markdown|rtf|eml|log)$|^[^.]*$/i;

function Mirador({ que, T, motivos, avisoDeTexto, guardar, cerrar, denunciar, clases, oculto, volver, entrar }: MiradorProps) {
  const [revision, setRevision] = useState<RevisionDeArchivo>();
  const [vista, setVista] = useState<Vista>();
  const [no, setNo] = useState<MotivoDeNo>();
  const [texto, setTexto] = useState('');
  const [hoja, setHoja] = useState(0);
  const [copiando, setCopiando] = useState<{ n: number; total: number } | true | null>(null);
  const cuarto = useRef<Cuarto | null>(null);
  const lienzo = useRef<HTMLDivElement>(null);
  const salir = useRef(cerrar);
  useEffect(() => {
    salir.current = volver ?? cerrar;
  });

  useEffect(() => {
    let vivo = true;
    // El cuarto se va montando mientras se revisa, pero no recibe el archivo hasta
    // que se sabe que no es malware conocido.
    const montaje = (async () => {
      const cabeza = new Uint8Array(await que.archivo.slice(0, 1024).arrayBuffer());
      return Cuarto.abrir(String.fromCharCode(...cabeza).includes('%PDF-') ? 'pdf' : 'principal');
    })();
    montaje.catch(() => undefined); // Si falla, se dice al esperarlo.
    void (async () => {
      const r = await revisarGrandeDelTodo(que.nombre, fuenteDeBlob(que.archivo), que.mime);
      if (!vivo) return;
      if (esMalwareConocido(r)) {
        salir.current();
        return avisarDeRevision({ nombre: que.nombre, revision: r, origen: que.origen });
      }
      setRevision(r);
      const suyo = await montaje;
      if (!vivo) return;
      cuarto.current = suyo;
      const v = leerVista(await suyo.pedir('abrir', { archivo: que.archivo, nombre: que.nombre, lado: 3_000 }, 40_000));
      if (!vivo) return;
      if (!v) throw new FalloAlVer('roto');
      setVista(v);
      if (v.tipo === 'texto' && ES_PARA_LEER.test(que.nombre)) setTexto(v.texto.slice(0, 200_000));
      else if (v.tipo === 'documento') setTexto(textoDeBloques(v.bloques));
      else if (v.tipo === 'pdf') {
        // Si esto falla, las hojas se siguen viendo.
        const t = leerTextoDePdf(await suyo.pedir('texto', {}, 40_000).catch(() => null));
        if (vivo) setTexto([t.texto, ...t.enlaces].join('\n'));
      }
    })().catch((e: unknown) => {
      if (vivo) setNo(e instanceof FalloAlVer ? e.motivo : 'roto');
    });
    return () => {
      vivo = false;
      cuarto.current = null;
      montaje.then((c) => c.cerrar()).catch(() => undefined);
    };
  }, [que]);

  const dibujo = useCallback(async (peticion: string, i: number, lado: number): Promise<ImageBitmap> => {
    const pedido = cuarto.current?.pedir(peticion, { i, lado });
    // Si se pasó de tiempo, el cuarto ya está cerrado: no va a llegar nada más.
    pedido?.catch((e: unknown) => e instanceof FalloAlVer && e.motivo === 'tiempo' && setNo('tiempo'));
    const mapa = leerMapa(await pedido);
    if (!mapa) throw new FalloAlVer('roto');
    return mapa;
  }, []);
  const pagina = useCallback((n: number, lado: number) => dibujo('pagina', n, lado), [dibujo]);
  const imagen = useCallback((i: number) => dibujo('imagen', i, 1_600), [dibujo]);

  const hacerCopia = async (v: Vista): Promise<Copia | null> => {
    switch (v.tipo) {
      case 'imagen': {
        // En pantalla se ve reducida; la copia lleva todo el detalle que se puede.
        const entera = v.ancho > v.mapa.width ? leerVista(await cuarto.current?.pedir('abrir', { archivo: que.archivo, nombre: que.nombre, lado: TOPES.lado }, 40_000)) : v;
        return copiaDeImagen(que.nombre, entera?.tipo === 'imagen' ? entera.mapa : v.mapa);
      }
      case 'texto':
        return copiaDeTexto(que.nombre, v.texto);
      case 'hojas':
        return copiaDeHojas(que.nombre, v.hojas);
      case 'documento':
        return copiaDeDocumento(que.nombre, v.bloques, imagen);
      case 'pdf': {
        const medidas = v.medidas.slice(0, MAX_PAGINAS_COPIA);
        return copiaDePdf(que.nombre, medidas, pagina, (n) => setCopiando({ n, total: medidas.length }));
      }
      default:
        return null;
    }
  };
  const fallo = (e: unknown): void => setNo(e instanceof FalloAlVer ? e.motivo : 'roto');
  const copiar = async (): Promise<void> => {
    if (!vista || copiando) return;
    setCopiando(true);
    try {
      const copia = await hacerCopia(vista);
      if (copia) await guardar(copia.nombre, copia.archivo);
    } catch (e) {
      fallo(e);
    } finally {
      setCopiando(null);
    }
  };
  const abrirEntrada = async (i: number): Promise<void> => {
    try {
      const e = leerEntradaSuelta(await cuarto.current?.pedir('entrada', { i }, 40_000));
      if (e) entrar(e);
    } catch (e) {
      fallo(e);
    }
  };

  const seCopia = vista && vista.tipo !== 'comprimido' && vista.tipo !== 'pagina' && vista.tipo !== 'medio';

  return (
    <div className="visor" hidden={oculto}>
      <div ref={lienzo} className="visor-lienzo">
        {volver && (
          <>
            <button type="button" className="visor-volver" onClick={volver}>
              <span aria-hidden="true">←</span> {T.volver}
            </button>
            <p className="visor-nombre">{que.nombre}</p>
          </>
        )}
        {revision && (revision.veredicto === 'limpio' ? <p className="visor-nota">{T.nadaRaro}</p> : motivos(revision))}
        {texto && avisoDeTexto(texto)}
        {vista && <NotasDe vista={vista} T={T} />}
        {vista ? (
          <Contenido vista={vista} T={T} que={que} desliza={lienzo} pagina={pagina} imagen={imagen} entrar={abrirEntrada} hoja={hoja} ponHoja={setHoja} />
        ) : (
          !no && (
            <p className="visor-espera" role="status">
              <span className="visor-giro" aria-hidden="true" />
              {T.abriendo}
            </p>
          )
        )}
        {no && (
          <p className="visor-no" role="status">
            {T.no[no]}
          </p>
        )}
        <p className="visor-cuarto">{T.cuarto}</p>
      </div>
      {revision && (vista || no) && (
        <div className="visor-pie">
          {seCopia && (
            <p className="visor-pie-nota" aria-live="polite">
              {copiando && copiando !== true
                ? T.haciendoCopia(copiando.n, copiando.total)
                : vista.tipo === 'pdf' && vista.paginas > MAX_PAGINAS_COPIA
                  ? `${T.copiaLimpiaNota} ${T.copiaHasta(MAX_PAGINAS_COPIA)}`
                  : T.copiaLimpiaNota}
            </p>
          )}
          <div className="visor-botones">
            {denunciar && <div className="visor-denuncia">{denunciar}</div>}
            <button type="button" className={clases.linea} onClick={() => void guardar(que.nombre, que.archivo, que.mime)}>
              {T.original}
            </button>
            {seCopia && (
              <button type="button" className={clases.miel} disabled={copiando !== null} aria-busy={copiando !== null} onClick={() => void copiar()}>
                {T.copiaLimpia}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const textoDeBloques = (bloques: Bloque[]): string =>
  bloques
    .map((b) => (b.t === 'titulo' ? b.x : b.t === 'parrafo' ? b.x.map((x) => x[0]).join('') : b.t === 'tabla' ? b.filas.map((f) => f.join(' ')).join('\n') : ''))
    .join('\n')
    .slice(0, 200_000);

function NotasDe({ vista: v, T }: { vista: Vista; T: TextosDelVisor }) {
  const notas = [
    'cortado' in v && v.cortado && T.cortado,
    'raros' in v && v.raros && T.raros,
    v.tipo === 'imagen' && v.animada && T.primerCuadro,
    v.tipo === 'documento' && v.sinLeer && T.imagenesSinLeer,
    (v.tipo === 'documento' || v.tipo === 'hojas' || v.tipo === 'pagina') && T.distinto,
    v.tipo === 'comprimido' && T.dentro(v.total),
  ].filter((x): x is string => typeof x === 'string');
  return notas.length ? <p className="visor-nota">{notas.join(' ')}</p> : null;
}

interface ContenidoProps {
  vista: Vista;
  T: TextosDelVisor;
  que: ArchivoParaVer;
  desliza: RefObject<HTMLDivElement | null>;
  pagina: (n: number, lado: number) => Promise<ImageBitmap>;
  imagen: (i: number) => Promise<ImageBitmap>;
  entrar: (i: number) => Promise<void>;
  hoja: number;
  ponHoja: (n: number) => void;
}

function Contenido({ vista: v, T, que, desliza, pagina, imagen, entrar, hoja, ponHoja }: ContenidoProps) {
  switch (v.tipo) {
    case 'imagen':
      return <Dibujo mapa={v.mapa} rotulo={que.nombre} className="visor-foto" />;
    case 'pdf':
      return (
        <div className="visor-paginas">
          {v.medidas.map((m, i) => (
            <Pagina key={i} n={i + 1} medida={m} rotulo={T.pagina(i + 1, v.paginas)} pedir={pagina} desliza={desliza} />
          ))}
        </div>
      );
    case 'texto':
      return <Codigo texto={v.texto} />;
    case 'documento':
      return (
        <article className="visor-hoja" dir="auto">
          <PocoAPoco total={v.bloques.length} paso={150}>
            {(hasta) => v.bloques.slice(0, hasta).map((b, i) => <BloqueDe key={i} b={b} imagen={imagen} />)}
          </PocoAPoco>
        </article>
      );
    case 'hojas': {
      const h = v.hojas[Math.min(hoja, v.hojas.length - 1)];
      return (
        <>
          {v.hojas.length > 1 && (
            <div className="visor-pestanas" role="tablist">
              {v.hojas.map((x, i) => (
                <button key={i} type="button" role="tab" aria-selected={i === hoja} onClick={() => ponHoja(i)}>
                  {x.nombre || i + 1}
                </button>
              ))}
            </div>
          )}
          {h?.cortada && <p className="visor-nota">{T.cortado}</p>}
          {h && <Celdas key={hoja} h={h} />}
        </>
      );
    }
    case 'comprimido':
      return (
        <ul className="visor-lista">
          <PocoAPoco total={v.entradas.length} paso={200}>
            {(hasta) =>
              v.entradas.slice(0, hasta).map((e, i) => (
                <li key={i}>
                  <span className="visor-ruta">{e.nombre}</span>
                  <span className="visor-peso">{peso(e.tamano)}</span>
                  {!e.cerrada && (
                    <button type="button" onClick={() => void entrar(i)}>
                      {T.ver}
                    </button>
                  )}
                </li>
              ))
            }
          </PocoAPoco>
        </ul>
      );
    case 'pagina':
      return <PaginaWeb v={v} T={T} />;
    case 'medio':
      return <Medio archivo={que.archivo} video={v.video} mime={v.mime} />;
  }
}

function peso(n: number): string {
  if (n < 1024) return `${n} B`;
  const k = n / 1024;
  return k < 1024 ? `${Math.round(k)} KB` : `${(k / 1024).toFixed(k < 10_240 ? 1 : 0)} MB`;
}

/** Los píxeles que han llegado, en un lienzo. Con un toque se ve a su tamaño y con otro cabe entero. */
function Dibujo({ mapa, rotulo, className }: { mapa: ImageBitmap; rotulo?: string; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [grande, setGrande] = useState(false);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = mapa.width;
    c.height = mapa.height;
    c.getContext('2d')?.drawImage(mapa, 0, 0);
    return () => {
      c.width = c.height = 0;
    };
  }, [mapa]);
  return (
    <div className={`${className} ${grande ? 'visor-grande' : ''}`}>
      <canvas ref={ref} role="img" aria-label={rotulo} onClick={() => setGrande((x) => !x)} style={grande ? { width: Math.max(mapa.width, 900) } : undefined} />
    </div>
  );
}

/** Una hoja de un PDF: se pide al acercarse y se suelta al alejarse, que cada una ocupa unos 15 MB. */
function Pagina({ n, medida, rotulo, pedir, desliza }: { n: number; medida: [number, number]; rotulo: string; pedir: ContenidoProps['pagina']; desliza: ContenidoProps['desliza'] }) {
  const caja = useRef<HTMLDivElement>(null);
  const [cerca, setCerca] = useState(false);
  const [mapa, setMapa] = useState<ImageBitmap | null>(null);
  const [rota, setRota] = useState(false);

  useEffect(() => {
    if (!caja.current) return;
    const o = new IntersectionObserver(([e]) => setCerca(e!.isIntersecting), { root: desliza.current, rootMargin: '120% 0px' });
    o.observe(caja.current);
    return () => o.disconnect();
  }, [desliza]);

  useEffect(() => {
    if (!cerca) return;
    let vivo = true;
    let suyo: ImageBitmap | null = null;
    const ancho = (caja.current?.clientWidth ?? 600) * Math.min(2.5, Math.max(1.5, window.devicePixelRatio || 1));
    const lado = Math.min(3_200, Math.round((ancho * Math.max(...medida)) / medida[0]));
    pedir(n, lado).then(
      (m) => {
        if (!vivo) return m.close();
        suyo = m;
        setMapa(m);
      },
      () => vivo && setRota(true),
    );
    return () => {
      vivo = false;
      setMapa(null);
      suyo?.close();
    };
  }, [cerca, n, medida, pedir]);

  return (
    <figure>
      <div ref={caja} className="visor-pagina" style={mapa ? undefined : { paddingBottom: `${(medida[1] / medida[0]) * 100}%` }}>
        {mapa ? <Dibujo mapa={mapa} rotulo={rotulo} className="visor-papel" /> : <span className="visor-rota">{rota ? '×' : <span className="visor-giro" aria-hidden="true" />}</span>}
      </div>
      <figcaption>{rotulo}</figcaption>
    </figure>
  );
}

/** Pinta de poco en poco, según se baja: un documento de mil páginas no congela el móvil. */
function PocoAPoco({ total, paso, enTabla, children }: { total: number; paso: number; enTabla?: boolean; children: (hasta: number) => ReactNode }) {
  const [hasta, setHasta] = useState(paso);
  const fin = useRef<HTMLSpanElement & HTMLTableRowElement>(null);
  const quedan = hasta < total;
  useEffect(() => {
    if (!quedan || !fin.current) return;
    const o = new IntersectionObserver(([e]) => e!.isIntersecting && setHasta((h) => h + paso), { rootMargin: '600px 0px' });
    o.observe(fin.current);
    return () => o.disconnect();
  }, [quedan, hasta, paso]);
  return (
    <>
      {children(hasta)}
      {quedan && (enTabla ? <tr ref={fin} aria-hidden="true" /> : <span ref={fin} className="visor-sigue" aria-hidden="true" />)}
    </>
  );
}

/** De cuánto en cuánto se pinta un texto: un archivo «minificado» es una sola línea de un mega. */
const LINEAS = 200;
const LETRAS = 24_000;

function enTrozos(texto: string): string[] {
  const salida: string[] = [];
  for (let p = 0; p < texto.length; ) {
    let fin = p;
    for (let n = 0; n < LINEAS && fin < texto.length && fin - p < LETRAS; n++) {
      const salto = texto.indexOf('\n', fin);
      fin = salto < 0 ? texto.length : salto + 1;
    }
    fin = Math.min(fin, p + LETRAS);
    salida.push(texto.slice(p, fin));
    p = fin;
  }
  return salida;
}

function Codigo({ texto }: { texto: string }) {
  const [trozos] = useState(() => enTrozos(texto));
  return (
    <div className="visor-codigo" dir="auto">
      <PocoAPoco total={trozos.length} paso={4}>
        {(hasta) =>
          trozos.slice(0, hasta).map((t, i) => (
            <pre key={i}>{conMarcas(t)}</pre>
          ))
        }
      </PocoAPoco>
    </div>
  );
}

/** Lo invisible, resaltado: es lo que alguien no quería que se viera. */
function conMarcas(t: string): ReactNode {
  if (!t.includes('⟨U+')) return t;
  return t.split(/(⟨U\+[0-9A-F]{4,6}⟩)/).map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x));
}

const tramo = ([x, e]: Trozo, i: number): ReactNode => (e & 1 ? <b key={i}>{e & 2 ? <i>{x}</i> : x}</b> : e & 2 ? <i key={i}>{x}</i> : <span key={i}>{x}</span>);

function BloqueDe({ b, imagen }: { b: Bloque; imagen: ContenidoProps['imagen'] }) {
  if (b.t === 'titulo') return <p className={`visor-titulo visor-titulo-${Math.min(3, b.nivel)}`}>{b.x}</p>;
  if (b.t === 'corte') return <p className="visor-corte">{b.n}</p>;
  if (b.t === 'imagen') return <ImagenDentro i={b.i} pedir={imagen} />;
  if (b.t === 'tabla') {
    return (
      <div className="visor-tabla">
        <table>
          <tbody>
            {b.filas.slice(0, 400).map((f, i) => (
              <tr key={i}>
                {f.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return <p className={b.lista ? 'visor-punto' : undefined}>{b.x.map(tramo)}</p>;
}

function ImagenDentro({ i, pedir }: { i: number; pedir: ContenidoProps['imagen'] }) {
  const [mapa, setMapa] = useState<ImageBitmap | null>(null);
  useEffect(() => {
    let vivo = true;
    pedir(i).then(
      (m) => (vivo ? setMapa(m) : m.close()),
      () => undefined,
    );
    return () => {
      vivo = false;
    };
  }, [i, pedir]);
  return mapa ? <Dibujo mapa={mapa} className="visor-foto" /> : null;
}

function Celdas({ h }: { h: HojaDeCalculo }) {
  const columnas = Math.max(1, ...h.filas.map((f) => f.length));
  return (
    <div className="visor-tabla visor-celdas">
      <table>
        <thead>
          <tr>
            <th aria-hidden="true" />
            {Array.from({ length: columnas }, (_, i) => (
              <th key={i}>{letraDeColumna(i)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <PocoAPoco total={h.filas.length} paso={100} enTabla>
            {(hasta) =>
              h.filas.slice(0, hasta).map((f, r) => (
                <tr key={r}>
                  <th>{r + 1}</th>
                  {Array.from({ length: columnas }, (_, c) => (
                    <td key={c}>{f[c] ?? ''}</td>
                  ))}
                </tr>
              ))
            }
          </PocoAPoco>
        </tbody>
      </table>
    </div>
  );
}

/**
 * Una página o un SVG de otro. El código, como texto; la vista, en un marco con
 * `sandbox` vacío: sin scripts, sin formularios, sin enlaces que salgan y con una
 * política que no deja cargar nada de fuera, ni una imagen que avise de que la has
 * abierto.
 */
function PaginaWeb({ v, T }: { v: Extract<Vista, { tipo: 'pagina' }>; T: TextosDelVisor }) {
  const [codigo, setCodigo] = useState(false);
  const politica =
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'\"><meta http-equiv=\"x-dns-prefetch-control\" content=\"off\"><meta name=\"referrer\" content=\"no-referrer\"><base target=\"_blank\">";
  const dentro = v.svg
    ? `<!doctype html><meta charset="utf-8">${politica}<body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#fff"><img alt="" style="max-width:100%;max-height:100vh" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(sinMarcas(v.fuente))}">`
    : // Delante de todo: una política que llega después del contenido no lo cubre. Y sin
      // `<link>`: un `preconnect` abre una conexión que ninguna política corta.
      `<!doctype html><meta charset="utf-8">${politica}${sinMarcas(v.fuente).replace(/<(?:link|meta|base)\b[^>]*>/gi, '')}`;
  return (
    <>
      <div className="visor-pestanas" role="tablist">
        <button type="button" role="tab" aria-selected={!codigo} onClick={() => setCodigo(false)}>
          {T.vista}
        </button>
        <button type="button" role="tab" aria-selected={codigo} onClick={() => setCodigo(true)}>
          {T.codigo}
        </button>
      </div>
      {codigo ? <Codigo texto={v.fuente} /> : <iframe title={T.vista} className="visor-web" sandbox="" referrerPolicy="no-referrer" srcDoc={dentro} />}
    </>
  );
}

/** Un audio o un vídeo, dentro de un cuarto propio y con un tipo de la lista. */
function Medio({ archivo, video, mime }: { archivo: Blob; video: boolean; mime: string }) {
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const marco = crearMarco((ventana) => ventana.postMessage({ medio: archivo, video, mime }, '*'));
    marco.className = video ? 'visor-video' : 'visor-audio';
    marco.setAttribute('allow', 'fullscreen');
    caja.current?.appendChild(marco);
    return () => marco.remove();
  }, [archivo, video, mime]);
  return <div ref={caja} />;
}
