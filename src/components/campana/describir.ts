/**
 * Las palabras de cada aviso: qué dibujo, qué título, qué texto y a qué página de
 * la web lleva. Lo que ha pasado lo decide `lib/campana.ts`. Lo usa también la
 * app, con sus textos y sus propias pantallas (movil/src/lib/campana.ts).
 */

import { formatUnits } from 'viem';
import type { NombreDePieza } from '@/components/piezas/Pieza';
import { decimalesDeSimbolo } from '@/contracts/config';
import type { Campana } from '@/hooks/useCampana';
import type { AvisoDeCampana, MotivoDeEncargo } from '@/lib/campana';
import { textoDeAnuncio, tituloLiso, type Anuncio } from '@/lib/anuncios';
import { etiquetaTarea } from '@/lib/escrow';
import type { IdDeLogro } from '@/lib/recompensas';
import { diasLegibles } from '@/lib/tratos';
import { rutaDelEncargo } from '@/lib/rutasDelPanel';

/** La `t` de la web o la de la app. */
export type Traducir = (clave: string, datos?: Record<string, unknown>) => string;

/** Los dibujos que están en la web y también dentro de la app. */
export type DibujoDeAviso = Extract<
  NombreDePieza,
  'agente' | 'cancelado' | 'chat' | 'disputa' | 'entrega' | 'escudo' | 'pago' | 'persona' | 'plazo' | 'red' | 'trato' | Anuncio['pieza']
>;

export interface AvisoDescrito {
  pieza: DibujoDeAviso;
  rotulo: string;
  titulo: string;
  texto: string;
  ruta: string;
  /** El botón de los que piden hacer algo. */
  boton?: string;
  /** Ver lo que te entregaron: el verde lechuga de la casa. */
  entrega?: boolean;
}

export const DIBUJO_DE_LOGRO: Record<IdDeLogro, DibujoDeAviso> = {
  'primer-encargo': 'entrega',
  'tres-agentes': 'agente',
  'primer-trato': 'trato',
  'cinco-encargos': 'pago',
  'dos-redes': 'red',
  'primer-cobro': 'persona',
  'diez-sin-disputa': 'escudo',
};

const DIBUJO_DE_ENCARGO: Record<MotivoDeEncargo, DibujoDeAviso> = {
  aceptado: 'plazo',
  entregado: 'entrega',
  liberado: 'pago',
  devuelto: 'cancelado',
  encargo: 'agente',
  cobrado: 'pago',
  cancelado: 'cancelado',
  disputa: 'disputa',
  resuelta: 'disputa',
  acuerdo: 'trato',
};

const DIBUJO_DE_TRATO = { oferta: 'trato', aceptado: 'trato', cancelado: 'cancelado' } as const;
const CLAVE_DE_TRATO = { oferta: 'tratoOferta', aceptado: 'tratoAceptado', cancelado: 'tratoCancelado' } as const;

/** «35 USDC», con los decimales y los puntos del idioma. */
function importe(cantidad: string, moneda: string, idioma: string): string {
  return `${new Intl.NumberFormat(idioma, { maximumFractionDigits: 6 }).format(Number(cantidad))}\u00a0${moneda}`;
}

export function diaLegible(ms: number, idioma: string): string {
  return new Date(ms).toLocaleDateString(idioma, { day: 'numeric', month: 'long' });
}

const corta = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;

export function describir(a: AvisoDeCampana, t: Traducir, idioma: string, c: Pick<Campana, 'nombreDe' | 'revisarHasta'>): AvisoDescrito {
  const quien = (w: string | null) => c.nombreDe(w) ?? (w ? corta(w) : 'Panal');
  switch (a.tipo) {
    case 'encargo': {
      const e = a.encargo;
      const hasta = a.motivo === 'entregado' ? c.revisarHasta(e.id) : null;
      const datos = {
        n: etiquetaTarea(BigInt(e.id)),
        quien: quien(a.otra),
        importe: importe(formatUnits(e.importe, decimalesDeSimbolo(e.moneda)), e.moneda, idioma),
        dia: hasta !== null ? diaLegible(hasta, idioma) : '',
      };
      return {
        pieza: DIBUJO_DE_ENCARGO[a.motivo],
        rotulo: t(a.rol === 'cliente' ? 'campana.rotulo.encargo' : 'campana.rotulo.trabajo'),
        titulo: t(`campana.aviso.${a.motivo}.t`, datos),
        texto: t(hasta !== null ? 'campana.aviso.entregado.xHasta' : `campana.aviso.${a.motivo}.x`, datos),
        // Lo cobrado se retira en «Pagos»; lo demás, ese encargo, y no la lista.
        ruta: a.motivo === 'cobrado' ? '/dashboard#pagos' : rutaDelEncargo(e.id, a.motivo === 'entregado' ? 'entrega' : undefined),
        ...(a.motivo === 'entregado'
          ? { boton: t('campana.boton.entrega'), entrega: true }
          : a.motivo === 'encargo' || a.motivo === 'disputa'
            ? { boton: t('campana.boton.encargo') }
            : {}),
      };
    }
    case 'trato': {
      const clave = CLAVE_DE_TRATO[a.motivo];
      const datos = { importe: a.importe ? importe(a.importe.cantidad, a.importe.moneda, idioma) : '' };
      return {
        pieza: DIBUJO_DE_TRATO[a.motivo],
        rotulo: t('campana.rotulo.trato'),
        titulo: t(`campana.aviso.${clave}.t`, datos),
        texto: t(`campana.aviso.${clave}.x`),
        ruta: `/trato/${a.trato}`,
        ...(a.motivo === 'cancelado' ? {} : { boton: t('campana.boton.trato') }),
      };
    }
    case 'mensaje':
      return {
        pieza: 'chat',
        rotulo: t('campana.rotulo.mensaje'),
        titulo: t('campana.aviso.mensaje.t', { quien: quien(a.otra) }),
        texto: t('campana.aviso.mensaje.x', { n: etiquetaTarea(BigInt(a.encargo)) }),
        ruta: rutaDelEncargo(a.encargo, 'conversacion'),
        boton: t('campana.boton.mensaje'),
      };
    case 'anuncio': {
      const x = textoDeAnuncio(a.anuncio, idioma);
      return {
        pieza: a.anuncio.pieza,
        rotulo: t(a.anuncio.clase === 'evento' ? 'campana.rotulo.evento' : 'campana.rotulo.panal'),
        titulo: tituloLiso(x),
        texto: a.motivo === 'acaba' ? t('campana.aviso.anuncioAcaba') : x.aviso,
        ruta: a.anuncio.enlace,
        ...(a.anuncio.clase === 'evento' ? { boton: x.boton } : {}),
      };
    }
    case 'regalo': {
      const clave = a.motivo === 'acaba' ? 'regaloAcaba' : 'regalo';
      const datos = {
        quien: a.regalo.nombre || quien(a.regalo.agente),
        dias: diasLegibles(a.regalo.dias, idioma),
        dia: diaLegible(a.regalo.hasta, idioma),
        porDia: a.regalo.porDia,
      };
      return {
        pieza: 'chat',
        rotulo: t('campana.rotulo.regalo'),
        titulo: t(`campana.aviso.${clave}.t`, datos),
        texto: t(`campana.aviso.${clave}.x`, datos),
        ruta: `/chat/onchain-${a.regalo.agente}`,
        boton: t('campana.boton.chat'),
      };
    }
    case 'logro':
      return {
        pieza: DIBUJO_DE_LOGRO[a.logro],
        rotulo: t('campana.rotulo.logro'),
        titulo: t('campana.aviso.logro', { logro: t(`campana.logro.${a.logro}.n`) }),
        texto: t(`campana.logro.${a.logro}.x`),
        ruta: '/novedades#recompensas',
      };
  }
}

/** «ahora», «hace 5 min», «hace 3 h», y después el día. */
export function haceCuanto(cuando: number, ahora: number, t: Traducir, idioma: string): string {
  const min = Math.max(0, Math.round((ahora - cuando) / 60_000));
  if (min < 1) return t('chat.inbox.now');
  if (min < 60) return t('chat.inbox.minutes', { n: min });
  const h = Math.round(min / 60);
  if (h < 24) return t('chat.inbox.hours', { n: h });
  return new Date(cuando).toLocaleDateString(idioma, { day: 'numeric', month: 'short' });
}
