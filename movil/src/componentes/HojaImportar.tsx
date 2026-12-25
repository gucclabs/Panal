import { useState } from 'react';
import Hoja, { Boton, Nota } from '~/componentes/Hoja';
import Icono from '~/componentes/Icono';
import { Acciones, Problema } from '~/componentes/PiezasDeHoja';
import { importarWallet } from '~/lib/llavero';
import type { Llave, WalletGuardada } from '~/lib/llavero';
import { claseDeSecreto } from '~/lib/envio';
import { useSinCapturas, vaciarPortapapeles } from '~/lib/pantalla';
import type { Textos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';
import AvisoCopia from '~/componentes/AvisoCopia';

/**
 * Traer al llavero una wallet que ya existe.
 *
 * Admite las dos formas en que la gente tiene guardada una wallet: las doce
 * (o veinticuatro) palabras, y la clave privada suelta. La segunda no es un
 * capricho — un agente de Panal guarda su clave así, en un `.env`, y traerla
 * aquí es lo que convierte el teléfono en el mando de ese agente.
 *
 * Lo que se escribe NO se limpia a mano: el número de la lista, las comas y las
 * mayúsculas los quita `limpiarFrase`. Pedirle a alguien que edite doce
 * palabras en el teclado de un móvil es pedirle que se equivoque en una.
 */
export default function HojaImportar({
  llave,
  onCerrar,
  onHecho,
  T,
}: {
  llave: Llave;
  onCerrar: () => void;
  onHecho: (w: WalletGuardada) => void;
  T: Textos;
}): React.ReactElement {
  // Aquí también: lo que se pega en esa casilla son las mismas doce palabras
  // que en la otra pantalla, y una captura las guarda igual de bien.
  useSinCapturas();

  const [nombre, setNombre] = useState('');
  const [secreto, setSecreto] = useState('');
  const [pega, setPega] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  /** Si se pegó, las palabras siguen en el portapapeles, donde las lee cualquier app. */
  const [pegado, setPegado] = useState(false);

  const clase = secreto.trim() ? claseDeSecreto(secreto) : null;

  const alImportar = async (): Promise<void> => {
    setOcupado(true);
    setPega(null);
    try {
      const r = await importarWallet(llave, nombre, secreto);
      if (!r.ok) {
        setPega(T.pegas[r.pega]);
        return;
      }
      setSecreto('');
      if (pegado) vaciarPortapapeles();
      onHecho(r.wallet);
    } catch {
      setPega(T.importar.noSePudo);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Hoja abierta pieza="llave" titulo={<Frase texto={T.importar.titulo} />} onCerrar={onCerrar} bloqueada={ocupado}>
      <p className="mt-1.5 text-[13.5px] leading-[1.55] text-ink-2">{T.importar.texto}</p>
      <AvisoCopia className="mt-4" />

      <label className="etiqueta mt-5">
        {T.importar.etiqueta}
      </label>
      <textarea
        value={secreto}
        onChange={(e) => setSecreto(e.target.value)}
        onPaste={() => setPegado(true)}
        rows={4}
        autoCapitalize="off"
        // Sin sugerencias: con ellas, algunos teclados aprenden lo que se
        // escribe, y aquí se escriben las doce palabras. Esto se lo pide la
        // página; `useSinCapturas` se lo pide además Android.
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder={T.importar.hueco}
        className="campo mt-2 w-full resize-none px-4 py-3.5 font-mono text-[14px] leading-[1.6]"
      />
      {clase && (
        <p className="aparecer mt-2 flex items-center gap-1.5 text-[12.5px] text-olive">
          <Icono nombre="check" tamano={14} color={COLOR.oliva} grosor={2.4} />
          {clase === 'clave' ? T.importar.pareceClave : T.importar.parecenPalabras}
        </p>
      )}

      <label className="etiqueta mt-5">
        {T.importar.comoLaLlamas}
      </label>
      <input
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        placeholder={T.importar.huecoNombre}
        maxLength={28}
        className="campo mt-2 w-full px-4 py-3 text-[15px]"
      />

      {pega && <Problema>{pega}</Problema>}

      <Nota tono="miel">{T.importar.aviso}</Nota>

      <Acciones>
        <Boton onClick={() => void alImportar()} disabled={ocupado || !secreto.trim()} cargando={ocupado}>
          {ocupado ? T.importar.comprobando : T.importar.boton}
        </Boton>
      </Acciones>
    </Hoja>
  );
}
