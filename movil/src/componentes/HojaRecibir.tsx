import { useState } from 'react';
import { Share } from '@capacitor/share';
import { Capacitor } from '@capacitor/core';
import { CADENA_BASE } from '@panal/sdk';
import { CADENA_PRINCIPAL, CADENAS_DE_PANAL, nombreDeCadena } from '@/contracts/config';
import Hoja, { Nota } from '~/componentes/Hoja';
import Icono from '~/componentes/Icono';
import { abrirFuera, copiar } from '~/lib/wallets';
import type { Textos } from '~/i18n/idiomas';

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
        title: T.recibir.titulo(wallet.nombre),
        text: wallet.direccion,
        dialogTitle: T.recibir.compartir,
      });
    } catch {
      /* cerrar el selector no es un fallo */
    }
  };

  return (
    <Hoja abierta titulo={T.recibir.titulo(wallet.nombre)} onCerrar={onCerrar}>
      {CADENAS_DE_PANAL.length > 1 && (
        <>
          <p className="mt-2 text-[11.5px] uppercase tracking-[0.06em] text-ink-3">{T.recibir.porQueRed}</p>
          <div className="mt-2 flex gap-2" role="radiogroup" aria-label={T.recibir.porQueRed}>
            {CADENAS_DE_PANAL.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={cadena === c}
                onClick={() => setCadena(c)}
                className={`pulsable tocable grow rounded-full border py-2 text-[13px] font-semibold ${
                  cadena === c
                    ? c === CADENA_BASE
                      ? 'border-[#0052FF] bg-[#0052FF]/10 text-ink'
                      : 'border-monad bg-monad/15 text-ink'
                    : 'border-line text-ink-3'
                }`}
              >
                {nombreDeCadena(c)}
              </button>
            ))}
          </div>
        </>
      )}
      <p className="mt-3 text-[13.5px] leading-[1.55] text-ink-2">{enBase ? T.recibir.textoBase : T.recibir.texto}</p>

      <div className="mt-4 rounded-[14px] border border-line bg-cream p-4">
        <p className="text-[11.5px] uppercase tracking-[0.06em] text-ink-3">{T.comun.suDireccion}</p>
        {/* Entera y de corrido, no en grupos de cuatro. Aquí la dirección es
            TUYA y lo normal es copiarla o compartirla, no cantarla dígito a
            dígito: los espacios solo la hacían parecer rota. En `HojaEnviar`
            sigue troceada, y ahí sí importa — es una dirección ajena que estás
            comprobando antes de mandarle dinero.

            `break-all` porque una dirección no tiene espacios donde partir: sin
            él, el navegador la trata como una palabra de 42 letras y la deja
            desbordar la tarjeta. */}
        <p className="seleccionable mt-2.5 break-all font-mono text-[14px] leading-[1.7] tracking-[0.02em]">
          {wallet.direccion}
        </p>
      </div>

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => void alCopiar()}
          className="pulsable tocable flex grow items-center justify-center gap-2 rounded-full border border-line py-2.5 text-[13.5px] font-medium text-ink-2"
        >
          <Icono
            nombre={copiado ? 'check' : 'copiar'}
            tamano={15}
            color={copiado ? '#92A268' : '#948DAE'}
          />
          {copiado ? T.comun.copiada : T.comun.copiar}
        </button>
        <button
          type="button"
          onClick={() => void alCompartir()}
          className="pulsable tocable flex grow items-center justify-center gap-2 rounded-full border border-line py-2.5 text-[13.5px] font-medium text-ink-2"
        >
          <Icono nombre="fuera" tamano={15} color="#948DAE" />
          {T.recibir.compartir}
        </button>
      </div>

      {/* Desde Binance: abrió los retiros de MON por la red Monad el 3-dic-2026.
          Plegado, para que la hoja siga siendo corta para quien no lo usa. */}
      {/* Lo de Binance es para MON por la red Monad: en Base no se enseña. */}
      {!enBase && (
      <div className="mt-3 rounded-[14px] border border-line">
        <button
          type="button"
          onClick={() => setConBinance((v) => !v)}
          aria-expanded={conBinance}
          className="pulsable flex w-full items-center gap-3 px-3.5 py-3 text-left"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F0B90B] text-[13px] font-bold text-[#1B1814]">
            B
          </span>
          <span className="min-w-0 grow">
            <span className="block text-[13.5px] font-medium">{T.recibir.binance.titulo}</span>
            <span className="block text-[11.5px] text-ink-3">{T.recibir.binance.pie}</span>
          </span>
          <Icono nombre="desplegar" tamano={15} color="#948DAE" className={conBinance ? 'rotate-180' : ''} />
        </button>
        {conBinance && (
          <div className="border-t border-line px-3.5 pb-3.5 pt-3">
            <ol className="flex flex-col gap-2.5">
              {T.recibir.binance.pasos.map((paso, i) => (
                <li key={i} className="flex gap-2.5 text-[12.5px] leading-[1.5] text-ink-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line font-mono text-[10.5px] text-ink-3">
                    {i + 1}
                  </span>
                  <span>{paso}</span>
                </li>
              ))}
            </ol>
            <button
              type="button"
              onClick={() => abrirFuera(BINANCE_RETIRAR_MON)}
              className="pulsable tocable mt-3.5 flex w-full items-center justify-center gap-2 rounded-full bg-[#F0B90B] py-2.5 text-[13.5px] font-semibold text-[#1B1814]"
            >
              <Icono nombre="fuera" tamano={15} color="#1B1814" />
              {T.recibir.binance.abrir}
            </button>
            <p className="mt-2.5 text-[11.5px] leading-[1.5] text-ink-3">{T.recibir.binance.seed}</p>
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
