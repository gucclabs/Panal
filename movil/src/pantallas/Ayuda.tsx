import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { numeroVisible } from '@/lib/escrow';
import { CORREO_SOPORTE, correoASoporte, encargoPedido } from '@/lib/soporte';
import { CabeceraInterior } from '~/componentes/Cabecera';
import Frase from '~/componentes/Frase';
import { Boton } from '~/componentes/Hoja';
import Icono from '~/componentes/Icono';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { useTextos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import { useVolver } from '~/lib/volver';
import { abrirFuera, copiar } from '~/lib/wallets';

/**
 * Escribir a soporte. Con `#encargo=12` —así llega «¿Algo va mal?» desde un
 * encargo— el asunto ya lleva su número.
 *
 * Abre el correo del teléfono con la versión de la app al final, que es lo
 * primero que habría que preguntar siempre. La persona lo ve antes de enviarlo.
 *
 * La dirección está escrita y se copia: sin ninguna app de correo, Android no
 * abre nada y no avisa. Y lo que soporte nunca pide va aquí mismo, porque
 * hacerse pasar por soporte es de lo que más se usa para robar wallets.
 */
export default function Ayuda(): React.ReactElement {
  const T = useTextos();
  const pedido = encargoPedido(useLocation().hash);
  const encargo = pedido === null ? null : `#${numeroVisible(pedido)}`;
  const [copiada, setCopiada] = useState<boolean | null>(null);
  const v = import.meta.env.VITE_VERSION?.trim();

  const escribir = (): void =>
    abrirFuera(
      correoASoporte({
        asunto: encargo ? T.ayuda.asuntoEncargo(encargo) : T.ayuda.asunto,
        pie: `Panal · Android · ${v ? T.menu.version(v) : T.menu.sinVersion}`,
      }),
    );

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={<Frase texto={T.ayuda.titulo} />} onVolver={useVolver()} />
      <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 pb-7">
        <p className="shrink-0 text-pretty px-1 text-[13.5px] leading-[1.5] text-ink-2">{T.ayuda.texto}</p>

        <section className="cuadro shrink-0">
          <div className="flex items-center gap-3">
            <Pieza nombre="chat" tamano={64} className="-my-1 -ml-1 max-[350px]:hidden" />
            <div className="min-w-0 grow">
              <p className="text-[12.5px] text-ink-2">{T.ayuda.correo}</p>
              <p className="seleccionable mt-0.5 break-all text-[16.5px] font-semibold text-honey-clara">{CORREO_SOPORTE}</p>
            </div>
            <button
              type="button"
              aria-label={T.ayuda.copiar}
              onClick={() => void copiar(CORREO_SOPORTE).then(setCopiada)}
              className="pulsable redondo shrink-0"
            >
              <Icono nombre={copiada ? 'check' : 'copiar'} tamano={17} color={copiada ? COLOR.oliva : COLOR.mielClara} grosor={2.2} />
            </button>
          </div>
          {copiada !== null && (
            <p role="status" className="mt-2 text-[12.5px] leading-[1.45] text-ink-2">
              {copiada ? T.ayuda.copiada : T.ayuda.noCopia}
            </p>
          )}
          {encargo && <p className="mt-2.5 text-[13px] leading-[1.5] text-ink-2">{T.ayuda.conEncargo(encargo)}</p>}
          <div className="mt-3.5 flex flex-col">
            <Boton onClick={escribir}>{T.ayuda.escribir}</Boton>
          </div>
        </section>

        <Nota pieza="lapiz" titulo={T.ayuda.contar} texto={T.ayuda.contarTexto} />
        <Nota pieza="escudo" titulo={T.ayuda.estafa} texto={T.ayuda.estafaTexto} />
        <Nota pieza="garantia" titulo={T.ayuda.dinero} texto={T.ayuda.dineroTexto} />
      </div>
    </div>
  );
}

function Nota({ pieza, titulo, texto }: { pieza: NombrePieza; titulo: string; texto: string }): React.ReactElement {
  return (
    <div className="tarjeta flex shrink-0 items-start gap-3 p-3.5">
      <Pieza nombre={pieza} tamano={50} className="-ml-0.5" />
      <div className="min-w-0 grow">
        <p className="text-[14.5px] font-semibold leading-snug">{titulo}</p>
        <p className="mt-1 text-pretty text-[13px] leading-[1.5] text-ink-2">{texto}</p>
      </div>
    </div>
  );
}
