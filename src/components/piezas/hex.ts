/**
 * La celda del panal, en un `viewBox` de 40 × 40 y con la orientación del logo:
 * los vértices a los lados, no arriba. El hueco del borde es para el trazo que
 * le redondea las esquinas (`TRAZO_HEX`).
 */
export const HEX = '37.2,20 28.6,34.9 11.4,34.9 2.8,20 11.4,5.1 28.6,5.1';

/** El trazo del mismo color que el relleno: es lo que redondea las esquinas. */
export const TRAZO_HEX = { strokeWidth: 3.6, strokeLinejoin: 'round' } as const;
