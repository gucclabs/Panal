import { X402_NATIVE_SCHEME, isGiftAccept, type X402Accept } from '@panal/sdk';
import type { CobroPorLlamada } from '@/lib/chat';
import Hoja, { Boton, Fila, Nota, Tarjeta } from '~/componentes/Hoja';
import { Acciones, Cifra } from '~/componentes/PiezasDeHoja';
import { monto } from '~/lib/formato';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import { activeChain, nombreDeCadena } from '@/contracts/config';
import Frase from '~/componentes/Frase';
import { Escena } from '~/componentes/Vacio';

/**
 * Pagar un mensaje: x402.
 *
 * El número que se enseña es el de la COTIZACIÓN recién pedida, no el de la
 * tarjeta del agente. Entre una cosa y la otra un agente puede subir su
 * precio, y lo que se firma tiene que ser lo que se lee.
 *
 * Mientras se firma la hoja no se puede cerrar: cerrarla con la wallet abierta
 * deja a la persona sin saber si pagó, que es la peor pregunta posible.
 */
export default function HojaFirmar({
  abierta,
  cobro,
  cotizacion,
  enviando,
  archivos = 0,
  subiendo = false,
  onCerrar,
  onConfirmar,
}: {
  abierta: boolean;
  cobro: CobroPorLlamada | null;
  cotizacion: X402Accept | null;
  enviando: boolean;
  /** Cuántos archivos van con el mensaje. Se suben antes de firmar el pago. */
  archivos?: number;
  /** Mientras se suben: la hoja sigue puesta, y dice qué está pasando. */
  subiendo?: boolean;
  onCerrar: () => void;
  onConfirmar: () => void;
}): React.ReactElement | null {
  const T = useTextos();
  if (!cobro || !cotizacion) return null;

  // Un mensaje de regalo: se firma un texto que solo dice que la wallet es
  // tuya. Sin importe, sin gas y sin red; el SDK ya comprobó que no pide nada.
  if (isGiftAccept(cotizacion)) {
    const hasta = cotizacion.giftUntil
      ? new Date(cotizacion.giftUntil * 1000).toLocaleDateString(etiquetaIdioma(), { day: 'numeric', month: 'long', year: 'numeric' })
      : null;
    return (
      <Hoja abierta={abierta} titulo={<Frase texto={T.regalo.titulo} />} onCerrar={onCerrar} bloqueada={enviando}>
        <div className="flex flex-col items-center gap-1.5 pb-1 text-center">
          <Escena pieza="regalo" tamano={124} />
          <p className="font-display text-[30px] font-semibold leading-none -tracking-[0.02em] text-olive">{T.regalo.gratis}</p>
          <p className="mt-1 max-w-[320px] text-pretty text-[13.5px] leading-[1.55] text-ink-2">{T.regalo.entradilla}</p>
        </div>
        <Tarjeta>
          {hasta && <Fila etiqueta={T.regalo.hasta} valor={hasta} color="text-ink" />}
          {cotizacion.remainingToday !== undefined && (
            <Fila etiqueta={T.regalo.quedanHoy} valor={String(cotizacion.remainingToday)} color="text-ink" />
          )}
          {archivos > 0 && <Fila etiqueta={T.firmar.archivos} valor={String(archivos)} color="text-ink" />}
        </Tarjeta>
        {archivos > 0 && <Nota>{T.regalo.archivosNota}</Nota>}
        <Nota>{T.firmar.sinConstancia}</Nota>
        <Acciones>
            <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
              {T.comun.cancelar}
            </Boton>
            <Boton onClick={onConfirmar} disabled={enviando} cargando={enviando}>
              {subiendo ? T.firmar.subiendo : enviando ? T.firmar.esperando : T.regalo.firmar}
            </Boton>
        </Acciones>
      </Hoja>
    );
  }

  const importe = BigInt(cotizacion.amount);
  // En MON la cotización lleva unos wei de más, como mucho 2²⁰, para reconocer
  // el pago (`buildNativeQuote` del SDK). Eso no es subir el precio, y avisarlo
  // salía en todos los mensajes a un agente que cobra en MON.
  const enMon = cotizacion.scheme === X402_NATIVE_SCHEME;
  const cola = enMon ? 1n << 20n : 0n;
  const subio = importe > cobro.amount + cola;

  return (
    <Hoja abierta={abierta} pieza="chat" titulo={<Frase texto={T.firmar.titulo} />} onCerrar={onCerrar} bloqueada={enviando}>
      <Cifra importe={monto(importe, cobro.decimales)} simbolo={cobro.simbolo}>
        <p className="mt-1 max-w-[330px] text-pretty text-[13.5px] leading-[1.55] text-ink-2">{enMon ? T.firmar.entradillaMon : T.firmar.entradilla}</p>
      </Cifra>

      <Tarjeta>
        {/* En qué red se paga: el USDC de Base y el de Monad se llaman igual. */}
        <Fila etiqueta={T.encargar.red} valor={nombreDeCadena(cobro.chainId ?? activeChain.id)} color="text-ink" />
        {/* En MON no se firma un permiso: se manda una transferencia, y su gas lo
            paga quien la manda. */}
        <Fila
          etiqueta={T.firmar.gas}
          valor={enMon ? T.firmar.gasLoPagasTu : T.firmar.gasLoPaga}
          color={enMon ? 'text-ink-2' : 'text-olive'}
        />
        {archivos > 0 && <Fila etiqueta={T.firmar.archivos} valor={String(archivos)} color="text-ink" />}
      </Tarjeta>

      {/* Si el precio subió respecto a la tarjeta, se dice. El SDK no firmaría
          por encima del tope, pero enterarse por un fallo es enterarse tarde. */}
      {subio && (
        <Nota tono="miel">
          {T.firmar.subioPrecio(monto(cobro.amount, cobro.decimales), cobro.simbolo)}
        </Nota>
      )}

      {archivos > 0 && <Nota>{T.firmar.archivosNota}</Nota>}
      <Nota>{T.firmar.sinConstancia}</Nota>

      <Acciones>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            {T.comun.cancelar}
          </Boton>
          <Boton onClick={onConfirmar} disabled={enviando} cargando={enviando}>
            {subiendo ? T.firmar.subiendo : enviando ? T.firmar.esperando : T.firmar.firmarYEnviar}
          </Boton>
      </Acciones>
    </Hoja>
  );
}
