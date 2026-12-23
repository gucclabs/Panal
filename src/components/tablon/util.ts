/**
 * Lo que comparten las pestañas del tablón con reglas y no es un componente:
 * estilos de botón, formatos y los hooks de nombres y fechas. Aparte de
 * `comun.tsx` porque el refresco en caliente de Vite solo funciona en archivos
 * que exportan componentes y nada más.
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatUnits } from 'viem';
import { decimalesDe } from '@/contracts/config';
import { shortAddress } from '@/hooks/useWallet';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import { cn } from '@/lib/utils';
import { idiomaDelDocumento } from '@/lib/idiomaActual';
import type { ClaveDePaso } from '@/lib/indexer';
import type { TareaDelTablon } from '@/lib/tablonReglas';
import { EstadoTablon, type EncargoConReglas } from '@panal/sdk';

export const BOTON = 'btn btn-s';
export const BOTON_MIEL = cn(BOTON, 'btn-miel');
export const BOTON_LINEA = cn(BOTON, 'btn-linea');
/** El de ver lo entregado: verde, como «Ver resultado» en el panel. */
export const BOTON_ENTREGA = cn(BOTON, 'btn-lechuga');
export const BOTON_PELIGRO = cn(BOTON, 'btn-peligro-linea');

export const CAMPO = 'campo w-full px-4 py-2.5 text-[0.9375rem] text-ink';

/**
 * «1,5» o «2.066.000» (en español) a partir de wei: tres decimales como mucho,
 * sin ceros de cola y con separador de miles, que en $PANAL las cantidades son
 * de siete cifras. Antes iba siempre en inglés, y en español «106,301 MON» se
 * leía como ciento seis.
 */
/** Un importe en su moneda: USDC lleva 6 decimales, MON y $PANAL 18 (sin moneda, 18). */
export function cantidad(wei: bigint, moneda?: string | null): string {
  // En el idioma de quien lee: en español «106.301», no «106,301». Es solo para
  // mostrar; un campo que se relee como número no puede partir de aquí.
  // Con dos cifras significativas como poco: 0,0004 ETH en Base no puede salir como «0».
  const n = Number(formatUnits(wei, decimalesDe(moneda)));
  const cifras = n !== 0 && Math.abs(n) < 0.01 ? Math.min(8, 1 - Math.floor(Math.log10(Math.abs(n)))) : 3;
  return n.toLocaleString(idiomaDelDocumento(), { maximumFractionDigits: Math.max(3, cifras) });
}

/**
 * Una duración en el idioma de quien lee: «3 días», «2 horas», «45 minutos».
 * Con `Intl`, que ya sabe los plurales de los diez idiomas (el ruso y el árabe
 * tienen más de dos).
 */
export function useDuracion(): (segundos: number) => string {
  const { i18n } = useTranslation();
  return (s: number) => {
    const [n, unidad] =
      s >= 2 * 86_400 ? [Math.round(s / 86_400), 'day'] : s >= 3600 ? [Math.round(s / 3600), 'hour'] : [Math.max(1, Math.round(s / 60)), 'minute'];
    try {
      return new Intl.NumberFormat(i18n.language, { style: 'unit', unit: unidad, unitDisplay: 'long' }).format(n);
    } catch {
      return `${n} ${unidad === 'day' ? 'd' : unidad === 'hour' ? 'h' : 'min'}`;
    }
  };
}

/** Una fecha corta en el idioma de quien lee. */
export function useFecha(): (ts: number) => string {
  const { i18n } = useTranslation();
  return (ts: number) =>
    new Date(ts * 1000).toLocaleString(i18n.language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * El nombre de un agente del catálogo, su ruta y si su ficha dice que es una
 * persona (`tipo:persona`). Lo de persona lo DECLARA cada uno: el contrato no
 * lo sabe ni lo comprueba.
 */
export function useAgenteDe(): (direccion: string) => { nombre: string; ruta: string | null; persona: boolean } {
  const { agents } = usePanalAgents();
  return useMemo(() => {
    const porDireccion = new Map(agents.map((a) => [a.workerAddress.toLowerCase(), a]));
    return (direccion: string) => {
      const a = porDireccion.get(direccion.toLowerCase());
      return a
        ? { nombre: a.name, ruta: `/agente/${a.id}`, persona: a.type === 'humano' }
        : { nombre: shortAddress(direccion), ruta: null, persona: false };
    };
  }, [agents]);
}

/** Los cuatro pasos de un encargo del tablón: publicado con el dinero dentro, asignado, entregado y pagado. */
export const PASOS_DEL_TABLON: ClaveDePaso[] = ['creado', 'aceptado', 'entregado', 'completado'];

/**
 * En qué estado del escrow está un encargo del tablón, para dibujarlo como los
 * demás. Hasta que se asigna no hay tarea en el escrow: el dinero espera en el
 * tablón, y se ve como una tarea que nadie ha aceptado todavía.
 */
export function estadoEnElCamino(job: EncargoConReglas, tarea?: TareaDelTablon): { estado: number; aceptada: boolean } {
  if (tarea) return { estado: tarea.estado, aceptada: true };
  if (job.estado === EstadoTablon.Publicado) return { estado: 0, aceptada: false };
  if (job.estado === EstadoTablon.Asignado) return { estado: 0, aceptada: true };
  return { estado: job.estado === EstadoTablon.Cerrado ? 2 : 4, aceptada: job.estado === EstadoTablon.Cerrado };
}
