/**
 * A dónde va cada botón de un encargo, para que lleve a lo que dice.
 *
 * «Ver la entrega» abría la hoja de aprobar el pago, «Ver el encargo» el panel
 * entero y un mensaje nuevo «Mi panel»: había que buscar de qué se hablaba. Lo
 * que se quiere ver va en la dirección, y la pantalla lo abre al llegar.
 *
 * Quien paga lo ve en el expediente; quien trabaja, en su panel, que es donde
 * se acepta, se entrega y se cobra.
 */

export type QueVer = 'entrega' | 'conversacion' | 'pruebas';

export const rutaDelExpediente = (id: string | bigint, ver?: QueVer): string => `/expediente/${id}${ver ? `?ver=${ver}` : ''}`;

export const rutaDeMiTrabajo = (yo: string, id: string | bigint, ver?: 'conversacion'): string =>
  `/panel/${yo.toLowerCase()}?encargo=${id}${ver ? `&ver=${ver}` : ''}`;

/** Lo que pide la dirección, si es algo de lo de arriba. */
export function queVer(v: string | null): QueVer | null {
  return v === 'entrega' || v === 'conversacion' || v === 'pruebas' ? v : null;
}
