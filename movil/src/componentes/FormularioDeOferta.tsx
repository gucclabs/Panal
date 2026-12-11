/**
 * Una oferta de un trato, en la app: el trabajo, el precio, la moneda y el plazo.
 *
 * La misma que en la web (`src/components/tratos/FormularioDeOferta.tsx`), con
 * los textos y el aspecto de la app. Tampoco aquí se suben archivos: antes de
 * pagar no se manda nada que se pueda abrir. Y se avisa si la descripción
 * lleva enlaces, por lo mismo.
 */

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatUnits } from 'viem';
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
import { sinMiles } from '@/lib/tratos';
import { BASE_ENABLED, monedaEn } from '@/contracts/config';
import { comprobarTopes } from '@/lib/pagarTrato';
import Icono from '~/componentes/Icono';
import { useIdioma, useTextos } from '~/i18n/idiomas';

export interface OfertaEscrita {
  rol: RolDeTrato;
  terminos: TerminosDeTrato;
  contenido: ContenidoDeOferta;
}

const CAMPO =
  'w-full rounded-[11px] border border-line bg-sand px-3 py-2.5 text-[14px] text-ink outline-none placeholder:text-ink-3 focus:border-honey';

export default function FormularioDeOferta({
  inicial,
  rolFijo,
  textoBoton,
  enviando,
  bloqueado = false,
  onEnviar,
  onVolver,
}: {
  inicial?: Partial<OfertaEscrita>;
  /** En una contraoferta el rol ya está decidido: no se pregunta. */
  rolFijo?: RolDeTrato;
  textoBoton: string;
  enviando: boolean;
  /** No se puede enviar todavía por algo de fuera del formulario (a quién va el trato). */
  bloqueado?: boolean;
  onEnviar: (o: OfertaEscrita) => void;
  onVolver?: () => void;
}): React.ReactElement {
  const T = useTextos();
  const idioma = useIdioma();
  const [rol, setRol] = useState<RolDeTrato>(rolFijo ?? inicial?.rol ?? 'paga');
  const [nombre, setNombre] = useState(inicial?.contenido?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(inicial?.contenido?.descripcion ?? '');
  const [precio, setPrecio] = useState(inicial?.terminos?.precio ? inicial.terminos.precio.replace('.', decimalDe(idioma)) : '');
  // Dónde se paga: se elige al empezar el trato y ya no cambia (va firmada en
  // todas las ofertas). En una contraoferta viene dada.
  const [cadena, setCadena] = useState<number>(inicial?.terminos?.cadena ?? CADENA_MONAD);
  const monedas = MONEDAS_POR_CADENA[cadena] ?? MONEDAS_POR_CADENA[CADENA_MONAD]!;
  const [moneda, setMoneda] = useState<MonedaDeTrato>(inicial?.terminos?.moneda ?? 'USDC');
  const elegirCadena = (c: number): void => {
    setCadena(c);
    const deEsa = MONEDAS_POR_CADENA[c] ?? [];
    if (!deEsa.includes(moneda)) setMoneda(deEsa[0] ?? 'USDC');
  };
  const [plazo, setPlazo] = useState(String(inicial?.terminos?.plazoDias ?? 7));
  const [tocado, setTocado] = useState(false);

  const precioCanonico = normalizarPrecio(sinMiles(precio, idioma), moneda);
  const plazoDias = Number(plazo);
  const terminos: TerminosDeTrato = { precio: precioCanonico ?? '', moneda, plazoDias, cadena };
  // En Base, los topes del escrow hasta la auditoría: lo que no cabe no se
  // podría pagar, así que se dice ahora.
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

  const enviar = (): void => {
    setTocado(true);
    if (fallo || enviando || bloqueado) return;
    onEnviar({ rol, terminos, contenido: { nombre: nombre.trim(), descripcion: descripcion.trim() } });
  };

  const F = T.trato.campos;
  const error = (texto: string) => <p className="mt-1.5 text-[11.5px] text-terra">{texto}</p>;

  return (
    <div className="flex flex-col gap-3.5">
      {!rolFijo && (
        <div>
          <p className="mb-2 text-[12.5px] font-medium text-ink-2">{T.trato.nuevo.rolPregunta}</p>
          <div className="grid grid-cols-2 gap-2">
            {(['paga', 'cobra'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRol(r)}
                aria-pressed={rol === r}
                className={`pulsable rounded-[12px] border px-3 py-3 text-[14px] font-semibold ${
                  rol === r ? 'border-honey bg-honey-soft text-ink' : 'border-line text-ink-2'
                }`}
              >
                {r === 'paga' ? T.trato.nuevo.yoPago : T.trato.nuevo.yoCobro}
              </button>
            ))}
          </div>
        </div>
      )}

      <label className="block">
        <span className="text-[12.5px] font-medium text-ink-2">{F.nombre}</span>
        <input
          className={`${CAMPO} mt-1.5`}
          value={nombre}
          maxLength={MAX_NOMBRE_TRATO}
          onChange={(e) => setNombre(e.target.value)}
          autoComplete="name"
        />
        <span className="mt-1 block text-[11.5px] text-ink-3">{F.nombreAyuda}</span>
        {tocado && fallo === 'nombre' && error(F.fallo.nombre)}
      </label>

      <label className="block">
        <span className="text-[12.5px] font-medium text-ink-2">{F.descripcion}</span>
        <textarea
          className={`${CAMPO} mt-1.5 min-h-[120px] leading-[1.5]`}
          value={descripcion}
          maxLength={MAX_DESCRIPCION_TRATO}
          onChange={(e) => setDescripcion(e.target.value)}
        />
        <span className="mt-1 flex justify-between gap-3 text-[11.5px] text-ink-3">
          <span>{F.descripcionAyuda}</span>
          <span className="shrink-0 font-mono">
            {descripcion.length}/{MAX_DESCRIPCION_TRATO}
          </span>
        </span>
        {tocado && fallo === 'descripcion' && error(F.fallo.descripcion)}
        {contieneEnlaces(descripcion) && (
          <span className="mt-2 flex items-start gap-2 rounded-xl border border-honey-line bg-honey-soft px-3 py-2.5 text-[12px] leading-[1.5] text-honey">
            <Icono nombre="info" tamano={15} color="#E29A2E" className="mt-0.5 shrink-0" />
            {F.enlaces}
          </span>
        )}
      </label>

      {!rolFijo && BASE_ENABLED && (
        <div>
          <p className="mb-2 text-[12.5px] font-medium text-ink-2">{F.cadena}</p>
          <div className="grid grid-cols-2 gap-2">
            {[CADENA_MONAD, CADENA_BASE].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => elegirCadena(c)}
                aria-pressed={cadena === c}
                className={`pulsable rounded-[12px] border px-3 py-3 text-[14px] font-semibold ${
                  cadena === c ? 'border-honey bg-honey-soft text-ink' : 'border-line text-ink-2'
                }`}
              >
                {NOMBRE_DE_CADENA[c]}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[11.5px] text-ink-3">{F.cadenaAyuda}</p>
        </div>
      )}

      <div className="grid grid-cols-[1fr_auto] gap-2.5">
        <label className="block">
          <span className="text-[12.5px] font-medium text-ink-2">{F.precio}</span>
          <input
            className={`${CAMPO} mt-1.5 font-mono`}
            value={precio}
            inputMode="decimal"
            onChange={(e) => setPrecio(e.target.value)}
            placeholder="5"
          />
        </label>
        <label className="block">
          <span className="text-[12.5px] font-medium text-ink-2">{F.moneda}</span>
          <select
            className={`${CAMPO} mt-1.5 pr-7`}
            value={moneda}
            onChange={(e) => setMoneda(e.target.value as MonedaDeTrato)}
          >
            {monedas.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </div>
      {precioCanonico && (
        <p className="-mt-2 font-mono text-[11.5px] text-ink-3">
          = {new Intl.NumberFormat(idioma, { maximumFractionDigits: 18 }).format(Number(precioCanonico))} {moneda}
        </p>
      )}
      {tocado && (fallo === 'precio' || fallo === 'minimo') && (
        <div className="-mt-2">{error(fallo === 'precio' ? F.fallo.precio : F.fallo.minimo(MINIMO_DE_TRATO[moneda], moneda))}</div>
      )}
      {fueraDeTopes && (
        <div className="-mt-2">
          {error(
            (fueraDeTopes.tope === 'encargo' ? F.fallo.tope : F.fallo.topeTotal)(
              new Intl.NumberFormat(idioma, { maximumFractionDigits: 6 }).format(
                Number(formatUnits(fueraDeTopes.cabe, DECIMALES_DE_TRATO[moneda])),
              ),
              moneda,
            ),
          )}
        </div>
      )}

      <label className="block">
        <span className="text-[12.5px] font-medium text-ink-2">{F.plazo}</span>
        <input
          className={`${CAMPO} mt-1.5 w-28 font-mono`}
          type="number"
          inputMode="numeric"
          min={PLAZO_MIN_DIAS}
          max={PLAZO_MAX_DIAS}
          step={1}
          value={plazo}
          onChange={(e) => setPlazo(e.target.value)}
        />
        {tocado && fallo === 'plazo' && error(F.fallo.plazo(PLAZO_MIN_DIAS, PLAZO_MAX_DIAS))}
      </label>

      <button
        type="button"
        onClick={enviar}
        disabled={enviando || bloqueado}
        className="pulsable tocable mt-1 w-full rounded-full bg-miel py-3 text-[14.5px] font-semibold text-noche shadow-miel disabled:opacity-60"
      >
        {enviando ? T.trato.firmando : textoBoton}
      </button>
      {onVolver && (
        <button
          type="button"
          onClick={onVolver}
          disabled={enviando}
          className="pulsable w-full rounded-full border border-line py-2.5 text-[13.5px] text-ink-2"
        >
          {T.trato.acciones.volver}
        </button>
      )}
    </div>
  );
}

/** La coma o el punto decimal del idioma: el precio que viene de una oferta se enseña como se escribe. */
function decimalDe(idioma: string): string {
  return new Intl.NumberFormat(idioma).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.';
}
