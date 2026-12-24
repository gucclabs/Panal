/**
 * Las gráficas del veredicto de cik: qué dijo, cómo lo decidió, qué vio la
 * sonda y de dónde sale el riesgo. Todo con datos que ya devolvió la cadena;
 * aquí no se calcula ningún veredicto, solo se dibuja.
 *
 * Reglas de color (dataviz): el estado —bien, aviso, peligro— va siempre con
 * icono y texto, nunca solo con el color; las magnitudes que no son estado (los
 * puntos de cada sumando del riesgo) van en un solo tono, el amarillo del logo,
 * sin icono y con su cifra al lado. Contrastes medidos sobre la tarjeta
 * (#120f1e): oliva 6,8, miel 8,0, terracota 5,5.
 */

import { useTranslation } from 'react-i18next';
import { Check, CircleSlash, ShieldAlert, ShieldCheck, ShieldX, X } from 'lucide-react';
import type { ComponentType } from 'react';
import { CLASES, NIVELES, vecesMasProbable, type Analisis, type Motivo, type Sonda } from '@/lib/cik';
import { cn } from '@/lib/utils';
import { Numero } from '@/components/piezas/Celda';
import Pieza from '@/components/piezas/Pieza';
import { PIEZA_DE_PASO, porcentaje } from './comun';

type Estado = 'bien' | 'aviso' | 'peligro';

const ESTADO: Record<Estado, { texto: string; fondo: string; borde: string; Icono: ComponentType<{ size?: number; className?: string }> }> = {
  bien: { texto: 'text-olive', fondo: 'bg-olive', borde: 'border-olive', Icono: ShieldCheck },
  aviso: { texto: 'text-honey-deep', fondo: 'bg-honey', borde: 'border-honey', Icono: ShieldAlert },
  peligro: { texto: 'text-terra', fondo: 'bg-terra', borde: 'border-terra', Icono: ShieldX },
};

/** ok es bien, sospechoso es aviso, drainer y honeypot son peligro. */
function estadoDeClase(clase: number): Estado {
  return clase === 0 ? 'bien' : clase === 3 ? 'aviso' : 'peligro';
}

/** Bajo es bien, medio es aviso, alto y crítico son peligro (el texto los separa). */
function estadoDeNivel(nivel: number): Estado {
  return nivel === 0 ? 'bien' : nivel === 1 ? 'aviso' : 'peligro';
}

/* ------------------------------------------------------------------ veredicto */

/** El veredicto en una palabra, en grande, con el icono y el color de su estado. */
export function PalabraDelVeredicto({ clase }: { clase: number }) {
  const { t } = useTranslation();
  const e = ESTADO[estadoDeClase(clase)];
  return (
    <p className={cn('flex items-center gap-2.5 font-display text-[2.25rem] font-semibold leading-tight tracking-[-0.03em] md:text-[2.875rem]', e.texto)}>
      <e.Icono size={38} className="shrink-0" aria-hidden />
      {t(`cik.res.clase.${CLASES[clase] ?? 'ok'}`)}
    </p>
  );
}

/**
 * Los cuatro veredictos posibles, de menos a más grave, con el que salió
 * resaltado: se entiende qué podía haber dicho y dónde cayó.
 */
export function EscalaVeredicto({ clase }: { clase: number }) {
  const { t } = useTranslation();
  // Orden de gravedad, no el de `Ci`: ok, sospechoso, drainer, honeypot.
  const orden = [0, 3, 1, 2];
  return (
    <div role="list" aria-label={t('cik.graf.posibles')} className="flex flex-wrap gap-1.5">
      {orden.map((c) => {
        const activo = c === clase;
        const e = ESTADO[estadoDeClase(c)];
        return (
          <span
            key={c}
            role="listitem"
            aria-current={activo || undefined}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 tabular-nums text-[0.75rem] uppercase tracking-wide',
              activo ? cn(e.borde, 'bg-hondo font-semibold text-ink') : 'border-line text-ink-3',
            )}
          >
            {activo && <e.Icono size={14} className={e.texto} aria-hidden />}
            {t(`cik.res.clase.${CLASES[c]}`)}
          </span>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ cómo decidió */

/**
 * El orden en que decide `Ci`: la sonda, el registro de clones y la red. El paso
 * que decidió va resaltado; los de después no hizo falta mirarlos.
 */
export function CaminoDecision({ a }: { a: Analisis }) {
  const { t, i18n } = useTranslation();
  if (!a.fuente || !a.informe) return null;
  const inf = a.informe;
  const s = a.sonda;
  const orden = ['sonda', 'registro', 'modelo'] as const;
  const decidio = orden.indexOf(a.fuente);

  const resultado = (paso: (typeof orden)[number]): string => {
    if (paso === 'sonda') {
      if (!s?.hasPair) return t('cik.graf.sondaSinMercado');
      return a.sondaHoneypot ? t('cik.graf.sondaHoneypot') : t('cik.graf.sondaPasa');
    }
    if (paso === 'registro') {
      return inf.cloneHit
        ? t('cik.graf.registroSi', { clase: t(`cik.res.clase.${CLASES[inf.cloneClass] ?? 'ok'}`) })
        : t('cik.graf.registroNo');
    }
    return t('cik.graf.modeloDice', { clase: t(`cik.res.clase.${CLASES[inf.modelClass] ?? 'ok'}`) });
  };

  // La confianza de la red: solo cuando decidió ella (la sonda y el registro no dudan).
  const veces = a.fuente === 'modelo' ? vecesMasProbable(inf.margin) : null;
  const confianza =
    veces === null
      ? null
      : t('cik.graf.confianza', {
          veces:
            veces >= 1000
              ? `${(1000).toLocaleString(i18n.language)}+`
              : veces.toLocaleString(i18n.language, { maximumFractionDigits: veces < 10 ? 1 : 0 }),
          segunda: t(`cik.res.clase.${CLASES[inf.runnerUp] ?? 'ok'}`),
        });

  return (
    <div className="tarjeta p-6 md:p-7">
      <h3 className="titulo-seccion">{t('cik.graf.camino')}</h3>
      <ol className="mt-5 grid gap-3 md:grid-cols-3">
        {orden.map((paso, i) => {
          const esEste = i === decidio;
          const despues = i > decidio;
          return (
            <li
              key={paso}
              className={cn('flex min-w-0 items-start gap-4 rounded-[18px] border-2 p-4', esEste ? 'ficha-elegida' : 'border-line')}
            >
              <Numero n={i + 1} tamano={36} color={despues ? '#A69C8A' : undefined} />
              <div className="min-w-0 flex-1">
                <p className="text-[0.8125rem] font-medium text-ink-3">{t(`cik.graf.paso.${paso}`)}</p>
                <p className={cn('mt-1 text-[0.9375rem] font-semibold leading-snug', despues ? 'text-ink-3' : 'text-ink')}>
                  {despues ? t('cik.graf.noHizoFalta') : resultado(paso)}
                </p>
                {esEste && paso === 'modelo' && confianza && (
                  <p className="mt-1.5 text-[0.8125rem] leading-snug text-ink-2" title={t('cik.graf.confianzaPista', { margen: inf.margin.toString() })}>
                    {confianza}
                  </p>
                )}
                {esEste && <span className="chip mt-2.5 bg-hondo">{t('cik.graf.decidio')}</span>}
              </div>
              <Pieza nombre={PIEZA_DE_PASO[paso]} ancho={72} className={cn('w-14 shrink-0 self-end lg:w-[4.5rem]', despues && 'opacity-40')} />
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ sonda */

/**
 * La prueba de compra y venta en barras de 0 a 100 %: lo que llega al comprar,
 * lo que llega al vender y el viaje completo. La regla de la sonda es el viaje
 * completo: si vuelve menos de la mitad (o una de las dos falla), es honeypot.
 */
export function PruebaSonda({ s, honeypot }: { s: Sonda | null; honeypot: boolean | null }) {
  const { t } = useTranslation();
  if (!s) return null;
  const mercado = ['', 'Uniswap V2', 'Uniswap V3', 'Uniswap V4'][s.venue] ?? '';
  if (!s.hasPair) {
    return (
      <div className="tarjeta p-6 md:p-7">
        <h3 className="titulo-seccion">{t('cik.res.sonda')}</h3>
        <p className="mt-3 flex items-center gap-1.5 text-[0.9375rem] text-ink-2">
          <CircleSlash size={14} aria-hidden />
          {t('cik.res.sondaSin')}
        </p>
      </div>
    );
  }
  const compra = s.bought ? s.buyKeptBps : 0;
  const venta = s.sold ? s.sellKeptBps : 0;
  const viaje = Math.floor((compra * venta) / 10_000);
  const filas = [
    { clave: 'compra', bps: compra, ok: s.bought },
    { clave: 'venta', bps: venta, ok: s.sold },
    { clave: 'viaje', bps: viaje, ok: honeypot === false },
  ] as const;

  return (
    <div className="tarjeta p-6 md:p-7">
      <h3 className="titulo-seccion">{t('cik.res.sonda')}</h3>
      {mercado && <p className="mt-1 text-[0.875rem] text-honey-clara">{t('cik.res.sondaMercado', { mercado })}</p>}
      <div className="mt-5 flex flex-col gap-4">
        {filas.map((f) => {
          const e = ESTADO[f.ok ? 'bien' : 'peligro'];
          const valor = porcentaje(f.bps);
          return (
            <div key={f.clave} title={`${t(`cik.graf.sonda.${f.clave}`)}: ${valor}`}>
              <div className="flex items-baseline justify-between gap-3 text-[0.875rem]">
                <span className={cn('text-ink-2', f.clave === 'viaje' && 'font-semibold text-ink')}>
                  {t(`cik.graf.sonda.${f.clave}`)}
                </span>
                <span className="flex items-center gap-1 font-semibold tabular-nums text-ink">
                  {f.ok ? <Check size={14} className="text-olive" aria-hidden /> : <X size={14} className="text-terra" aria-hidden />}
                  {valor}
                </span>
              </div>
              {/* Pista con la marca del 50 %: la línea que separa pasar de ser honeypot. */}
              <div className="relative mt-1.5 h-2.5 rounded-full bg-line">
                <div
                  className={cn('h-2.5 rounded-full', e.fondo)}
                  style={{ width: `${Math.max(f.bps / 100, f.bps > 0 ? 1.5 : 0)}%` }}
                />
                {f.clave === 'viaje' && (
                  <span className="absolute -top-1 bottom-[-4px] left-1/2 w-px bg-ink-3" aria-hidden />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-[0.8125rem] leading-relaxed text-ink-3">{t('cik.graf.sondaRegla')}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ riesgo */

/**
 * El riesgo de 0 a 100 en medio círculo, con sus cuatro tramos (bajo, medio, alto,
 * crítico) y lleno hasta donde cae. El color es el del estado y el texto lo nombra.
 */
export function MedidorRiesgo({ score, nivel }: { score: number; nivel: number }) {
  const { t } = useTranslation();
  const e = ESTADO[estadoDeNivel(nivel)];
  // Media circunferencia de radio 80: los puntos, en la misma medida que el arco.
  const arco = 'M 20 100 A 80 80 0 0 1 180 100';
  const puesto = Math.min(100, Math.max(score, 1.5));
  return (
    <div className="mx-auto w-full max-w-[19rem]">
      <div
        className="relative"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={score}
        aria-label={t('cik.res.riesgo')}
      >
        <svg viewBox="0 0 200 108" className="block w-full rtl:-scale-x-100" aria-hidden>
          <path d={arco} pathLength={100} fill="none" strokeWidth={17} className="stroke-line" />
          <path
            d={arco}
            pathLength={100}
            fill="none"
            strokeWidth={17}
            strokeDasharray={`${puesto} 100`}
            className={cn('stroke-current', e.texto)}
          />
          {/* Los cortes entre bajo, medio, alto y crítico. */}
          {[25, 50, 75].map((x) => {
            const a = Math.PI * (1 - x / 100);
            const punto = (r: number) => `${(100 + r * Math.cos(a)).toFixed(2)} ${(100 - r * Math.sin(a)).toFixed(2)}`;
            return <path key={x} d={`M ${punto(70)} L ${punto(90)}`} strokeWidth={2.5} className="stroke-carta" />;
          })}
        </svg>
        <p className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5">
          <span className="flex items-baseline gap-1">
            <span className="stat-number text-[3rem] leading-none md:text-[3.5rem]">{score}</span>
            <span className="text-[0.9375rem] font-medium text-ink-3">/ 100</span>
          </span>
          <span className={cn('inline-flex items-center gap-1.5 text-[1rem] font-semibold', e.texto)}>
            <e.Icono size={17} aria-hidden />
            {t(`cik.res.nivel.${NIVELES[nivel] ?? 'bajo'}`)}
          </span>
        </p>
      </div>
      <div className="mt-3 grid grid-cols-4 text-center text-[0.75rem] text-ink-3">
        {NIVELES.map((n, i) => (
          <span key={n} className={cn(i === nivel && 'font-semibold text-ink-2')}>
            {t(`cik.res.nivel.${n}`)}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * De dónde sale el número: una barra por sumando, en la misma escala de 0 a 100
 * que el medidor, con su valor al final. Un solo tono: son puntos, no estados.
 */
export function DesgloseRiesgo({ motivos, score }: { motivos: Motivo[]; score: number }) {
  const { t } = useTranslation();
  const suma = motivos.reduce((s, m) => s + m.puntos, 0);
  if (motivos.length === 0) return <p className="mt-4 text-[0.8125rem] text-ink-3">{t('cik.res.sinMotivos')}</p>;
  return (
    <div className="mt-5">
      <p className="text-[0.875rem] font-semibold text-honey-clara">{t('cik.graf.deDonde')}</p>
      <ul className="mt-3 flex flex-col gap-3">
        {motivos.map((m) => (
          <li key={m.clave} title={`${t(`cik.res.motivo.${m.clave}`)}: +${m.puntos}`}>
            <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
              <span className="text-ink-2">{t(`cik.res.motivo.${m.clave}`)}</span>
              <span className="shrink-0 tabular-nums text-ink">+{m.puntos}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-line">
              <div className="h-1.5 rounded-full bg-honey" style={{ width: `${m.puntos}%` }} />
            </div>
          </li>
        ))}
      </ul>
      {suma > score && <p className="mt-2 text-[0.75rem] text-ink-3">{t('cik.graf.tope', { suma })}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ features */

/** Los tramos del vector de features, por posición: así se lee qué mira el modelo. */
const GRUPOS = [
  { clave: 'opcodes', desde: 0, hasta: 64 },
  { clave: 'selectores', desde: 64, hasta: 128 },
  { clave: 'exactos', desde: 128, hasta: 192 },
  { clave: 'banderas', desde: 192, hasta: 224 },
  { clave: 'estadisticas', desde: 224, hasta: 242 },
  { clave: 'nombre', desde: 242, hasta: 248 },
  { clave: 'recuentos', desde: 248, hasta: 252 },
  { clave: 'libres', desde: 252, hasta: 256 },
] as const;

/**
 * Las 256 features que lee la red, por tramos: una casilla por byte (0..127),
 * más encendida cuanto más alta. Una sola escala de un tono (miel): es magnitud.
 * El valor exacto de cada casilla sale al pasar por encima.
 */
export function MapaFeatures({ features }: { features: number[] }) {
  const { t } = useTranslation();
  if (features.length !== 256) return null;
  return (
    <div>
      <h3 className="titulo-ficha">{t('cik.codigo.features')}</h3>
      <p className="mt-1 text-[0.8125rem] text-ink-3">{t('cik.codigo.featuresPista')}</p>
      <div className="mt-3 flex flex-col gap-3">
        {GRUPOS.map((g) => {
          const tramo = features.slice(g.desde, g.hasta);
          const activas = tramo.filter((v) => v > 0).length;
          return (
            <div key={g.clave}>
              <p className="mb-1 flex justify-between gap-3 tabular-nums text-[0.6875rem] text-ink-3">
                <span>
                  [{g.desde}..{g.hasta - 1}] {t(`cik.codigo.grupo.${g.clave}`)}
                </span>
                <span>{t('cik.graf.activas', { n: activas, total: tramo.length })}</span>
              </p>
              <div className="flex flex-wrap gap-[2px]">
                {tramo.map((v, i) => (
                  <span
                    key={i}
                    title={`[${g.desde + i}] = ${v}`}
                    className="h-3.5 w-3.5 rounded-[2px] border border-line"
                    style={{ backgroundColor: v ? `rgba(226, 154, 46, ${0.15 + (0.85 * v) / 127})` : 'transparent' }}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ red */

/** Las neuronas que se dibujan de cada capa: las de verdad son cientos, y la última, cuatro. */
const DIBUJADAS = [8, 10, 7, 4];

/**
 * La red de cik, capa a capa, con lo que mide cada una (se lee del contrato). Es un
 * esquema: de las capas grandes se dibuja una muestra, con un hueco en medio.
 */
export function RedNeuronal({ capas }: { capas: number[] }) {
  const { t, i18n } = useTranslation();
  if (capas.length !== DIBUJADAS.length) return null;
  const columnas = DIBUJADAS.map((n, c) => {
    // En el centro de cada cuarto: justo encima de su cifra, que va en una rejilla de cuatro.
    const x = 62.5 + c * 125;
    const paso = 172 / (Math.max(...DIBUJADAS) - 1);
    const hueco = capas[c] > n ? 12 : 0;
    const alto = (n - 1) * paso + hueco;
    return Array.from({ length: n }, (_, i) => ({ x, y: 104 - alto / 2 + i * paso + (i >= n / 2 ? hueco : 0) }));
  });
  const celda = (x: number, y: number, r: number) =>
    Array.from({ length: 6 }, (_, k) => `${(x + r * Math.cos((Math.PI / 3) * k)).toFixed(1)},${(y + r * Math.sin((Math.PI / 3) * k)).toFixed(1)}`).join(' ');
  return (
    <figure>
      <svg viewBox="0 0 500 208" className="block w-full rtl:-scale-x-100" aria-hidden>
        {columnas.slice(0, -1).map((col, c) =>
          col.map((p, i) => (
            <g key={`${c}-${i}`} className="stroke-honey" strokeWidth={0.8} opacity={0.3}>
              {columnas[c + 1].map((q, j) => (i + j) % 2 === 0 && <line key={j} x1={p.x} y1={p.y} x2={q.x} y2={q.y} />)}
            </g>
          )),
        )}
        {columnas.map((col, c) =>
          col.map((p, i) => (
            <polygon
              key={`${c}-${i}`}
              points={celda(p.x, p.y, c === columnas.length - 1 ? 13 : 8.5)}
              strokeWidth={3}
              className={cn('stroke-carta', c === 0 ? 'fill-marfil' : 'fill-honey')}
            />
          )),
        )}
      </svg>
      <figcaption className="mt-3 grid grid-cols-4 text-center text-[0.8125rem] leading-snug text-ink-3">
        {capas.map((n, c) => (
          <span key={c} className="min-w-0 px-1">
            <span className="block text-[1.125rem] font-semibold tabular-nums text-honey">{n.toLocaleString(i18n.language)}</span>
            {(c === 0 || c === capas.length - 1) && (
              // Un poco más ancho que su columna: en un teléfono, «veredictos» no cabía entero.
              <span className="-mx-3 block">{t(c === 0 ? 'cik.detras.entrada' : 'cik.detras.salida')}</span>
            )}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
