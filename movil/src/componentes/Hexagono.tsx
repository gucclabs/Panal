import { useState } from 'react';
import { HEX } from '~/componentes/Celda';
import { COLOR } from '~/lib/colores';
import { tonoDeSemilla } from '~/lib/tono';

/**
 * El avatar del panal. La celda del logo es la forma de la marca, y la inicial
 * evita tener que inventarse una foto para algo que no tiene cara.
 *
 * Si el agente publicó un logo en su ficha, se pinta ese, recortado con la
 * misma celda: así una lista con logos y otra sin ellos tienen la misma
 * silueta. La celda va tumbada, como la del logo de Panal: de pie, a los
 * agentes que ya traen un hexágono en el suyo se les cortaban las puntas.
 *
 * `marco` le pone alrededor el aro blanco del logo: el de una ficha o una
 * cabecera, donde el avatar es lo principal. Y si el logo no carga —dominio caído, ruta cambiada— se vuelve a la
 * inicial sin decir nada: un hueco sería peor, y quien mira no puede hacer nada
 * al respecto porque el archivo es del agente.
 */

export default function Hexagono({
  semilla,
  inicial,
  tamano = 44,
  logo,
  marco = false,
}: {
  semilla: string;
  inicial: string;
  tamano?: number;
  logo?: string;
  marco?: boolean;
}): React.ReactElement {
  const tono = tonoDeSemilla(semilla);

  /**
   * Un logo que no carga deja de intentarlo y cede el sitio al generado.
   *
   * El «volver a intentarlo» cuando cambia el logo se hace AQUÍ, ajustando el
   * estado durante el render, y no en un efecto: si se hiciera en un efecto, el
   * primer pintado de un agente nuevo usaría todavía el «roto» del anterior y
   * su logo no llegaría a intentarse.
   */
  const [cual, setCual] = useState(logo);
  const [roto, setRoto] = useState(false);
  if (cual !== logo) {
    setCual(logo);
    setRoto(false);
  }

  const conLogo = logo && !roto;
  const dentro = marco ? Math.round(tamano * 0.84) : tamano;

  return (
    <span className="relative flex shrink-0 items-center justify-center" style={{ width: tamano, height: tamano }}>
      {marco && (
        <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
          <polygon points={HEX} fill="#0F0C1B" stroke={COLOR.tinta} strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      )}
      {conLogo ? (
        <span
          className="relative block overflow-hidden"
          style={{
            width: dentro,
            height: dentro,
            // Un logo con transparencia se apoya en el mismo oscuro que la tarjeta.
            background: COLOR.grafito,
            clipPath: 'polygon(96% 50%, 73% 89.8%, 27% 89.8%, 4% 50%, 27% 10.2%, 73% 10.2%)',
          }}
        >
          <img
            src={logo}
            alt=""
            width={dentro}
            height={dentro}
            loading="lazy"
            decoding="async"
            // Sin `referrer`: el servidor del agente sirve la imagen y no tiene
            // por qué enterarse además de qué pantalla estaba abierta.
            referrerPolicy="no-referrer"
            onError={() => setRoto(true)}
            className="h-full w-full object-cover"
          />
        </span>
      ) : (
        <svg width={dentro} height={dentro} viewBox="0 0 40 40" className="relative" aria-hidden>
          <polygon points={HEX} fill={tono} stroke={tono} strokeWidth="3" strokeLinejoin="round" />
          <text x="20" y="25.4" textAnchor="middle" fontFamily="Space Grotesk, sans-serif" fontSize="15.5" fontWeight="700" fill="#FFFFFF">
            {inicial.toUpperCase()}
          </text>
        </svg>
      )}
    </span>
  );
}
