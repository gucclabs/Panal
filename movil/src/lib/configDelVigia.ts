/**
 * Lo que se le deja escrito al vigía (`Vigia.java`), y nada más de lo que
 * necesita: ni el texto de un encargo ni una clave pasan por aquí.
 *
 * Sin React ni Capacitor: lo prueba `test/vigia.test.mjs`.
 */
import { describir, type Traducir } from '@/components/campana/describir';
import { decimalesDeSimbolo } from '@/contracts/config';
import type { EncargoDelIndice, Preferencias } from '@/lib/campana';
import { diasQueDa, type RegaloDeChat, type RegalosDeUnAgente } from '@/lib/recompensas';
import { diasLegibles } from '@/lib/tratos';
import type { Vigilada } from '@/lib/vigia';
import type { Textos } from '~/i18n/idiomas';

/** Los motivos de un encargo que se cuentan en la persiana. */
const MOTIVOS = ['aceptado', 'entregado', 'liberado', 'devuelto', 'encargo', 'cobrado', 'cancelado', 'disputa', 'resuelta', 'acuerdo'] as const;

export interface DatosDelVigia {
  yo: string | null;
  /** Si hacer el trabajo depende de que esta persona mire: recibe en su buzón, no en un servidor. */
  dependeDeMi: boolean;
  cerrada: boolean;
  preferencias: Preferencias;
  /** La app de Play: no se compra, así que ni eventos ni chat de regalo. */
  sinPagos: boolean;
  idioma: string;
  etiqueta: string;
  encargos: readonly EncargoDelIndice[];
  conversaciones: readonly Vigilada[];
  regalos: readonly RegaloDeChat[];
  regaloDe: (wallet: string) => RegalosDeUnAgente | null;
  nombreDe: (wallet: string | null) => string | null;
}

const DIA = 86_400_000;

export function configDelVigia(d: DatosDelVigia, T: Textos, t: Traducir): string {
  const C = T.campana;
  const mios = d.encargos.filter((e) => e.cliente === d.yo || e.trabajador === d.yo);

  // Cómo se llama la otra parte de cada encargo reciente: los agentes del mercado.
  const nombres: Record<string, string> = {};
  for (const e of mios.slice(0, 60)) {
    const otra = e.cliente === d.yo ? e.trabajador : e.cliente;
    const nombre = d.nombreDe(otra);
    if (otra && nombre) nombres[otra] = nombre;
  }

  // Lo que dará cada encargo en marcha cuando se pague (solo los del escrow V3).
  const regalos: Record<string, { dias: number; porDia: number; enPalabras: string }> = {};
  for (const e of mios) {
    if (e.cliente !== d.yo || !e.trabajador || BigInt(e.id) < 1_000_000_000n || (e.estado !== 'open' && e.estado !== 'delivered')) continue;
    const ficha = d.regaloDe(e.trabajador);
    const da = ficha ? diasQueDa(ficha, e.creado * 1000) : null;
    if (da) regalos[e.id] = { ...da, enPalabras: diasLegibles(da.dias, d.etiqueta) };
  }

  // Los chats de regalo que se acaban: se sabe el día, así que van ya escritos.
  const pendientes = d.regalos
    .filter((r) => r.dias > 3)
    .map((r) => {
      const cuando = r.hasta - 2 * DIA;
      const x = describir(
        { id: '', clase: 'recompensas', cuando, tipo: 'regalo', motivo: 'acaba', regalo: r },
        t,
        d.etiqueta,
        { nombreDe: d.nombreDe, revisarHasta: () => null },
      );
      return { id: `regalo:${r.agente}:${r.encargo}:acaba`, clase: 'recompensas', cuando, t: x.titulo, x: x.texto, ruta: `/chat/${r.agente}` };
    });

  const p = d.preferencias;
  return JSON.stringify({
    v: 1,
    cerrada: d.cerrada,
    yo: d.yo,
    dependeDeMi: d.dependeDeMi,
    clases: { ...p, eventos: p.eventos && !d.sinPagos, recompensas: p.recompensas && !d.sinPagos },
    idioma: d.idioma,
    etiqueta: d.etiqueta,
    decimales: Object.fromEntries([...new Set(['MON', 'ETH', 'USDC', '$PANAL', ...mios.map((e) => e.moneda)])].filter(Boolean).map((m) => [m, decimalesDeSimbolo(m)])),
    conversaciones: d.conversaciones.map((c) => ({ encargo: c.encargo, testigo: c.testigo, visto: c.visto })),
    nombres,
    regalos,
    pendientes,
    textos: {
      ...Object.fromEntries(MOTIVOS.map((m) => [m, { t: C.aviso[m].t, x: C.aviso[m].x }])),
      mensaje: C.aviso.mensaje,
      regalo: C.aviso.regalo,
      ultimoDia: C.aviso.anuncioAcaba,
    },
    canales: Object.fromEntries((['dinero', 'mensajes', 'eventos', 'recompensas', 'panal'] as const).map((c) => [c, C.clases[c].n])),
  });
}
