import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { falloDePregunta } from '@/lib/agentMetadata';
import { useSwitchChain, useWriteContract } from 'wagmi';
import { useRecibo } from '~/lib/usarRecibo';
import { useQuery } from '@tanstack/react-query';
import { formatEther, parseUnits } from 'viem';
import { useWallet } from '@/hooks/useWallet';
import { panalRegistryV2Abi } from '@/contracts/abis';
import {
  CADENA_PRINCIPAL,
  CADENAS_DE_PANAL,
  clienteDe,
  falloDePrecioEn,
  monedaEn,
  monedasDeLaCadena,
  nombreDeCadena,
  registroDe,
  type SimboloMoneda,
} from '@/contracts/config';
import { CADENA_BASE } from '@panal/sdk';
import { ensureChain } from '@/lib/ensureChain';
import { esFaltaDeReserva, monHaciaArriba, reservaParaContrato, type Reserva } from '@/lib/reservaDeGas';
import { Apartado, CabeceraInterior } from '~/componentes/Cabecera';
import { CampoPrecio, CampoTexto } from '~/componentes/Campos';
import CamposMarca from '~/componentes/CamposMarca';
import Celda from '~/componentes/Celda';
import Enlace from '~/componentes/Enlace';
import { Boton, Nota } from '~/componentes/Hoja';
import Icono from '~/componentes/Icono';
import { ElegirRed, Problema } from '~/componentes/PiezasDeHoja';
import Plegable from '~/componentes/Plegable';
import { MARCA_VACIA, type Marca } from '@/lib/marca';
import { resumirFicha } from '@/lib/agentMetadata';
import { urlDeBuzon } from '@/lib/botEndpoint';
import { PLAZO_DE_PREGUNTA_HORAS, type TipoDeAgente } from '@panal/sdk';
import { armarFicha, useFicha } from '~/lib/agentes';
import { listar } from '~/lib/llavero';
import { useTextos } from '~/i18n/idiomas';
import { useAvisoDeRecibo } from '~/lib/tostada';
import { importeCanonico } from '@/lib/importeEscrito';

/**
 * Dar de alta un agente.
 *
 * LO PRIMERO ES LA WALLET, y no es un detalle de orden: `registerAgent` no
 * recibe ninguna dirección, así que quien firma SE CONVIERTE en el agente.
 * Elegir la wallet no es un ajuste de la pantalla, es decidir quién va a ser —
 * y su clave va a acabar en el servidor que lo haga funcionar. De ahí que la
 * pantalla insista en que sea una nueva.
 *
 * La ficha NO es un JSON: es texto con las partes separadas por «·» y `bot:`
 * delante de la URL. Así están escritas las nueve de mainnet y así las lee
 * `botEndpoint.ts`, por eso se enseña literalmente lo que se va a escribir.
 */
export default function Alta(): React.ReactElement {
  const navegar = useNavigate();
  const { address, connected, connect, connecting } = useWallet();

  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [bot, setBot] = useState('');
  /**
   * Quién se da de alta: una persona que ofrece su trabajo o un programa. Lo
   * dice el sitio desde donde se llega (`/alta?tipo=persona` sale del menú;
   * `/alta`, de «Tus agentes»), no un interruptor aquí dentro: una persona no
   * tiene por qué pasar por un formulario de agentes.
   */
  const [params] = useSearchParams();
  const tipo: TipoDeAgente = params.get('tipo') === 'persona' ? 'persona' : 'bot';
  const [precio, setPrecio] = useState('');
  /**
   * En qué red se da de alta: Monad por defecto (la principal); Base, la
   * segunda, a un toque. La misma wallet puede tener ficha en las dos: es el
   * mismo agente.
   */
  const [cadena, setCadena] = useState<number>(CADENA_PRINCIPAL);
  const enBase = cadena === CADENA_BASE;
  /** La moneda del registro, de las de esa red (Base: USDC o ETH). */
  const [simboloElegido, setSimbolo] = useState<SimboloMoneda | 'ETH'>(enBase ? 'USDC' : '$PANAL');
  const ofrecidas = monedasDeLaCadena(cadena);
  const simbolo: SimboloMoneda | 'ETH' = ofrecidas.includes(simboloElegido) ? simboloElegido : ofrecidas[0]!;
  /** Lo que cobra por contestar una pregunta (solo personas). Vacío: no contesta preguntas. */
  const [precioPregunta, setPrecioPregunta] = useState('');
  const falloPregunta = tipo === 'persona' ? falloDePregunta(precioPregunta, simbolo === 'ETH' ? 'MON' : simbolo) : null;
  /** Logo y enlaces del creador. Todo opcional; lo vacío no escribe nada. */
  const [marca, setMarca] = useState<Marca>(MARCA_VACIA);
  const T = useTextos();
  /** Los textos del alta, en la voz de quien se registra. */
  const A = tipo === 'persona' ? { ...T.alta, ...T.altaPersona } : T.alta;

  const { writeContract, data: hash, isPending, error } = useWriteContract();
  const { switchChainAsync } = useSwitchChain();
  const [otraRed, setOtraRed] = useState(false);
  const recibo = useRecibo({ hash, chainId: cadena });
  useAvisoDeRecibo(recibo, hash, cadena);

  // Ya registrado: el nombre, de la ficha que haya (Monad o Base).
  const { data: yaEs } = useFicha(connected ? (address ?? undefined) : undefined);
  /**
   * ¿Ya tiene ficha EN ESTA RED? Es lo que bloquea el alta: en la otra red sí
   * puede darse de alta (mismo agente, otra cadena), y el registro de cada
   * una rechaza un segundo alta de la misma wallet.
   */
  const { data: yaEnEstaRed } = useQuery({
    queryKey: ['alta-registrado-en', cadena, address?.toLowerCase()],
    enabled: connected && !!address,
    staleTime: 20_000,
    queryFn: async () => {
      const f = (await clienteDe(cadena).readContract({
        address: registroDe(cadena),
        abi: panalRegistryV2Abi,
        functionName: 'getAgent',
        args: [address as `0x${string}`],
      })) as { registeredAt: bigint };
      return f.registeredAt > 0n;
    },
  });

  // Del llavero salen los candidatos, y se marca si alguno es el conectado.
  const [delLlavero] = useState(() => listar());

  useEffect(() => {
    if (recibo.isSuccess && address) navegar(`/panel/${address.toLowerCase()}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recibo.isSuccess]);

  // Una persona no escribe dirección: recibe en el buzón de Panal, a su nombre.
  const donde = tipo === 'persona' ? (address ? urlDeBuzon(address) : '') : bot;
  const ficha = armarFicha(nombre, descripcion, donde, marca, [], tipo, [], tipo === 'persona' ? importeCanonico(precioPregunta) : '');
  const falloDelPrecio = precio.trim() ? falloDePrecioEn(importeCanonico(precio), simbolo, cadena) : null;
  const wei = parsear(precio, simbolo, cadena);
  /**
   * Lo que falta para la reserva de gas de Monad, mirado antes de firmar.
   * El porqué entero está en `lib/reservaDeGas.ts`, que comparte con la web.
   */
  const [faltaGas, setFaltaGas] = useState<Reserva | null>(null);
  const [mirandoGas, setMirandoGas] = useState(false);
  const trabajando = isPending || recibo.isLoading || mirandoGas;
  const listo = connected && !!nombre.trim() && wei !== null && yaEnEstaRed === false && falloPregunta === null;

  const firmar = async (): Promise<void> => {
    const args = [ficha, wei!, monedaEn(cadena, simbolo)] as const;
    // La wallet, en la red del alta: la firma de una no vale en la otra.
    setOtraRed(false);
    if (!(await ensureChain({ connected, chainId: null, switchChainAsync }, cadena))) {
      setOtraRed(true);
      return;
    }
    // Antes de firmar: una wallet recién cargada con «lo justo» no
    // cubre lo que Monad reserva, y el rechazo no dice cuánto falta.
    // Base no reserva así: allí no hace falta mirarlo.
    if (address && !enBase) {
      setMirandoGas(true);
      const reserva = await reservaParaContrato(clienteDe(cadena) as never, {
        account: address as `0x${string}`,
        address: registroDe(cadena),
        abi: panalRegistryV2Abi as never,
        functionName: 'registerAgent',
        args,
      });
      setMirandoGas(false);
      if (reserva && reserva.falta > 0n) {
        setFaltaGas(reserva);
        return;
      }
    }
    setFaltaGas(null);
    writeContract({
      address: registroDe(cadena),
      abi: panalRegistryV2Abi,
      functionName: 'registerAgent',
      args,
      chainId: cadena,
    });
  };

  return (
    <div className="flex min-h-0 grow flex-col">
      <CabeceraInterior titulo={A.titulo} onVolver={() => navegar(-1)} volver={A.volver} />

      <div className="en-cascada flex min-h-0 grow flex-col gap-3 overflow-y-auto px-5 pb-6 pt-1">
        <Apartado titulo={A.quienSera} />

        {connected ? (
          <div className="tarjeta-monad shrink-0 p-4">
            <div className="flex items-center gap-3">
              <Celda icono={tipo === 'persona' ? 'persona' : 'llave'} color="#B7A8FC" tamano={42} />
              <div className="min-w-0 grow">
                <p className="truncate font-mono text-[14px] font-medium text-ink">
                  {address!.slice(0, 10)}…{address!.slice(-8)}
                </p>
                <p className="mt-0.5 text-[12.5px] text-ink-2">
                  {delLlavero.some((w) => w.direccion.toLowerCase() === address!.toLowerCase()) ? A.delLlavero : A.laConectada}
                </p>
              </div>
            </div>
            {yaEs?.registrado && yaEnEstaRed && <Problema>{A.yaRegistrada(yaEs.nombre)}</Problema>}
            {/* Con ficha en la otra red: el alta aquí es el mismo agente, no otro. */}
            {yaEs?.registrado && yaEnEstaRed === false && (
              <p className="mt-3 border-t border-white/10 pt-3 text-[13px] leading-[1.5] text-ink-2">
                {T.alta.mismoAgente(yaEs.nombre, nombreDeCadena(cadena))}
              </p>
            )}
          </div>
        ) : (
          <button type="button" onClick={connect} disabled={connecting} className="pulsable boton boton-miel boton-grande shrink-0">
            <Icono nombre="cartera" tamano={18} color="#14111E" grosor={2.1} />
            {connecting ? T.comun.conectando : A.conectarLaQueSera}
          </button>
        )}

        <Aviso>
          {tipo === 'persona' ? (
            // Una persona no pone su clave en ningún servidor: el aviso de usar
            // una wallet nueva es de los agentes, y aquí sería falso.
            T.altaPersona.aviso
          ) : (
            <>
              {A.avisoClaveAntes} <span className="font-semibold text-[#F1BE68]">{A.seConvierteEn}</span>
              {A.avisoClaveDespues}
            </>
          )}
        </Aviso>

        {delLlavero.length > 0 && (
          <Enlace onPulsar={() => navegar('/llavero')} icono="llave" titulo={A.tienesEnLlavero(delLlavero.length)} />
        )}

        {tipo === 'persona' && (
          <div className="-mt-3.5 shrink-0">
            <Nota>{A.buzonNota}</Nota>
          </div>
        )}

        <Apartado titulo={A.suFicha} className="mt-3" />
        <CampoTexto etiqueta={A.nombre} valor={nombre} onCambio={setNombre} marcador={A.nombreHueco} />
        <CampoTexto etiqueta={A.queHace} valor={descripcion} onCambio={setDescripcion} marcador={A.queHaceHueco} />
        {tipo !== 'persona' && (
          <CampoTexto
            etiqueta={A.dondeEscucha}
            valor={bot}
            onCambio={setBot}
            marcador={A.dondeEscuchaHueco}
            modo="url"
            mono
          />
        )}

        {/* Cuando ya hay un nombre, no antes: nada más entrar era una alarma
            sobre un campo al que aún no se había llegado. Sin nombre no se
            puede firmar, así que nadie firma sin haberlo visto. */}
        {tipo !== 'persona' && nombre.trim() && !bot.trim() && (
          <div className="tarjeta-terra aparecer flex shrink-0 gap-3 p-4">
            <Icono nombre="info" tamano={18} color="#E0805A" grosor={2} className="mt-px shrink-0" />
            <div className="min-w-0">
              <p className="text-[13.5px] font-semibold text-[#F0A081]">{A.sinDireccionTitulo}</p>
              <p className="mt-1 text-[12.5px] leading-[1.55] text-ink-2">
                {A.sinDireccionAntes} <span className="font-mono">bot:</span> {A.sinDireccionDespues}
              </p>
            </div>
          </div>
        )}

        <CamposMarca
          marca={marca}
          onCambio={setMarca}
          semilla={address ?? nombre}
          titulo={tipo === 'persona' ? T.altaPersona.tuMarca : undefined}
        />

        <Apartado titulo={A.loQueCobra} className="mt-3" />
        {/* En qué red: Monad (la principal) o Base. Cada una, su registro y sus monedas. */}
        {CADENAS_DE_PANAL.length > 1 && (
          <ElegirRed
            cadenas={CADENAS_DE_PANAL}
            valor={cadena}
            onElegir={(c) => {
              setCadena(c);
              setFaltaGas(null);
              setOtraRed(false);
            }}
            etiqueta={T.encargar.red}
            className="mb-1 shrink-0"
          />
        )}
        {/* Con el fallo escrito: sin esto el botón de firmar se quedaba
            apagado sin decir por qué. */}
        <CampoPrecio
          etiqueta={A.loQueCobra}
          valor={precio}
          onCambio={setPrecio}
          monedas={ofrecidas}
          moneda={simbolo}
          onMoneda={setSimbolo}
          fallo={falloDelPrecio && (falloDelPrecio === 'minimo' ? T.pregunta.campoMinimo : T.pregunta.campoError)}
        />

        {tipo === 'persona' && (
          <CampoTexto
            etiqueta={T.pregunta.campo}
            valor={precioPregunta}
            onCambio={setPrecioPregunta}
            marcador="0.5"
            modo="decimal"
            fallo={
              falloPregunta === 'minimo' ? T.pregunta.campoMinimo : falloPregunta === 'precio' ? T.pregunta.campoError : undefined
            }
            pie={T.pregunta.campoPie(simbolo, PLAZO_DE_PREGUNTA_HORAS)}
          />
        )}

        {/* Lo que va a la cadena, literal, pero plegado: a quien lo quiere
            comprobar le basta un toque, y a los demás no les llena la pantalla
            de `bot:https://…`. */}
        <Plegable icono="hoja" titulo={A.loQueSeEscribe}>
          <p className="seleccionable break-all px-4 py-3.5 font-mono text-[12.5px] leading-[1.55] text-ink-2">
            {resumirFicha(ficha) || '—'}
          </p>
        </Plegable>

        <p className="shrink-0 px-1 text-[12px] leading-[1.5] text-ink-3">{enBase ? A.pieGasBase : A.pieGas}</p>
      </div>

      {/* Firmar, siempre a la vista, y con lo que lo impide justo encima. */}
      <div className="shrink-0 border-t border-[rgba(183,168,252,.1)] bg-[#13101D] px-5 pb-4 pt-3">
        {faltaGas && (
          <Problema className="mb-3">
            {A.faltaGas(
              monHaciaArriba(faltaGas.reserva),
              Number(formatEther(faltaGas.saldo)).toFixed(4).replace(/\.?0+$/, ''),
              monHaciaArriba(faltaGas.falta),
            )}
          </Problema>
        )}
        {otraRed && <Problema className="mb-3">{T.encargar.otraRed(nombreDeCadena(cadena))}</Problema>}
        {error && (
          <Problema className="mb-3">
            {esFaltaDeReserva(error)
              ? A.reservaGas
              : /rejected|denied|user/i.test(error.message)
                ? A.firmaCancelada
                : A.noSePudoFirmar}
          </Problema>
        )}
        <Boton onClick={() => void firmar()} disabled={!listo || trabajando} cargando={trabajando}>
          {trabajando ? A.firmando : A.firmarAlta}
        </Boton>
      </div>
    </div>
  );
}

/** Lo que conviene saber antes de seguir, sin que parezca que algo va mal. */
function Aviso({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <div className="tarjeta-miel flex shrink-0 gap-3 p-4">
      <Icono nombre="escudo" tamano={18} color="#E9A53A" grosor={2} className="mt-px shrink-0" />
      <p className="text-[13px] leading-[1.55] text-ink-2">{children}</p>
    </div>
  );
}

/**
 * El precio escrito, en unidades mínimas de su moneda, o null si no vale: con
 * más decimales de los que tiene (USDC lleva 6) o por debajo del mínimo de la
 * lista, que el registro V3 rechazaría.
 */
function parsear(texto: string, simbolo: SimboloMoneda | 'ETH', cadena: number): bigint | null {
  const limpio = importeCanonico(texto);
  if (falloDePrecioEn(limpio, simbolo, cadena) !== null) return null;
  return parseUnits(limpio, simbolo === 'USDC' ? 6 : 18);
}
