import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CADENA_BASE } from '@panal/sdk';
import { BASE_ENABLED, CADENA_PRINCIPAL, CADENAS_DE_PANAL, clienteDe, explorerTxEn, nombreDeCadena } from '@/contracts/config';
import { usePagoEnMarcha } from '@/hooks/usePagoEnMarcha';
import { aWei, monedaEnvio } from '@/lib/envio';
import { TxNoAparece } from '@/lib/esperarRecibo';
import { unidadesParaEscribir } from '@/lib/importeEscrito';
import {
  cotizar,
  IMPACTO_QUE_SE_AVISA,
  IMPACTO_QUE_SE_CONFIRMA,
  monedasDeCambio,
  reservaDeCambio,
  revisarCambio,
  SinMercado,
  tramosDe,
  type Cotizacion,
  type MonedaDeCambio,
  type Paso,
} from '@/lib/intercambio';
import { claveDeCambio, leerEnCurso } from '@/lib/pagosEnCurso';
import CampoImporte from '~/componentes/CampoImporte';
import CifraJusta from '~/componentes/CifraJusta';
import Dolares from '~/componentes/Dolares';
import Frase from '~/componentes/Frase';
import Hoja, { Boton, Fila, Nota, Tarjeta } from '~/componentes/Hoja';
import Icono from '~/componentes/Icono';
import PagoEnviado from '~/componentes/PagoEnviado';
import { Abeja, Moneda } from '~/componentes/Pieza';
import { Acciones, Casilla, ElegirRed, Problema } from '~/componentes/PiezasDeHoja';
import Recado from '~/componentes/Recado';
import Segmentos from '~/componentes/Segmentos';
import VistoBueno from '~/componentes/VistoBueno';
import { etiquetaIdioma, type Textos } from '~/i18n/idiomas';
import { apuntarAMedias, leerAMedias, olvidarAMedias, type CambioAMedias } from '~/lib/cambioAMedias';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import { COLOR } from '~/lib/colores';
import { cifras, conDecimales, exacto } from '~/lib/formato';
import { esperarEntrePasos, llegoDeNativa, mandarPaso, reciboDe } from '~/lib/intercambiar';
import type { Llave, WalletGuardada } from '~/lib/llavero';
import { cuentaDe } from '~/lib/llavero';
import { vibrar } from '~/lib/tacto';
import type { Par } from '~/lib/usarSaldos';

/** Las casas donde se cambia, con su nombre de verdad: son nombres propios en los cuatro idiomas. */
const CASA = { uniswap: 'Uniswap', nadfun: 'nad.fun' } as const;
/** Cada cuánto se vuelve a mirar el precio mientras se escribe. */
const REFRESCO_MS = 12_000;

const porciento = (x: number): string =>
  `${(x * 100).toLocaleString(etiquetaIdioma(), { maximumFractionDigits: x < 0.001 ? 2 : x < 0.1 ? 1 : 0 })} %`;

/**
 * Cambiar una moneda por otra desde una wallet del llavero.
 *
 * Como en `HojaEnviar`, aquí no se abre ninguna otra app a enseñar lo que se
 * firma: lo que se ve en el repaso es lo que hay. Por eso el repaso se queda
 * QUIETO con el precio que se vio al pulsar «Continuar», y su «recibes al
 * menos» es el número que va dentro de la firma. Si el precio se mueve más, la
 * red no lo hace y se vuelve a empezar con el nuevo.
 */
export default function HojaCambiar({
  wallet,
  llave,
  saldos,
  onCerrar,
  onHecho,
  T,
}: {
  wallet: WalletGuardada;
  llave: Llave;
  saldos: Par;
  onCerrar: () => void;
  onHecho: () => void;
  T: Textos;
}): React.ReactElement {
  const C = T.intercambio;
  const yo = wallet.direccion;
  const sinNadaEnBase = !saldos.base || (saldos.base.eth === 0n && saldos.base.usdc === 0n);
  const [cadena, setCadena] = useState<number>(BASE_ENABLED && saldos.mon === 0n && !sinNadaEnBase ? CADENA_BASE : CADENA_PRINCIPAL);
  const [par, setPar] = useState<{ de: MonedaDeCambio; a: MonedaDeCambio }>(() => parDe(cadena));
  const [importe, setImporte] = useState('');
  const [paso, setPaso] = useState<'escribir' | 'confirmar' | 'yendo' | 'hecho'>('escribir');
  /** El precio con el que se va a firmar. Se fija al pulsar «Continuar». */
  const [fija, setFija] = useState<Cotizacion | null>(null);
  const [entiendo, setEntiendo] = useState(false);
  const [pega, setPega] = useState<string | null>(null);
  const [hash, setHash] = useState<`0x${string}` | null>(null);
  /** Por qué paso va, si son dos. */
  const [va, setVa] = useState(0);
  const [medias, setMedias] = useState<CambioAMedias | null>(() => leerAMedias(yo));
  const firmando = useRef(false);

  const { de, a } = par;
  const monedas = monedasDeCambio(cadena);
  const nativa = monedas[0]!;
  const decimales = monedaEnvio(de, cadena).decimales;
  const decimalesA = monedaEnvio(a, cadena).decimales;
  const saldoDe = (m: MonedaDeCambio): bigint =>
    cadena === CADENA_BASE
      ? ((m === 'ETH' ? saldos.base?.eth : saldos.base?.usdc) ?? 0n)
      : m === 'MON'
        ? saldos.mon
        : m === '$PANAL'
          ? saldos.panal
          : (saldos.estables.find((e) => e.simbolo === m)?.valor ?? 0n);

  const entra = importe.trim() ? aWei(importe, decimales) : 0n;
  // Se espera a que se deje de teclear: cada cifra no puede ser una pregunta a la red.
  const [quieto, setQuieto] = useState<bigint>(0n);
  useEffect(() => {
    const id = setTimeout(() => setQuieto(entra ?? 0n), 350);
    return () => clearTimeout(id);
  }, [entra]);

  const precio = useQuery({
    queryKey: ['cambio', cadena, de, a, quieto.toString()],
    enabled: paso === 'escribir' && quieto > 0n,
    refetchInterval: REFRESCO_MS,
    gcTime: 60_000,
    retry: (n, e) => !(e instanceof SinMercado) && n < 2,
    queryFn: () => cotizar(clienteDe(cadena), { cadena, de, a, entra: quieto }),
  });
  const alDia = entra !== null && entra > 0n && quieto === entra;
  const cotizacion = alDia && !precio.isError ? (precio.data ?? null) : null;
  const sinPrecio = alDia && precio.isError;

  const problema = importe.trim()
    ? revisarCambio({ cadena, de, entra, saldo: saldoDe(de), saldoNativa: saldoDe(nativa), comision: cotizacion?.comision ?? 0n })
    : null;
  const textoDelProblema =
    problema === null
      ? null
      : {
          'sin-cantidad': T.pegas['cantidad-cero'],
          'cantidad-mala': T.pegas['cantidad-mala'],
          'no-hay-tanto': T.pegas['no-hay-tanto'](de),
          'deja-gas': T.enviar.dejaGas(nativa),
          'sin-gas': T.enviar.sinGas(nativa, nombreDeCadena(cadena)),
        }[problema];

  const pendiente = usePagoEnMarcha(claveDeCambio(cadena, yo));

  /** Espera la transacción apuntada. El recibo, o `null` si no se sabe qué fue de ella. */
  const seguir = async (enCadena: number) => {
    const e = leerEnCurso(claveDeCambio(enCadena, yo));
    if (!e) return null;
    pendiente.volverAMirar();
    try {
      const recibo = await reciboDe(e.cadena, e.tx, e.ts);
      if (leerEnCurso(claveDeCambio(enCadena, yo))?.tx === e.tx) pendiente.olvidar();
      return recibo;
    } catch (err) {
      if (err instanceof TxNoAparece) pendiente.noAparecio();
      return null;
    }
  };
  // Uno de antes de abrir la hoja: se sigue mirando por si ya entró.
  const visto = useRef('');
  useEffect(() => {
    const clave = claveDeCambio(cadena, yo);
    if (visto.current === clave || paso === 'yendo') return;
    visto.current = clave;
    if (leerEnCurso(clave)) void seguir(cadena).then((r) => r && onHecho());
    // Al abrir y al cambiar de red.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cadena]);

  const elegir = (lado: 'de' | 'a', m: MonedaDeCambio): void => {
    setPega(null);
    // La que ya está al otro lado: se dan la vuelta, que es lo que se quería.
    setPar((p) => (p[lado === 'de' ? 'a' : 'de'] === m ? { de: p.a, a: p.de } : { ...p, [lado]: m }));
    if (lado === 'de' && m !== de) setImporte('');
  };
  const darLaVuelta = (): void => {
    vibrar('ligero');
    setPega(null);
    setPar({ de: a, a: de });
    // Lo que se iba a recibir pasa a ser lo que se da.
    setImporte(cotizacion ? unidadesParaEscribir(sinColita(cotizacion.sale, decimalesA), decimalesA) : '');
  };
  const alTodo = (): void => {
    const s = saldoDe(de);
    if (de !== nativa) return setImporte(unidadesParaEscribir(s, decimales));
    // Sin precio todavía no se sabe la comisión: se aparta la de los dos pasos más largos.
    void clienteDe(cadena)
      .estimateFeesPerGas()
      .then((f) => reservaDeCambio(cadena, f.maxFeePerGas * 1_100_000n), () => reservaDeCambio(cadena, 0n) * 60n)
      .then((r) => setImporte(unidadesParaEscribir(sinColita(s > r ? s - r : 0n, decimales), decimales)));
  };

  const terminarLoDeAntes = (m: CambioAMedias): void => {
    setCadena(CADENA_PRINCIPAL);
    setPar({ de: 'MON', a: m.a });
    setImporte(unidadesParaEscribir(sinColita(m.llego, 18), 18));
    olvidarAMedias(yo);
    setMedias(null);
  };

  const alFirmar = async (): Promise<void> => {
    if (firmando.current || pendiente.enCurso || !fija) return;
    firmando.current = true;
    setPega(null);
    setHash(null);
    setVa(0);
    setPaso('yendo');
    try {
      const cuenta = await cuentaDe(llave, wallet.id);
      let lleva = fija.entra;
      for (const [i, p] of fija.pasos.entries()) {
        setVa(i);
        const r = await mandarPaso({ cuenta, paso: p, entra: lleva });
        const noSalio = (texto: string): void => {
          vibrar('error');
          // Con el primer paso hecho, lo que hay es MON, y eso es lo que se dice:
          // «no se ha cambiado nada» al lado sería mentira. Solo se añade el
          // motivo si es algo que se pueda arreglar.
          if (i > 0) {
            setMedias(leerAMedias(yo));
            setPaso('escribir');
            setImporte('');
            if (!r.ok && (r.pega === 'sinRed' || r.pega === 'noLlega' || r.pega === 'otraEnMarcha')) setPega(texto);
            return;
          }
          setPaso(r.ok || r.pega === 'precioMovido' ? 'escribir' : 'confirmar');
          setPega(texto);
        };
        if (!r.ok) return noSalio(r.pega === 'precioMovido' ? C.precioMovido : T.pegas[r.pega]);
        setHash(r.hash);
        pendiente.apuntar({ tx: r.hash, cadena: p.cadena, que: `${p.de}:${p.a}` });
        const queda = fija.pasos.length > i + 1;
        const recibo = await seguir(p.cadena);
        if (!recibo) return setPaso('escribir');
        if (recibo.status !== 'success') return noSalio(C.revertida);
        onHecho();
        if (queda) {
          lleva = await llegoDeNativa(p, yo as `0x${string}`, recibo);
          apuntarAMedias(yo, { a: fija.pasos[i + 1]!.a, llego: lleva });
          await esperarEntrePasos(p.cadena, recibo.blockNumber);
        } else if (i > 0) olvidarAMedias(yo);
      }
      vibrar('exito');
      setPaso('hecho');
    } catch {
      setPega(T.pegas.rechazada);
      setPaso('confirmar');
    } finally {
      firmando.current = false;
    }
  };

  /* ── en marcha, y hecho ────────────────────────────────────────────────── */

  if ((paso === 'yendo' || paso === 'hecho') && fija) {
    const p = fija.pasos[va]!;
    return (
      <Hoja
        abierta
        pieza="moneda"
        titulo={<Frase texto={paso === 'hecho' ? C.hecho : C.cambiando} />}
        onCerrar={onCerrar}
        bloqueada={paso === 'yendo' && !(hash && pendiente.tarda)}
      >
        <div className="flex flex-col items-center pb-6 pt-1 text-center" role="status">
          {paso === 'hecho' ? <VistoBueno pieza="moneda" /> : <Abeja tamano={116} className="flotar my-3" />}
          <p className="cifra max-w-full break-words text-[30px] leading-tight">
            {exacto(fija.entra, decimales)}{' '}
            <span className="unidad" style={{ color: colorDeMoneda(de) }}>
              {de}
            </span>
          </p>
          <p className="mt-1.5 text-[15px] text-ink-2">
            {C.por(`${cifras(fija.sale, decimalesA)} ${a}`)}
          </p>
          {paso === 'yendo' && fija.pasos.length > 1 && (
            <p className="mt-3 text-[13.5px] font-medium text-honey-clara">{C.pasoDeDos(va + 1, p.de, p.a)}</p>
          )}
        </div>
        {hash && (
          <a href={explorerTxEn(cadena, hash)} target="_blank" rel="noreferrer" className="pulsable boton boton-linea boton-grande">
            <Icono nombre="fuera" tamano={16} color={COLOR.mielClara} grosor={2.2} />
            {T.comun.verEnElExplorador}
          </a>
        )}
        {paso === 'hecho' ? (
          <Acciones>
            <Boton onClick={onCerrar}>{T.comun.listo}</Boton>
          </Acciones>
        ) : (
          <Nota>{pendiente.tarda ? T.enCurso.tarda : C.noCierres}</Nota>
        )}
      </Hoja>
    );
  }

  /* ── el repaso ─────────────────────────────────────────────────────────── */

  if (paso === 'confirmar' && fija) {
    const mucho = fija.impacto >= IMPACTO_QUE_SE_CONFIRMA;
    return (
      <Hoja abierta pieza="moneda" titulo={<Frase texto={T.enviar.repasa} />} onCerrar={onCerrar}>
        {/* Arriba del todo: debajo de la tabla no se veía por qué no había salido. */}
        {pega && <Problema className="mb-4">{pega}</Problema>}
        <div className="flex flex-col gap-2">
          <Lado etiqueta={C.das} simbolo={de} cantidad={exacto(fija.entra, decimales)} wei={fija.entra} />
          <Lado etiqueta={C.recibes} simbolo={a} cantidad={cifras(fija.sale, decimalesA)} wei={fija.sale} />
        </div>
        {mucho && (
          <div className="tarjeta-terra mt-3.5 overflow-hidden">
            <Casilla puesta={entiendo} onCambiar={setEntiendo} pieza="aviso" titulo={C.entiendo(porciento(fija.impacto))} />
          </div>
        )}
        <Tarjeta>
          <Fila destacada etiqueta={C.alMenos} pie={C.alMenosPie} valor={`${cifras(fija.minimo, decimalesA)} ${a}`} />
          <Detalles c={fija} nativa={nativa} T={T} />
          <Fila etiqueta={T.enviar.red} valor={nombreDeCadena(cadena)} />
        </Tarjeta>
        <Nota>
          {C.repasaTexto(casas(fija.pasos))}
          {fija.pasos.length > 1 && ` ${C.dosPasos}`}
        </Nota>
        <Acciones>
          <Boton
            variante="secundario"
            onClick={() => {
              setPega(null);
              setPaso('escribir');
            }}
          >
            {T.comun.atras}
          </Boton>
          <Boton onClick={() => void alFirmar()} disabled={mucho && !entiendo}>
            {C.firmar}
          </Boton>
        </Acciones>
      </Hoja>
    );
  }

  /* ── escribir ──────────────────────────────────────────────────────────── */

  const dos = tramosDe(cadena, de, a).length > 1;
  return (
    <Hoja abierta pieza="moneda" titulo={<Frase texto={C.titulo(wallet.nombre)} />} onCerrar={onCerrar}>
      {medias && !pendiente.enCurso && (
        <Recado
          pieza="aviso"
          tono="miel"
          className="mb-4"
          titulo={C.mediasTitulo}
          acciones={
            <>
              <button type="button" className="pulsable boton boton-miel" onClick={() => terminarLoDeAntes(medias)}>
                {C.mediasSeguir(medias.a)}
              </button>
              <button
                type="button"
                className="pulsable boton boton-linea"
                onClick={() => {
                  olvidarAMedias(yo);
                  setMedias(null);
                }}
              >
                {C.mediasDejar}
              </button>
            </>
          }
        >
          {C.mediasTexto(conDecimales(medias.llego, 18), medias.a)}
        </Recado>
      )}
      {pega && <Problema className="mb-4">{pega}</Problema>}
      {pendiente.enCurso && (
        <PagoEnviado
          pago={pendiente}
          titulo={C.yaMandado}
          texto={C.yaMandadoTexto}
          alVolverAMirar={() => void seguir(cadena)}
          className="mb-4"
          T={T}
        />
      )}

      {CADENAS_DE_PANAL.length > 1 && (
        <ElegirRed
          className="mb-4"
          cadenas={CADENAS_DE_PANAL}
          valor={cadena}
          etiqueta={T.enviar.porQueRed}
          onElegir={(c) => {
            setCadena(c);
            setPar(parDe(c));
            setImporte('');
            setPega(null);
          }}
        />
      )}

      <p className="etiqueta mb-2">{C.das}</p>
      <CampoImporte
        valor={importe}
        onCambiar={(v) => {
          setImporte(v);
          setPega(null);
        }}
        simbolo={de}
        etiqueta={C.das}
        fallo={problema !== null && problema !== 'sin-cantidad'}
        derecha={
          <button type="button" onClick={alTodo} className="pulsable boton boton-linea boton-chico shrink-0">
            {T.enviar.todo}
          </button>
        }
        pie={T.enviar.tienes(conDecimales(saldoDe(de), decimales), de)}
      />
      {monedas.length > 2 && <Elegir monedas={monedas} puesta={de} etiqueta={C.das} onElegir={(m) => elegir('de', m)} />}
      {textoDelProblema && <p className="aparecer mt-2.5 text-[13px] leading-[1.5] text-terra-clara">{textoDelProblema}</p>}

      <div className="mt-3 flex items-center gap-3">
        <p className="etiqueta grow">{C.recibes}</p>
        <button
          type="button"
          onClick={darLaVuelta}
          aria-label={C.darLaVuelta}
          className="pulsable boton boton-linea !h-11 !min-h-0 !w-11 shrink-0 !rounded-full !p-0"
        >
          <Icono nombre="cambiar" tamano={19} color={COLOR.mielClara} grosor={2.2} />
        </button>
      </div>
      <div className="mt-2">
        <Lado
          simbolo={a}
          cantidad={cotizacion ? cifras(cotizacion.sale, decimalesA) : '0'}
          wei={cotizacion?.sale ?? 0n}
          buscando={!cotizacion && !sinPrecio && entra !== null && entra > 0n}
        />
      </div>
      {cotizacion && cotizacion.impacto >= IMPACTO_QUE_SE_AVISA && <Nota tono="miel">{C.impactoAviso(porciento(cotizacion.impacto))}</Nota>}
      {monedas.length > 2 && <Elegir monedas={monedas} puesta={a} etiqueta={C.recibes} onElegir={(m) => elegir('a', m)} />}

      {sinPrecio && (
        <p className="aparecer mt-2.5 text-[13px] leading-[1.5] text-terra-clara">
          {precio.error instanceof SinMercado ? C.sinMercado : C.sinPrecio}
        </p>
      )}
      {cotizacion && (
        <Tarjeta>
          <Detalles c={cotizacion} nativa={nativa} T={T} />
        </Tarjeta>
      )}
      {dos && <Nota>{C.dosPasos}</Nota>}
      {cadena === CADENA_BASE && <p className="mt-3 text-[12px] leading-[1.5] text-ink-3">{C.soloMonad}</p>}

      <Acciones>
        <Boton
          disabled={!cotizacion || problema !== null || pendiente.enCurso !== null}
          onClick={() => {
            setFija(cotizacion);
            setEntiendo(false);
            setPega(null);
            setPaso('confirmar');
          }}
        >
          {T.enviar.continuar}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

/** El cambio con el que se abre cada red: su moneda por $PANAL, y en Base por USDC. */
function parDe(cadena: number): { de: MonedaDeCambio; a: MonedaDeCambio } {
  const m = monedasDeCambio(cadena);
  return { de: m[0]!, a: m[1]! };
}

/** Hasta seis decimales, cortando: con los dieciocho no cabe en su casilla ni lo lee nadie. */
const sinColita = (x: bigint, decimales: number): bigint => {
  const paso = 10n ** BigInt(Math.max(0, decimales - 6));
  return x > paso ? (x / paso) * paso : x;
};

const casas = (pasos: readonly Paso[]): string => [...new Set(pasos.map((p) => CASA[p.casa]))].join(' + ');

/** Una de las dos partes del cambio, para leerla: la moneda, cuánto y cuánto es. */
function Lado({
  etiqueta,
  simbolo,
  cantidad,
  wei,
  buscando = false,
}: {
  etiqueta?: string;
  simbolo: string;
  cantidad: string;
  wei: bigint;
  buscando?: boolean;
}): React.ReactElement {
  return (
    <div className="tarjeta flex items-center gap-2.5 px-3.5 py-3">
      <Moneda simbolo={simbolo} tamano={46} />
      <div className="min-w-0 grow">
        {etiqueta && <p className="text-[12.5px] text-ink-3">{etiqueta}</p>}
        {buscando ? (
          <span className="esqueleto my-1 block h-7 w-32 rounded-md" />
        ) : (
          <p className="seleccionable">
            <CifraJusta texto={cantidad} tamano={28} hueco="100vw - 200px" />
          </p>
        )}
        {!buscando && wei > 0n && <Dolares wei={wei} simbolo={simbolo} className="block text-[12.5px]" />}
      </div>
      <span className="shrink-0 text-[15px] font-semibold" style={{ color: colorDeMoneda(simbolo) }}>
        {simbolo}
      </span>
    </div>
  );
}

/** Qué moneda, en una fila: el dibujo grande de la elegida ya está en su campo. */
function Elegir({
  monedas,
  puesta,
  etiqueta,
  onElegir,
}: {
  monedas: readonly MonedaDeCambio[];
  puesta: MonedaDeCambio;
  etiqueta: string;
  onElegir: (m: MonedaDeCambio) => void;
}): React.ReactElement {
  return (
    <div className="mt-2.5">
      <Segmentos etiqueta={etiqueta} valor={puesta} onElegir={onElegir} opciones={monedas.map((m) => ({ valor: m, texto: m }))} />
    </div>
  );
}

/** El precio, lo que se queda el mercado y lo que cobra la red. */
function Detalles({ c, nativa, T }: { c: Cotizacion; nativa: string; T: Textos }): React.ReactElement {
  const C = T.intercambio;
  return (
    <>
      <Fila etiqueta={C.precio} valor={tasa(c)} />
      <Fila etiqueta={C.tarifa} pie={C.tarifaPie(casas(c.pasos))} valor={porciento(c.tarifa)} />
      <Fila etiqueta={T.enviar.comision} valor={C.hasta(`${cifras(c.comision, 18, true)} ${nativa}`)} />
    </>
  );
}

/** «1 MON ≈ 9.451 $PANAL», siempre en el sentido en que sale un número que se lee. */
function tasa(c: Cotizacion): string {
  const p = c.pasos[0]!;
  const u = c.pasos[c.pasos.length - 1]!;
  const dd = monedaEnvio(p.de, p.cadena).decimales;
  const da = monedaEnvio(u.a, u.cadena).decimales;
  const porUno = (c.sale * 10n ** BigInt(dd)) / c.entra;
  return porUno >= 10n ** BigInt(da)
    ? `1 ${p.de} ≈ ${cifras(porUno, da)} ${u.a}`
    : `1 ${u.a} ≈ ${cifras((c.entra * 10n ** BigInt(da)) / c.sale, dd)} ${p.de}`;
}
