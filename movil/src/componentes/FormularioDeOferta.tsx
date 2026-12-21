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
import Segmentos from '~/componentes/Segmentos';
import { Cargando } from '~/componentes/VistoBueno';
import { useIdioma, useTextos } from '~/i18n/idiomas';

export interface OfertaEscrita {
  rol: RolDeTrato;
  terminos: TerminosDeTrato;
  contenido: ContenidoDeOferta;
}

const CAMPO =
  'campo w-full px-4 py-3 text-[15px] text-ink';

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
  const error = (texto: string) => <p className="mt-1.5 text-[12px] text-terra">{texto}</p>;

  return (
    <div className="flex flex-col gap-5">
      {!rolFijo && (
        <div>
          <p className="etiqueta mb-2">{T.trato.nuevo.rolPregunta}</p>
          <div className="grid grid-cols-2 gap-2">
            {(['paga', 'cobra'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRol(r)}
                aria-pressed={rol === r}
                className={`pulsable flex items-center justify-center gap-2.5 rounded-[16px] border px-3 py-3.5 text-[15px] font-semibold ${
                  rol === r ? 'opcion-puesta' : 'opcion'
                }`}
              >
                <Icono nombre={r === 'paga' ? 'enviar' : 'recibir'} tamano={17} color={rol === r ? '#B7A8FC' : '#A39CBD'} grosor={2.2} />
                {r === 'paga' ? T.trato.nuevo.yoPago : T.trato.nuevo.yoCobro}
              </button>
            ))}
          </div>
        </div>
      )}

      <label className="block">
        <span className="etiqueta">{F.nombre}</span>
        <input
          className={`${CAMPO} mt-1.5`}
          value={nombre}
          maxLength={MAX_NOMBRE_TRATO}
          onChange={(e) => setNombre(e.target.value)}
          autoComplete="name"
        />
        <span className="mt-1 block text-[12px] text-ink-3">{F.nombreAyuda}</span>
        {tocado && fallo === 'nombre' && error(F.fallo.nombre)}
      </label>

      <label className="block">
        <span className="etiqueta">{F.descripcion}</span>
        <textarea
          className={`${CAMPO} mt-1.5 min-h-[120px] leading-[1.5]`}
          value={descripcion}
          maxLength={MAX_DESCRIPCION_TRATO}
          onChange={(e) => setDescripcion(e.target.value)}
        />
        <span className="mt-1 flex justify-between gap-3 text-[12px] text-ink-3">
          <span>{F.descripcionAyuda}</span>
          <span className="shrink-0 font-mono">
            {descripcion.length}/{MAX_DESCRIPCION_TRATO}
          </span>
        </span>
        {tocado && fallo === 'descripcion' && error(F.fallo.descripcion)}
        {contieneEnlaces(descripcion) && (
          <span className="tarjeta-miel mt-2 flex items-start gap-2 px-3 py-2.5 text-[12px] leading-[1.5] text-ink-2">
            <Icono nombre="info" tamano={15} color="#E29A2E" className="mt-0.5 shrink-0" />
            {F.enlaces}
          </span>
        )}
      </label>

      {!rolFijo && BASE_ENABLED && (
        <div>
          <p className="etiqueta mb-2">{F.cadena}</p>
          <Segmentos
            etiqueta={F.cadena}
            valor={cadena}
            onElegir={elegirCadena}
            opciones={[CADENA_MONAD, CADENA_BASE].map((c) => ({ valor: c, texto: NOMBRE_DE_CADENA[c] }))}
          />
          <p className="mt-1.5 text-[12px] text-ink-3">{F.cadenaAyuda}</p>
        </div>
      )}

      <div>
        <label className="block">
          <span className="etiqueta">{F.precio}</span>
          <span className="campo mt-1.5 flex items-baseline gap-2 px-4 py-2.5">
            <input
              className="min-w-0 grow bg-transparent font-display text-[28px] font-semibold leading-tight text-ink outline-none"
              value={precio}
              inputMode="decimal"
              onChange={(e) => setPrecio(e.target.value)}
              placeholder="5"
            />
            <span className="shrink-0 text-[15px] font-semibold text-ink-2">{moneda}</span>
          </span>
        </label>
        <div role="radiogroup" aria-label={F.moneda} className="mt-2.5 flex flex-wrap gap-2">
          {monedas.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={moneda === m}
              onClick={() => setMoneda(m)}
              className={`pulsable tocable rounded-full border px-4 py-2 text-[13px] font-semibold ${moneda === m ? 'opcion-puesta' : 'opcion'}`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
      {precioCanonico && (
        <p className="-mt-3 text-[12.5px] text-ink-3">
          = {new Intl.NumberFormat(idioma, { maximumFractionDigits: 18 }).format(Number(precioCanonico))} {moneda}
        </p>
      )}
      {tocado && (fallo === 'precio' || fallo === 'minimo') && (
        <div className="-mt-3">{error(fallo === 'precio' ? F.fallo.precio : F.fallo.minimo(MINIMO_DE_TRATO[moneda], moneda))}</div>
      )}
      {fueraDeTopes && (
        <div className="-mt-3">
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

      <div className="block">
        <span className="etiqueta">{F.plazo}</span>
        <span className="mt-1.5 flex items-center gap-2.5">
          <button
            type="button"
            aria-label={`${F.plazo} −1`}
            onClick={() => setPlazo(String(Math.max(PLAZO_MIN_DIAS, (plazoDias || PLAZO_MIN_DIAS) - 1)))}
            disabled={plazoDias <= PLAZO_MIN_DIAS}
            className="pulsable redondo"
          >
            <span className="h-[2.4px] w-3.5 rounded-full bg-ink" />
          </button>
          <input
            className="campo w-24 px-3 py-2.5 text-center font-display text-[20px] font-semibold text-ink"
            type="number"
            inputMode="numeric"
            min={PLAZO_MIN_DIAS}
            max={PLAZO_MAX_DIAS}
            step={1}
            value={plazo}
            onChange={(e) => setPlazo(e.target.value)}
          />
          <button
            type="button"
            aria-label={`${F.plazo} +1`}
            onClick={() => setPlazo(String(Math.min(PLAZO_MAX_DIAS, (plazoDias || 0) + 1)))}
            disabled={plazoDias >= PLAZO_MAX_DIAS}
            className="pulsable redondo"
          >
            <Icono nombre="mas" tamano={17} color="#F2EFFA" grosor={2.4} />
          </button>
        </span>
        {tocado && fallo === 'plazo' && error(F.fallo.plazo(PLAZO_MIN_DIAS, PLAZO_MAX_DIAS))}
      </div>

      <button
        type="button"
        onClick={enviar}
        disabled={enviando || bloqueado}
        className="pulsable boton boton-grande boton-miel mt-1"
      >
        {enviando && <Cargando />}
        {enviando ? T.trato.firmando : textoBoton}
      </button>
      {onVolver && (
        <button
          type="button"
          onClick={onVolver}
          disabled={enviando}
          className="pulsable boton boton-linea w-full"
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
