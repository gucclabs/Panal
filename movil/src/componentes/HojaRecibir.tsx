import { useState } from 'react';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';
import { CADENA_BASE } from '@panal/sdk';
import { CADENA_PRINCIPAL, CADENAS_DE_PANAL, nombreDeCadena } from '@/contracts/config';
import { Numero } from '~/componentes/Celda';
import Hoja, { Boton, Nota } from '~/componentes/Hoja';
import Icono from '~/componentes/Icono';
import { ElegirRed } from '~/componentes/PiezasDeHoja';
import { abrirFuera, copiar } from '~/lib/wallets';
import type { Textos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';
import Frase from '~/componentes/Frase';
import { llana } from '~/lib/frase';
import { Moneda } from '~/componentes/Pieza';
import { colorDeMoneda } from '~/lib/colorDeMoneda';

/**
 * Meterle dinero a una wallet del llavero.
 *
 * No hay nada que firmar aquí: recibir es que otro mande. Lo único que hace
 * falta es la dirección, y lo único que puede salir mal es que se copie a
 * medias — por eso va entera y en monoespaciada, y el botón copia siempre la
 * cadena completa y no lo que se ve.
 *
 * Sin código QR, y conviene decir por qué: la única librería de QR del
 * repositorio es una dependencia de la web, y el APK no la declara. Meterla
 * aquí obligaría a tocar el lockfile del monorepo entero para una comodidad
 * que en un teléfono se resuelve con «Compartir» —te mandas la dirección a ti
 * mismo por donde quieras— o pegándola en la otra wallet, que casi siempre
 * está en este mismo móvil.
 */
/**
 * La página de retirar MON de Binance. Con la app de Binance instalada, Android
 * suele abrirla allí (`abrirFuera` entrega el enlace al sistema); si no, en el
 * navegador, donde también se puede retirar tras entrar en la cuenta.
 */
const BINANCE_RETIRAR_MON = 'https://www.binance.com/my/wallet/account/main/withdrawal/crypto/MON';

export default function HojaRecibir({
  wallet,
  onCerrar,
  T,
}: {
  /**
   * Lo mínimo para recibir: una dirección y cómo llamarla.
   *
   * Era `WalletGuardada`, la del llavero, y eso dejaba fuera a la wallet
   * conectada por WalletConnect — que también recibe, porque recibir no exige
   * firmar nada. `WalletGuardada` encaja aquí sin tocar quien ya la pasaba.
   */
  wallet: { direccion: string; nombre: string };
  onCerrar: () => void;
  T: Textos;
}): React.ReactElement {
  const [copiado, setCopiado] = useState(false);
  const [conBinance, setConBinance] = useState(false);
  /**
   * Por qué red se lo mandan. La dirección es la misma en las dos; lo que
   * cambia es qué monedas llegan y con qué se paga la comisión, y eso es lo
   * que se le tiene que decir a quien manda.
   */
  const [cadena, setCadena] = useState<number>(CADENA_PRINCIPAL);
  const enBase = cadena === CADENA_BASE;

  const alCopiar = async (): Promise<void> => {
    if (await copiar(wallet.direccion)) {
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2200);
    }
  };

  const alCompartir = async (): Promise<void> => {
    if (!Capacitor.isNativePlatform()) {
      void alCopiar();
      return;
    }
    try {
      await Share.share({
        title: llana(T.recibir.titulo(wallet.nombre)),
        text: wallet.direccion,
        dialogTitle: T.recibir.compartir,
      });
    } catch {
      /* cerrar el selector no es un fallo */
    }
  };

  return (
    <Hoja abierta pieza="recibir" titulo={<Frase texto={T.recibir.titulo(wallet.nombre)} />} onCerrar={onCerrar}>
      {CADENAS_DE_PANAL.length > 1 && (
        <ElegirRed className="mt-1" cadenas={CADENAS_DE_PANAL} valor={cadena} etiqueta={T.recibir.porQueRed} onElegir={setCadena} />
      )}
      {/* Qué monedas llegan por esa red, a la vista: es la mitad de la pregunta. */}
      <div className="mt-3.5 flex flex-wrap gap-x-4 gap-y-1.5">
        {(enBase ? ['ETH', 'USDC'] : ['MON', '$PANAL', 'USDC']).map((m) => (
          <span key={m} className="flex items-center gap-1.5 text-[13.5px] font-semibold" style={{ color: colorDeMoneda(m) }}>
            <Moneda simbolo={m} tamano={36} />
            {m}
          </span>
        ))}
      </div>
      <p className="mt-2 text-[13.5px] leading-[1.55] text-ink-2">{enBase ? T.recibir.textoBase : T.recibir.texto}</p>

      <div className="tarjeta-monad mt-4 p-4">
        <p className="titulo-tarjeta">{T.comun.suDireccion}</p>
        {/* Entera y de corrido, no en grupos de cuatro. Aquí la dirección es
            TUYA y lo normal es copiarla o compartirla, no cantarla dígito a
            dígito: los espacios solo la hacían parecer rota. En `HojaEnviar`
            sigue troceada, y ahí sí importa — es una dirección ajena que estás
            comprobando antes de mandarle dinero.

            `break-all` porque una dirección no tiene espacios donde partir: sin
            él, el navegador la trata como una palabra de 42 letras y la deja
            desbordar la tarjeta. */}
        <p className="seleccionable mt-2.5 break-all font-mono text-[15.5px] leading-[1.7] tracking-[0.02em]">
          {wallet.direccion}
        </p>
      </div>

      <div className="mt-3.5 flex gap-2.5">
        <Boton onClick={() => void alCopiar()}>
          <Icono nombre={copiado ? 'check' : 'copiar'} tamano={17} grosor={2.2} />
          {copiado ? T.comun.copiada : T.comun.copiar}
        </Boton>
        <Boton variante="secundario" onClick={() => void alCompartir()}>
          <Icono nombre="fuera" tamano={16} color={COLOR.mielClara} grosor={2.2} />
          {T.recibir.compartir}
        </Boton>
      </div>

      {/* Desde Binance: abrió los retiros de MON por la red Monad el 3-dic-2026.
          Plegado, para que la hoja siga siendo corta para quien no lo usa. */}
      {/* Lo de Binance es para MON por la red Monad: en Base no se enseña. */}
      {!enBase && (
      <div className="tarjeta mt-4 overflow-hidden">
        <button
          type="button"
          onClick={() => setConBinance((v) => !v)}
          aria-expanded={conBinance}
          className="pulsable flex w-full items-center gap-3 px-4 py-3.5 text-left"
        >
          <Numero n="B" tamano={38} color="#F0B90B" />
          <span className="min-w-0 grow">
            <span className="block text-[14.5px] font-semibold">{T.recibir.binance.titulo}</span>
            <span className="mt-0.5 block text-[12px] text-ink-3">{T.recibir.binance.pie}</span>
          </span>
          <Icono nombre="desplegar" tamano={15} color={COLOR.miel} grosor={2.4} className={`shrink-0 transition-transform duration-200 ${conBinance ? 'rotate-180' : ''}`} />
        </button>
        {conBinance && (
          <div className="aparecer border-t border-[rgba(183,168,252,.14)] px-4 pb-4 pt-3.5">
            <ol className="flex flex-col gap-2.5">
              {T.recibir.binance.pasos.map((paso, i) => (
                <li key={i} className="flex gap-3 text-[13px] leading-[1.5] text-ink-2">
                  <Numero n={i + 1} tamano={26} />
                  <span className="pt-0.5">{paso}</span>
                </li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() => abrirFuera(BINANCE_RETIRAR_MON)}
              className="pulsable tocable mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-[#F0B90B] py-3 text-[14px] font-semibold text-[#1B1814]"
            >
              <Icono nombre="fuera" tamano={15} color="#1B1814" />
              {T.recibir.binance.abrir}
            </button>
            <p className="mt-2.5 text-[12px] leading-[1.5] text-ink-3">{T.recibir.binance.seed}</p>
          </div>
        )}
      </div>
      )}

      {/* La red equivocada es la forma más común de perder dinero recibiendo, y
          no la avisa nadie: la transacción sale bien, solo que en otra cadena. */}
      <Nota tono="miel">{T.recibir.redAviso(nombreDeCadena(cadena), cadena)}</Nota>

      <Nota>{enBase ? T.recibir.gasAvisoBase : T.recibir.gasAviso}</Nota>

      <div className="pb-2" />
    </Hoja>
  );
}
