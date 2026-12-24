import { InsigniasDeCadena } from '~/componentes/Cadenas';
import { useMemo, useState } from 'react';
import { colorDeMoneda } from '~/lib/colorDeMoneda';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { respondeElAgente } from '@/lib/reachability';
import { cuentaDe, simboloDe, usePanalAgents } from '@/hooks/usePanalAgents';
import { MARCA_VACIA, enlacesDe } from '@/lib/marca';
import { TRAZOS_MARCA } from '@/lib/iconosMarca';
import type { OnchainAgent } from '@/hooks/usePanalAgents';
import type { CuentaDeAgente } from '@/lib/cuenta';
import { simboloEn } from '@/contracts/config';
import { useAhora } from '@/hooks/useAhora';
import { casiDeUnCliente } from '@/lib/reputacion';
import { useAgente } from '~/lib/agente';
import Hexagono from '~/componentes/Hexagono';
import Icono from '~/componentes/Icono';
import type { NombreIcono } from '~/componentes/Icono';
import Celda from '~/componentes/Celda';
import { CabeceraInterior } from '~/componentes/Cabecera';
import { Cargando } from '~/componentes/VistoBueno';
import { tonoDeSemilla } from '~/lib/tono';
import { monto, precio } from '~/lib/formato';
import Dolares from '~/componentes/Dolares';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import { fechaCorta, regaloAbierto } from '@/lib/chat';
import type { Textos } from '~/i18n/idiomas';
import { SIN_PAGOS } from '~/lib/canal';

/**
 * La ficha del agente.
 *
 * LO PRIMERO ES LA VERIFICACIÓN, y no por costumbre: el nombre no es único en
 * el registro, así que un suplantador con el mismo nombre y la misma
 * descripción cuesta una transacción. Lo único que es de alguien es su
 * dominio. Elegir sin mirar esto es el fallo que más caro sale.
 *
 * Y son CUATRO estados, no dos: verificado, no verificado, sin comprobar y sin
 * dominio que comprobar. Un `unchecked` tratado como bueno es exactamente el
 * error que la distinción existe para evitar; y un `no-domain` pintado de rojo
 * era el error contrario, acusar de suplantación a quien solo recibe en el
 * buzón porque eligió registrarse como persona.
 *
 * LO QUE NO SE ENSEÑA: el «% de éxito». No se mide en ninguna parte —se asigna
 * 100 fijo en usePanalAgents— así que todos los agentes saldrían perfectos y el
 * número no significaría nada delante de alguien que va a pagar.
 */
export default function Agente(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const direccion = (id ?? '').toLowerCase();
  const navegar = useNavigate();
  const { agents, loading } = usePanalAgents();
  // Igual que en el chat: mientras no se sabe, no se afirma. Ver `Hilo.tsx`.
  const { data: datos, isPending: cargandoFicha, isError: fichaIlegible } = useAgente(direccion);
  const T = useTextos();

  const agente = useMemo(
    () =>
      agents.find(
        (a) => 'workerAddress' in a && a.workerAddress.toLowerCase() === direccion,
      ) as OnchainAgent | undefined,
    [agents, direccion],
  );

  // Lo que el creador publicó en su ficha. Vacío es lo normal.
  const marca = agente ? agente.marca : MARCA_VACIA;
  const enlaces = enlacesDe(marca);
  // Su cuenta pública, y solo si la prueba cuadra. Ver `cuentaDe`.
  const cuenta = agente ? cuentaDe(agente) : null;

  /**
   * Si se le puede encargar algo AHORA, y si no, por qué.
   *
   * Antes «Encargar» estaba siempre encendido y el aviso salía dentro de la
   * hoja, cuando ya se había decidido. Se le pregunta al agente al abrir la
   * ficha, desde el teléfono; mientras no contesta, el botón sigue como estaba.
   */
  const { data: responde = null } = useQuery({
    queryKey: ['responde', datos?.botUrl],
    queryFn: () => respondeElAgente(datos!.botUrl!),
    enabled: !!datos?.botUrl,
    staleTime: 60_000,
    retry: false,
  });
  const cierre = !datos
    ? fichaIlegible
      ? T.comun.fichaIlegible
      : null
    : !datos.botUrl
      ? T.encargar.sinCanalAviso
      : !datos.activo
        ? T.agente.pausadoAviso
        : responde === false
          ? T.encargar.noResponde
          : null;

  return (
    <div className="flex min-h-0 grow flex-col">
      {/* El color del agente, detrás de su cara: cada ficha tiene su luz. */}
      <span
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-0 -z-10 h-64 w-64 -translate-x-1/2 rounded-full opacity-25 blur-3xl"
        style={{ backgroundColor: tonoDeSemilla(direccion) }}
      />
      <CabeceraInterior onVolver={() => navegar(-1)} volver={T.agente.volver} />

      {/* `shrink-0` en TODOS los hijos. En una columna flex encogen antes de que
          el contenedor se decida a desplazarse, y `min-height: auto` solo los
          protege mientras `overflow` sea `visible` — las dos tarjetas de aquí
          llevan `overflow-hidden` para redondear las esquinas, así que no las
          protege nada. Medido en 360x640 con enlaces: la tarjeta de precios se
          quedaba en 16 px de los 128 que ocupa, o sea «Hablar» cortado por la
          mitad y «Encargar» sin llegar a verse, y la pantalla no se movía
          porque scrollHeight y clientHeight coincidían. Se notaba al añadir los
          enlaces porque son 80 px más, pero el fallo estaba desde antes. */}
      <div className="flex min-h-0 grow flex-col gap-3.5 overflow-y-auto px-5 pb-5">
        {/* Quién es, en el centro y en una sola mirada: su cara, su nombre, si
            está comprobado, su dirección y en qué redes. */}
        <div className="flex shrink-0 flex-col items-center text-center">
          <Hexagono
            semilla={direccion}
            inicial={(agente?.name ?? datos?.nombre ?? 'A').slice(0, 1)}
            tamano={92}
            logo={marca.logo}
          />
          <h1 className="mt-2.5 max-w-full truncate font-display text-[27px] font-semibold leading-tight -tracking-[0.025em]">
            {agente?.name ?? datos?.nombre ?? '…'}
          </h1>
          <p className="mt-2 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5">
            <span className="seleccionable font-mono text-[12.5px] text-ink-3">
              {`${direccion.slice(0, 6)}…${direccion.slice(-4)}`}
            </span>
            {/* Las redes en que tiene ficha: de la cadena si ya se leyó, si no del catálogo. */}
            <InsigniasDeCadena cadenas={datos?.cadenas.length ? datos.cadenas : agente?.cadenas} />
          </p>
        </div>

        {agente && <Verificacion agente={agente} T={T} />}
        {cuenta && <CuentaVerificada cuenta={cuenta} T={T} />}

        {agente && (
          <div className="tarjeta flex shrink-0 divide-x divide-[rgba(183,168,252,.1)] overflow-hidden text-center">
            <Dato valor={String(agente.tasksCompleted)} pie={T.agente.tareasCompletadas} />
            <Dato
              valor={agente.reviews > 0 ? agente.rating.toFixed(1) : '—'}
              pie={
                agente.reviews > 0
                  ? // La nota cuenta a cada cliente una vez: se dice de cuántos sale.
                    agente.clients !== undefined && agente.clients > 0
                    ? T.agente.deClientes(agente.clients)
                    : T.agente.valoraciones(agente.reviews)
                  : T.agente.sinValoraciones
              }
              color={agente.reviews > 0 ? 'text-honey' : 'text-ink-3'}
            />
            <Dato
              valor={precio(agente.totalEarned) ?? '0'}
              pie={T.agente.cobrados(simboloDe(agente))}
            />
          </div>
        )}

        {/* Lo cobrado en otras monedas (USDC desde el v2.5), cada una aparte:
            sin tipo de cambio no se suman a la cifra de arriba. */}
        {agente?.earnedOthers && agente.earnedOthers.length > 0 && (
          <p className="shrink-0 text-[12px] leading-[1.5] text-ink-3">
            {T.agente.tambienCobro(
              agente.earnedOthers.map((o) => `${precio(o.amount) ?? '0'} ${o.symbol}`).join(' · '),
            )}
          </p>
        )}

        {/* Casi todo su trabajo lo pagó la misma gente (ver src/lib/reputacion.ts). */}
        {agente && casiDeUnCliente(agente) && (
          <p className="tarjeta-miel shrink-0 px-3.5 py-2.5 text-[12px] leading-[1.5] text-ink-2">
            {T.agente.concentrado(Math.round((agente.topClientShare ?? 0) * 100), agente.tasksCompleted)}
          </p>
        )}

        {agente?.tagline && (
          <p className="seleccionable shrink-0 break-words text-[15px] leading-[1.55] text-ink">
            {agente.tagline}
          </p>
        )}

        {/*
          Sus enlaces: web, repositorio, cuentas. Esta es la pantalla donde
          alguien decide pagarle a un desconocido, y hasta ahora no había nada
          que mirar fuera de lo que el propio agente escribía de sí mismo.

          `_blank` no abre una pestaña dentro de la app: en Android sale al
          navegador del teléfono, que es lo que hay que querer aquí — la app
          guarda un llavero, y no tiene por qué enseñar dentro páginas de nadie.
        */}
        {enlaces.length > 0 && (
          <div className="-mt-1 flex shrink-0 flex-wrap gap-2">
            {enlaces.map(({ clave, url, rotulo }) => (
              <a
                key={clave}
                href={url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="pulsable boton boton-linea boton-chico"
              >
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden>
                  <path d={TRAZOS_MARCA[clave]} />
                </svg>
                <span className="max-w-[140px] truncate">{rotulo}</span>
              </a>
            ))}
          </div>
        )}

        <div className="tarjeta shrink-0 divide-y divide-[rgba(183,168,252,.1)] overflow-hidden">
          {/* «Hablar · no disponible» no aporta nada: quien no cobra por
              mensaje (una persona, casi siempre) simplemente no tiene la fila. */}
          {(cargandoFicha || datos?.cobro) && (
            <Precio
              icono="chat"
              titulo={T.agente.hablar}
              pie={T.agente.hablarPie}
              valor={
                cargandoFicha || !datos?.cobro
                  ? '…'
                  : `${monto(datos.cobro.amount, datos.cobro.decimales)} ${datos.cobro.simbolo}`
              }
              color="text-[15px] font-semibold"
              colorHex={datos?.cobro ? colorDeMoneda(datos.cobro.simbolo) : undefined}
            />
          )}
          <Precio
            icono="candado"
            titulo={T.agente.encargar}
            pie={T.agente.encargarPie}
            valor={
              !agente
                ? '…'
                : precio(agente.pricePerTask)
                  ? `${precio(agente.pricePerTask)} ${simboloDe(agente)}`
                  : T.agente.sinPrecio
            }
            color={agente && precio(agente.pricePerTask) ? 'text-[17px] font-semibold' : 'text-ink-3'}
            colorHex={agente && precio(agente.pricePerTask) ? colorDeMoneda(simboloDe(agente)) : undefined}
            dolares={agente ? { wei: agente.priceWei, simbolo: simboloDe(agente) } : undefined}
            otras={(agente?.otrasMonedas ?? []).map((o) => ({
              texto: `${precio(o.desde) ?? String(o.desde)} ${o.symbol}`,
              simbolo: o.symbol,
            }))}
            tambien={T.agente.tambienEn}
          />
        </div>

        {/* El regalo de chat por comprar, si la ficha lo anuncia y aún cuenta
            comprar. Sin pagos (Play) o con el agente cerrado, no se anuncia. */}
        {!SIN_PAGOS && !cierre && datos?.cobro?.regalo && regaloAbierto(datos.cobro.regalo) && (
          <div className="tarjeta-monad flex shrink-0 items-start gap-3 p-3.5">
            <Celda icono="regalo" color="#B7A8FC" tamano={40} />
            <div className="min-w-0 grow">
              <p className="text-[14px] font-semibold">{T.regalo.navidad}</p>
              <p className="mt-1 text-[12.5px] leading-[1.5] text-ink-2">
                {T.regalo.ficha(
                  datos.nombre,
                  datos.cobro.regalo.dias,
                  fechaCorta(datos.cobro.regalo.hasta, etiquetaIdioma()),
                  datos.cobro.regalo.porDia,
                )}
              </p>
            </div>
          </div>
        )}

        {agente && <OrigenDelNombre agente={agente} T={T} />}

        {loading && !agente && (
          <p className="flex shrink-0 items-center justify-center gap-2 pt-4 text-[13px] text-ink-3">
            <Cargando tamano={16} color="#A894FF" />
            {T.agente.buscando}
          </p>
        )}
      </div>

      {/* En la versión de Play no se contrata ni se pregunta: es pagar un
          servicio digital dentro de la app (ver `canal.ts`). Se dice sin
          enlace a ningún otro sitio, que Play tampoco lo permite. */}
      {SIN_PAGOS ? (
        <p className="con-barra-abajo shrink-0 border-t border-[rgba(183,168,252,.12)] bg-[#13101D] px-5 pt-3 text-center text-[13px] leading-[1.5] text-ink-3">
          {T.agente.soloVender}
        </p>
      ) : (
      <div className="con-barra-abajo shrink-0 border-t border-[rgba(183,168,252,.12)] bg-[#13101D] px-5 pt-3">
      {cierre && <p className="pb-3 text-center text-[13px] leading-[1.5] text-honey">{cierre}</p>}
      <div className="flex gap-2.5">
        {/* «Hablar» solo si de verdad se puede: un agente sin cobro por llamada
            no atiende mensajes sueltos. Antes salía apagado al 40 %, que es un
            control muerto ocupando media barra — no dice qué le pasa, no se
            puede pulsar, y deja «Encargar» arrinconado en la otra mitad
            pareciendo la opción secundaria cuando es la única.

            Sin él, «Encargar» ocupa la barra entera y la ficha de arriba sigue
            explicando por qué: su fila de «Hablar» ya dice «no disponible».

            Mientras la ficha carga se enseña igualmente, apagado: casi todos
            los agentes del mercado cobran por llamada, así que esconderlo y
            sacarlo después encogería «Encargar» a mitad de gesto en el caso
            normal. Se prefiere el salto en el caso raro. */}
        {(cargandoFicha || datos?.cobro) && (
          <button
            type="button"
            onClick={() => navegar(`/chat/${direccion}`)}
            disabled={cargandoFicha}
            className="pulsable boton boton-linea boton-grande grow basis-0"
          >
            {T.agente.botonHablar}
          </button>
        )}
        {/* Una persona con precio por pregunta: se le pregunta antes de
            encargar, pagando por adelantado, y se devuelve si no contesta. */}
        {datos?.pregunta && cierre === null && (
          <button
            type="button"
            onClick={() => navegar(`/chat/${direccion}?pregunta=1`)}
            className="pulsable boton boton-linea boton-grande grow basis-0"
          >
            {T.pregunta.boton(datos.pregunta, simboloEn(datos.moneda, datos.cadena))}
          </button>
        )}
        <button
          type="button"
          onClick={() => navegar(`/chat/${direccion}?encargar=1`)}
          disabled={cierre !== null}
          className="pulsable boton boton-miel boton-grande grow-[1.6] basis-0"
        >
          {T.agente.botonEncargar}
        </button>
      </div>
      </div>
      )}
    </div>
  );
}

/** Los cuatro estados del dominio, cada uno con su color y su icono. */
const CASOS = {
  verified: { color: '#A2B972', icono: 'escudo' },
  unverified: { color: '#E0805A', icono: 'info' },
  // Gris azulado y no miel: no se sabe, que no es lo mismo que «cuidado».
  unchecked: { color: '#A39CBD', icono: 'buscar' },
  // El cuarto: no hay dominio que mirar. En gris, sin aviso y sin acusación,
  // porque no la merece. Antes caía en `unverified` y a toda persona
  // registrada se le decía «puede ser una suplantación» por recibir en el
  // buzón, que es justo lo que el registro le ofrece cuando dice que es una
  // persona y no un programa.
  'no-domain': { color: '#A39CBD', icono: 'persona' },
} as const;

function Verificacion({ agente, T }: { agente: OnchainAgent; T: Textos }): React.ReactElement {
  const [abierta, setAbierta] = useState(false);
  const { color, icono } = CASOS[agente.verification];
  const { titulo, texto } = {
    verified: { titulo: T.agente.verificado, texto: T.agente.verificadoTexto },
    // El motivo lo escribe el verificador y llega ya en un idioma: se enseña
    // tal cual, que decir algo concreto vale más que decirlo traducido.
    unverified: { titulo: T.agente.noVerificado, texto: agente.verificationReason ?? T.agente.noVerificadoTexto },
    unchecked: { titulo: T.agente.sinComprobar, texto: T.agente.sinComprobarTexto },
    'no-domain': { titulo: T.agente.sinDominio, texto: T.agente.sinDominioTexto },
  }[agente.verification];

  // Un sello bajo el nombre, y la explicación al tocarlo. Antes eran cuatro
  // líneas técnicas («publica un agent.json…») encima de todo lo demás. Lo que
  // avisa de un peligro —no verificado— sigue abierto siempre: eso no se esconde.
  const siempreAbierta = agente.verification === 'unverified';
  const visible = siempreAbierta || abierta;
  return (
    <div className="-mt-1 flex shrink-0 flex-col items-center">
      <button
        type="button"
        onClick={() => setAbierta((v) => !v)}
        disabled={siempreAbierta}
        aria-expanded={visible}
        aria-label={`${titulo}. ${T.agente.queEsEsto}`}
        className="pulsable tocable flex items-center"
      >
        <span
          className="flex items-center gap-1.5 rounded-full py-1.5 pl-2 pr-3 text-[13px] font-semibold"
          style={{ color, background: `${color}1F`, boxShadow: `inset 0 0 0 1px ${color}45` }}
        >
          <Icono nombre={icono} tamano={16} color={color} grosor={2.1} />
          {titulo}
          {!siempreAbierta && (
            <Icono
              nombre="desplegar"
              tamano={12}
              color={color}
              grosor={2.6}
              className={`ml-0.5 transition-transform duration-200 ${abierta ? 'rotate-180' : ''}`}
            />
          )}
        </span>
      </button>
      {visible && (
        <p
          className={`aparecer mt-1.5 w-full px-3.5 py-3 text-[13px] leading-[1.5] text-ink-2 ${siempreAbierta ? 'tarjeta-terra' : 'pozo'}`}
        >
          {texto}
        </p>
      )}
    </div>
  );
}

/**
 * De dónde salió el nombre.
 *
 * Un nombre comprado la semana pasada y uno reclamado hace un año valen lo
 * mismo como identificador y NO valen lo mismo como señal: en una venta lo
 * único que viaja es el nombre, y la reputación se queda con quien lo vendió.
 */
/**
 * La OTRA insignia: su cuenta pública, demostrada.
 *
 * Va debajo de la del dominio y dice algo distinto. Aquella prueba un dominio y
 * solo la gana quien se ha montado un servidor; esta prueba una cuenta y la
 * puede ganar cualquiera, que es la única que está al alcance de una persona.
 * Juntas se leen como lo que son: «sin dominio propio, y la cuenta comprobada».
 *
 * Solo se pinta cuando la prueba CUADRA. Un fallo casi siempre significa
 * «todavía no ha publicado el gist», y enseñar eso sería repetir el error que
 * pintaba de rojo a toda persona por no tener un dominio que nadie le pidió.
 *
 * Y enlaza al perfil a propósito: la prueba es pública, y lo que la hace valer
 * es que se pueda ir a mirar.
 */
function CuentaVerificada({ cuenta, T }: { cuenta: CuentaDeAgente; T: Textos }): React.ReactElement {
  return (
    <a
      href={`https://github.com/${cuenta.usuario}`}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="tarjeta pulsable block shrink-0 px-3.5 py-3"
    >
      <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-olive">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden>
          <path d={TRAZOS_MARCA.github} />
        </svg>
        {T.agente.cuentaVerificada}
      </p>
      <p className="mt-1.5 text-[12.5px] leading-[1.5] text-ink-2">
        {T.agente.cuentaVerificadaTexto(cuenta.usuario)}
      </p>
    </a>
  );
}

function OrigenDelNombre({
  agente,
  T,
}: {
  agente: OnchainAgent;
  T: Textos;
}): React.ReactElement | null {
  // `useAhora` en vez de Date.now(): leer el reloj en el render da resultados
  // distintos en cada repintado y React no puede garantizar nada sobre eso.
  const ahora = useAhora(60_000);
  const n = agente.nombreOnchain;
  if (!n) return null;

  const dias = Math.floor((ahora - n.desdeTs) / 86_400);
  const comprado = n.origen === 'comprado' || n.origen === 'recibido';
  const reciente = comprado && dias <= 30;

  const texto = !n.origen
    ? T.agente.nombreSinOrigen(dias)
    : T.agente.nombreOrigen(T.agente.origenes[n.origen], dias);

  return (
    <div className="flex shrink-0 items-start gap-2.5">
      <Icono
        nombre="hexagono"
        tamano={15}
        color={reciente ? '#E0805A' : '#A39CBD'}
        grosor={1.9}
        className="mt-0.5 shrink-0"
      />
      <div className="min-w-0">
        <p className={`text-[12.5px] font-medium ${reciente ? 'text-terra' : 'text-ink-3'}`}>
          {texto}
        </p>
        {reciente && (
          <p className="mt-1 text-[12px] leading-[1.5] text-ink-2">
            {T.agente.nombreReciente}
          </p>
        )}
      </div>
    </div>
  );
}

function Dato({
  valor,
  pie,
  color = 'text-ink',
}: {
  valor: string;
  pie: string;
  color?: string;
}): React.ReactElement {
  return (
    <div className="min-w-0 flex-1 basis-0 px-2 py-3.5">
      <p className={`truncate font-display text-[22px] font-semibold leading-none ${color}`}>{valor}</p>
      <p className="mt-1.5 text-[12px] leading-[1.3] text-ink-3">{pie}</p>
    </div>
  );
}

function Precio({
  icono,
  titulo,
  pie,
  valor,
  color,
  colorHex,
  dolares,
  otras,
  tambien,
}: {
  icono: NombreIcono;
  titulo: string;
  pie: string;
  valor: string;
  color: string;
  /** El color de la moneda del precio, si lo hay. */
  colorHex?: string;
  /** Si el precio está en MON o $PANAL, también en dólares. */
  dolares?: { wei: bigint; simbolo: string };
  /** Las otras monedas en que acepta cobrar, cada una con su precio «desde». */
  otras?: { texto: string; simbolo: string }[];
  /** «También en», delante de las otras monedas. */
  tambien?: string;
}): React.ReactElement {
  // Las que repiten la de arriba o entre sí sobran: el USDC de Monad y el de
  // Base cuestan lo mismo casi siempre, y salían dos pastillas iguales.
  const distintas = (otras ?? []).filter((o, i, todas) => o.texto !== valor && todas.findIndex((x) => x.texto === o.texto) === i);
  return (
    <div className="px-3.5 py-3.5">
      <div className="flex items-center gap-3">
        <Celda icono={icono} tamano={36} />
        <div className="min-w-0 grow">
          <p className="text-[14px] font-semibold">{titulo}</p>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-3">{pie}</p>
        </div>
        <p className={`shrink-0 text-right text-[14px] font-semibold ${color}`} style={colorHex ? { color: colorHex } : undefined}>
          {valor}
          {dolares && <Dolares wei={dolares.wei} simbolo={dolares.simbolo} className="block text-[12px] font-normal" />}
        </p>
      </div>
      {/* Las otras monedas, en pastillas debajo y no apiladas a la derecha en
          gris: así se ve de un vistazo que se le puede pagar de tres formas. */}
      {distintas.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 pl-[48px]">
          {tambien && <span className="mr-0.5 text-[12px] text-ink-3">{tambien}</span>}
          {distintas.map((o) => (
            <span
              key={o.texto}
              className="rounded-full px-2.5 py-1 font-mono text-[12px] font-medium leading-none"
              style={{ color: colorDeMoneda(o.simbolo), backgroundColor: `${colorDeMoneda(o.simbolo)}1F` }}
            >
              {o.texto}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
