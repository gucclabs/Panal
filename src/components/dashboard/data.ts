/**
 * Panal — Tipos y formatters compartidos del dashboard.
 * Los datos YA NO viven aquí: todo se lee on-chain (PanalEscrow,
 * PanalRegistry, PanalReputation) vía los hooks de src/hooks.
 */

import { importe } from '@/lib/numeros';

export type Perspective = 'proveedor' | 'cliente';

/* ---------- Formatters ---------- */

/** 1284.5 → «1.284,50» en español, «1,284.50» en inglés */
export function formatImporte(n: number): string {
  return importe(n, 2, 4);
}

/* ---------- Serie temporal real (gasto acumulado del cliente) ---------- */

export interface EarningsPoint {
  label: string;
  mon: number;
  tareas: number;
}
