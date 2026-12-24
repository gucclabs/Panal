import { useState } from 'react';
import Hoja, { Boton } from '~/componentes/Hoja';
import { Acciones, Problema } from '~/componentes/PiezasDeHoja';
import { LARGO_PIN } from '~/componentes/Teclado';
import { cuantoFalta } from '~/lib/formato';
import { esperaDelApartado, recuperarApartado } from '~/lib/llavero';
import type { Llave, Recuperable } from '~/lib/llavero';
import type { Textos } from '~/i18n/idiomas';
import Frase from '~/componentes/Frase';

/**
 * Meter en el llavero de ahora las wallets de uno que se apartó porque el chip
 * no lo abría, y que ha vuelto a abrirse. Pide el PIN de ENTONCES: el llavero va
 * cifrado con él, además de con el chip.
 */
export default function HojaRecuperar({
  apartado,
  llave,
  onCerrar,
  onHecho,
  T,
}: {
  apartado: Recuperable;
  llave: Llave;
  onCerrar: () => void;
  onHecho: () => void;
  T: Textos;
}): React.ReactElement {
  const [pin, setPin] = useState('');
  const [pega, setPega] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const C = T.llaveroCerrado;

  const recuperar = async (): Promise<void> => {
    setOcupado(true);
    setPega(null);
    // Un respiro antes de derivar, como al abrir: PBKDF2 bloquea medio segundo.
    await new Promise((r) => setTimeout(r, 30));
    try {
      const n = await recuperarApartado(llave, apartado.clave, pin);
      if (n === null) {
        const espera = await esperaDelApartado();
        setPin('');
        setPega(espera > 0 ? T.llavero.pinEspera(cuantoFalta(espera)) : T.llavero.pinMalo);
        return;
      }
      onHecho();
    } catch {
      setPega(T.llavero.noSePudoGuardar);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Hoja abierta pieza="llave" titulo={<Frase texto={C.recuperarTitulo} />} onCerrar={onCerrar} bloqueada={ocupado}>
      <p className="mt-1.5 text-[13.5px] leading-[1.55] text-ink-2">{C.recuperarTexto}</p>
      <ul className="tarjeta mt-4 divide-y divide-[rgba(183,168,252,.14)] px-4">
        {apartado.wallets.map((w) => (
          <li key={w.direccion} className="flex items-center justify-between gap-3 py-3">
            <span className="nombre min-w-0 truncate !text-[15px]">{w.nombre}</span>
            <span className="shrink-0 font-mono text-[12px] text-honey-clara">
              {w.direccion.slice(0, 6)}…{w.direccion.slice(-4)}
            </span>
          </li>
        ))}
      </ul>
      <label className="mt-5 block">
        <span className="etiqueta mb-2">{C.pinDeEntonces}</span>
        <input
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, LARGO_PIN))}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          className="campo w-full px-4 py-3 text-center text-[22px] tracking-[0.35em]"
        />
      </label>
      {pega && <Problema>{pega}</Problema>}
      <Acciones>
        <Boton onClick={() => void recuperar()} disabled={ocupado || pin.length !== LARGO_PIN} cargando={ocupado}>
          {C.recuperarBoton}
        </Boton>
      </Acciones>
    </Hoja>
  );
}
