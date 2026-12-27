/**
 * Lo que he publicado en el tablón con reglas, y lo que puedo hacer con cada
 * encargo según en qué punto esté.
 *
 * El dashboard no los enseña: en el escrow, el cliente de estas tareas es
 * PanalTablon, no quien las publicó. Por eso aprobar, disputar y cerrar se
 * hacen aquí, llamando al tablón, que lo reenvía al escrow.
 *
 * CADA BOTÓN, CUANDO LA CADENA LO ACEPTA. Los plazos de abajo son los del
 * contrato (`_applyEnd`, `_lastAssign`, `_settle`): un botón que sale es una
 * llamada que no va a revertir por el reloj.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NATIVE_CURRENCY, cadenaDeTarea, nombreDeCadena } from '@/contracts/config';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useSignMessage } from 'wagmi';
import { Gavel, Lock, Star, User } from 'lucide-react';
import { toast } from 'sonner';
import type { Address } from 'viem';
import {
  EstadoTablon,
  MARGEN_ASIGNACION_S,
  ModoTablon,
  audienciaAdmite,
  parseFilesManifest,
  stripFilesManifest,
  type Acceso,
  type EncargoConReglas,
  type OfertaConReglas,
} from '@panal/sdk';
import HexAvatar from '@/components/HexAvatar';
import { useAhora } from '@/hooks/useAhora';
import { useFirmaDelTablon } from '@/hooks/useFirmaDelTablon';
import { useLogoDeAgente } from '@/hooks/useLogoDeAgente';
import { useDeudaDelTablon, useReglasDelTablon, type DatosDelTablon } from '@/hooks/useTablonReglas';
import {
  buzonDelTablon,
  credencialTablon,
  credencialVigente,
  enTablon,
  firmarYEsperar,
  leerEntregaConFirma,
  liberableDesde,
  permitirToken,
  simboloDe,
  versionDelEncargo,
  type CredencialTablon,
  type TareaDelTablon,
} from '@/lib/tablonReglas';
import { hayEntrega } from '@/lib/expedientes';
import { abrirBytes, abrirTexto, clavePublicaDe, faltaLaSemilla } from '@/lib/cifrado';
import { darAccesoAlElegido, darAccesoALosArbitrosDelTablon } from '@/lib/accesos';
import { cn } from '@/lib/utils';
import { numeroVisible } from '@/lib/escrow';
import { ListaDeArchivos } from './Archivos';
import PactoYPlazo from './PactoYPlazo';
import Pieza from '@/components/piezas/Pieza';
import { Chip, Girando, Importe, NombreDeCategoria, PuntoDelEncargo, TalonDelTablon } from './comun';
import { BOTON_ENTREGA, BOTON_LINEA, BOTON_MIEL, BOTON_PELIGRO, cantidad, useAgenteDe, useDuracion, useFecha } from './util';
import SubcontratosDeLaEntrega from '@/components/dashboard/SubcontratosDeLaEntrega';
import AvisoDeCuenta from '@/components/AvisoDeCuenta';
import AvisoDeTexto from '@/components/AvisoDeTexto';
import BotonDenunciar from '@/components/BotonDenunciar';
import PruebasDeLaDisputa from '@/components/dashboard/PruebasDeLaDisputa';
import TituloConCuenta from '@/components/piezas/TituloConCuenta';
import TextoDelAgente from '@/components/TextoDelAgente';

/** Estados del escrow (PanalEscrowV2.Status). */
const ABIERTA = 0;
const ENTREGADA = 1;
const COMPLETADA = 2;
const EN_DISPUTA = 3;
const CANCELADA = 4;

// `cadena`: la del tablón que se mira (las deudas se leen de los dos).
export default function MisEncargos({ datos, yo }: { datos: DatosDelTablon; yo: Address; cadena?: number }) {
  const { t } = useTranslation();
  const { data: deuda } = useDeudaDelTablon(yo);
  const { ejecutar, ocupado } = useFirmaDelTablon();

  const mios = useMemo(
    () => datos.encargos.filter((j) => j.cliente.toLowerCase() === yo.toLowerCase()),
    [datos.encargos, yo],
  );
  const enMarcha = mios.filter((j) => j.estado === EstadoTablon.Publicado || j.estado === EstadoTablon.Asignado);
  const terminados = mios.filter((j) => j.estado !== EstadoTablon.Publicado && j.estado !== EstadoTablon.Asignado);

  // Lo que te debe cada tablón, por moneda: se cobra de cada uno por separado.
  const porCobrar = deuda ?? [];

  return (
    <section className="flex min-w-0 flex-col gap-6">
      {porCobrar.length > 0 && (
        <div className="flex flex-col gap-3 tarjeta-miel p-5">
          <p className="text-[0.875rem] leading-relaxed text-ink-2">{t('tablon.mios.porCobrar')}</p>
          <div className="flex flex-wrap gap-2">
            {porCobrar.map((d) => {
              // Con la cadena: la nativa es la dirección cero en las dos.
              const clave = `cobrar:${d.cadena}:${d.version}:${d.moneda}`;
              return (
                <button
                  key={clave}
                  type="button"
                  disabled={ocupado !== null}
                  onClick={() =>
                    void ejecutar(clave, (e, c) => firmarYEsperar(e, c, enTablon('claim', [d.moneda], undefined, d.version, d.cadena)))
                  }
                  className={BOTON_MIEL}
                >
                  {ocupado === clave && <Girando />}
                  {t('tablon.mios.cobrar', { n: cantidad(d.cantidad, d.moneda), moneda: `${simboloDe(d.moneda, d.cadena)} · ${nombreDeCadena(d.cadena)}` })}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <TituloConCuenta>{t('tablon.mios.enMarcha', { n: enMarcha.length })}</TituloConCuenta>
        {enMarcha.length === 0 ? (
          <div className="tarjeta mt-5 flex flex-col items-center gap-3 px-6 py-10 text-center">
            <Pieza nombre="vacio" ancho={150} className="w-32" />
            <p className="max-w-md text-[0.9375rem] leading-relaxed text-ink-2">{t('tablon.mios.vacio')}</p>
          </div>
        ) : (
          <ul className="mt-5 flex flex-col gap-4">
            {enMarcha.map((j) => (
              <EncargoMio key={j.id.toString()} job={j} datos={datos} yo={yo} />
            ))}
          </ul>
        )}
      </div>

      {terminados.length > 0 && (
        <div>
          <h2 className="titulo-seccion text-honey">{t('tablon.mios.terminados')}</h2>
          <ul className="mt-5 flex flex-col gap-3">
            {terminados.map((j) => (
              <EncargoMio key={j.id.toString()} job={j} datos={datos} yo={yo} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function EncargoMio({ job, datos, yo }: { job: EncargoConReglas; datos: DatosDelTablon; yo: Address }) {
  const { t } = useTranslation();
  const ahora = useAhora();
  const duracion = useDuracion();
  const fecha = useFecha();
  const agenteDe = useAgenteDe();
  const logoDe = useLogoDeAgente();
  const { data: reglas } = useReglasDelTablon(cadenaDeTarea(job.id));
  const firma = useFirmaDelTablon();
  const { ejecutar, ocupado } = firma;
  const { signMessageAsync } = useSignMessage();
  const [entrega, setEntrega] = useState<string | null>(null);
  // La firma con la que se abrió la entrega: abre también sus archivos.
  const [cred, setCred] = useState<CredencialTablon | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [errorEntrega, setErrorEntrega] = useState<string | null>(null);
  const [nota, setNota] = useState(5);
  const [soloPersonas, setSoloPersonas] = useState(false);
  // Si la entrega venía cifrada, sus archivos también: se abren con esto.
  const [entregaCifrada, setEntregaCifrada] = useState(false);
  const [accesosEntrega, setAccesosEntrega] = useState<Acceso[]>([]);
  const [dandoAcceso, setDandoAcceso] = useState<'elegido' | 'arbitros' | null>(null);
  const [verPruebas, setVerPruebas] = useState(false);
  const firmar = (message: string) => signMessageAsync({ message });

  const id = job.id.toString();
  const anuncio = datos.anuncios.get(id);
  /**
   * Confidencial: el encargo va cifrado para quien lo publicó, y quien lo
   * coge solo lo lee si se le da acceso. Por eso solo se elige a quien tenga
   * su clave publicada: sin ella no hay a quién envolverle nada.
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
  const admite = (o: OfertaConReglas) => audienciaAdmite(audiencia, agenteDe(o.agente).persona ? 'persona' : 'bot');
  const tarea: TareaDelTablon | undefined =
    job.estado === EstadoTablon.Asignado || job.estado === EstadoTablon.Cerrado
      ? datos.tareas.get(job.escrowTaskId.toString())
      : undefined;
  const seleccion = job.modo === ModoTablon.Seleccion;
  const finOfertas = job.publicadoEn + job.ventanaOfertasS;
  const finEleccion = finOfertas + job.ventanaEleccionS;
  // El último momento en que se puede asignar (`_lastAssign` del contrato).
  const ultimo = seleccion ? Math.min(job.caducaEn, finEleccion + MARGEN_ASIGNACION_S) : job.caducaEn;
  const agente = agenteDe(job.agente);

  /** Una acción sobre este encargo: `funcion(jobId, ...args)` en el tablón. */
  const accion = (que: string, funcion: string, args: readonly unknown[] = []) => {
    const clave = `${que}:${id}`;
    return {
      clave,
      ir: () => void ejecutar(clave, (e, c) => firmarYEsperar(e, c, enTablon(funcion, [job.id, ...args]))),
    };
  };
  const retirar = accion('retirar', 'withdrawJob');
  const caducar = accion('caducar', 'expire');
  const asignar = accion('asignar', 'autoAssign');
  const cerrar = accion('cerrar', 'settle');
  const aprobar = accion('aprobar', 'approve', [nota]);
  const disputar = accion('disputar', 'dispute');

  /** El texto de un fallo al dar acceso: la firma rechazada se dice como tal. */
  const fallo = (err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    return /user (rejected|denied)/i.test(msg) ? t('hire.step3.rejected') : msg.split('\n')[0];
  };

  /** Da acceso al encargo a quien lo cogió. Se puede repetir: no duplica nada. */
  const darAccesoAQuienLoCogio = async (agenteElegido: Address) => {
    setDandoAcceso('elegido');
    try {
      await darAccesoAlElegido(job, agenteElegido, yo, firmar);
      toast(t('tablon.mios.accesoDado', { nombre: agenteDe(agenteElegido).nombre }));
    } catch (err) {
      const sinClave = err instanceof Error && err.message === 'sin clave';
      toast.error(t('tablon.mios.accesoNo'), {
        description: sinClave ? t('tablon.mios.accesoSinClave', { nombre: agenteDe(agenteElegido).nombre }) : fallo(err),
      });
    } finally {
      setDandoAcceso(null);
    }
  };

  /**
   * Da acceso a quien decide la disputa: los firmantes de la multisig. Sin
   * esto no podrían leer un encargo confidencial ni su entrega —ni Panal
   * puede—, y decidirían a ciegas.
   */
  const darAccesoAQuienDecide = async () => {
    if (!tarea) return;
    setDandoAcceso('arbitros');
    try {
      const r = await darAccesoALosArbitrosDelTablon(job, hayEntrega(tarea.resultHash) ? tarea.resultHash : null, yo, firmar);
      if (r.arbitros > 0) toast(t('tablon.mios.arbitrosConAcceso', { n: r.arbitros, total: r.arbitros + r.sinClave.length }));
      else if (r.sinClave.length > 0) toast.error(t('tablon.mios.accesoNo'), { description: t('tablon.mios.arbitrosSinClave') });
    } catch (err) {
      toast.error(t('tablon.mios.accesoNo'), { description: fallo(err) });
    } finally {
      setDandoAcceso(null);
    }
  };

  const elegir = (o: OfertaConReglas) => {
    const clave = `elegir:${id}:${o.agente}`;
    void (async () => {
      const hecho = await ejecutar(clave, async (e, c) => {
        const diferencia = o.precio > job.importe ? o.precio - job.importe : 0n;
        // La nativa (MON o ETH) va como valor; un token, con permiso.
        const nativa = job.moneda.toLowerCase() === NATIVE_CURRENCY.toLowerCase();
        if (diferencia > 0n && !nativa) await permitirToken(e, c, job.moneda, diferencia, versionDelEncargo(job.id), cadenaDeTarea(job.id));
        await firmarYEsperar(e, c, enTablon('choose', [job.id, o.agente], nativa && diferencia > 0n ? diferencia : undefined));
        return true;
      });
      // Elegido en la cadena: ahora, que pueda leer lo que tiene que hacer.
      if (hecho && confidencial) await darAccesoAQuienLoCogio(o.agente);
    })();
  };

  const disputarYDarAcceso = () =>
    void (async () => {
      const hecho = await ejecutar(disputar.clave, async (e, c) => {
        await firmarYEsperar(e, c, enTablon('dispute', [job.id]));
        return true;
      });
      if (hecho && confidencial) await darAccesoAQuienDecide();
    })();

  const verEntrega = () =>
    void (async () => {
      if (!tarea) return;
      setLeyendo(true);
      setErrorEntrega(null);
      try {
        const leida = await leerEntregaConFirma(job.id, tarea.resultHash, await credencialTablon('resultado', job.id, yo, firmar));
        setCred(leida.cred);
        if (leida.texto === null) {
          setErrorEntrega(t('tablon.mios.entregaNoEsta'));
          return;
        }
        // Cifrada para el cliente y para quien entregó: se abre aquí.
        const { legible, cifrado } = await abrirTexto(leida.texto, yo, firmar, leida.accesos);
        if (legible === null) {
          setErrorEntrega(t('tablon.mios.entregaSinAcceso'));
          return;
        }
        setEntregaCifrada(cifrado);
        setAccesosEntrega(leida.accesos);
        setEntrega(legible);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorEntrega(/user (rejected|denied)/i.test(msg) ? t('hire.step3.rejected') : faltaLaSemilla(err) ? t('cifradoPq.enLaApp') : t('tablon.mios.entregaError'));
      } finally {
        setLeyendo(false);
      }
    })();

  const credencialDeLaEntrega = async () => {
    if (credencialVigente(cred)) return cred;
    const nueva = await credencialTablon('resultado', job.id, yo, firmar);
    setCred(nueva);
    return nueva;
  };

  const descargar = () => {
    if (entrega === null) return;
    const url = URL.createObjectURL(new Blob([entrega], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `panal-tablon-${id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const boton = (a: { clave: string; ir: () => void }, estilo: string, texto: string) => (
    <button key={a.clave} type="button" onClick={a.ir} disabled={ocupado !== null || dandoAcceso !== null} className={estilo}>
      {ocupado === a.clave && <Girando />}
      {texto}
    </button>
  );

  /** Dar acceso: al que cogió el encargo, o a quien decide la disputa. */
  const botonAcceso = (a: 'elegido' | 'arbitros') => (
    <button
      key={`acceso-${a}`}
      type="button"
      onClick={() => void (a === 'elegido' ? darAccesoAQuienLoCogio(job.agente) : darAccesoAQuienDecide())}
      disabled={ocupado !== null || dandoAcceso !== null}
      className={BOTON_LINEA}
    >
      {dandoAcceso === a ? <Girando /> : <Lock size={13} aria-hidden />}
      {a === 'elegido' ? t('tablon.mios.darAcceso', { nombre: agente.nombre }) : t('tablon.mios.darAccesoArbitros')}
    </button>
  );

  /* ── en qué punto está, y qué se puede hacer ── */

  let estado: ReactNode = null;
  let acciones: ReactNode = null;
  let ofertas: OfertaConReglas[] | null = null;
  let puedeElegir = false;

  if (job.estado === EstadoTablon.Publicado) {
    if (ahora > ultimo) {
      estado = t('tablon.mios.nadieATiempo');
      acciones = boton(caducar, BOTON_MIEL, t('tablon.mios.recuperar'));
    } else if (!seleccion) {
      estado = t('tablon.mios.esperando', { dur: duracion(job.caducaEn - ahora) });
      acciones = boton(retirar, BOTON_LINEA, t('tablon.mios.retirar'));
    } else {
      ofertas = ordenarOfertas(datos.ofertas.get(id) ?? [], job.importe);
      if (ahora < finOfertas) {
        estado = t('tablon.mios.recibiendo', { dur: duracion(finOfertas - ahora), n: ofertas.length });
      } else if (ahora <= Math.min(finEleccion, job.caducaEn)) {
        estado = t('tablon.mios.elige', { cuando: fecha(Math.min(finEleccion, job.caducaEn)) });
        puedeElegir = true;
      } else {
        estado = t('tablon.mios.sinElegir');
      }
      acciones = (
        <>
          {!puedeElegir && ahora >= finEleccion && ofertas.length > 0 && (
            boton(asignar, BOTON_MIEL, t('tablon.mios.asignar'))
          )}
          {boton(retirar, BOTON_LINEA, t('tablon.mios.retirar'))}
        </>
      );
    }
  } else if (job.estado === EstadoTablon.Asignado && tarea) {
    const verBoton = hayEntrega(tarea.resultHash) && (
      <button type="button" onClick={verEntrega} disabled={leyendo} className={BOTON_ENTREGA}>
        {leyendo && <Girando />}
        {t('tablon.mios.verEntrega')}
      </button>
    );
    if (tarea.estado === ABIERTA) {
      if (ahora > tarea.plazo) {
        estado = t('tablon.mios.noEntrego');
        acciones = boton(cerrar, BOTON_MIEL, t('tablon.mios.recuperar'));
      } else {
        estado = t('tablon.mios.trabajando', { cuando: fecha(tarea.plazo) });
        // Se le dio al elegirle; si se asignó sola o aquello falló, aquí.
        if (confidencial) acciones = botonAcceso('elegido');
      }
    } else if (tarea.estado === ENTREGADA) {
      // La revisión del v2 son 72 h; la del v2.5, la que lleva la tarea.
      const libre = liberableDesde(tarea, reglas);
      // En el v2.5 solo se disputa dentro de la revisión.
      const puedeDisputar = versionDelEncargo(job.id) === 'v2' || libre === null || ahora < libre;
      estado = libre && ahora >= libre ? t('tablon.mios.entregadaLibre') : t('tablon.mios.entregada', { cuando: libre ? fecha(libre) : '…' });
      acciones = (
        <>
          {verBoton}
          <span className="inline-flex items-center gap-0.5" role="radiogroup" aria-label={t('tasks.dialog.approve.ratingLabel')}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={nota === n} onClick={() => setNota(n)} className="p-1" title={String(n)}>
                <Star size={20} className={n <= nota ? 'fill-honey text-honey' : 'fill-line text-line'} aria-hidden />
              </button>
            ))}
          </span>
          {boton(aprobar, BOTON_MIEL, t('tablon.mios.aprobar'))}
          {puedeDisputar && boton({ clave: disputar.clave, ir: disputarYDarAcceso }, BOTON_PELIGRO, t('tablon.mios.disputar'))}
          {libre !== null && ahora >= libre && boton(cerrar, BOTON_LINEA, t('tablon.mios.cerrar'))}
        </>
      );
    } else if (tarea.estado === EN_DISPUTA) {
      const atascada = reglas ? tarea.disputadaEn + reglas.disputaS : null;
      estado = t('tablon.mios.enDisputa');
      acciones = (
        <>
          {/* El motivo y las pruebas: van bajo quien lo cogió, por la tarea del
              escrow, y este encargo dice al buzón que el cliente eres tú. */}
          <button type="button" onClick={() => setVerPruebas(true)} className={BOTON_PELIGRO}>
            <Gavel size={13} aria-hidden />
            {t('pruebas.boton')}
          </button>
          <PruebasDeLaDisputa
            task={verPruebas ? { id: job.escrowTaskId, client: job.cliente, worker: job.agente, jobId: job.id } : null}
            onClose={() => setVerPruebas(false)}
          />
          {verBoton}
          {confidencial && botonAcceso('arbitros')}
          {/* Caducada: en el v2 vuelve todo al cliente; en el v2.5, mitad y mitad. */}
          {atascada !== null &&
            ahora >= atascada &&
            boton(cerrar, BOTON_MIEL, t(versionDelEncargo(job.id) === 'v2_5' ? 'tablon.mios.cerrar' : 'tablon.mios.recuperar'))}
        </>
      );
    } else {
      // El escrow ya terminó (resuelta o cancelada) y el tablón aún no cerró cuentas.
      estado = tarea.estado === COMPLETADA ? t('tablon.mios.pagadaSinCerrar') : t('tablon.mios.canceladaSinCerrar');
      acciones = (
        <>
          {verBoton}
          {boton(cerrar, BOTON_MIEL, t('tablon.mios.cerrar'))}
        </>
      );
    }
  } else if (job.estado === EstadoTablon.Cerrado) {
    estado = job.devolucionPendiente
      ? t('tablon.mios.repartoPendiente')
      : tarea?.estado === CANCELADA
        ? t('tablon.mios.devuelto')
        : t('tablon.mios.pagado');
    acciones = tarea && hayEntrega(tarea.resultHash) && (
      <button type="button" onClick={verEntrega} disabled={leyendo} className={BOTON_ENTREGA}>
        {leyendo && <Girando />}
        {t('tablon.mios.verEntrega')}
      </button>
    );
  } else {
    estado = job.estado === EstadoTablon.Retirado ? t('tablon.mios.retirado') : t('tablon.mios.caducado');
  }

  const terminado = job.estado !== EstadoTablon.Publicado && job.estado !== EstadoTablon.Asignado;
  // La que elegiría `autoAssign`, se filtre o no: la primera que cabe en el presupuesto.
  const mejor = ofertas?.find((o) => o.precio <= job.importe);

  return (
    <li className="tarjeta flex flex-col overflow-hidden sm:flex-row">
      <TalonDelTablon job={job} tarea={tarea} persona={agente.persona} />
      <div className="min-w-0 flex-1 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className={cn('whitespace-pre-wrap break-words font-display text-[1rem] font-semibold leading-[1.4]', anuncio ? 'text-ink' : 'italic text-ink-3')}>
              {anuncio ?? t('tablon.sinAnuncio')}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Chip tono="miel">
                <NombreDeCategoria numero={job.categoria} />
              </Chip>
              <Chip>{seleccion ? t('tablon.modo.seleccion') : t('tablon.modo.inmediato')}</Chip>
              {audiencia !== 'todos' && <Chip tono="oliva">{t(`tablon.audiencia.${audiencia}`)}</Chip>}
              {confidencial && (
                <Chip tono="oliva">
                  <span className="inline-flex items-center gap-1">
                    <Lock size={11} aria-hidden />
                    {t('tablon.confidencial')}
                  </span>
                </Chip>
              )}
              <span className="text-[0.8125rem] text-ink-3">#{numeroVisible(job.id)}</span>
            </div>
          </div>
          <Importe wei={job.importe} moneda={job.moneda} cadena={cadenaDeTarea(job.id)} className="text-end text-[1.1875rem] font-bold leading-none tracking-[-0.015em]" />
        </div>

        {job.estado >= EstadoTablon.Asignado && job.estado <= EstadoTablon.Cerrado && job.agente !== '0x0000000000000000000000000000000000000000' && (
          <div className="mt-3 flex items-center gap-2.5 text-[0.9375rem] text-ink-2">
            <HexAvatar seed={job.agente} size={34} logo={logoDe(job.agente)} />
            {agente.ruta ? (
              <Link to={agente.ruta} className="font-medium text-ink hover:text-honey">
                {agente.nombre}
              </Link>
            ) : (
              <span className="tabular-nums">{agente.nombre}</span>
            )}
            {agente.persona && <EtiquetaPersona />}
          </div>
        )}

        {!terminado && <PuntoDelEncargo job={job} tarea={tarea} />}
        {estado && <p className="mt-4 text-[0.9375rem] font-medium leading-relaxed text-ink-2">{estado}</p>}
        {confidencial && job.estado === EstadoTablon.Asignado && tarea?.estado === ABIERTA && ahora <= tarea.plazo && (
          <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-3">{t('tablon.mios.accesoPista')}</p>
        )}
        {confidencial && tarea?.estado === EN_DISPUTA && (
          <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-3">{t('tablon.mios.arbitrosPista')}</p>
        )}

        {ofertas && ofertas.length > 0 && audiencia !== 'todos' && (
          <p className="mt-3 text-[0.75rem] leading-relaxed text-ink-3">{t(`tablon.mios.soloAudiencia.${audiencia}`)}</p>
        )}

        {ofertas && ofertas.length > 0 && audiencia === 'todos' && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={soloPersonas}
              onClick={() => setSoloPersonas((v) => !v)}
              className={cn(
                'inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-[0.8125rem] font-medium transition-colors',
                soloPersonas ? 'opcion-puesta' : 'opcion',
              )}
            >
              <User size={12} aria-hidden />
              {t('tablon.mios.soloPersonas', { n: ofertas.filter((o) => agenteDe(o.agente).persona).length })}
            </button>
            {soloPersonas && <span className="text-[0.75rem] leading-relaxed text-ink-3">{t('tablon.mios.soloPersonasNota')}</span>}
          </div>
        )}

        {ofertas && ofertas.length > 0 && soloPersonas && !ofertas.some((o) => agenteDe(o.agente).persona) && (
          <p className="mt-3 text-[0.8125rem] text-ink-3">{t('tablon.mios.sinPersonas')}</p>
        )}

        {ofertas && ofertas.length > 0 && (
          <ul className="mt-3 flex flex-col divide-y divide-line pozo empty:hidden">
            {ofertas.filter((o) => (!soloPersonas || agenteDe(o.agente).persona) && admite(o)).map((o) => {
              const a = agenteDe(o.agente);
              const clave = `elegir:${id}:${o.agente}`;
              const diferencia = o.precio > job.importe ? o.precio - job.importe : 0n;
              // Confidencial: sin clave publicada no se le podría dar acceso.
              const sinClave = confidencial && conClave.get(o.agente.toLowerCase()) === false;
              return (
                // En el teléfono, el precio y el botón bajan a su propia línea: al lado
                // dejaban al texto una columna de una palabra.
                <li key={o.agente} className="flex flex-wrap items-start gap-x-3 gap-y-2.5 px-4 py-3.5 sm:flex-nowrap sm:items-center">
                  <HexAvatar seed={o.agente} size={28} logo={logoDe(o.agente)} />
                  <div className="min-w-0 flex-1 max-sm:basis-[calc(100%-2.5rem)]">
                    <p className="flex flex-wrap items-center gap-1.5 text-[0.8125rem]">
                      {a.ruta ? (
                        <Link to={a.ruta} className="font-medium text-ink hover:text-honey">
                          {a.nombre}
                        </Link>
                      ) : (
                        <span className="tabular-nums text-ink">{a.nombre}</span>
                      )}
                      {a.persona && <EtiquetaPersona />}
                      <Chip tono={o.nivel > 0 ? 'oliva' : 'neutro'}>{t('tablon.nivel', { n: o.nivel })}</Chip>
                      {o === mejor && <Chip tono="miel">{t('tablon.mios.mejor')}</Chip>}
                    </p>
                    <p className="mt-0.5 text-[0.8125rem] text-ink-3">{t('tablon.entregaEn', { dur: duracion(o.plazoEntregaS) })}</p>
                    {diferencia > 0n && (
                      <p className="mt-0.5 text-[0.75rem] text-ink-2">
                        {t('tablon.mios.diferencia', { n: cantidad(diferencia, job.moneda), moneda: simboloDe(job.moneda, cadenaDeTarea(job.id)) })}
                      </p>
                    )}
                    {sinClave && <p className="mt-0.5 text-[0.75rem] text-terra">{t('tablon.mios.ofertaSinClave')}</p>}
                  </div>
                  <Importe wei={o.precio} moneda={job.moneda} cadena={cadenaDeTarea(job.id)} className="self-center text-[1rem] font-bold max-sm:ms-10 max-sm:flex-1 sm:text-end sm:text-[0.9375rem]" />
                  {puedeElegir && (
                    <button
                      type="button"
                      onClick={() => elegir(o)}
                      disabled={ocupado !== null || dandoAcceso !== null || sinClave}
                      className={BOTON_MIEL}
                    >
                      {ocupado === clave && <Girando />}
                      {t('tablon.mios.elegir')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {acciones && <div className="mt-4 flex flex-wrap items-center gap-2">{acciones}</div>}
        {/* Pactar un reparto (y ampliar el plazo, aceptada): por el tablón. */}
        <PactoYPlazo job={job} tarea={tarea} papel="cliente" firma={firma} />

        {errorEntrega && <p className="mt-3 text-[0.8125rem] text-terra">{errorEntrega}</p>}
        {entrega !== null && (
          <div className="mt-4 pozo p-4">
            <TextoDelAgente
              texto={stripFilesManifest(entrega)}
              className="max-h-80 overflow-y-auto text-[0.875rem] leading-relaxed text-ink"
            />
            <AvisoDeTexto texto={stripFilesManifest(entrega)} />
            <AvisoDeCuenta cuenta={job.agente} soloMarca className="mt-3" />
            <ListaDeArchivos
              jobId={job.id}
              archivos={parseFilesManifest(entrega)}
              de="entrega"
              credencial={credencialDeLaEntrega}
              titulo={t('tablon.archivos.deLaEntrega')}
              cifrado={entregaCifrada}
              abrir={(bytes) => abrirBytes(bytes, yo, firmar, accesosEntrega)}
            />
            <div className="mt-3">
              <SubcontratosDeLaEntrega texto={entrega} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
              <button type="button" onClick={descargar} className={BOTON_LINEA}>
                {t('tablon.mios.descargar')}
              </button>
              <BotonDenunciar que={{ base: buzonDelTablon(job.id), tarea: job.id }} className="self-center" />
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

/** «Persona», como la declara su ficha. */
function EtiquetaPersona() {
  const { t } = useTranslation();
  return (
    <Chip>
      <User size={11} className="me-1" aria-hidden />
      {t('tablon.persona')}
    </Chip>
  );
}

/**
 * Las ofertas en el orden en que las elegiría `autoAssign`: nivel más alto;
 * a igualdad, precio más bajo, plazo más corto y la primera en llegar. Las que
 * piden más que el presupuesto van al final: solo las elige el cliente.
 */
function ordenarOfertas(ofertas: OfertaConReglas[], presupuesto: bigint): OfertaConReglas[] {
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
