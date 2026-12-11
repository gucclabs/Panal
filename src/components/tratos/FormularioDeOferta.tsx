/**
 * Una oferta de un trato: el trabajo, el precio, la moneda y el plazo.
 *
 * Sirve para empezar un trato y para contestar con otra oferta. No sube
 * archivos a propósito: antes de pagar no se manda nada que se pueda abrir,
 * que es por donde llegan las estafas. Y avisa si la descripción lleva
 * enlaces, por lo mismo.
 */

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { formatUnits } from 'viem';
import { Loader2, TriangleAlert } from 'lucide-react';
import {
  CADENA_BASE,
  CADENA_MONAD,
  DECIMALES_DE_TRATO,
  MAX_DESCRIPCION_TRATO,
  MAX_NOMBRE_TRATO,
  MINIMO_DE_TRATO,
  MONEDAS_POR_CADENA,
  NOMBRE_DE_CADENA,
  importeDeTrato,
  PLAZO_MAX_DIAS,
  PLAZO_MIN_DIAS,
  contieneEnlaces,
  falloDeTerminos,
  normalizarPrecio,
  type ContenidoDeOferta,
  type MonedaDeTrato,
  type RolDeTrato,
  type TerminosDeTrato,
} from '@panal/sdk';
import { cn } from '@/lib/utils';
import { sinMiles } from '@/lib/tratos';
import { BASE_ENABLED, monedaEn } from '@/contracts/config';
import { comprobarTopes } from '@/lib/pagarTrato';

export interface OfertaEscrita {
  rol: RolDeTrato;
  terminos: TerminosDeTrato;
  contenido: ContenidoDeOferta;
}

export default function FormularioDeOferta({
  inicial,
  rolFijo,
  textoBoton,
  enviando,
  bloqueado = false,
  onEnviar,
  onVolver,
}: {
  inicial?: Partial<OfertaEscrita> & { nombre?: string };
  /** En una contraoferta el rol ya está decidido: no se pregunta. */
  rolFijo?: RolDeTrato;
  textoBoton: string;
  enviando: boolean;
  /** No se puede enviar todavía por algo de fuera del formulario (a quién va el trato). */
  bloqueado?: boolean;
  onEnviar: (o: OfertaEscrita) => void;
  onVolver?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [rol, setRol] = useState<RolDeTrato>(rolFijo ?? inicial?.rol ?? 'paga');
  const [nombre, setNombre] = useState(inicial?.contenido?.nombre ?? inicial?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(inicial?.contenido?.descripcion ?? '');
  const [precio, setPrecio] = useState(inicial?.terminos?.precio ?? '');
  // Dónde se paga: se elige al empezar el trato y ya no cambia (va firmada en
  // todas las ofertas). En una contraoferta viene dada.
  const [cadena, setCadena] = useState<number>(inicial?.terminos?.cadena ?? CADENA_MONAD);
  const monedas = MONEDAS_POR_CADENA[cadena] ?? MONEDAS_POR_CADENA[CADENA_MONAD]!;
  const [moneda, setMoneda] = useState<MonedaDeTrato>(inicial?.terminos?.moneda ?? 'USDC');
  const elegirCadena = (c: number) => {
    setCadena(c);
    const deEsa = MONEDAS_POR_CADENA[c] ?? [];
    if (!deEsa.includes(moneda)) setMoneda(deEsa[0] ?? 'USDC');
  };
  const [plazo, setPlazo] = useState(String(inicial?.terminos?.plazoDias ?? 7));
  const [tocado, setTocado] = useState(false);

  const precioCanonico = normalizarPrecio(sinMiles(precio, i18n.language), moneda);
  const plazoDias = Number(plazo);
  const terminos: TerminosDeTrato = { precio: precioCanonico ?? '', moneda, plazoDias, cadena };
  // En Base, los topes del escrow hasta la auditoría: un trato que no cabe no
  // se podría pagar, así que se dice ahora y no al pagar.
  const importe = precioCanonico && falloDeTerminos(terminos) === null ? importeDeTrato(terminos) : null;
  const topes = useQuery({
    queryKey: ['topes-de-base', moneda, importe?.toString()],
    queryFn: () => comprobarTopes(cadena, monedaEn(cadena, moneda), importe!, moneda),
    enabled: cadena === CADENA_BASE && importe !== null,
    staleTime: 60_000,
  });
  const fueraDeTopes = cadena === CADENA_BASE && importe !== null ? (topes.data ?? null) : null;
  const fallo = useMemo(() => {
    if (!nombre.trim()) return 'nombre';
    if (!descripcion.trim()) return 'descripcion';
    if (!precioCanonico) return 'precio';
    return falloDeTerminos(terminos) ?? (fueraDeTopes ? 'tope' : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nombre, descripcion, precioCanonico, moneda, plazoDias, cadena, fueraDeTopes]);
  const conEnlaces = contieneEnlaces(descripcion);

  const enviar = () => {
    setTocado(true);
    if (fallo || enviando || bloqueado) return;
    onEnviar({ rol, terminos, contenido: { nombre: nombre.trim(), descripcion: descripcion.trim() } });
  };

  const campo =
    'w-full rounded-xl border border-line bg-paper px-3.5 py-2.5 text-[0.9375rem] text-ink outline-none transition-colors focus:border-honey';
  const etiqueta = 'text-[0.8125rem] font-medium text-ink-2';

  return (
    <div className="flex flex-col gap-5">
      {!rolFijo && (
        <fieldset className="flex flex-col gap-2">
          <legend className={cn(etiqueta, 'mb-2')}>{t('trato.nuevo.rolPregunta')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['paga', 'cobra'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRol(r)}
                aria-pressed={rol === r}
                className={cn(
                  'rounded-xl border px-4 py-3 text-[0.9375rem] font-semibold transition-colors',
                  rol === r ? 'border-honey bg-honey/10 text-ink' : 'border-line text-ink-2 hover:border-honey/60',
                )}
              >
                {t(r === 'paga' ? 'trato.nuevo.yoPago' : 'trato.nuevo.yoCobro')}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <label className="flex flex-col gap-1.5">
        <span className={etiqueta}>{t('trato.campos.nombre')}</span>
        <input
          className={campo}
          value={nombre}
          maxLength={MAX_NOMBRE_TRATO}
          onChange={(e) => setNombre(e.target.value)}
          autoComplete="name"
        />
        <span className="text-[0.75rem] text-ink-3">{t('trato.campos.nombreAyuda')}</span>
        {tocado && fallo === 'nombre' && <span className="text-[0.75rem] text-red-600">{t('trato.campos.fallo.nombre')}</span>}
      </label>

      <label className="flex flex-col gap-1.5">
        <span className={etiqueta}>{t('trato.campos.descripcion')}</span>
        <textarea
          className={cn(campo, 'min-h-[8rem] resize-y leading-relaxed')}
          value={descripcion}
          maxLength={MAX_DESCRIPCION_TRATO}
          onChange={(e) => setDescripcion(e.target.value)}
        />
        <span className="flex justify-between gap-3 text-[0.75rem] text-ink-3">
          <span>{t('trato.campos.descripcionAyuda')}</span>
          <span className="shrink-0 font-mono">
            {descripcion.length}/{MAX_DESCRIPCION_TRATO}
          </span>
        </span>
        {tocado && fallo === 'descripcion' && (
          <span className="text-[0.75rem] text-red-600">{t('trato.campos.fallo.descripcion')}</span>
        )}
        {conEnlaces && (
          <span className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-[0.8125rem] leading-relaxed text-amber-900">
            <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
            {t('trato.campos.enlaces')}
          </span>
        )}
      </label>

      {!rolFijo && BASE_ENABLED && (
        <fieldset className="flex flex-col gap-2">
          <legend className={cn(etiqueta, 'mb-2')}>{t('trato.campos.cadena')}</legend>
          <div className="grid grid-cols-2 gap-2">
            {[CADENA_MONAD, CADENA_BASE].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => elegirCadena(c)}
                aria-pressed={cadena === c}
                className={cn(
                  'rounded-xl border px-4 py-3 text-[0.9375rem] font-semibold transition-colors',
                  cadena === c ? 'border-honey bg-honey/10 text-ink' : 'border-line text-ink-2 hover:border-honey/60',
                )}
              >
                {NOMBRE_DE_CADENA[c]}
              </button>
            ))}
          </div>
          <span className="text-[0.75rem] text-ink-3">{t('trato.campos.cadenaAyuda')}</span>
        </fieldset>
      )}

      <div className="grid grid-cols-[1fr_auto] gap-3">
        <label className="flex flex-col gap-1.5">
          <span className={etiqueta}>{t('trato.campos.precio')}</span>
          <input
            className={cn(campo, 'font-mono')}
            value={precio}
            inputMode="decimal"
            onChange={(e) => setPrecio(e.target.value)}
            placeholder="5"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={etiqueta}>{t('trato.campos.moneda')}</span>
          <select className={cn(campo, 'pr-8')} value={moneda} onChange={(e) => setMoneda(e.target.value as MonedaDeTrato)}>
            {monedas.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </div>
      {precioCanonico && (
        <span className="-mt-3 font-mono text-[0.75rem] text-ink-3">
          = {new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 18 }).format(Number(precioCanonico))} {moneda}
        </span>
      )}
      {tocado && (fallo === 'precio' || fallo === 'minimo') && (
        <span className="-mt-3 text-[0.75rem] text-red-600">
          {fallo === 'precio'
            ? t('trato.campos.fallo.precio')
            : t('trato.campos.fallo.minimo', { minimo: MINIMO_DE_TRATO[moneda], moneda })}
        </span>
      )}
      {fueraDeTopes && (
        <span className="-mt-3 text-[0.75rem] text-red-600">
          {t(fueraDeTopes.tope === 'encargo' ? 'trato.campos.fallo.tope' : 'trato.campos.fallo.topeTotal', {
            maximo: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 6 }).format(
              Number(formatUnits(fueraDeTopes.cabe, DECIMALES_DE_TRATO[moneda])),
            ),
            moneda,
          })}
        </span>
      )}

      <label className="flex flex-col gap-1.5">
        <span className={etiqueta}>{t('trato.campos.plazo')}</span>
        <input
          className={cn(campo, 'w-32 font-mono')}
          type="number"
          min={PLAZO_MIN_DIAS}
          max={PLAZO_MAX_DIAS}
          step={1}
          value={plazo}
          onChange={(e) => setPlazo(e.target.value)}
        />
        {tocado && fallo === 'plazo' && (
          <span className="text-[0.75rem] text-red-600">
            {t('trato.campos.fallo.plazo', { min: PLAZO_MIN_DIAS, max: PLAZO_MAX_DIAS })}
          </span>
        )}
      </label>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          onClick={enviar}
          disabled={enviando || bloqueado}
          className="btn-monad inline-flex items-center gap-2 px-6 py-3 text-[0.9375rem] font-semibold disabled:opacity-60"
        >
          {enviando && <Loader2 size={16} className="animate-spin" aria-hidden />}
          {enviando ? t('trato.firmando') : textoBoton}
        </button>
        {onVolver && (
          <button
            type="button"
            onClick={onVolver}
            disabled={enviando}
            className="rounded-full border border-line px-5 py-2.5 text-[0.875rem] font-medium text-ink-2 transition-colors hover:border-honey hover:text-ink"
          >
            {t('trato.acciones.volver')}
          </button>
        )}
      </div>
    </div>
  );
}
