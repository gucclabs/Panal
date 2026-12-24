import { useEffect, useRef, useState } from 'react';
import { CADENA_BASE } from '@panal/sdk';
import { BASE_ENABLED, CADENA_PRINCIPAL, CADENA_SECUNDARIA, CADENAS_DE_PANAL, explorerTxEn, nombreDeCadena } from '@/contracts/config';
import Hoja, { Boton, Fila, Nota, Tarjeta } from '~/componentes/Hoja';
import Icono from '~/componentes/Icono';
import { Acciones, Cifra, ElegirRed, Problema } from '~/componentes/PiezasDeHoja';
import VistoBueno, { Cargando } from '~/componentes/VistoBueno';
import { pegar } from '~/lib/wallets';
import { cuentaDe } from '~/lib/llavero';
import type { Llave, WalletGuardada } from '~/lib/llavero';
import { maximo, monedaEnvio, monedasEnvioEn, nativaDeEnvio, revisar } from '@/lib/envio';
import type { Moneda } from '@/lib/envio';
import { enviar, esperar } from '~/lib/enviar';
import PagoEnviado from '~/componentes/PagoEnviado';
import { usePagoEnMarcha } from '@/hooks/usePagoEnMarcha';
import { TxNoAparece } from '@/lib/esperarRecibo';
import { claveDeEnvio, leerEnCurso } from '@/lib/pagosEnCurso';
import { vibrar } from '~/lib/tacto';
import type { Par } from '~/lib/usarSaldos';
import { conDecimales } from '~/lib/usarSaldos';
import { exacto, troceada } from '~/lib/formato';
import type { Textos } from '~/i18n/idiomas';
import { unidadesParaEscribir } from '@/lib/importeEscrito';

/**
 * Mandar dinero desde una wallet del llavero.
 *
 * Dos pasos, y el segundo no es un adorno. En el resto de la app quien enseña
 * lo que se firma es la wallet de la persona, que se abre encima con su propia
 * pantalla. Aquí la clave está dentro y no se abre nada: si esta hoja no
 * enseña la dirección ENTERA antes de firmar, no la enseña nadie. Por eso el
 * paso de confirmar existe y por eso el destino va sin recortar.
 *
 * Las pegas se calculan en `lib/envio.ts` y se enseñan mientras se escribe, no
 * al pulsar. Enterarse de que falta MON para la comisión después de firmar es
 * enterarse cuando ya da igual.
 */
export default function HojaEnviar({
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
  /**
   * Por qué red sale: Monad o Base. La principal, salvo que esta wallet no
   * tenga nada allí y sí en la otra: abrir en una cadena vacía haría pensar
   * que el dinero se ha ido.
   */
  const sinNadaEnBase = !saldos.base || (saldos.base.eth === 0n && saldos.base.usdc === 0n);
  const sinNadaEn = (c: number): boolean => (c === CADENA_BASE ? sinNadaEnBase : saldos.mon === 0n);
  const [cadena, setCadena] = useState<number>(
    BASE_ENABLED && CADENA_SECUNDARIA !== null && sinNadaEn(CADENA_PRINCIPAL) && !sinNadaEn(CADENA_SECUNDARIA)
      ? CADENA_SECUNDARIA
      : CADENA_PRINCIPAL,
  );
  const enBase = cadena === CADENA_BASE;
  const nativa = nativaDeEnvio(cadena);
  const [monedaElegida, setMoneda] = useState<Moneda>(nativa);
  // Una moneda de la otra red no vale en esta: al cambiar, la nativa.
  const moneda: Moneda = monedasEnvioEn(cadena).some((m) => m.simbolo === monedaElegida) ? monedaElegida : nativa;
  const [destino, setDestino] = useState('');
  const [importe, setImporte] = useState('');
  const [paso, setPaso] = useState<'escribir' | 'confirmar' | 'yendo' | 'hecho'>('escribir');
  const [hash, setHash] = useState<`0x${string}` | null>(null);
  const [pega, setPega] = useState<string | null>(null);
  const firmando = useRef(false);

  /** El saldo de cada moneda, y las que se ofrecen: MON y $PANAL siempre, las estables si hay. */
  const saldoDe = (m: Moneda): bigint =>
    enBase
      ? m === 'ETH'
        ? (saldos.base?.eth ?? 0n)
        : m === 'USDC'
          ? (saldos.base?.usdc ?? 0n)
          : 0n
      : m === 'MON'
        ? saldos.mon
        : m === '$PANAL'
          ? saldos.panal
          : (saldos.estables.find((e) => e.simbolo === m)?.valor ?? 0n);
  /** El de la nativa de esta red, que paga el gas. */
  const saldoNativa = enBase ? (saldos.base?.eth ?? 0n) : saldos.mon;
  const ofrecidas = enBase
    ? monedasEnvioEn(cadena).map((m) => m.simbolo)
    : monedasEnvioEn(cadena)
        .map((m) => m.simbolo)
        .filter((m) => m === 'MON' || m === '$PANAL' || saldoDe(m) > 0n);
  const saldo = saldoDe(moneda);
  const { decimales } = monedaEnvio(moneda, cadena);

  const chequeo = revisar({
    moneda,
    importe,
    destino,
    mio: wallet.direccion,
    saldoMon: saldoNativa,
    saldo,
    cadena,
  });

  /**
   * El último envío de esta wallet que la red todavía no ha confirmado. Si se
   * repasa OTRA VEZ el mismo —moneda, cantidad y destino—, no se deja firmar:
   * quien vio «sin red» y vuelve a intentarlo lo mandaría dos veces.
   */
  const pendiente = usePagoEnMarcha(claveDeEnvio(cadena, wallet.direccion));
  const que = `${moneda}:${chequeo.wei}:${destino.trim().toLowerCase()}`;
  const repetido = pendiente.enCurso?.que === que;
  /** Espera el envío apuntado. `true` si salió bien, `false` si se revirtió, `null` si no se sabe. */
  const seguir = async (enCadena: number): Promise<boolean | null> => {
    const e = leerEnCurso(claveDeEnvio(enCadena, wallet.direccion));
    if (!e) return null;
    pendiente.volverAMirar();
    try {
      const bien = await esperar(e.tx, e.cadena, e.ts);
      // Solo si sigue siendo ese: entre medias pudo salir otro.
      if (leerEnCurso(claveDeEnvio(enCadena, wallet.direccion))?.tx === e.tx) pendiente.olvidar();
      return bien;
    } catch (err) {
      if (err instanceof TxNoAparece) pendiente.noAparecio();
      return null;
    }
  };
  // Uno de antes de abrir la hoja: se sigue mirando por si ya entró.
  const visto = useRef('');
  useEffect(() => {
    const clave = claveDeEnvio(cadena, wallet.direccion);
    if (visto.current === clave || paso === 'yendo') return;
    visto.current = clave;
    if (leerEnCurso(clave)) void seguir(cadena);
    // Al abrir y al cambiar de red.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cadena]);

  const alPegar = async (): Promise<void> => {
    const texto = await pegar();
    if (texto) {
      setDestino(texto);
      setPega(null);
      return;
    }
    // Antes esto era un `catch` vacío: el botón no hacía NADA y no decía por
    // qué, justo donde se teclea a mano una dirección de 42 caracteres. Si el
    // portapapeles está vacío o el sistema no lo suelta, se dice.
    setPega(T.enviar.nadaQuePegar);
  };

  const alTodo = (): void => {
    const m = maximo(moneda, saldoNativa, saldo, cadena);
    // Con la coma, que es lo que la casilla acepta y lo que se lee en español.
    setImporte(unidadesParaEscribir(m, decimales));
  };

  const alFirmar = async (): Promise<void> => {
    if (firmando.current || repetido) return;
    firmando.current = true;
    setPaso('yendo');
    setPega(null);
    const cuenta = await cuentaDe(llave, wallet.id);
    const r = await enviar({
      cuenta,
      moneda,
      wei: chequeo.wei,
      destino: destino.trim() as `0x${string}`,
      cadena,
    });
    firmando.current = false;
    if (!r.ok) {
      setPega(T.pegas[r.pega]);
      setPaso('confirmar');
      return;
    }
    setHash(r.hash);
    // Desde aquí está mandada: si la hoja se cierra o la red falla, queda
    // apuntada y no se ofrece repetirla.
    pendiente.apuntar({ tx: r.hash, cadena, que });
    const bien = await seguir(cadena);
    if (bien === null) {
      // La red contesta que no la conoce: se vuelve a la hoja, que lo dice.
      setPaso('confirmar');
      return;
    }
    vibrar(bien ? 'exito' : 'error');
    if (!bien) {
      setPega(T.enviar.revertida);
      setPaso('confirmar');
      return;
    }
    setPaso('hecho');
    onHecho();
  };

  /* ── ya está mandada ───────────────────────────────────────────────────── */

  if (paso === 'hecho' || paso === 'yendo') {
    return (
      <Hoja
        abierta
        titulo={paso === 'hecho' ? T.enviar.mandado : T.enviar.mandando}
        onCerrar={onCerrar}
        // Con la transacción ya mandada y tardando, se puede cerrar: queda apuntada.
        bloqueada={paso === 'yendo' && !(hash && pendiente.tarda)}
      >
        <div className="flex flex-col items-center py-6">
          {paso === 'hecho' ? <VistoBueno /> : <Cargando tamano={64} color="#A894FF" />}
          <p className={`max-w-full break-words text-center font-display text-[30px] font-semibold leading-tight -tracking-[0.02em] ${paso === 'hecho' ? '' : 'mt-5'}`}>
            {exacto(chequeo.wei, decimales)} <span className="text-[17px] text-ink-2">{moneda}</span>
          </p>
          <p className="mt-2 text-[13px] text-ink-2">{T.enviar.a(corta(destino.trim()))}</p>
        </div>

        {hash && (
          <a
            href={explorerTxEn(cadena, hash)}
            target="_blank"
            rel="noreferrer"
            className="pulsable boton boton-linea boton-grande"
          >
            <Icono nombre="fuera" tamano={16} color="#CBC6DF" />
            {T.comun.verEnElExplorador}
          </a>
        )}

        {paso === 'hecho' && (
          <Acciones>
            <Boton onClick={onCerrar}>{T.comun.listo}</Boton>
          </Acciones>
        )}
        {paso === 'yendo' && (
          <Nota>{pendiente.tarda ? T.enCurso.tarda : T.enviar.noCierres}</Nota>
        )}
      </Hoja>
    );
  }

  /* ── confirmar ─────────────────────────────────────────────────────────── */

  if (paso === 'confirmar') {
    return (
      <Hoja abierta titulo={T.enviar.repasa} onCerrar={onCerrar}>
        {/* Sin redondear: lo que se lee aquí es exactamente lo que se firma. */}
        <Cifra importe={exacto(chequeo.wei, decimales)} simbolo={moneda}>
          <p className="mt-1 max-w-[330px] text-pretty text-[13.5px] leading-[1.55] text-ink-2">{T.enviar.repasaTexto}</p>
        </Cifra>

        <div className="tarjeta-monad mt-3 p-4">
          <p className="text-[13px] font-semibold">{T.enviar.aEstaDireccion}</p>
          <p className="seleccionable mt-2 font-mono text-[14.5px] leading-[1.75] tracking-[0.02em]">
            {troceada(destino.trim())}
          </p>
        </div>

        <Tarjeta>
          <Fila etiqueta={T.enviar.desde} pie={wallet.nombre} valor={corta(wallet.direccion)} />
          <Fila etiqueta={T.enviar.red} valor={nombreDeCadena(cadena)} />
          <Fila etiqueta={T.enviar.comision} pie={T.enviar.comisionPie} valor={T.enviar.enNativa(nativa)} />
        </Tarjeta>

        <Nota tono="miel">{T.enviar.sinVuelta}</Nota>

        {pega && <Problema>{pega}</Problema>}
        {repetido && (
          <PagoEnviado
            pago={pendiente}
            titulo={T.enviar.yaMandado}
            texto={T.enviar.yaMandadoTexto}
            alVolverAMirar={() => void seguir(cadena)}
            className="mt-3.5"
            T={T}
          />
        )}

        <Acciones>
            <Boton variante="secundario" onClick={() => setPaso('escribir')}>
              {T.comun.atras}
            </Boton>
            <Boton onClick={() => void alFirmar()} disabled={repetido}>
              {T.enviar.firmar}
            </Boton>
        </Acciones>
      </Hoja>
    );
  }

  /* ── escribir ──────────────────────────────────────────────────────────── */

  return (
    <Hoja abierta titulo={T.enviar.titulo(wallet.nombre)} onCerrar={onCerrar}>
      {/* Cuánto, en grande: es lo que se viene a decidir. */}
      <div className="campo mt-2 px-4 pb-3.5 pt-2.5">
        <div className="flex items-center gap-3">
          <input
            value={importe}
            onChange={(e) => setImporte(e.target.value)}
            inputMode="decimal"
            placeholder="0"
            aria-label={T.enviar.cuanto}
            className="min-w-0 grow bg-transparent py-1 font-display text-[36px] font-semibold -tracking-[0.03em] outline-none"
          />
          <button type="button" onClick={alTodo} className="pulsable boton boton-violeta boton-chico shrink-0">
            {T.enviar.todo}
          </button>
        </div>
        <p className="mt-0.5 text-[12.5px] text-ink-3">{T.enviar.tienes(conDecimales(saldo, decimales), moneda)}</p>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2" role="radiogroup" aria-label={T.enviar.cantidad}>
        {ofrecidas.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={moneda === m}
            onClick={() => setMoneda(m)}
            className={`pulsable tocable grow rounded-full border px-3 text-[14px] font-semibold ${moneda === m ? 'opcion-puesta' : 'opcion'}`}
          >
            {m}
          </button>
        ))}
      </div>

      {CADENAS_DE_PANAL.length > 1 && (
        <ElegirRed
          className="mt-5"
          cadenas={CADENAS_DE_PANAL}
          valor={cadena}
          etiqueta={T.enviar.porQueRed}
          onElegir={(c) => {
            setCadena(c);
            setImporte('');
          }}
        />
      )}

      <label className="etiqueta mt-5" htmlFor="enviar-a">
        {T.enviar.aQuien}
      </label>
      <div className="campo mt-2 flex items-center gap-2 py-1.5 pl-4 pr-1.5">
        <input
          id="enviar-a"
          value={destino}
          onChange={(e) => setDestino(e.target.value)}
          placeholder="0x…"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="min-w-0 grow bg-transparent py-2 font-mono text-[14px] outline-none"
        />
        <button type="button" onClick={() => void alPegar()} className="pulsable boton boton-linea boton-chico shrink-0">
          {T.enviar.pegar}
        </button>
      </div>

      {/* La pega aparece mientras se escribe, y solo cuando ya hay algo que
          juzgar: gritarle «falta la dirección» a una casilla vacía que acabas
          de abrir no ayuda a nadie. */}
      {(destino.trim() || importe.trim()) && chequeo.pega && (
        <p className="aparecer mt-3 text-[13px] leading-[1.5] text-[#F0A081]">
          {chequeo.pega === 'no-hay-tanto'
            ? T.pegas['no-hay-tanto'](moneda)
            : chequeo.pega === 'deja-gas'
              ? T.enviar.dejaGas(nativa)
              : chequeo.pega === 'sin-mon-para-gas'
                ? T.enviar.sinGas(nativa, nombreDeCadena(cadena))
                : T.pegas[chequeo.pega]}
        </p>
      )}
      {chequeo.aviso && <Nota tono="miel">{T.enviar.pocoGas(nativa)}</Nota>}

      {moneda === nativa && (
        <p className="mt-3 text-[12px] leading-[1.5] text-ink-3">{T.enviar.todoPieDe(nativa)}</p>
      )}

      <Acciones>
        <Boton onClick={() => setPaso('confirmar')} disabled={!chequeo.ok}>
          {T.enviar.continuar}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

function corta(dir: string): string {
  return dir.length > 12 ? `${dir.slice(0, 8)}…${dir.slice(-6)}` : dir;
}
