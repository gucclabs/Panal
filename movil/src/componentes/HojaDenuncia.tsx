/**
 * «Denunciar»: qué ha pasado, qué se manda y qué contestó el buzón. Hace lo mismo
 * que la ventana de la web (`src/components/DialogoDenuncia.tsx`). Se monta una
 * vez, en `App.tsx`, y la abre `denuncia.poner` (ver `src/lib/denuncias.ts`).
 */
import { useState, useSyncExternalStore } from 'react';
import { useSignMessage } from 'wagmi';
import type { Address } from 'viem';
import { MAX_NOTA_DE_DENUNCIA, MOTIVOS_DE_DENUNCIA, type MotivoDeDenuncia, type RespuestaDeDenuncia } from '@panal/sdk';
import { useWallet } from '@/hooks/useWallet';
import { claveDeFallo, denuncia, denunciar, type LoDenunciado } from '@/lib/denuncias';
import Frase from '~/componentes/Frase';
import Hoja, { Boton } from '~/componentes/Hoja';
import { Marca } from '~/componentes/Opciones';
import { useTextos } from '~/i18n/idiomas';

export default function HojaDenuncia(): React.ReactElement | null {
  const que = useSyncExternalStore(denuncia.suscribir, denuncia.actual, denuncia.actual);
  return que && <Formulario key={`${que.tarea} ${que.hash ?? ''}`} que={que} />;
}

function Formulario({ que }: { que: LoDenunciado }): React.ReactElement {
  const T = useTextos();
  const D = T.denuncia;
  const { address } = useWallet();
  const { signMessageAsync } = useSignMessage();
  const [motivo, setMotivo] = useState<MotivoDeDenuncia | null>(null);
  const [nota, setNota] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState<'tope' | 'luego' | 'fallo' | null>(null);
  const [hecha, setHecha] = useState<RespuestaDeDenuncia | null>(null);
  const cerrar = (): void => denuncia.poner(null);

  const enviar = async (): Promise<void> => {
    if (!address || !motivo) return;
    setEnviando(true);
    setFallo(null);
    try {
      setHecha(await denunciar({ que, yo: address as Address, firmar: (message) => signMessageAsync({ message }), motivo, nota }));
    } catch (err) {
      setFallo(claveDeFallo(err));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Hoja abierta titulo={<Frase texto={que.nombre ? D.titulo : D.tituloCuenta} />} pieza="escudo" onCerrar={cerrar} bloqueada={enviando}>
      {que.nombre && <p className="-mt-1 mb-3 break-words text-[13.5px] leading-[1.5] text-ink-2">{que.nombre}</p>}
      {hecha ? (
        <div className="flex flex-col gap-5 pb-2" role="status">
          <p className="text-[15px] leading-[1.55]">
            {hecha.repetida && `${D.yaEstaba} `}
            {hecha.estado === 'confirmada' ? D.confirmada(hecha.firma ?? '') : D.recibida}
          </p>
          <Boton onClick={cerrar}>{T.revision.entendido}</Boton>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5 pb-2">
          <p className="text-[14px] font-semibold">{D.pregunta}</p>
          <div className="flex flex-col gap-2" role="radiogroup" aria-label={D.pregunta}>
            {MOTIVOS_DE_DENUNCIA.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={motivo === m}
                disabled={enviando}
                onClick={() => setMotivo(m)}
                className={`pulsable flex min-h-[50px] w-full items-center gap-3 px-3.5 py-2.5 text-left text-[14px] leading-[1.4] ${
                  motivo === m ? 'ficha-opcion ficha-opcion-puesta' : 'ficha-opcion'
                }`}
              >
                <Marca puesta={motivo === m} />
                {D.motivos[m]}
              </button>
            ))}
          </div>
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            maxLength={MAX_NOTA_DE_DENUNCIA}
            rows={3}
            disabled={enviando}
            placeholder={D.nota}
            aria-label={D.nota}
            className="campo min-w-0 resize-none px-4 py-3 text-[15px] leading-[1.5]"
          />
          <p className="text-[12.5px] leading-[1.5] text-ink-3">{que.hash ? D.seManda : D.seMandaCuenta}</p>
          {fallo && (
            <p role="alert" className="text-[13px] leading-[1.5] text-terra">
              {D[fallo]}
            </p>
          )}
          <Boton onClick={() => void enviar()} disabled={!motivo || !address || enviando} cargando={enviando}>
            {enviando ? D.enviando : D.enviar}
          </Boton>
        </div>
      )}
    </Hoja>
  );
}
