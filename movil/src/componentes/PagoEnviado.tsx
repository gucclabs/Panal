/**
 * Lo que se enseña entre firmar y que la cadena conteste: «tu pago ya salió»,
 * con su transacción y sin botón de pagar. Solo si la red dice que no la conoce
 * se ofrece intentarlo otra vez. La de la web es `components/tratos/PagoEnviado`.
 */
import type { PagoEnMarchaVisto } from '@/hooks/usePagoEnMarcha';
import { explorerTxEn } from '@/contracts/config';
import Icono from '~/componentes/Icono';
import { Cargando } from '~/componentes/VistoBueno';
import type { Textos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import Pieza from '~/componentes/Pieza';

export default function PagoEnviado({
  pago,
  titulo,
  texto,
  paso = null,
  alVolverAMirar,
  className = '',
  T,
}: {
  pago: PagoEnMarchaVisto;
  titulo: string;
  texto: string | null;
  /** Lo que se está haciendo ahora, ya confirmado. */
  paso?: string | null;
  alVolverAMirar: () => void;
  className?: string;
  T: Textos;
}): React.ReactElement | null {
  if (!pago.enCurso) return null;
  const E = T.enCurso;
  return (
    <div role="status" className={`tarjeta-monad shrink-0 p-4 text-[13.5px] leading-[1.55] text-ink-2 ${className}`}>
      <div className="flex items-center gap-3">
        <Pieza nombre={pago.noAparece ? 'aviso' : 'pago'} tamano={60} className="-my-1 -ml-1.5" />
        <p className="titulo-tarjeta min-w-0 grow">{pago.noAparece ? E.noAparece : (paso ?? titulo)}</p>
        {!pago.noAparece && <Cargando tamano={24} color={COLOR.miel} />}
      </div>
      {pago.noAparece ? <p className="mt-2">{E.noApareceTexto}</p> : texto && <p className="mt-2">{texto}</p>}
      {pago.tarda && !pago.noAparece && !paso && <p className="mt-2">{E.tarda}</p>}
      <a
        href={explorerTxEn(pago.enCurso.cadena, pago.enCurso.tx)}
        target="_blank"
        rel="noreferrer"
        className="pulsable boton boton-linea mt-3 w-full"
      >
        <Icono nombre="fuera" tamano={17} color={COLOR.mielClara} grosor={2.1} />
        {T.comun.verEnElExplorador}
      </a>
      {pago.noAparece && (
        <span className="mt-2.5 flex flex-wrap gap-2.5">
          <button type="button" className="pulsable boton boton-miel boton-chico" onClick={alVolverAMirar}>
            {E.volverAMirar}
          </button>
          <button type="button" className="pulsable boton boton-linea boton-chico" onClick={pago.olvidar}>
            {E.otraVez}
          </button>
        </span>
      )}
    </div>
  );
}
