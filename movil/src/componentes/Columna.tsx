/**
 * Una columna de las gráficas: un prisma de panal.
 *
 * Tres caras y su tapa, cortadas por donde las corta la celda del logo, con la
 * luz de frente. Son degradados y recortes de CSS: ni imagen ni librería, y
 * miden justo lo que diga la cifra. La tapa va POR ENCIMA de la altura y no
 * dentro de ella, para que dos meses iguales midan lo mismo; quien la pinta
 * deja arriba sitio para la tapa.
 *
 * `fina` es la de treinta días, donde a cada una le tocan diez píxeles: tres
 * caras ahí serían tres rayas, y va lisa con la punta redonda.
 *
 * Un tramo sin cobros es la tapa sola, apagada y en el suelo. No es un hueco:
 * un hueco parece que falta el dato.
 */
export default function Columna({
  alto,
  fina = false,
  apagada = false,
  elegida = false,
  espera = 0,
}: {
  /** De 0 a 1. Con 0, el tramo va vacío. */
  alto: number;
  fina?: boolean;
  /** Se ha tocado otra: esta se aparta. */
  apagada?: boolean;
  elegida?: boolean;
  /** Milisegundos hasta que crece, para que suban en fila. */
  espera?: number;
}): React.ReactElement {
  const retraso = { animationDelay: `${espera}ms` };
  if (alto <= 0) {
    return fina ? (
      <span className={`block h-[4px] w-full rounded-full ${elegida ? 'bg-ink-3' : 'bg-falta'}`} />
    ) : (
      <span className="mx-auto block h-[14px] w-full max-w-[38px]" style={{ clipPath: CELDA, background: elegida ? '#8878C4' : '#3D3462' }} />
    );
  }
  const altura = `${Math.max(fina ? 5 : 8, alto * 100)}%`;
  const capa = `transition-opacity duration-200 ${apagada ? 'opacity-35' : ''}`;
  return fina ? (
    <span
      className={`crecer block w-full rounded-t-[5px] ${capa}`}
      style={{ ...retraso, height: altura, background: 'linear-gradient(90deg, #F3B54A 0%, #E29A2E 55%, #B8741B 100%)' }}
    />
  ) : (
    <span className={`crecer relative mx-auto block w-full max-w-[38px] ${capa}`} style={{ ...retraso, height: altura }}>
      <span
        className="absolute inset-0"
        style={{
          clipPath: 'polygon(0 0, 100% 0, 100% calc(100% - 7px), 75% 100%, 25% 100%, 0 calc(100% - 7px))',
          background: 'linear-gradient(90deg, #B06C17 0%, #C98422 25%, #F2B247 25%, #DB9229 75%, #A3621A 75%, #8A5212 100%)',
        }}
      />
      <span
        className="absolute inset-x-0 -top-[7px] h-[14px]"
        style={{ clipPath: CELDA, background: 'linear-gradient(180deg, #FFE6B0 0%, #F9C965 100%)' }}
      />
    </span>
  );
}

/** La celda del logo vista desde arriba. */
const CELDA = 'polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)';

/** Las rayas del fondo: dan la escala sin números que tapen las columnas. */
export function Pauta(): React.ReactElement {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 flex flex-col justify-between">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="block h-px w-full bg-[rgba(183,168,252,.1)]" />
      ))}
    </span>
  );
}
