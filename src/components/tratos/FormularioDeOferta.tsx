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
import { Loader2, TriangleAlert } from 'lucide-react';
import {
  MAX_DESCRIPCION_TRATO,
  MAX_NOMBRE_TRATO,
  MINIMO_DE_TRATO,
  MONEDAS_DE_TRATO,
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

export interface OfertaEscrita {
  rol: RolDeTrato;
  terminos: TerminosDeTrato;
  contenido: ContenidoDeOferta;
}

/**
 * Quita los separadores de miles del idioma de quien escribe, SOLO cuando no
 * hay duda: el SDK lee una coma o un punto como decimal, y en español «5.50»
 * es cinco con cincuenta, no quinientos cincuenta.
 *
 * Se quitan si el texto lleva también el decimal del idioma («1.000,5») o si
 * tiene la forma exacta de unos miles («1.500» en español, «1,500» en inglés).
 * En cualquier otro caso se deja como está, y debajo del campo se ve el
 * importe tal como se va a firmar.
 */
function sinMiles(texto: string, idioma: string): string {
  const partes = new Intl.NumberFormat(idioma).formatToParts(1_000_000.5);
  const miles = partes.find((p) => p.type === 'group')?.value;
  const decimal = partes.find((p) => p.type === 'decimal')?.value ?? '.';
  const t = texto.trim().replace(/\s/g, '');
  if (!miles || miles === decimal || /\s/.test(miles) || !t.includes(miles)) return t;
  const g = miles.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const soloMiles = new RegExp(`^\\d{1,3}(${g}\\d{3})+$`).test(t);
  return soloMiles || t.includes(decimal) ? t.split(miles).join('') : t;
}

export default function FormularioDeOferta({
  inicial,
  rolFijo,
  textoBoton,
  enviando,
  onEnviar,
  onVolver,
}: {
  inicial?: Partial<OfertaEscrita> & { nombre?: string };
  /** En una contraoferta el rol ya está decidido: no se pregunta. */
  rolFijo?: RolDeTrato;
  textoBoton: string;
  enviando: boolean;
  onEnviar: (o: OfertaEscrita) => void;
  onVolver?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [rol, setRol] = useState<RolDeTrato>(rolFijo ?? inicial?.rol ?? 'paga');
  const [nombre, setNombre] = useState(inicial?.contenido?.nombre ?? inicial?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(inicial?.contenido?.descripcion ?? '');
  const [precio, setPrecio] = useState(inicial?.terminos?.precio ?? '');
  const [moneda, setMoneda] = useState<MonedaDeTrato>(inicial?.terminos?.moneda ?? 'USDC');
  const [plazo, setPlazo] = useState(String(inicial?.terminos?.plazoDias ?? 7));
  const [tocado, setTocado] = useState(false);

  const precioCanonico = normalizarPrecio(sinMiles(precio, i18n.language), moneda);
  const plazoDias = Number(plazo);
  const terminos: TerminosDeTrato = { precio: precioCanonico ?? '', moneda, plazoDias };
  const fallo = useMemo(() => {
    if (!nombre.trim()) return 'nombre';
    if (!descripcion.trim()) return 'descripcion';
    if (!precioCanonico) return 'precio';
    return falloDeTerminos(terminos);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nombre, descripcion, precioCanonico, moneda, plazoDias]);
  const conEnlaces = contieneEnlaces(descripcion);

  const enviar = () => {
    setTocado(true);
    if (fallo || enviando) return;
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
            {MONEDAS_DE_TRATO.map((m) => (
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
          disabled={enviando}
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
