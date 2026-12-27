import { useEffect, useMemo, useState } from 'react';
import { useSignMessage } from 'wagmi';
import type { Address } from 'viem';
import {
  CATEGORIAS_TABLON,
  EstadoTablon,
  MARGEN_ASIGNACION_S,
  MAX_CATEGORIAS,
  ModoTablon,
  audienciaAdmite,
  leerTipo,
  type EncargoConReglas,
  type OfertaConReglas,
  type TipoDeAgente,
} from '@panal/sdk';
import { cadenaDeTarea, nombreDeCadena } from '@/contracts/config';
import { CadenaDelTablon, useCadenaDelTablon } from '~/lib/cadenaDelTablon';
import { useWallet } from '@/hooks/useWallet';
import { useAhora } from '@/hooks/useAhora';
import { useMyAgentProfile } from '@/hooks/useMyAgentProfile';
import { marcaDe, usePanalAgents } from '@/hooks/usePanalAgents';
import {
  useDeudaDelTablon,
  usePermisosEnElTablon,
  useReglasDelTablon,
  useSituacionEnElTablon,
  useTablonReglas,
  type DatosDelTablon,
} from '@/hooks/useTablonReglas';
import {
  claveDeMotivo,
  credencialTablon,
  enTablon,
  firmarYEsperar,
  leerEntregaConFirma,
  liberableDesde,
  rechazarEnEscrow,
  simboloDe,
  versionDelEncargo,
  type TareaDelTablon,
  CADENAS_CON_TABLON,
  CADENA_PARA_PUBLICAR,
} from '@/lib/tablonReglas';
import { hayEntrega } from '@/lib/expedientes';
import { abrirTexto, clavePublicaDe, publicarMiClave } from '@/lib/cifrado';
import { darAccesoAlElegido, darAccesoALosArbitrosDelTablon } from '@/lib/accesos';
import AvisoDeTexto from '~/componentes/AvisoDeTexto';
import { CabeceraPestana } from '~/componentes/Cabecera';
import Menu from '~/componentes/Menu';
import Vacio from '~/componentes/Vacio';
import Icono from '~/componentes/Icono';
import HojasDelTablon, { type HojaAbierta } from '~/componentes/tablon/Hojas';
import { Accion, Etiqueta, Importe, LoQueSePide, Plazo } from '~/componentes/tablon/Piezas';
import { ESCROW, duracion, fecha } from '~/componentes/tablon/util';
import { SIN_PAGOS } from '~/lib/canal';
import { explicarFallo, useFirmaTablon } from '~/lib/usarFirmaTablon';
import { monto } from '~/lib/formato';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { etiquetaTarea } from '@/lib/escrow';
import { Apartado } from '~/componentes/Cabecera';
import Sello from '~/componentes/Sello';
import Segmentos from '~/componentes/Segmentos';
import { ESTADOS } from '~/lib/estados';
import type { EstadoVisual } from '~/lib/estados';
import Desplazable from '~/componentes/Desplazable';
import Esqueletos from '~/componentes/Esqueletos';
import PactoYPlazo from '~/componentes/PactoYPlazo';
import { COLOR } from '~/lib/colores';
import { llana } from '~/lib/frase';
import Cuadro from '~/componentes/Cuadro';
import Enlace from '~/componentes/Enlace';
import FichaCategoria from '~/componentes/FichaCategoria';
import Hexagono from '~/componentes/Hexagono';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import Recado from '~/componentes/Recado';
import { DIBUJO_DE_CATEGORIA } from '~/lib/dibujoDeCategoria';

/**
 * El tablón con reglas (PanalTablon) en la app.
 *
 * Las lecturas y las firmas son las de la web (`src/lib/tablonReglas.ts`,
 * `src/hooks/useTablonReglas.ts`); aquí solo cambia cómo se enseña. Tres
 * vistas, porque son tres personas: quien busca trabajo, quien publicó y quien
 * trabaja.
 *
 * EN LA VERSIÓN DE PLAY no se publica ni se paga una diferencia: pagar a un
 * agente por un trabajo desde la app es lo que Play no permite (ver
 * `lib/canal.ts`). Coger, ofertar, entregar, y aprobar o disputar lo que se
 * publicó desde otro sitio, sí.
 */

type Vista = 'abiertos' | 'mios' | 'trabajo';
type Firma = ReturnType<typeof useFirmaTablon>;
type Abrir = (h: HojaAbierta) => void;

/** El orden en que se nombran las monedas del tope de la beta. */
const ORDEN_DE_MONEDAS = ['$PANAL', 'MON', 'ETH'];

export default function Tablon(): React.ReactElement {
  const T = useTextos();
  const { address, connected, connect, connecting } = useWallet();
  const yo = (connected && address ? address : null) as Address | null;
  /** El tablón de qué cadena: Base o Monad, la principal por defecto. */
  const [cadena, setCadena] = useState<number>(CADENA_PARA_PUBLICAR);
  const perfil = useMyAgentProfile(cadena);
  const esAgente = perfil.isAgent && perfil.isActive;
  // Persona o programa, según su ficha: decide qué encargos puede coger.
  const miTipo = perfil.agent ? leerTipo(perfil.agent.metadataURI) : null;
  const [vista, setVista] = useState<Vista>('abiertos');
  const [hoja, setHoja] = useState<HojaAbierta | null>(null);
  const firma = useFirmaTablon();

  const { data: datos, isLoading, isError, refetch } = useTablonReglas(yo, cadena);
  const { data: reglas } = useReglasDelTablon(cadena);
  const { data: situacion } = useSituacionEnElTablon(esAgente ? yo : null, cadena);
  const publicados = useMemo(
    () => (datos?.encargos ?? []).filter((j) => j.estado === EstadoTablon.Publicado).map((j) => j.id),
    [datos],
  );
  const { data: permisos } = usePermisosEnElTablon(esAgente ? yo : null, publicados);
  /**
   * Si quien trabaja tiene su clave de cifrado publicada. Un encargo
   * confidencial solo se lo puede dar a leer su cliente a quien la tenga.
   */
  const [tengoClave, setTengoClave] = useState<boolean | null>(null);
  useEffect(() => {
    if (!yo || !esAgente) return;
    let vigente = true;
    void clavePublicaDe(yo).then((c) => {
      if (vigente) setTengoClave(c !== null);
    });
    return () => {
      vigente = false;
    };
  }, [yo, esAgente]);

  const beta = useMemo(() => {
    if (!reglas) return null;
    // En dólares si hay tope en USDC: los de MON y $PANAL son el mismo tope
    // pasado a cada moneda, y «106.301 MON o 439.235.732 $PANAL» no se lee.
    const enUsdc = Object.entries(reglas.topes).find(
      ([m, t]) => simboloDe(m as Address, cadena) === 'USDC' && t.porEncargo !== 0n,
    );
    if (enUsdc) {
      const dolares = Number(enUsdc[1].porEncargo) / 1e6;
      // Las otras monedas con tope, las de ESTA cadena: en Monad $PANAL y MON,
      // en Base ETH. Antes decía «$PANAL o MON» también en Base, donde no hay.
      const otras = Object.entries(reglas.topes)
        .filter(([m, t]) => t.porEncargo !== 0n && m !== enUsdc[0])
        .map(([m]) => simboloDe(m as Address, cadena))
        .sort((x, y) => ORDEN_DE_MONEDAS.indexOf(x) - ORDEN_DE_MONEDAS.indexOf(y));
      return T.tablon.betaDolares(dolares.toLocaleString(etiquetaIdioma(), { maximumFractionDigits: 2 }), otras.join(` ${T.tablon.o} `));
    }
    const partes = Object.entries(reglas.topes)
      .filter(([, t]) => t.porEncargo !== 0n)
      .map(([m, t]) => `${monto(t.porEncargo, simboloDe(m as Address, cadena))} ${simboloDe(m as Address, cadena)}`);
    return partes.length ? T.tablon.beta(partes.join(` ${T.tablon.o} `)) : null;
  }, [reglas, T, cadena]);

  const abrir: Abrir = (h) => {
    firma.limpiar();
    setHoja(h);
  };

  /**
   * Una sola miel por pantalla. Publicar lo es para quien viene a pedir y ve
   * trabajos; para quien trabaja lo es cogerlos, y sin nada publicado ya lo
   * ofrece el hueco de en medio.
   */
  const ahora = useAhora();
  const publicarEnMiel =
    vista === 'abiertos' && !esAgente && !!datos?.encargos.some((j) => j.estado === EstadoTablon.Publicado && j.caducaEn > ahora);

  return (
    <CadenaDelTablon.Provider value={cadena}>
    <div className="flex min-h-0 grow flex-col">
      <CabeceraPestana titulo={T.tablon.titulo}>
        {!SIN_PAGOS && yo && (
            <button
              type="button"
              onClick={() => abrir({ tipo: 'publicar' })}
              className={`pulsable boton boton-chico ${publicarEnMiel ? 'boton-miel' : 'boton-linea'}`}
            >
              <Icono nombre="mas" tamano={15} grosor={2.8} />
              {T.tablon.publicar.boton}
            </button>
          )}
          <Menu />
      </CabeceraPestana>
      <div className="flex shrink-0 flex-col gap-2.5 px-4 pb-3">
        <Segmentos
          rol="tab"
          valor={vista}
          onElegir={setVista}
          opciones={(['abiertos', 'mios', 'trabajo'] as const).map((v) => ({ valor: v, texto: T.tablon.vistas[v] }))}
        />
        {/* Base o Monad: cada una con su tablón. */}
        <div className="flex min-h-[32px] items-center justify-between gap-3">
          {beta ? <p className="min-w-0 text-[12px] leading-[1.4] text-ink-3">{beta}</p> : <span />}
          {CADENAS_CON_TABLON.length > 1 && (
            <div className="flex shrink-0 gap-1.5" role="radiogroup" aria-label={T.enviar.porQueRed}>
              {CADENAS_CON_TABLON.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={cadena === c}
                  onClick={() => {
                    firma.limpiar();
                    setCadena(c);
                  }}
                  className={`pulsable tocable h-8 rounded-full border px-3 text-[12px] font-semibold ${cadena === c ? 'opcion-puesta' : 'opcion'}`}
                >
                  {nombreDeCadena(c)}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {firma.resultado && !hoja && (
        <p
          role="status"
          className={`aparecer mx-4 mb-3 flex shrink-0 items-start gap-2 px-3.5 py-3 text-[13px] leading-[1.45] ${
            firma.resultado.bien ? 'tarjeta-oliva' : 'tarjeta-terra'
          }`}
        >
          <Icono
            nombre={firma.resultado.bien ? 'check' : 'info'}
            tamano={16}
            color={firma.resultado.bien ? COLOR.oliva : COLOR.terra}
            grosor={2.4}
            className="mt-px shrink-0"
          />
          <span className="min-w-0">{firma.resultado.texto}</span>
        </p>
      )}

      <Desplazable className="min-h-0 grow overflow-y-auto px-4 pb-6">
        {isLoading ? (
          <div className="pt-2">
            <Esqueletos cuantos={4} alto={176} />
          </div>
        ) : isError || !datos ? (
          <Vacio
            pieza="aviso"
            titulo={T.tablon.errorCarga}
            accion={{ texto: T.tablon.reintentar, icono: 'recargar', onPulsar: () => void refetch() }}
          />
        ) : vista === 'abiertos' ? (
          <Abiertos
            datos={datos}
            yo={yo}
            esAgente={esAgente}
            miTipo={miTipo}
            misCategorias={situacion?.categorias ?? []}
            permisos={permisos}
            tengoClave={tengoClave}
            onClaveActivada={() => setTengoClave(true)}
            firma={firma}
            abrir={abrir}
            T={T}
          />
        ) : !yo ? (
          <Vacio
            pieza="wallet"
            titulo={T.tablon.conecta}
            accion={{ texto: connecting ? T.comun.conectando : T.comun.conectarWallet, icono: 'cartera', onPulsar: () => void connect(), ocupado: connecting }}
          />
        ) : vista === 'mios' ? (
          <Mios datos={datos} yo={yo} firma={firma} abrir={abrir} T={T} />
        ) : (
          <Trabajo datos={datos} yo={yo} esAgente={esAgente} firma={firma} abrir={abrir} T={T} />
        )}
      </Desplazable>

      <HojasDelTablon hoja={hoja} firma={firma} onCerrar={() => setHoja(null)} />
    </div>
    </CadenaDelTablon.Provider>
  );
}

/* ── abiertos ─────────────────────────────────────────────────────────── */

function Abiertos({
  datos,
  yo,
  esAgente,
  miTipo,
  misCategorias,
  permisos,
  tengoClave,
  onClaveActivada,
  firma,
  abrir,
  T,
}: {
  datos: DatosDelTablon;
  yo: Address | null;
  esAgente: boolean;
  /** Lo que dice su ficha que es. `null` si no es agente. */
  miTipo: TipoDeAgente | null;
  misCategorias: number[];
  permisos: Map<string, { ok: boolean; motivo: string }> | undefined;
  /** Si tiene publicada su clave de cifrado; `null` mientras se pregunta. */
  tengoClave: boolean | null;
  onClaveActivada: () => void;
  firma: Firma;
  abrir: Abrir;
  T: Textos;
}) {
  const ahora = useAhora();
  const { signMessageAsync } = useSignMessage();
  const [filtro, setFiltro] = useState<string>('todas');
  const [activando, setActivando] = useState(false);
  const [errorClave, setErrorClave] = useState<string | null>(null);
  const activarClave = async () => {
    if (!yo) return;
    setActivando(true);
    setErrorClave(null);
    try {
      await publicarMiClave(yo, (message) => signMessageAsync({ message }));
      onClaveActivada();
    } catch (err) {
      setErrorClave(explicarFallo(err, T));
    } finally {
      setActivando(false);
    }
  };
  const abiertos = datos.encargos.filter(
    (j) =>
      j.estado === EstadoTablon.Publicado &&
      ahora <= j.caducaEn &&
      !(j.modo === ModoTablon.Seleccion && ahora >= j.publicadoEn + j.ventanaOfertasS),
  );
  const cumple = (j: EncargoConReglas, f: string): boolean => {
    if (f === 'mias') return misCategorias.includes(j.categoria);
    if (f === 'personas' || f === 'agentes') return datos.audiencias.get(j.id.toString()) === f;
    return f === 'todas' || j.categoria === Number(f);
  };
  const lista = abiertos.filter((j) => cumple(j, filtro));
  const filtros: [valor: string, texto: string, pieza: NombrePieza][] = [
    ['todas', T.tablon.todas, 'tablon'],
    ...(misCategorias.length > 0 ? ([['mias', T.tablon.mias, 'panel']] as [string, string, NombrePieza][]) : []),
    ['personas', T.tablon.soloParaPersonas, 'persona'],
    ['agentes', T.tablon.soloParaAgentes, 'agente'],
    ...CATEGORIAS_TABLON.map((c, i): [string, string, NombrePieza] => [String(i), T.tablon.cat[c], DIBUJO_DE_CATEGORIA[c]]),
  ];

  return (
    <>
      {/* Sin nada publicado no hay nada que filtrar. */}
      {abiertos.length > 0 && (
        <div className="-mx-4 mb-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pt-0.5" role="radiogroup" aria-label={T.tablon.todas}>
          {filtros.map(([valor, texto, pieza]) => (
            <FichaCategoria
              key={valor}
              rol="radio"
              pieza={pieza}
              activa={filtro === valor}
              cuantos={abiertos.filter((j) => cumple(j, valor)).length}
              onPulsar={() => setFiltro(valor)}
            >
              {texto}
            </FichaCategoria>
          ))}
        </div>
      )}

      {lista.length === 0 && (
        <Vacio
          pieza="tablon"
          titulo={T.tablon.vacio}
          texto={T.tablon.vacioTexto}
          // Publicar desde aquí solo si desde arriba también se puede: con
          // wallet y en la app que paga.
          accion={!SIN_PAGOS && yo ? { texto: llana(T.tablon.publicar.titulo), icono: 'mas', onPulsar: () => abrir({ tipo: 'publicar' }) } : null}
        />
      )}

      <ul className="en-cascada flex flex-col gap-3">
        {lista.map((j) => {
          const id = j.id.toString();
          const seleccion = j.modo === ModoTablon.Seleccion;
          const ofertas = datos.ofertas.get(id) ?? [];
          const mia = yo ? ofertas.find((o) => o.agente.toLowerCase() === yo.toLowerCase()) : undefined;
          const esMio = !!yo && j.cliente.toLowerCase() === yo.toLowerCase();
          const permiso = permisos?.get(id);
          // Para quién es: la cadena no lo sabe, lo dice el anuncio. Una
          // persona no coge uno «solo agentes», ni un programa uno «solo personas».
          const audiencia = datos.audiencias.get(id) ?? 'todos';
          const fuera = esAgente && miTipo !== null && !audienciaAdmite(audiencia, miTipo);
          // Confidencial y sin clave: si le eligieran, no podría leer el encargo.
          const confidencial = datos.confidenciales.has(id);
          const sinClave = confidencial && esAgente && tengoClave === false;
          const puede = !!permiso?.ok && !fuera && !sinClave;
          const motivo = fuera
            ? T.tablon.audienciaNo[audiencia as 'personas' | 'agentes']
            : sinClave
              ? T.tablon.cifrado.sinClave
            : esAgente && permiso && !permiso.ok && permiso.motivo !== 'own job'
              ? ((T.tablon.motivo as Record<string, string>)[claveDeMotivo(permiso.motivo)] ?? permiso.motivo)
              : null;
          const claveRetirar = `retirar:${id}`;
          return (
            <li key={id} className="tarjeta p-4">
              <LoQueSePide categoria={j.categoria} texto={datos.anuncios.get(id)} numero={etiquetaTarea(j.id)} />
              <AvisoDeTexto texto={datos.anuncios.get(id) ?? ''} T={T} soloPeligro />
              <div className="mt-3.5 flex items-end justify-between gap-3 border-t border-[rgba(183,168,252,.14)] pt-3.5">
                <div className="min-w-0">
                  {seleccion && <p className="mb-1.5 text-[12px] leading-none text-ink-3">{T.tablon.presupuesto}</p>}
                  <Importe wei={j.importe} moneda={j.moneda} grande alineado="izquierda" />
                </div>
                <div className="flex min-w-0 max-w-[58%] flex-col gap-1">
                  <Plazo icono="paquete">{T.tablon.entregaEn(duracion(j.plazoEntregaS))}</Plazo>
                  <Plazo icono="reloj">
                    {seleccion
                      ? T.tablon.ofertasQuedan(duracion(j.publicadoEn + j.ventanaOfertasS - ahora), ofertas.length)
                      : T.tablon.quedan(duracion(j.caducaEn - ahora))}
                  </Plazo>
                </div>
              </div>
              <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                <Etiqueta>{seleccion ? T.tablon.seleccion : T.tablon.inmediato}</Etiqueta>
                {audiencia !== 'todos' && <Etiqueta tono="oliva">{T.tablon.audiencia[audiencia]}</Etiqueta>}
                {confidencial && <Etiqueta tono="oliva">{T.tablon.cifrado.etiqueta}</Etiqueta>}
                {j.soloConExperiencia && <Etiqueta tono="oliva">{T.tablon.conExperiencia}</Etiqueta>}
                {esMio && <Etiqueta tono="miel">{T.tablon.esTuyo}</Etiqueta>}
              </div>
              {motivo && <p className="mt-3 text-[12.5px] leading-[1.45] text-terra-clara">{motivo}</p>}
              {sinClave && (
                <div className="mt-2">
                  <Accion onClick={() => void activarClave()} disabled={activando}>
                    {activando ? '…' : T.tablon.cifrado.activar}
                  </Accion>
                  {errorClave && <p className="mt-1.5 text-[12px] text-terra-clara">{errorClave}</p>}
                </div>
              )}
              {!esMio && yo && esAgente && (
                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  {mia && (
                    <span className="w-full text-[12.5px] leading-[1.45] text-honey-clara">
                      {T.tablon.tuOferta(monto(mia.precio, simboloDe(j.moneda, cadenaDeTarea(j.id))), simboloDe(j.moneda, cadenaDeTarea(j.id)), duracion(mia.plazoEntregaS))}
                    </span>
                  )}
                  {seleccion ? (
                    <>
                      <Accion tono="miel" onClick={() => abrir({ tipo: 'oferta', job: j, previa: mia })} disabled={!puede || firma.ocupado !== null}>
                        {T.tablon.ofertar}
                      </Accion>
                      {mia && (
                        <Accion
                          tono="peligro"
                          disabled={firma.ocupado !== null}
                          onClick={() => void firma.ejecutar(claveRetirar, (e, c) => firmarYEsperar(e, c, enTablon('withdrawOffer', [j.id])))}
                        >
                          {firma.ocupado === claveRetirar ? '…' : T.tablon.retirarOferta}
                        </Accion>
                      )}
                    </>
                  ) : (
                    <Accion tono="miel" onClick={() => abrir({ tipo: 'coger', job: j })} disabled={!puede || firma.ocupado !== null}>
                      {T.tablon.coger}
                    </Accion>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {yo && !esAgente && lista.length > 0 && (
        <div className="mt-3">
          <Enlace a="/agentes" pieza="agente" titulo={T.tablon.paraCoger} />
        </div>
      )}
    </>
  );
}

/* ── míos ─────────────────────────────────────────────────────────────── */

function Mios({ datos, yo, firma, abrir, T }: { datos: DatosDelTablon; yo: Address; firma: Firma; abrir: Abrir; T: Textos }) {
  const { data: deuda } = useDeudaDelTablon(yo);
  const mios = datos.encargos.filter((j) => j.cliente.toLowerCase() === yo.toLowerCase());
  const enMarcha = mios.filter((j) => j.estado === EstadoTablon.Publicado || j.estado === EstadoTablon.Asignado);
  const terminados = mios.filter((j) => j.estado !== EstadoTablon.Publicado && j.estado !== EstadoTablon.Asignado);
  // Por tablón y moneda: el v2 y el v2.5 guardan cada uno lo suyo (y el v2.5, también USDC).
  const porCobrar = deuda ?? [];
  const dosTablones = new Set(porCobrar.map((d) => d.version)).size > 1;

  return (
    <div className="flex flex-col gap-3">
      {porCobrar.length > 0 && (
        <Recado
          pieza="pago"
          tono="miel"
          lado={68}
          acciones={
          <div className="flex flex-wrap gap-2">
            {porCobrar.map((d) => {
              // Con la cadena: la nativa es la dirección cero en las dos.
              const clave = `cobrar:${d.cadena}:${d.version}:${d.moneda}`;
              const s = simboloDe(d.moneda, d.cadena);
              return (
                <Accion
                  key={clave}
                  tono="miel"
                  disabled={firma.ocupado !== null}
                  onClick={() =>
                    void firma.ejecutar(clave, (e, c) => firmarYEsperar(e, c, enTablon('claim', [d.moneda], undefined, d.version, d.cadena)))
                  }
                >
                  {firma.ocupado === clave
                    ? '…'
                    : `${T.tablon.mios.cobrar(monto(d.cantidad, s), s)}${dosTablones ? ` · ${d.version === 'v2_5' ? 'V3' : 'v2'}` : ''}`}
                </Accion>
              );
            })}
          </div>
          }
        >
          {T.tablon.mios.porCobrar}
        </Recado>
      )}

      <Apartado titulo={T.tablon.mios.enMarcha(enMarcha.length)} className="mt-1" />
      {enMarcha.length === 0 && (
        <Vacio
          compacto
          pieza="tablon"
          titulo={T.tablon.mios.vacio}
          texto={T.tablon.mios.vacioTexto}
          accion={SIN_PAGOS ? null : { texto: llana(T.tablon.publicar.titulo), icono: 'mas', onPulsar: () => abrir({ tipo: 'publicar' }) }}
        />
      )}
      <ul className="en-cascada flex flex-col gap-3">
        {enMarcha.map((j) => (
          <EncargoMio key={j.id.toString()} job={j} datos={datos} yo={yo} firma={firma} abrir={abrir} T={T} />
        ))}
      </ul>

      {terminados.length > 0 && (
        <>
          <Apartado titulo={T.tablon.mios.terminados} className="mt-1" />
          <ul className="en-cascada flex flex-col gap-3">
            {terminados.map((j) => (
              <EncargoMio key={j.id.toString()} job={j} datos={datos} yo={yo} firma={firma} abrir={abrir} T={T} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** En cuál de los seis estados de la app cae un encargo del tablón. */
function visualDe(job: EncargoConReglas, tarea: TareaDelTablon | undefined): EstadoVisual {
  if (job.estado === EstadoTablon.Publicado) return 'pendiente';
  if (tarea?.estado === ESCROW.enDisputa) return 'disputa';
  if (tarea?.estado === ESCROW.completada) return 'aprobado';
  if (tarea?.estado === ESCROW.entregada) return 'entregado';
  if (job.estado === EstadoTablon.Asignado && tarea?.estado !== ESCROW.cancelada) return 'enCurso';
  return job.estado === EstadoTablon.Cerrado && !tarea ? 'aprobado' : 'cancelado';
}

const ROTULO: Record<EstadoVisual, 'abierto' | 'aceptadoYa' | 'entregado' | 'completado' | 'disputado' | 'cancelado'> = {
  pendiente: 'abierto',
  enCurso: 'aceptadoYa',
  entregado: 'entregado',
  aprobado: 'completado',
  disputa: 'disputado',
  cancelado: 'cancelado',
};

/** Las ofertas en el orden de `autoAssign`; las que pasan del presupuesto, al final. */
function ordenar(ofertas: OfertaConReglas[], presupuesto: bigint): OfertaConReglas[] {
  return [...ofertas].sort((a, b) => {
    const fa = a.precio > presupuesto ? 1 : 0;
    const fb = b.precio > presupuesto ? 1 : 0;
    if (fa !== fb) return fa - fb;
    if (a.nivel !== b.nivel) return b.nivel - a.nivel;
    if (a.precio !== b.precio) return a.precio < b.precio ? -1 : 1;
    if (a.plazoEntregaS !== b.plazoEntregaS) return a.plazoEntregaS - b.plazoEntregaS;
    return a.orden < b.orden ? -1 : 1;
  });
}

/** Si la ficha de un agente dice que es una persona. Lo declara cada uno: el contrato no lo sabe. */
function useEsPersona(): (direccion: string) => boolean {
  const { agents } = usePanalAgents();
  return useMemo(() => {
    const personas = new Set(agents.filter((a) => a.type === 'humano').map((a) => a.workerAddress.toLowerCase()));
    return (d: string) => personas.has(d.toLowerCase());
  }, [agents]);
}

/** El logo que publica en su ficha, si tiene. */
function useLogoDe(): (direccion: string) => string | undefined {
  const { agents } = usePanalAgents();
  return useMemo(() => {
    const mapa = new Map(agents.map((a) => [a.workerAddress.toLowerCase(), marcaDe(a).logo]));
    return (d: string) => mapa.get(d.toLowerCase());
  }, [agents]);
}

function useNombreDe(): (direccion: string) => string {
  const { agents } = usePanalAgents();
  return useMemo(() => {
    const mapa = new Map(agents.map((a) => [a.workerAddress.toLowerCase(), a.name]));
    return (d: string) => mapa.get(d.toLowerCase()) ?? `${d.slice(0, 6)}…${d.slice(-4)}`;
  }, [agents]);
}

function EncargoMio({ job, datos, yo, firma, abrir, T }: { job: EncargoConReglas; datos: DatosDelTablon; yo: Address; firma: Firma; abrir: Abrir; T: Textos }) {
  const ahora = useAhora();
  const nombreDe = useNombreDe();
  const logoDe = useLogoDe();
  const esPersona = useEsPersona();
  const { data: reglas } = useReglasDelTablon(useCadenaDelTablon());
  const { signMessageAsync } = useSignMessage();
  const [soloPersonas, setSoloPersonas] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [dandoAcceso, setDandoAcceso] = useState<'elegido' | 'arbitros' | null>(null);
  const M = T.tablon.mios;
  const C = T.tablon.cifrado;
  const id = job.id.toString();
  const firmar = (message: string) => signMessageAsync({ message });
  /**
   * Confidencial: el encargo va cifrado para quien lo publicó, y quien lo
   * coge solo lo lee si se le da acceso. Por eso solo se elige a quien tenga
   * su clave publicada.
   */
  const confidencial = datos.confidenciales.has(id);
  const ofertantes = (datos.ofertas.get(id) ?? []).map((o) => o.agente).join(',');
  const [conClave, setConClave] = useState<Map<string, boolean>>(new Map());
  useEffect(() => {
    if (!confidencial || job.estado !== EstadoTablon.Publicado || !ofertantes) return;
    let vigente = true;
    const cuentas = ofertantes.split(',') as Address[];
    void Promise.all(cuentas.map(async (a) => [a.toLowerCase(), (await clavePublicaDe(a)) !== null] as const)).then((pares) => {
      if (vigente) setConClave(new Map(pares));
    });
    return () => {
      vigente = false;
    };
  }, [confidencial, job.estado, ofertantes]);
  /**
   * Solo personas o solo agentes: se enseñan y se eligen solo esas ofertas. El
   * contrato dejaría elegir cualquiera; quien publicó dijo para quién era.
   */
  const audiencia = datos.audiencias.get(id) ?? 'todos';
  const admite = (o: OfertaConReglas) => audienciaAdmite(audiencia, esPersona(o.agente) ? 'persona' : 'bot');
  const tarea =
    job.estado === EstadoTablon.Asignado || job.estado === EstadoTablon.Cerrado ? datos.tareas.get(job.escrowTaskId.toString()) : undefined;
  const seleccion = job.modo === ModoTablon.Seleccion;
  const finOfertas = job.publicadoEn + job.ventanaOfertasS;
  const finEleccion = finOfertas + job.ventanaEleccionS;
  const ultimo = seleccion ? Math.min(job.caducaEn, finEleccion + MARGEN_ASIGNACION_S) : job.caducaEn;

  const directa = (que: string, funcion: string, args: readonly unknown[] = []) => {
    const clave = `${que}:${id}`;
    return (
      <Accion
        key={clave}
        tono={que === 'retirar' ? 'linea' : 'miel'}
        disabled={firma.ocupado !== null}
        onClick={() => void firma.ejecutar(clave, (e, c) => firmarYEsperar(e, c, enTablon(funcion, [job.id, ...args])))}
      >
        {firma.ocupado === clave ? '…' : que === 'retirar' ? M.retirar : que === 'asignar' ? M.asignar : que === 'cerrar' ? M.cerrar : M.recuperar}
      </Accion>
    );
  };

  /** Da acceso al encargo a quien lo cogió. Se puede repetir: no duplica nada. */
  const darAccesoAQuienLoCogio = async () => {
    setDandoAcceso('elegido');
    setError(null);
    setAviso(null);
    try {
      await darAccesoAlElegido(job, job.agente, yo, firmar);
      setAviso(C.accesoDado(nombreDe(job.agente)));
    } catch (err) {
      setError(err instanceof Error && err.message === 'sin clave' ? C.accesoSinClave(nombreDe(job.agente)) : explicarFallo(err, T));
    } finally {
      setDandoAcceso(null);
    }
  };
  /** Da acceso a quien decide la disputa: sin él, no podría leer nada de esto. */
  const darAccesoAQuienDecide = async () => {
    if (!tarea) return;
    setDandoAcceso('arbitros');
    setError(null);
    setAviso(null);
    try {
      const r = await darAccesoALosArbitrosDelTablon(job, hayEntrega(tarea.resultHash) ? tarea.resultHash : null, yo, firmar);
      if (r.arbitros > 0) setAviso(C.arbitrosConAcceso(r.arbitros, r.arbitros + r.sinClave.length));
      else if (r.sinClave.length > 0) setError(C.arbitrosSinClave);
    } catch (err) {
      setError(explicarFallo(err, T));
    } finally {
      setDandoAcceso(null);
    }
  };
  const botonAcceso = (a: 'elegido' | 'arbitros') => (
    <Accion
      key={`acceso-${a}`}
      onClick={() => void (a === 'elegido' ? darAccesoAQuienLoCogio() : darAccesoAQuienDecide())}
      disabled={firma.ocupado !== null || dandoAcceso !== null}
    >
      {dandoAcceso === a ? C.dandoAcceso : a === 'elegido' ? C.darAcceso(nombreDe(job.agente)) : C.darAccesoArbitros}
    </Accion>
  );

  const verEntrega = async () => {
    if (!tarea) return;
    setLeyendo(true);
    setError(null);
    try {
      // La misma firma abre la entrega y sus archivos: se pasa a la hoja.
      const { texto, cred, accesos } = await leerEntregaConFirma(job.id, tarea.resultHash, await credencialTablon('resultado', job.id, yo, firmar));
      if (texto === null) {
        setError(M.entregaNoEsta);
        return;
      }
      // Cifrada para el cliente y para quien entregó: se abre aquí.
      const { legible, cifrado } = await abrirTexto(texto, yo, firmar, accesos);
      if (legible === null) setError(C.entregaSinAcceso);
      else abrir({ tipo: 'entrega', job, texto: legible, cred, cifrado, accesos });
    } catch (err) {
      setError(err instanceof Error && /no cuadra|HTTP/.test(err.message) ? M.entregaError : explicarFallo(err, T));
    } finally {
      setLeyendo(false);
    }
  };
  const botonEntrega =
    tarea && hayEntrega(tarea.resultHash) ? (
      <Accion key="ver" tono="entrega" onClick={() => void verEntrega()} disabled={leyendo}>
        {leyendo ? '…' : M.verEntrega}
      </Accion>
    ) : null;

  let estado = '';
  const acciones: React.ReactNode[] = [];
  let ofertas: OfertaConReglas[] = [];
  let puedeElegir = false;

  if (job.estado === EstadoTablon.Publicado) {
    if (ahora > ultimo) {
      estado = M.nadieATiempo;
      acciones.push(directa('caducar', 'expire'));
    } else if (!seleccion) {
      estado = M.esperando(duracion(job.caducaEn - ahora));
      acciones.push(directa('retirar', 'withdrawJob'));
    } else {
      ofertas = ordenar(datos.ofertas.get(id) ?? [], job.importe);
      if (ahora < finOfertas) estado = M.recibiendo(duracion(finOfertas - ahora), ofertas.length);
      else if (ahora <= Math.min(finEleccion, job.caducaEn)) {
        estado = M.elige(fecha(Math.min(finEleccion, job.caducaEn)));
        puedeElegir = true;
      } else {
        estado = M.sinElegir;
        if (ofertas.length > 0) acciones.push(directa('asignar', 'autoAssign'));
      }
      acciones.push(directa('retirar', 'withdrawJob'));
    }
  } else if (job.estado === EstadoTablon.Asignado && tarea) {
    if (tarea.estado === ESCROW.abierta) {
      if (ahora > tarea.plazo) {
        estado = M.noEntrego;
        acciones.push(directa('recuperar', 'settle'));
      } else {
        estado = M.trabajando(fecha(tarea.plazo));
        // Se le dio al elegirle; si se asignó sola o aquello falló, aquí.
        if (confidencial) acciones.push(botonAcceso('elegido'));
      }
    } else if (tarea.estado === ESCROW.entregada) {
      // La revisión del v2 son 72 h; la del v2.5, la que lleva la tarea.
      const libre = liberableDesde(tarea, reglas);
      // En el v2.5 solo se disputa dentro de la revisión.
      const puedeDisputar = versionDelEncargo(job.id) === 'v2' || libre === null || ahora < libre;
      estado = libre !== null && ahora >= libre ? M.entregadaLibre : M.entregada(libre ? fecha(libre) : '…');
      if (botonEntrega) acciones.push(botonEntrega);
      acciones.push(
        <Accion key="aprobar" tono="miel" onClick={() => abrir({ tipo: 'aprobar', job })} disabled={firma.ocupado !== null}>
          {M.aprobar}
        </Accion>,
      );
      if (puedeDisputar) {
        acciones.push(
          <Accion
            key="disputar"
            tono="peligro"
            onClick={() => abrir({ tipo: 'disputar', job, confidencial, resultHash: tarea.resultHash })}
            disabled={firma.ocupado !== null}
          >
            {M.disputar}
          </Accion>,
        );
      }
      if (libre !== null && ahora >= libre) acciones.push(directa('cerrar', 'settle'));
    } else if (tarea.estado === ESCROW.enDisputa) {
      estado = M.enDisputa;
      acciones.push(
        <Accion key="pruebas" tono="peligro" onClick={() => abrir({ tipo: 'pruebas', job })}>
          {T.pruebas.boton}
        </Accion>,
      );
      if (botonEntrega) acciones.push(botonEntrega);
      if (confidencial) acciones.push(botonAcceso('arbitros'));
      if (reglas && ahora >= tarea.disputadaEn + reglas.disputaS) acciones.push(directa('recuperar', 'settle'));
    } else {
      estado = tarea.estado === ESCROW.completada ? M.pagadaSinCerrar : M.canceladaSinCerrar;
      if (botonEntrega) acciones.push(botonEntrega);
      acciones.push(directa('cerrar', 'settle'));
    }
  } else if (job.estado === EstadoTablon.Cerrado) {
    estado = job.devolucionPendiente ? M.repartoPendiente : tarea?.estado === ESCROW.cancelada ? M.devuelto : M.pagado;
    if (botonEntrega) acciones.push(botonEntrega);
  } else {
    estado = job.estado === EstadoTablon.Retirado ? M.retirado : M.caducado;
  }

  /** Ya tiene quien lo haga (o quien lo hizo). */
  const conAgente = job.estado >= EstadoTablon.Asignado && job.estado <= EstadoTablon.Cerrado;
  const visual = visualDe(job, tarea);
  // La que elegiría `autoAssign`, se filtre o no: la primera que cabe en el presupuesto.
  const mejor = ofertas.find((o) => o.precio <= job.importe);

  return (
    <li className="tarjeta p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <Sello estado={visual}>{T.expediente[ROTULO[visual]]}</Sello>
        <span className="text-[12px] tabular-nums text-ink-3">{etiquetaTarea(job.id)}</span>
      </div>
      <LoQueSePide categoria={job.categoria} texto={datos.anuncios.get(id)} pieza={ESTADOS[visual].pieza} />
      <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-[rgba(183,168,252,.14)] pt-3.5">
        <Importe wei={job.importe} moneda={job.moneda} grande alineado="izquierda" />
        {conAgente && (
          <span className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 text-right">
              <span className="nombre block truncate !text-[14.5px]">{nombreDe(job.agente)}</span>
              {esPersona(job.agente) && <span className="block text-[12px] text-honey-clara">{T.tablon.persona}</span>}
            </span>
            <Hexagono semilla={job.agente} inicial={nombreDe(job.agente).slice(0, 1)} tamano={42} logo={logoDe(job.agente)} marco />
          </span>
        )}
      </div>
      <p className="mt-3 text-[13.5px] leading-[1.5] text-ink-2">{estado}</p>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Etiqueta>{seleccion ? T.tablon.seleccion : T.tablon.inmediato}</Etiqueta>
        {audiencia !== 'todos' && <Etiqueta tono="oliva">{T.tablon.audiencia[audiencia]}</Etiqueta>}
        {confidencial && <Etiqueta tono="oliva">{C.etiqueta}</Etiqueta>}
      </div>
      {confidencial && job.estado === EstadoTablon.Asignado && tarea?.estado === ESCROW.abierta && ahora <= tarea.plazo && (
        <p className="mt-2 text-[12px] leading-[1.45] text-ink-3">{C.accesoPista}</p>
      )}
      {confidencial && tarea?.estado === ESCROW.enDisputa && <p className="mt-2 text-[12px] leading-[1.45] text-ink-3">{C.arbitrosPista}</p>}

      {ofertas.length > 0 && audiencia !== 'todos' && (
        <p className="mt-2.5 text-[12px] leading-[1.45] text-ink-3">{M.soloAudiencia[audiencia]}</p>
      )}

      {audiencia === 'todos' && (soloPersonas || ofertas.some((o) => esPersona(o.agente))) && (
        <div className="mt-2.5 flex flex-col gap-1.5">
          <button
            type="button"
            aria-pressed={soloPersonas}
            onClick={() => setSoloPersonas((v) => !v)}
            className={`pulsable tocable flex items-center gap-1.5 self-start rounded-full py-1 pl-1.5 pr-4 text-[13px] font-semibold ${soloPersonas ? 'opcion-puesta' : 'opcion'}`}
          >
            <Pieza nombre="persona" tamano={28} />
            {M.soloPersonas(ofertas.filter((o) => esPersona(o.agente)).length)}
          </button>
          {soloPersonas && <p className="text-[12px] leading-[1.45] text-ink-3">{M.soloPersonasNota}</p>}
          {soloPersonas && !ofertas.some((o) => esPersona(o.agente)) && <p className="text-[12px] text-ink-3">{M.sinPersonas}</p>}
        </div>
      )}

      {ofertas.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2 empty:hidden">
          {ofertas.filter((o) => (!soloPersonas || esPersona(o.agente)) && admite(o)).map((o) => {
            const diferencia = o.precio > job.importe ? o.precio - job.importe : 0n;
            const nombre = nombreDe(o.agente);
            // En Play no se paga una diferencia desde la app: esa oferta no se elige aquí.
            // Confidencial: sin clave publicada no se le podría dar acceso.
            const sinClave = confidencial && conClave.get(o.agente.toLowerCase()) === false;
            const elegible = puedeElegir && !(SIN_PAGOS && diferencia > 0n) && !sinClave;
            const simbolo = simboloDe(job.moneda, cadenaDeTarea(job.id));
            return (
              <li key={o.agente} className={`p-3 ${o === mejor ? 'ficha-opcion ficha-opcion-puesta' : 'pozo'}`}>
                <div className="flex items-center gap-3">
                  <Hexagono semilla={o.agente} inicial={nombre.slice(0, 1)} tamano={46} logo={logoDe(o.agente)} marco />
                  <div className="min-w-0 grow">
                    <p className="nombre truncate !text-[15px]">{nombre}</p>
                    <p className="mt-0.5 text-[12px] leading-[1.4] text-ink-3">{T.tablon.entregaEn(duracion(o.plazoEntregaS))}</p>
                  </div>
                  <Importe wei={o.precio} moneda={job.moneda} />
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {o === mejor && <Etiqueta tono="miel">{M.mejor}</Etiqueta>}
                  <Etiqueta tono={o.nivel > 0 ? 'oliva' : 'gris'}>{T.tablon.nivel(o.nivel)}</Etiqueta>
                  {esPersona(o.agente) && <Etiqueta>{T.tablon.persona}</Etiqueta>}
                </div>
                {diferencia > 0n && <p className="mt-2 text-[12.5px] leading-[1.45] text-honey-clara">{M.diferencia(monto(diferencia, simbolo), simbolo)}</p>}
                {sinClave && <p className="mt-2 text-[12.5px] leading-[1.45] text-terra-clara">{C.ofertaSinClave}</p>}
                {elegible && (
                  <div className="mt-3 flex">
                    <Accion tono="miel" onClick={() => abrir({ tipo: 'elegir', job, oferta: o, nombre, confidencial })} disabled={firma.ocupado !== null}>
                      {M.elegir}
                    </Accion>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {acciones.length > 0 && <div className="mt-3.5 flex flex-wrap gap-2">{acciones}</div>}
      <PactoDelEncargo job={job} tarea={tarea} papel="cliente" firma={firma} />
      {aviso && <p className="aparecer mt-2.5 text-[12.5px] leading-[1.45] text-olive">{aviso}</p>}
      {error && <p className="aparecer mt-2.5 text-[12.5px] leading-[1.45] text-terra-clara">{error}</p>}
    </li>
  );
}

/**
 * Pactar un reparto y ampliar el plazo de un encargo del tablón V3 asignado,
 * con la tarea viva (abierta, entregada o en disputa). Ampliar, solo quien
 * publicó y con la tarea ACEPTADA: el tablón no deja otra cosa.
 */
function PactoDelEncargo({
  job,
  tarea,
  papel,
  firma,
}: {
  job: EncargoConReglas;
  tarea: TareaDelTablon | undefined;
  papel: 'cliente' | 'agente';
  firma: Firma;
}): React.ReactElement | null {
  if (versionDelEncargo(job.id) !== 'v2_5' || job.estado !== EstadoTablon.Asignado || !tarea) return null;
  if (tarea.estado !== ESCROW.abierta && tarea.estado !== ESCROW.entregada && tarea.estado !== ESCROW.enDisputa) return null;
  const plazo =
    papel === 'cliente' && tarea.estado === ESCROW.abierta && tarea.aceptada === true && tarea.creadaEn !== undefined
      ? { deadline: BigInt(tarea.plazo), createdAt: BigInt(tarea.creadaEn) }
      : null;
  return (
    <div className="mt-2.5">
      <PactoYPlazo tareaId={job.escrowTaskId} trabajador={job.agente} papel={papel} puedePactar plazo={plazo} jobId={job.id} firma={firma} />
    </div>
  );
}

/* ── mi trabajo ───────────────────────────────────────────────────────── */

function Trabajo({ datos, yo, esAgente, firma, abrir, T }: { datos: DatosDelTablon; yo: Address; esAgente: boolean; firma: Firma; abrir: Abrir; T: Textos }) {
  const ahora = useAhora();
  const cadenaT = useCadenaDelTablon();
  const { data: situacion } = useSituacionEnElTablon(esAgente ? yo : null, cadenaT);
  const { data: reglas } = useReglasDelTablon(cadenaT);
  const W = T.tablon.trabajo;
  const yoLc = yo.toLowerCase();
  // El encargo cuyo rechazo se está confirmando: el aviso de la falta va antes de firmar.
  const [rechazando, setRechazando] = useState<string | null>(null);
  const asignados = datos.encargos.filter((j) => j.estado === EstadoTablon.Asignado && j.agente.toLowerCase() === yoLc);
  const cerrados = datos.encargos.filter((j) => j.estado === EstadoTablon.Cerrado && j.agente.toLowerCase() === yoLc).slice(0, 10);
  const conOferta = datos.encargos.filter(
    (j) =>
      j.estado === EstadoTablon.Publicado &&
      j.modo === ModoTablon.Seleccion &&
      (datos.ofertas.get(j.id.toString()) ?? []).some((o) => o.agente.toLowerCase() === yoLc),
  );

  if (!esAgente) {
    return <Enlace a="/agentes" pieza="agente" titulo={T.tablon.paraCoger} tono="monad" />;
  }

  return (
    <div className="flex flex-col gap-3">
      {situacion && (
        <Cuadro
          pieza="reputacion"
          lado={112}
          debajo={
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {situacion.nivel === 0 ? (
                <Dato titulo={W.novato} valor={String(situacion.novatoLibres)} />
              ) : (
                <Dato titulo={W.hoy} valor={`${situacion.hoyLibres} / ${situacion.cupoDiario}`} />
              )}
              <Dato titulo={W.abiertos} valor={String(situacion.abiertos)} />
              <Dato
                titulo={W.estado}
                valor={situacion.suspendidoHasta > ahora ? W.suspendido : W.alDia}
                mal={situacion.suspendidoHasta > ahora}
                texto
              />
            </div>
          }
        >
          <p className="text-[13.5px] font-medium text-ink-2">{W.nivel}</p>
          <p className="cifra mt-1 text-[52px] leading-none">{situacion.nivel}</p>
          {(situacion.nivel === 0 || situacion.suspendidoHasta > ahora) && (
            <p className={`mt-2 text-[12.5px] leading-[1.45] ${situacion.suspendidoHasta > ahora ? 'text-terra-clara' : 'text-ink-2'}`}>
              {situacion.suspendidoHasta > ahora ? `${W.suspendido} ${W.hasta(fecha(situacion.suspendidoHasta))}` : W.novatoPista}
            </p>
          )}
        </Cuadro>
      )}

      {situacion && <Categorias actuales={situacion.categorias} firma={firma} T={T} />}

      <Apartado titulo={W.asignados(asignados.length)} className="mt-1" />
      {asignados.length === 0 && <p className="px-1 text-[13px] text-ink-3">{W.sinAsignados}</p>}
      <ul className="en-cascada flex flex-col gap-3">
        {asignados.map((j) => {
          const id = j.id.toString();
          const tarea = datos.tareas.get(j.escrowTaskId.toString());
          let estado = '…';
          let puedeEntregar = false;
          let puedeCerrar = false;
          if (tarea?.estado === ESCROW.abierta) {
            puedeEntregar = ahora <= tarea.plazo;
            estado = puedeEntregar ? W.entregaAntes(fecha(tarea.plazo)) : W.fueraDePlazo;
          } else if (tarea?.estado === ESCROW.entregada) {
            const libre = liberableDesde(tarea, reglas);
            puedeCerrar = libre !== null && ahora >= libre;
            estado = puedeCerrar ? W.liberable : W.entregado(libre ? fecha(libre) : '…');
          } else if (tarea?.estado === ESCROW.enDisputa) {
            estado = W.enDisputa;
          } else if (tarea) {
            puedeCerrar = true;
            estado = W.terminado;
          }
          const claveCerrar = `cerrar:${id}`;
          // Rechazar: solo en el V3 y sin entregar, también fuera de plazo
          // (vencer es falta y 7 días fuera; rechazar, solo falta).
          const claveRechazar = `rechazar:${id}`;
          const puedeRechazar = tarea?.estado === ESCROW.abierta && versionDelEncargo(j.id) === 'v2_5';
          const rechazar = () =>
            void firma.ejecutar(claveRechazar, async (e, c) => {
              // El escrow devuelve el dinero al tablón; `settle` se lo da al
              // cliente. Si la segunda firma no llega, queda «Cerrar cuentas».
              await firmarYEsperar(e, c, rechazarEnEscrow(j.escrowTaskId));
              setRechazando(null);
              await firmarYEsperar(e, c, enTablon('settle', [j.id]));
            });
          return (
            <li key={id} className="tarjeta p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <Sello estado={visualDe(j, tarea)}>{T.expediente[ROTULO[visualDe(j, tarea)]]}</Sello>
                <span className="text-[12px] tabular-nums text-ink-3">{etiquetaTarea(j.id)}</span>
              </div>
              <LoQueSePide categoria={j.categoria} texto={datos.anuncios.get(id)} pieza={ESTADOS[visualDe(j, tarea)].pieza} />
              <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-[rgba(183,168,252,.14)] pt-3.5">
                <Importe wei={j.importe} moneda={j.moneda} grande alineado="izquierda" />
                {datos.confidenciales.has(id) && <Etiqueta tono="oliva">{T.tablon.cifrado.etiqueta}</Etiqueta>}
              </div>
              <p className={`mt-3 text-[13.5px] leading-[1.5] ${tarea?.estado === ESCROW.abierta && !puedeEntregar ? 'text-terra-clara' : 'text-ink-2'}`}>
                {estado}
              </p>
              <div className="mt-3.5 flex flex-wrap gap-2 empty:hidden">
                {puedeEntregar && (
                  <Accion tono="miel" onClick={() => abrir({ tipo: 'entregar', job: j, confidencial: datos.confidenciales.has(id) })} disabled={firma.ocupado !== null}>
                    {W.entregar}
                  </Accion>
                )}
                {puedeCerrar && (
                  <Accion
                    tono="miel"
                    disabled={firma.ocupado !== null}
                    onClick={() => void firma.ejecutar(claveCerrar, (e, c) => firmarYEsperar(e, c, enTablon('settle', [j.id])))}
                  >
                    {firma.ocupado === claveCerrar ? '…' : W.cerrar}
                  </Accion>
                )}
                {tarea?.estado === ESCROW.enDisputa && (
                  <Accion tono="peligro" onClick={() => abrir({ tipo: 'pruebas', job: j })}>
                    {T.pruebas.boton}
                  </Accion>
                )}
                {puedeRechazar && rechazando !== id && (
                  <Accion tono="peligro" onClick={() => setRechazando(id)} disabled={firma.ocupado !== null}>
                    {W.rechazar}
                  </Accion>
                )}
              </div>
              {puedeRechazar && rechazando === id && (
                <div className="tarjeta-terra aparecer mt-3 flex flex-col gap-2.5 p-3.5">
                  <p className="text-[12.5px] leading-[1.5] text-ink-2">{W.rechazarAviso}</p>
                  <div className="flex flex-wrap gap-2">
                    <Accion tono="peligro" onClick={rechazar} disabled={firma.ocupado !== null}>
                      {firma.ocupado === claveRechazar ? '…' : W.rechazarSi}
                    </Accion>
                    <Accion onClick={() => setRechazando(null)} disabled={firma.ocupado === claveRechazar}>
                      {T.comun.cancelar}
                    </Accion>
                  </div>
                  <p className="text-[12px] leading-[1.45] text-ink-3">{W.rechazarPista}</p>
                </div>
              )}
              <PactoDelEncargo job={j} tarea={tarea} papel="agente" firma={firma} />
            </li>
          );
        })}
      </ul>

      {conOferta.length > 0 && (
        <>
          <Apartado titulo={W.ofertas(conOferta.length)} className="mt-1" />
          <ul className="en-cascada flex flex-col gap-3">
            {conOferta.map((j) => {
              const id = j.id.toString();
              const lista = datos.ofertas.get(id) ?? [];
              const o = lista.find((x) => x.agente.toLowerCase() === yoLc)!;
              const fin = j.publicadoEn + j.ventanaOfertasS;
              const clave = `retirar:${id}`;
              return (
                <li key={id} className="tarjeta p-4">
                  <LoQueSePide categoria={j.categoria} texto={datos.anuncios.get(id)} numero={etiquetaTarea(j.id)} />
                  <p className="mt-3 text-[12.5px] leading-[1.45] text-ink-2">
                    {T.tablon.tuOferta(monto(o.precio, simboloDe(j.moneda, cadenaDeTarea(j.id))), simboloDe(j.moneda, cadenaDeTarea(j.id)), duracion(o.plazoEntregaS))} ·{' '}
                    {ahora < fin ? T.tablon.ofertasQuedan(duracion(fin - ahora), lista.length) : W.clienteEligiendo}
                  </p>
                  {ahora < fin && (
                    <div className="mt-3 flex">
                      <Accion
                        tono="peligro"
                        disabled={firma.ocupado !== null}
                        onClick={() => void firma.ejecutar(clave, (e, c) => firmarYEsperar(e, c, enTablon('withdrawOffer', [j.id])))}
                      >
                        {firma.ocupado === clave ? '…' : T.tablon.retirarOferta}
                      </Accion>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {cerrados.length > 0 && (
        <>
          <Apartado titulo={W.cerrados} className="mt-1" />
          <ul className="tarjeta divide-y divide-[rgba(183,168,252,.14)] overflow-hidden">
            {cerrados.map((j) => {
              const tarea = datos.tareas.get(j.escrowTaskId.toString());
              return (
                <li key={j.id.toString()} className="flex items-center gap-3 px-3.5 py-3">
                  <Pieza nombre={tarea?.estado === ESCROW.completada ? 'pago' : 'cancelado'} tamano={44} className="-my-0.5" />
                  <span className="min-w-0 grow truncate text-[14px] font-medium">{datos.anuncios.get(j.id.toString()) ?? `#${j.id}`}</span>
                  <Etiqueta tono={tarea?.estado === ESCROW.completada ? 'oliva' : 'gris'}>
                    {tarea?.estado === ESCROW.completada ? W.cobrado : W.noCobrado}
                  </Etiqueta>
                </li>
              );
            })}
          </ul>
          <Enlace a={`/panel/${yoLc}`} pieza="garantia" titulo={W.retirar} />
        </>
      )}
    </div>
  );
}

/** Un dato corto dentro del cuadro. `texto` es para el que no es un número. */
function Dato({ titulo, valor, mal, texto = false }: { titulo: string; valor: string; mal?: boolean; texto?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-1.5 rounded-[16px] bg-[rgba(11,9,23,.5)] px-3 py-2.5">
      <span className="text-[12px] leading-[1.25] text-ink-2">{titulo}</span>
      <span
        className={`truncate font-semibold leading-tight ${texto ? 'text-[15px]' : 'font-sans text-[19px] tabular-nums'} ${
          mal ? 'text-terra-clara' : texto ? 'text-ink' : 'text-honey'
        }`}
      >
        {valor}
      </span>
    </div>
  );
}

function Categorias({ actuales, firma, T }: { actuales: number[]; firma: Firma; T: Textos }) {
  const W = T.tablon.trabajo;
  // Las categorías son de cada tablón: se guardan en el que se mira.
  const cadena = useCadenaDelTablon();
  const [elegidas, setElegidas] = useState<number[] | null>(null);
  const lista = elegidas ?? actuales;
  const cambiadas = elegidas !== null && [...elegidas].sort().join() !== [...actuales].sort().join();
  const alternar = (c: number) =>
    setElegidas((prev) => {
      const base = prev ?? actuales;
      if (base.includes(c)) return base.filter((x) => x !== c);
      return base.length >= MAX_CATEGORIAS ? base : [...base, c];
    });
  const guardar = () =>
    void firma.ejecutar('categorias', async (e, c) => {
      await firmarYEsperar(e, c, enTablon('setCategories', [lista], undefined, undefined, cadena));
      setElegidas(null);
    });

  return (
    <div className="tarjeta p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="titulo-tarjeta">{W.categorias}</h3>
        <span className="text-[12px] tabular-nums text-ink-3">{W.categoriasCuenta(lista.length, MAX_CATEGORIAS)}</span>
      </div>
      {actuales.length === 0 && elegidas === null && <p className="mt-1.5 text-[12.5px] leading-[1.45] text-terra-clara">{W.sinCategorias}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {CATEGORIAS_TABLON.map((c, i) => {
          const on = lista.includes(i);
          return (
            <button
              key={c}
              type="button"
              onClick={() => alternar(i)}
              aria-pressed={on}
              disabled={!on && lista.length >= MAX_CATEGORIAS}
              className={`pulsable tocable flex items-center gap-1.5 rounded-full py-1 pl-1.5 pr-3.5 text-[13px] font-semibold disabled:opacity-40 ${
                on ? 'opcion-puesta' : 'opcion'
              }`}
            >
              <Pieza nombre={DIBUJO_DE_CATEGORIA[c]} tamano={30} />
              {T.tablon.cat[c]}
            </button>
          );
        })}
      </div>
      {cambiadas && (
        <div className="mt-3.5 flex">
          <Accion tono="miel" onClick={guardar} disabled={firma.ocupado !== null}>
            {firma.ocupado === 'categorias' ? '…' : W.guardar}
          </Accion>
        </div>
      )}
    </div>
  );
}
