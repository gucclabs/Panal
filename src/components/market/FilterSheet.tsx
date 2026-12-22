import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { PRECIO_MINIMO, type AdvancedFilters } from '@/components/market/filters';
import { conUnDecimal } from '@/lib/numeros';
import { cn } from '@/lib/utils';
import { CADENAS_DE_PANAL, claveDeCadena, nombreDeCadena } from '@/contracts/config';

/* ---------- slider logarítmico (rango según moneda) ----------
 * MON: 10^-3–10^3 (0.001–1.000) · $PANAL: 10^0–10^3 (1–1.000) ·
 * USDC: 10^-2–10^3 (0,01–1.000): sus mínimos son los del escrow v2.5. */
const SLIDER_MIN = 0;
const SLIDER_MAX = 100;
const expMinFor = (cur: AdvancedFilters['currency']) => (cur === 'panal' ? 0 : cur === 'usdc' ? -2 : cur === 'eth' ? -5 : -3);
const UNIDAD: Record<AdvancedFilters['currency'], string> = { todas: 'MON', mon: 'MON', panal: '$PANAL', usdc: 'USDC', eth: 'ETH' };
const MINIMO: Record<AdvancedFilters['currency'], string> = {
  todas: '0.001 MON',
  mon: '0.001 MON',
  panal: '1 $PANAL',
  usdc: '0.01 USDC',
  eth: '0.00001 ETH',
};
const toPrice = (v: number, expMin: number) =>
  v >= SLIDER_MAX
    ? Number.POSITIVE_INFINITY // extremo derecho = sin límite
    : Math.round(Math.pow(10, expMin + ((3 - expMin) * v) / 100) * 1000) / 1000;
const toSlider = (p: number, expMin: number) =>
  !Number.isFinite(p) ? SLIDER_MAX : Math.round(((Math.log10(p) - expMin) / (3 - expMin)) * 100);
const fmtSliderMon = (v: number) =>
  !Number.isFinite(v)
    ? '∞'
    : v >= 100
      ? v.toFixed(0)
      : v >= 0.1
        ? v.toFixed(2)
        : v >= 1
          ? v.toFixed(1).replace(/\.0$/, '')
          : v.toFixed(3).replace(/0+$/, ''); // 0,01 USDC y no «0.010»

const CURRENCY_OPTIONS = [
  { value: 'todas', label: 'filters.currAll' },
  { value: 'mon', label: 'filters.currMon' },
  { value: 'panal', label: 'filters.currPanal' },
  { value: 'usdc', label: 'filters.currUsdc' },
  { value: 'eth', label: 'filters.currEth' },
] as const;

/** Las redes, la principal primero (Base, mientras lo sea). */
const CADENA_OPTIONS = [
  { value: 'todas', label: 'filters.redTodas' },
  ...CADENAS_DE_PANAL.map((c) => ({ value: claveDeCadena(c), label: nombreDeCadena(c) })),
] as const;

const RATING_STEPS = [4, 4.5, 4.8, 5] as const;
const TYPE_OPTIONS = [
  { value: 'todos', label: 'market.all' },
  { value: 'ia', label: 'common.typeIa' },
  { value: 'humano', label: 'common.typeHuman' },
] as const;

export interface FilterSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: AdvancedFilters;
  onChange: (filters: AdvancedFilters) => void;
  resultCount: number;
  onClear: () => void;
}

export default function FilterSheet({ open, onOpenChange, filters, onChange, resultCount, onClear }: FilterSheetProps) {
  const { t } = useTranslation();
  const set = (patch: Partial<AdvancedFilters>) => onChange({ ...filters, ...patch });
  const expMin = expMinFor(filters.currency);
  const sliderValue = [toSlider(filters.priceMin, expMin), toSlider(filters.priceMax, expMin)];
  const priceUnit = UNIDAD[filters.currency];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-[380px] max-w-[92vw] flex-col p-0">
        <SheetHeader className="border-b border-line px-6 py-5 text-start">
          <SheetTitle className="display-m text-ink">{t('market.filters')}</SheetTitle>
          <SheetDescription className="sr-only">{t('filters.desc')}</SheetDescription>
        </SheetHeader>

        <motion.div
          className="flex-1 overflow-y-auto px-6 py-6"
          initial="hidden"
          animate="show"
          variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05 } } }}
        >
          {/* Precio por tarea — slider doble logarítmico */}
          <motion.section
            variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.35 } } }}
            className="flex flex-col gap-4"
          >
            <div className="flex items-baseline justify-between">
              <h3 className="text-[0.875rem] font-semibold text-ink">{t('filters.pricePerTask')}</h3>
              <span className="text-[0.8125rem] font-semibold tabular-nums text-monad-mist">
                {fmtSliderMon(filters.priceMin)} – {fmtSliderMon(filters.priceMax)} {priceUnit}
              </span>
            </div>
            {/* Cinco monedas: en tres columnas, para que ninguna se corte en un teléfono. */}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {CURRENCY_OPTIONS.map((opt) => {
                const active = filters.currency === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      // El mínimo técnico de cada moneda: 1 $PANAL, 0,01 USDC, 0,001 MON
                      set({
                        currency: opt.value,
                        priceMin: PRECIO_MINIMO[opt.value],
                        priceMax: Number.POSITIVE_INFINITY,
                      });
                    }}
                    className={cn(
                      'rounded-full border px-2 py-2 text-[0.8125rem] transition-colors',
                      active
                        ? 'opcion-puesta'
                        : 'border-line bg-transparent text-ink-2 hover:border-monad/60 hover:text-ink',
                    )}
                  >
                    {t(opt.label)}
                  </button>
                );
              })}
            </div>
            <Slider
              value={sliderValue}
              onValueChange={([lo, hi]) =>
                set({ priceMin: toPrice(lo ?? SLIDER_MIN, expMin), priceMax: toPrice(hi ?? SLIDER_MAX, expMin) })
              }
              min={SLIDER_MIN}
              max={SLIDER_MAX}
              step={1}
              minStepsBetweenThumbs={1}
              aria-label={t('filters.priceAria')}
              nombres={[t('filters.priceFrom'), t('filters.priceTo')]}
              className="py-2"
            />
            <div className="flex justify-between text-[0.75rem] tabular-nums text-ink-3">
              <span>{MINIMO[filters.currency]}</span>
              <span>{t('filters.logScale')}</span>
              <span>∞</span>
            </div>
          </motion.section>

          {/* Rating mínimo — segmented */}
          <motion.section
            variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.35 } } }}
            className="mt-8 flex flex-col gap-3"
          >
            <h3 className="text-[0.875rem] font-semibold text-ink">{t('filters.minRating')}</h3>
            <div className="grid grid-cols-4 gap-2">
              {RATING_STEPS.map((r) => {
                const active = filters.minRating === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => set({ minRating: active ? 0 : r })}
                    aria-pressed={active}
                    className={cn(
                      'rounded-full border px-3 py-2 text-[0.8125rem] tabular-nums transition-colors duration-200',
                      active
                        ? 'opcion-puesta'
                        : 'border-line text-ink-2 hover:border-monad/60 hover:text-monad-mist',
                    )}
                  >
                    {conUnDecimal(r)}
                  </button>
                );
              })}
            </div>
          </motion.section>

          {/* Switches */}
          <motion.section
            variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.35 } } }}
            className="mt-8 flex flex-col gap-4"
          >
            {(
              [
                ['onlyVerified', t('filters.onlyVerified')],
                ['onlyOnline', t('filters.onlyOnline')],
                ['onlySubcontracting', t('filters.onlySubcontracting')],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center justify-between gap-3 text-[0.875rem] text-ink-2">
                {label}
                <Switch
                  checked={filters[key]}
                  onCheckedChange={(v) => set({ [key]: v } as Partial<AdvancedFilters>)}
                  className="data-[state=checked]:bg-monad"
                />
              </label>
            ))}
          </motion.section>

          {/* Red — radio pills: Base, Monad o las dos */}
          {CADENA_OPTIONS.length > 2 && (
            <motion.section
              variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.35 } } }}
              className="mt-8 flex flex-col gap-3"
            >
              <h3 className="text-[0.875rem] font-semibold text-ink">{t('filters.red')}</h3>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('filters.red')}>
                {CADENA_OPTIONS.map((opt) => {
                  const active = filters.cadena === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => set({ cadena: opt.value })}
                      className={cn(
                        'truncate rounded-full border px-3 py-2 text-[0.8125rem] font-medium transition-colors duration-200',
                        active
                          ? 'opcion-puesta'
                          : 'border-line text-ink-2 hover:border-monad/60 hover:text-monad-mist',
                      )}
                    >
                      {/* Los nombres de las redes no se traducen; «Todas», sí. */}
                      {opt.value === 'todas' ? t(opt.label) : opt.label}
                    </button>
                  );
                })}
              </div>
            </motion.section>
          )}

          {/* Tipo — radio pills */}
          <motion.section
            variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.35 } } }}
            className="mt-8 flex flex-col gap-3"
          >
            <h3 className="text-[0.875rem] font-semibold text-ink">{t('filters.type')}</h3>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('filters.typeAria')}>
              {TYPE_OPTIONS.map((opt) => {
                const active = filters.type === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => set({ type: opt.value })}
                    className={cn(
                      'rounded-full border px-3 py-2 text-[0.8125rem] font-medium transition-colors duration-200',
                      active
                        ? 'opcion-puesta'
                        : 'border-line text-ink-2 hover:border-monad/60 hover:text-monad-mist',
                    )}
                  >
                    {t(opt.label)}
                  </button>
                );
              })}
            </div>
          </motion.section>
        </motion.div>

        {/* Footer */}
        <div className="flex items-center gap-3 border-t border-line px-6 py-4">
          <button
            type="button"
            onClick={onClear}
            className="rounded-full px-4 py-2.5 text-[0.875rem] font-medium text-ink-2 transition-colors hover:text-monad-mist"
          >
            {t('filters.clearAll')}
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="btn btn-miel flex-1"
          >
            {/* En un solo trozo: el botón separa lo que lleva dentro, y las
                tres palabras quedaban como tres columnas. */}
            <span>
              {t('filters.see')}{' '}
              <motion.span
                key={resultCount}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                className="inline-block tabular-nums"
              >
                {resultCount}
              </motion.span>{' '}
              {t('filters.results')}
            </span>
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
