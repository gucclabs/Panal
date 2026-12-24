import { useQuery } from '@tanstack/react-query';
import type { Address } from 'viem';
import { BASE_ENABLED, CADENA_PRINCIPAL, activeChain, clienteDe, decimalesDe, registroDe } from '@/contracts/config';
import { panalRegistryV2Abi } from '@/contracts/abis';
import { partirFicha } from '~/lib/ficha';
import { extractBotUrl } from '@/lib/botEndpoint';
import { leerCobroPorLlamada } from '@/lib/chat';
import type { CobroPorLlamada } from '@/lib/chat';
import { CADENA_BASE, leerEjemplosDeMetadata, leerNivelesDeMetadata, leerPrecioDePregunta, type Nivel } from '@panal/sdk';

export interface DatosAgente {
  /** El endpoint que el agente tiene REGISTRADO en la cadena. */
  botUrl: string | null;
  /** Lo que cobra por mensaje, o null si solo acepta encargos. */
  cobro: CobroPorLlamada | null;
  precioTarea: bigint;
  moneda: Address;
  nombre: string;
  /**
   * Los niveles que publica EN LA CADENA. Vacío es lo normal.
   *
   * Se leen aquí y no de la tarjeta del bot porque son los únicos que siguen
   * estando con el bot caído: si mandara la tarjeta, un agente que no contesta
   * se quedaría sin niveles y se le encargaría el tamaño grande al precio del
   * pequeño. Los de la tarjeta siguen valiendo de respaldo.
   */
  niveles: Nivel[];
  /**
   * Los encargos de ejemplo que propone, de la cadena. Vacío es lo normal.
   * La hoja de encargar los cambia por los de la tarjeta si vienen traducidos.
   */
  ejemplos: string[];
  /** Si está activo en el registro. En pausa, el escrow rechaza el encargo. */
  activo: boolean;
  /** Lo que cobra por contestar una pregunta (`pregunta:` en la ficha), o null. */
  pregunta: string | null;
  /** La cadena de esta ficha (la que se contrata): Base o Monad. */
  cadena: number;
  /** Las cadenas en que tiene ficha, la principal primero. Vacía si en ninguna. */
  cadenas: number[];
}

/**
 * Lo que hace falta saber de un agente para hablarle o encargarle algo.
 *
 * El endpoint se lee del REGISTRO, no de lo que diga una tarjeta que se
 * descargue por ahí: la tarjeta declara a quién se paga, y si la URL saliera
 * de la propia tarjeta una manipulada podría mandarse el pago a sí misma.
 */
export function useAgente(direccion: string | undefined, cadenaPedida?: number) {
  return useQuery<DatosAgente>({
    queryKey: ['agente', direccion, cadenaPedida ?? null],
    enabled: !!direccion,
    staleTime: 60_000,
    // Al cambiar de red en la hoja de contratar, la ficha de antes hasta que
    // llegue la otra: sin esto la hoja se quedaba un momento sin agente.
    placeholderData: (antes) => antes,
    queryFn: async () => {
      type FichaLeida = { metadataURI?: string; pricePerTask?: bigint; currency?: Address; active?: boolean; registeredAt?: bigint };
      /*
       * Las dos fichas a la vez, cada una con el cliente de SU cadena. No con
       * el `usePublicClient` de wagmi: ese es el de la cadena en que esté la
       * wallet, y desde que se queda en Base leería el registro de Monad en
       * una dirección de Base (otro contrato).
       */
      const leer = (cadena: number) =>
        clienteDe(cadena)
          .readContract({ address: registroDe(cadena), abi: panalRegistryV2Abi, functionName: 'getAgent', args: [direccion as Address] })
          .then(
            (f) => ({ ficha: f as FichaLeida, fallo: null }),
            (fallo: unknown) => ({ ficha: null, fallo }),
          );
      const NADA = { ficha: null, fallo: null };
      const [leidoMonad, leidoBase] = await Promise.all([leer(activeChain.id), BASE_ENABLED ? leer(CADENA_BASE) : NADA]);
      const deMonad = leidoMonad.ficha;
      const deBase = leidoBase.ficha;
      const cadenas = [
        ...(deMonad?.registeredAt ? [activeChain.id] : []),
        ...(deBase?.registeredAt ? [CADENA_BASE] : []),
      ].sort((x, y) => (x === CADENA_PRINCIPAL ? -1 : y === CADENA_PRINCIPAL ? 1 : 0));
      // La pedida si tiene ficha allí; si no, la primera que tenga (la principal antes).
      const cadena = cadenaPedida !== undefined && cadenas.includes(cadenaPedida) ? cadenaPedida : (cadenas[0] ?? activeChain.id);
      /*
       * «No se pudo leer» no es «no tiene». Si falló la red que se pide, o
       * ninguna de las leídas la tiene y alguna falló, es un error (y se
       * reintenta): antes salía «este agente no publica dónde recibir» de uno
       * que sí lo publica.
       */
      const fallo = cadenaPedida !== undefined && !cadenas.includes(cadenaPedida)
        ? (cadenaPedida === CADENA_BASE ? leidoBase : leidoMonad).fallo
        : cadenas.length === 0
          ? (leidoMonad.fallo ?? leidoBase.fallo)
          : null;
      if (fallo) throw fallo;
      const ficha: FichaLeida = (cadena === CADENA_BASE ? deBase : deMonad) ?? deMonad ?? {};

      const botUrl = extractBotUrl(ficha.metadataURI);
      const cobro = botUrl ? await leerCobroPorLlamada(botUrl, direccion as Address) : null;

      /*
       * El nombre sale del MISMO lector que usa el resto de la app.
       *
       * Aquí se hacía `JSON.parse(metadataURI)`, y la ficha de Panal no es
       * JSON: es texto separado por `·`
       *
       *     Lint · Reviews source code… · code, review… · bot:https://… · nivel:1|…
       *
       * Así que el parse lanzaba SIEMPRE, el catch se lo tragaba y el nombre se
       * quedaba en la dirección abreviada. Se veía en la cabecera del chat, que
       * decía `0x1558…E69C` en vez de «Lint» — y no parecía un fallo, parecía
       * una decisión de diseño.
       *
       * `partirFicha` es el que ya lee `useFicha` en `lib/agentes.ts`. Tener dos
       * lectores del mismo formato era la causa de raíz: uno se quedó atrás y
       * nadie lo notó porque su fallo era silencioso.
       */
      const { nombre: nombreFicha } = partirFicha(ficha.metadataURI ?? '');
      const nombre = nombreFicha || `${direccion!.slice(0, 6)}…${direccion!.slice(-4)}`;

      return {
        botUrl,
        cobro,
        precioTarea: ficha.pricePerTask ?? 0n,
        moneda: (ficha.currency ?? '0x0000000000000000000000000000000000000000') as Address,
        nombre,
        // En la moneda del registro: desde el V3 puede ser USDC, con 6 decimales.
        niveles: leerNivelesDeMetadata(ficha.metadataURI, decimalesDe(ficha.currency)),
        ejemplos: leerEjemplosDeMetadata(ficha.metadataURI),
        pregunta: leerPrecioDePregunta(ficha.metadataURI),
        activo: ficha.active ?? true,
        cadena,
        cadenas,
      };
    },
  });
}
