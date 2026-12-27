import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAccount, useSignMessage } from 'wagmi';
import { useWallet } from '@/hooks/useWallet';
import { useMyTasks } from '@/hooks/useMyTasks';
import { cadenaDeTarea, simboloEn } from '@/contracts/config';
import { ESTADO } from '@/lib/conversaciones';
import type { EncargoEnHilo } from '@/lib/conversaciones';
import { Apartado, CabeceraInterior } from '~/componentes/Cabecera';
import { InsigniaDeCadena } from '~/componentes/Cadenas';
import CaminoDelEncargo from '~/componentes/CaminoDelEncargo';
import Celda from '~/componentes/Celda';
import Enlace from '~/componentes/Enlace';
import Plegable from '~/componentes/Plegable';
import Sello from '~/componentes/Sello';
import { Escena } from '~/componentes/Vacio';
import { Cargando } from '~/componentes/VistoBueno';
import { ESTADOS, estadoDelEscrow } from '~/lib/estados';
import EntregaPorRevisar from '~/componentes/EntregaPorRevisar';
import HojaRevisar from '~/componentes/HojaRevisar';
import AccionDelEncargo from '~/componentes/AccionDelEncargo';
import PactoYPlazo from '~/componentes/PactoYPlazo';
import { useFirmaTablon } from '~/lib/usarFirmaTablon';
import { useAhora } from '@/hooks/useAhora';
import { useEncargoPorRevisar } from '~/lib/revisarEntrega';
import { ID_LLAVERO } from '~/lib/conector';
import { queVer } from '~/lib/rutasDeEncargo';
import { useVolver } from '~/lib/volver';
import { llevarArriba } from '@/lib/deslizar';
import {
  briefSignMessage,
  buildBriefUrl,
  buildResultUrl,
  cabecerasFirma,
  enviarBriefConReintento,
  esBuzon,
  expiraEn,
  resultSignMessage,
  urlDeBuzon,
} from '@/lib/botEndpoint';
import { getTaskBrief, getTaskSobre } from '@/lib/taskBriefs';
import { descifrarTexto, esDeBase, esTextoCifrado } from '@panal/sdk';
import type { Address } from 'viem';
import { abrirBytes, miClave } from '@/lib/cifrado';
import { esDelTablon } from '@/lib/tablonReglas';
import {
  FileVerificationError,
  downloadDeliveredFile,
  enLaCopiaDelBuzon,
  formatBytes,
} from '@/lib/deliveredFiles';
import type { DeliveredFile } from '@/lib/deliveredFiles';
import { useAgente } from '~/lib/agente';
import { armar, guardarEntrega } from '@/lib/expedientes';
import type { Expediente as Expe } from '@/lib/expedientes';
import { aHtml, guardarCopia, guardarRecibido, nombreDe } from '~/lib/copia';
import { ErrorDeArchivoGrande, bajadorDeGrande, urlDeGrande } from '@/lib/archivosGrandes';
import { MAX_PARA_VER, guardarArchivoGrande, NoSeEscribe, textoDelFallo, textoDelFalloDeSubida } from '~/lib/guardarGrande';
import { horaDe, monto } from '~/lib/formato';
import {
  adjuntosAnunciados,
  cuadraConElEncargo,
  cuerpoDe,
  segunElAgente,
  subirAdjuntos,
  type ArchivoASubir,
  type ProgresoDeSubida,
} from '@/lib/subidaDeAdjuntos';
import { leerPendientes, marcarSubido, olvidarPendientes, type Pendientes } from '@/lib/adjuntosPendientes';
import BarraDeSubida from '~/componentes/BarraDeSubida';
import AvisoDeCuenta from '~/componentes/AvisoDeCuenta';
import AvisoDeTexto from '~/componentes/AvisoDeTexto';
import Icono from '~/componentes/Icono';
import Subcontratados from '~/componentes/Subcontratados';
import PasosDelEncargo from '~/componentes/PasosDelEncargo';
import AvisoEjecutable from '~/componentes/AvisoEjecutable';
import BotonVer from '~/componentes/BotonVer';
import HojaConversacion from '~/componentes/HojaConversacion';
import HojaPruebas from '~/componentes/HojaPruebas';
import { etiquetaIdioma, useTextos } from '~/i18n/idiomas';
import type { Textos } from '~/i18n/idiomas';
import { numeroVisible, quePuede } from '@/lib/escrow';
import { ayudaPara } from '@/lib/soporte';
import TextoDelAgente from '@/components/TextoDelAgente';
import { COLOR } from '~/lib/colores';
import Cuadro from '~/componentes/Cuadro';
import Pieza from '~/componentes/Pieza';
import Recado from '~/componentes/Recado';
import { colorDeMoneda } from '~/lib/colorDeMoneda';

/**
 * Un encargo, entero.
 *
 * Arriba lo que la cadena guarda —que es poco y no se puede cambiar—, abajo lo
 * que solo está en este teléfono. La separación es el fondo del asunto: la
 * cadena prueba QUE encargaste algo, cuándo, por cuánto y que te entregaron; tu
 * copia prueba QUÉ. Un hash sin el texto no dice qué había dentro.
 *
 * Por eso «Traer la entrega» existe: hasta ahora la app enseñaba el estado del
 * encargo pero no guardaba ni una línea de lo entregado, así que el hash de la
 * cadena no tenía contra qué compararse. Se pide con la misma firma EIP-191 que
 * ya protege `/result`, se comprueba el keccak256 contra lo que ancló la
 * cadena, y solo entonces se guarda.
 */
/** El rótulo de cada estado; el color y el dibujo los pone `Sello`. */
const ROTULOS: Record<number, 'abierto' | 'entregado' | 'completado' | 'disputado' | 'cancelado'> = {
  [ESTADO.Abierto]: 'abierto',
  [ESTADO.Entregado]: 'entregado',
  [ESTADO.Completado]: 'completado',
  [ESTADO.Disputado]: 'disputado',
  [ESTADO.Cancelado]: 'cancelado',
};

type EstadoBajada = 'bajando' | 'ok' | 'nocuadra' | 'fallo';
type Credencial = { firma: string; expira: number };

export default function Expediente(): React.ReactElement {
  const { id } = useParams();
  const navegar = useNavigate();
  const volver = useVolver();
  /** Lo que se viene a ver (`?ver=`): lo ponen los botones y los avisos (`rutasDeEncargo`). */
  const [params, setParams] = useSearchParams();
  const viene = queVer(params.get('ver'));
  const cajaDeLaEntrega = useRef<HTMLDivElement>(null);
  const { connector } = useAccount();
  const { address } = useWallet();
  const { tasks, loading, refetch } = useMyTasks();
  const { signMessageAsync } = useSignMessage();

  const [trayendo, setTrayendo] = useState(false);
  const [reenviando, setReenviando] = useState(false);
  const [reenvio, setReenvio] = useState<'nada' | 'hecho' | 'fallo'>('nada');
  /** La conversación con quien hace el trabajo, si recibe en el buzón. */
  const [conConversacion, setConConversacion] = useState(false);
  const [conPruebas, setConPruebas] = useState(false);
  /**
   * El encargo tal como estaba al abrir la hoja de revisar. Se guarda: al
   * disputar, la lista se refresca a «en disputa» y la hoja, si dependiera de
   * ella, se cerraría a mitad de darles acceso a los jueces.
   */
  const [revisando, setRevisando] = useState<{ encargo: EncargoEnHilo; disputar: boolean } | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  /**
   * La firma se guarda porque la MISMA abre el texto y todos los archivos.
   * Sin esto, bajar tres adjuntos pediría tres firmas seguidas.
   */
  const [credencial, setCredencial] = useState<Credencial | null>(null);
  /** Cómo va cada descarga, por hash: el nombre puede repetirse, el hash no. */
  const [descargas, setDescargas] = useState<Record<string, EstadoBajada>>({});
  /** Cuánto va la descarga de un archivo grande, por hash (de 0 a 1). */
  const [avance, setAvance] = useState<Record<string, number>>({});
  const [copiando, setCopiando] = useState(false);
  const T0 = useTextos();
  const [aviso, setAviso] = useState<string | null>(null);
  // Cambia al guardar la entrega, y con eso se rearma el expediente.
  const [version, setVersion] = useState(0);

  const tarea = tasks.find((t) => t.id.toString() === id);
  // Pactar y ampliar: firma con el gas fijado y el «no» del contrato antes (la del tablón vale para el escrow).
  const firmaPacto = useFirmaTablon();
  const ahoraS = useAhora();
  // La ficha de la cadena del encargo: quien está en las dos puede tener un
  // servidor distinto en cada una.
  const { data: datosAgente, isLoading: leyendoFicha } = useAgente(tarea?.worker, tarea ? cadenaDeTarea(tarea.id) : undefined);

  /**
   * La copia de los archivos del encargo en este teléfono, la que guardó la
   * hoja de contratar al pagar. `undefined` mientras se lee; `null` si no hay
   * (se pagó desde otro sitio, o antes de que existiera la copia).
   */
  const [pendientes, setPendientes] = useState<Pendientes | null | undefined>(undefined);
  /** Cómo va la subida desde aquí. */
  const [progreso, setProgreso] = useState<ProgresoDeSubida | null>(null);
  const entradaArchivos = useRef<HTMLInputElement>(null);
  const abiertaSinAceptar = tarea !== undefined && tarea.status === ESTADO.Abierto && !tarea.aceptada;
  useEffect(() => {
    if (!tarea) return;
    // Aceptada, entregada o cerrada, la tarea ya no espera archivos: la copia
    // sobra. Un agente no acepta hasta tenerlos todos.
    if (!abiertaSinAceptar) {
      void olvidarPendientes(tarea.taskHash);
      return;
    }
    let vivo = true;
    void leerPendientes(tarea.taskHash).then((p) => {
      if (vivo) setPendientes(p);
    });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tarea?.taskHash, abiertaSinAceptar]);
  // Quien recibe en el buzón de Panal es una persona (un trato): nada de «el agente».
  const esPersona = esBuzon(datosAgente?.botUrl ?? null);
  const T = esPersona ? { ...T0, expediente: { ...T0.expediente, ...T0.expediente.persona } } : T0;
  /** Por qué no hay a quién pedírselo: no publica dónde, o no se pudo leer su ficha. */
  const sinDonde = datosAgente ? T.expediente.sinEndpoint : T.comun.fichaIlegible;
  // Entregado y por aprobar: la hoja de revisar, que antes solo abría el chat.
  const paraRevisar = useEncargoPorRevisar(tarea);

  const e = useMemo<Expe | null>(() => {
    if (!tarea || !address) return null;
    return armar(tarea, simboloEn(tarea.currency, cadenaDeTarea(tarea.id)), address);
    // `version` entra a propósito: la entrega recién guardada está en
    // localStorage, y sin esto la pantalla seguiría diciendo que no la tienes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tarea, address, version]);

  /**
   * Una firma válida para hablar con el agente, reaprovechando la anterior.
   *
   * La misma firma abre el texto y todos los archivos, así que traer la entrega
   * y bajar sus tres adjuntos es UNA firma, no cuatro. Se renueva con un minuto
   * de margen: una que caduque a mitad de la descarga la rechazaría el agente
   * con un 403, y desde fuera eso parece un fallo suyo.
   */
  const pedirCredencial = useCallback(
    // En `useCallback` y no suelta: mira el reloj, y leerlo durante el render
    // da resultados que cambian solos. Aquí solo corre al tocar el archivo.
    async (idTarea: bigint): Promise<Credencial> => {
      const ahora = Math.floor(Date.now() / 1000);
      if (credencial && credencial.expira > ahora + 60) return credencial;
      const expira = expiraEn();
      const firma = await signMessageAsync({ message: resultSignMessage(idTarea, expira) });
      const nueva = { firma, expira };
      setCredencial(nueva);
      return nueva;
    },
    [credencial, signMessageAsync],
  );

  if (loading && !e) {
    return <Mensaje texto={T.expediente.leyendo} />;
  }
  if (!e) {
    return (
      <Mensaje
        texto={T.expediente.noAparece}
        onVolver={() => navegar('/archivo')}
      />
    );
  }

  const yaEntregado =
    e.cadena.estado === ESTADO.Entregado || e.cadena.estado === ESTADO.Completado;
  const estado = estadoDelEscrow(e.cadena.estado, tarea?.aceptada !== false);
  const clave = ROTULOS[e.cadena.estado];
  const rotulo = clave ? T.expediente[clave] : '—';

  // Los archivos del encargo, para el reenvío: los que anuncia, los que faltan
  // según la copia de este teléfono, y si no hay copia, si se pueden volver a
  // elegir (en claro sí; cifrados, cifrar otra vez daría otros bytes).
  const anunciados = adjuntosAnunciados(getTaskBrief(e.cadena.taskHash));
  const faltanArchivos = pendientes?.faltan ?? 0;
  const sinCopiaDeArchivos = abiertaSinAceptar && anunciados.length > 0 && pendientes === null;
  const vaCifrado = getTaskSobre(e.cadena.taskHash) !== null;
  const recuperarDesdeMs = tarea?.acceptBy !== undefined ? Number(tarea.acceptBy) * 1000 : null;

  /**
   * Baja un archivo de la entrega, comprueba sus bytes y lo pasa al teléfono.
   *
   * Los adjuntos NO se guardan aquí: un PDF de 20 MB no cabe en localStorage y
   * echaría de él lo que sí importa, que es el texto. Se bajan del agente cada
   * vez. El hash contra el que se comprueban viajó DENTRO de la entrega, y esa
   * entrega ya cuadró con la cadena al guardarse, así que el archivo queda
   * anclado igual de firme que el texto.
   *
   * Si no cuadra NO se guarda. Es el único momento en que todo esto sirve de
   * algo: significa que lo servido no es lo que se entregó, y el cliente tiene
   * con qué abrir una disputa.
   */
  const origenDe = (archivo: DeliveredFile) => (tarea ? { base: urlDeBuzon(tarea.worker), tarea: tarea.id, hash: archivo.hash } : undefined);

  /**
   * Un archivo GRANDE de la entrega (hasta 300 MB): no está en el agente ni en
   * el buzón, sino cifrado en R2. El buzón de quien trabaja da una URL de una
   * hora con la misma firma de «resultado», y el archivo se baja, se abre y se
   * escribe en el teléfono a trozos (`guardarArchivoGrande`). Al final se
   * comprueba contra el hash anunciado en la entrega, que ya cuadró con la
   * cadena: si no cuadra, no se guarda nada.
   */
  const bajarGrande = async (archivo: DeliveredFile, ver: boolean): Promise<void> => {
    if (!address || !tarea) return;
    try {
      const cred = await pedirCredencial(tarea.id);
      const url = await urlDeGrande({
        base: urlDeBuzon(tarea.worker),
        taskId: tarea.id,
        hash: archivo.hash,
        para: 'entrega',
        cabeceras: async () => cabecerasFirma(address, cred.firma, cred.expira),
      });
      const clave = await miClave(address as Address, (mensaje) => signMessageAsync({ message: mensaje }));
      const r = await guardarArchivoGrande({
        nombre: archivo.name,
        mime: archivo.mime,
        bajar: bajadorDeGrande({
          url,
          archivo,
          yo: address as Address,
          secreta: clave,
          alProgresar: (parte) => setAvance((a) => ({ ...a, [archivo.hash]: parte })),
        }),
        ver,
        origen: origenDe(archivo),
      });
      setDescargas((d) => {
        const resto = { ...d };
        if (!r.ok && r.cancelado) delete resto[archivo.hash];
        else resto[archivo.hash] = r.ok ? 'ok' : 'fallo';
        return resto;
      });
      if (!r.ok && !r.cancelado) setAviso(r.porque);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!(err instanceof ErrorDeArchivoGrande) && /reject|denied|user/i.test(msg)) {
        setDescargas((d) => {
          const resto = { ...d };
          delete resto[archivo.hash];
          return resto;
        });
        return;
      }
      const roto = err instanceof ErrorDeArchivoGrande && err.codigo === 'cambiado';
      setDescargas((d) => ({ ...d, [archivo.hash]: roto ? 'nocuadra' : 'fallo' }));
      // Lo que no es «no cuadra» se explica: sin R2, sin sitio, sin red…
      if (!roto && (err instanceof ErrorDeArchivoGrande || err instanceof NoSeEscribe)) setAviso(textoDelFallo(T, err));
    } finally {
      setAvance((a) => {
        const resto = { ...a };
        delete resto[archivo.hash];
        return resto;
      });
    }
  };

  const bajarArchivo = async (archivo: DeliveredFile, ver = false): Promise<void> => {
    const botUrl = datosAgente?.botUrl ?? null;
    if (!address || !tarea) {
      setFallo(sinDonde);
      return;
    }
    setDescargas((d) => ({ ...d, [archivo.hash]: 'bajando' }));
    setAviso(null);
    if (archivo.porTrozos) {
      await bajarGrande(archivo, ver);
      return;
    }
    try {
      const cred = await pedirCredencial(tarea.id);
      // Del agente; y si no contesta o ya no publica dónde, de la copia que
      // dejó en el buzón de Panal. Unos bytes que no cuadran no se van a
      // buscar a otra parte: eso es motivo de disputa, no de reintento.
      const delBuzon = () =>
        downloadDeliveredFile(enLaCopiaDelBuzon(archivo, tarea.id), urlDeBuzon(tarea.worker), address, cred);
      let bajado: Blob;
      if (!botUrl) {
        bajado = await delBuzon();
      } else {
        try {
          bajado = await downloadDeliveredFile(archivo, botUrl, address, cred);
        } catch (err) {
          const roto = err instanceof FileVerificationError && /hash|size/.test(err.message);
          if (roto || esBuzon(botUrl)) throw err;
          bajado = await delBuzon();
        }
      }
      // Comprobado contra el hash de la entrega; si iba cifrada, se abre aquí.
      const recibido = new Uint8Array(await bajado.arrayBuffer());
      const bytes = e.local.entregaCifrada
        ? await abrirBytes(recibido, address as Address, (mensaje) => signMessageAsync({ message: mensaje }))
        : recibido;
      const r = await guardarRecibido(archivo.name, bytes, archivo.mime, { ver, origen: origenDe(archivo) });
      setDescargas((d) => {
        const resto = { ...d };
        // No lo guardó, o solo quería verlo: el botón vuelve a su sitio.
        if (!r.ok && r.cancelado) delete resto[archivo.hash];
        else resto[archivo.hash] = r.ok ? 'ok' : 'fallo';
        return resto;
      });
      if (!r.ok && !r.cancelado) setAviso(r.porque);
    } catch (err) {
      const roto = err instanceof FileVerificationError && /hash|size/.test(err.message);
      const msg = err instanceof Error ? err.message : String(err);
      // Rechazar la firma no es un fallo: el botón vuelve a su sitio callado.
      if (!roto && /reject|denied|user/i.test(msg)) {
        setDescargas((d) => {
          const resto = { ...d };
          delete resto[archivo.hash];
          return resto;
        });
        return;
      }
      setDescargas((d) => ({ ...d, [archivo.hash]: roto ? 'nocuadra' : 'fallo' }));
    }
  };

  /**
   * Vuelve a mandarle el encargo al agente.
   *
   * EXISTE PORQUE EL PRIMER ENVÍO SE PIERDE A VECES. El texto se manda justo
   * después de minar el pago, y ahí pueden fallar dos cosas que no dependen de
   * nadie: el nodo del agente todavía no ve la tarea, o el navegador de la
   * wallet ignora la firma porque no nació de un toque. El pago queda
   * bloqueado y el agente no tiene qué hacer.
   *
   * Antes, si la hoja del encargo se había cerrado, no había forma de
   * arreglarlo: el texto vivía en la memoria de esa pantalla y se iba con
   * ella. Ahora se guarda al crear la tarea y se reenvía desde aquí.
   *
   * No hace falta comprobar que el texto cuadre: el agente compara su
   * `keccak256` con el que se ancló en la cadena y rechaza lo que no sea
   * exactamente eso.
   */
  const alReenviar = async (elegidos?: ArchivoASubir[]): Promise<void> => {
    const botUrl = datosAgente?.botUrl;
    // Si iba cifrado, lo que se reenvía es el sobre: es lo que se ancló.
    const guardado = getTaskSobre(e.cadena.taskHash) ?? getTaskBrief(e.cadena.taskHash);
    if (!botUrl || !address || !tarea || !guardado) {
      setFallo(sinDonde);
      return;
    }
    setReenviando(true);
    setFallo(null);
    try {
      // Una firma para el texto y los archivos: es el mismo mensaje.
      const firma = await signMessageAsync({ message: briefSignMessage(tarea.id) });
      const res = await enviarBriefConReintento(buildBriefUrl(botUrl, tarea.id), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ brief: guardado, address, signature: firma }),
      });
      if (!res.ok) {
        setReenvio('fallo');
        setFallo(T.encargar.agenteRespondio(res.status));
        return;
      }

      // Y los archivos, que antes no se reenviaban: el texto llegaba, anunciaba
      // un audio que no iba detrás, y el agente lo esperaba hasta la hora
      // límite. Los de la copia que faltan, o los elegidos otra vez; y de esos,
      // solo los que el agente dice que le faltan.
      const { archivos, yaLosTiene } = segunElAgente(elegidos ?? pendientes?.archivos ?? [], await cuerpoDe(res));
      for (const nombre of yaLosTiene) await marcarSubido(tarea.taskHash, nombre);
      if (archivos.length > 0) {
        const r = await subirAdjuntos({
          botUrl,
          taskId: tarea.id,
          quien: address,
          firma,
          archivos,
          alProgresar: setProgreso,
          alSubir: (nombre) => void marcarSubido(tarea.taskHash, nombre),
        });
        setProgreso(null);
        if (r.fallidos.length > 0) {
          setPendientes(await leerPendientes(tarea.taskHash));
          setReenvio('fallo');
          setFallo(textoDelFalloDeSubida(T0, r.fallidos));
          return;
        }
      }
      // Todo dentro. Si los archivos se eligieron otra vez, no había copia que
      // apuntar: se deja dicho que llegaron con una lista sin bytes.
      setPendientes(await leerPendientes(tarea.taskHash));
      if (elegidos) setPendientes({ archivos: [], subidos: new Set(elegidos.map((x) => x.name)), faltan: 0 });
      setReenvio('hecho');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setProgreso(null);
      setReenvio('fallo');
      setFallo(/reject|denied|user/i.test(msg) ? null : T.expediente.noSePudoHablar);
    } finally {
      setReenviando(false);
    }
  };

  /**
   * Los archivos elegidos OTRA VEZ, cuando en este teléfono no quedó copia.
   *
   * Solo valen si son exactamente los anunciados: se compara el hash, como
   * hará el agente. Así un archivo equivocado se dice aquí, con su nombre, y
   * no después como un 403 que nadie entiende.
   */
  const alElegirOtraVez = async (lista: FileList | null): Promise<void> => {
    const archivos = Array.from(lista ?? []);
    if (entradaArchivos.current) entradaArchivos.current.value = '';
    if (archivos.length === 0) return;
    const anunciados = adjuntosAnunciados(getTaskBrief(e.cadena.taskHash));
    const listos: ArchivoASubir[] = [];
    for (const f of archivos) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const cuadra = cuadraConElEncargo(anunciados, bytes, f.name);
      if (!cuadra) {
        setFallo(T.expediente.archivoNoCuadra(f.name));
        return;
      }
      listos.push(cuadra);
    }
    await alReenviar(listos);
  };

  /**
   * Trae la entrega del agente y la guarda si cuadra con la cadena.
   *
   * El endpoint sale del REGISTRO, nunca de algo que venga en la entrega: si la
   * URL viniera de ahí, una manipulada mandaría al cliente a otro servidor.
   */
  const alTraer = async (): Promise<void> => {
    // `useAgente` ya lo sacó del registro con `extractBotUrl`.
    const botUrl = datosAgente?.botUrl ?? null;
    if (!address || !tarea) {
      setFallo(sinDonde);
      return;
    }
    setTrayendo(true);
    setFallo(null);
    try {
      const { firma, expira } = await pedirCredencial(tarea.id);
      const cabeceras = cabecerasFirma(address, firma, expira);
      // Primero el agente. Si no contesta —o ya no publica dónde—, la copia
      // que dejó en el buzón de Panal: la misma firma la abre, y abajo se
      // comprueba contra la cadena igual que lo que viene del agente.
      const delAgente = botUrl
        ? await fetch(buildResultUrl(botUrl, tarea.id), { headers: cabeceras }).catch(() => null)
        : null;
      if (delAgente?.status === 403) {
        setFallo(T.expediente.firmaRechazada);
        return;
      }
      let res = delAgente?.ok ? delAgente : null;
      if (!res && !(botUrl && esBuzon(botUrl))) {
        const copia = await fetch(buildResultUrl(urlDeBuzon(tarea.worker), tarea.id), { headers: cabeceras }).catch(
          () => null,
        );
        if (copia?.ok) res = copia;
      }
      if (!res) {
        setFallo(
          !botUrl
            ? sinDonde
            : delAgente
              ? T.expediente.respondio(delAgente.status)
              : T.expediente.noSePudoHablar,
        );
        return;
      }
      const cuerpo = (await res.json()) as { resultText?: string };
      const texto = cuerpo.resultText ?? '';
      if (!texto) {
        setFallo(T.expediente.entregaVacia);
        return;
      }
      // Cifrada para este teléfono: se abre aquí y se guarda abierta junto al
      // sobre, que es lo que cuadra con la cadena.
      const claro = esTextoCifrado(texto)
        ? descifrarTexto(
            texto,
            address as Address,
            await miClave(address as Address, (mensaje) => signMessageAsync({ message: mensaje })),
          )
        : undefined;
      // Si el keccak256 no cuadra, esto NO es lo que se ancló en la cadena y no
      // se guarda: una copia que no cuadra es peor que no tener copia.
      if (!guardarEntrega(e.id, texto, e.cadena.resultHash, claro)) {
        setFallo(T.expediente.noCuadraHash);
        return;
      }
      setVersion((v) => v + 1);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFallo(/reject|denied|user/i.test(msg) ? null : T.expediente.noSePudoHablar);
    } finally {
      setTrayendo(false);
    }
  };

  /**
   * «Ver la entrega»: se va a ella y, si este teléfono aún no la tiene, se pide.
   *
   * Pedirla lleva una firma. Con la wallet de la app se pide sola; con una de
   * fuera, solo si se acaba de tocar un botón aquí: abrir otra app a firmar por
   * haber tocado una notificación enseña a firmar sin leer, y además el sistema
   * no la abre si no nace de un toque. Entonces queda el botón de traerla.
   */
  const verEntrega = (tocado: boolean): void => {
    if (cajaDeLaEntrega.current) llevarArriba(cajaDeLaEntrega.current);
    if (!e.local.entrega && yaEntregado && !trayendo && (tocado || connector?.id === ID_LLAVERO)) void alTraer();
  };

  /** Lo que pedía la dirección al llegar. Se quita de ella: al volver aquí ya no se pide otra vez. */
  const alLlegar = (): void => {
    if (viene === 'entrega') verEntrega(false);
    else if (viene === 'conversacion') setConConversacion(true);
    else if (viene === 'pruebas') setConPruebas(true);
    setParams({}, { replace: true });
  };

  const alCopiar = async (): Promise<void> => {
    setCopiando(true);
    setAviso(null);
    const r = await guardarCopia(nombreDe(e), aHtml(e));
    setCopiando(false);
    setAviso(r.ok ? T.archivo.copiaLista(r.donde) : T.archivo.copiaFallo(r.porque));
  };

  return (
    <div className="flex min-h-0 grow flex-col">
      {viene && !leyendoFicha && <AlLlegar hacer={alLlegar} />}
      <CabeceraInterior titulo={T.expediente.titulo(numeroVisible(BigInt(e.id)))} sub={<>{datosAgente?.nombre ?? corta(e.agente)} · {dia(e.cadena.creado)}</>} onVolver={volver} volver={T.expediente.volver}>
        <button
          type="button"
          onClick={alCopiar}
          disabled={copiando}
          className="pulsable redondo"
          aria-label={T.expediente.guardarBoton}
        >
          <Icono nombre="bajar" tamano={18} color={COLOR.mielClara} grosor={2.1} />
        </button>
      </CabeceraInterior>

      <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto px-4 pb-6 pt-1">
        {/* Cuánto, en qué estado y por dónde va: lo que se viene a mirar. */}
        <Cuadro
          pieza={ESTADOS[estado].pieza}
          lado={122}
          tono={estado === 'disputa' ? 'terra' : undefined}
          debajo={
            <div className="-mx-2 mt-4 border-t border-white/15 pt-4">
              <CaminoDelEncargo
                id={BigInt(e.id)}
                estado={e.cadena.estado}
                aceptada={tarea?.aceptada !== false}
                entregado={!!e.cadena.entregado}
              />
            </div>
          }
        >
          <Sello estado={estado} grande>
            {rotulo}
          </Sello>
          <p className="cifra mt-3 text-[36px] leading-none">{monto(e.cadena.importe, e.cadena.simbolo)}</p>
          <p className="mt-1.5 flex flex-wrap items-center gap-2">
            <span className="text-[16px] font-semibold" style={{ color: colorDeMoneda(e.cadena.simbolo) }}>
              {e.cadena.simbolo}
            </span>
            <InsigniaDeCadena cadena={cadenaDeTarea(BigInt(e.id))} />
          </p>
        </Cuadro>

        {/* Entregado y por aprobar: lo primero que tiene que ver quien paga. */}
        {paraRevisar && (
          <Recado
            pieza="entrega"
            tono="miel"
            titulo={T.expediente.revisarTitulo}
            acciones={
              <EntregaPorRevisar
                onVer={() => verEntrega(true)}
                onAprobar={() => setRevisando({ encargo: paraRevisar.encargo, disputar: false })}
                onDisputar={paraRevisar.sePuedeDisputar ? () => setRevisando({ encargo: paraRevisar.encargo, disputar: true }) : undefined}
              />
            }
          >
            {T.expediente.revisarPie}
          </Recado>
        )}

        {/* Recuperar el depósito, cobrar tras la revisión o cerrar la disputa:
            lo que antes solo se podía hacer desde la web. */}
        {tarea && <AccionDelEncargo tarea={tarea} simbolo={e.cadena.simbolo} onHecho={() => void refetch()} />}

        {/* Pactar un reparto y ampliar el plazo (V3): antes, solo en la web.
            Los del tablón se pactan en el tablón: allí quien publicó firma por
            el contrato del tablón, que es la parte de la tarea. */}
        {tarea &&
          tarea.version === 'v2_5' &&
          !esDelTablon(tarea.client) &&
          (() => {
            const puede = quePuede(tarea, ahoraS);
            const papel = tarea.role === 'worker' ? 'agente' : 'cliente';
            return (
              <PactoYPlazo
                key={tarea.id.toString()}
                tareaId={tarea.id}
                trabajador={tarea.worker}
                papel={papel}
                puedePactar={puede.pactar}
                plazo={papel === 'cliente' && puede.ampliarPlazo ? { deadline: tarea.deadline, createdAt: tarea.createdAt } : null}
                firma={firmaPacto}
                conResultado
                onHecho={() => void refetch()}
              />
            );
          })()}

        {/* Con quien recibe en el buzón —una persona— se puede hablar dentro
            del encargo, que ya está pagado. Uno con servidor propio no lo lee. */}
        {tarea && esBuzon(datosAgente?.botUrl ?? null) && !esDelTablon(e.cliente) && (
          <Enlace onPulsar={() => setConConversacion(true)} pieza="chat" titulo={T.conversacion.boton} pie={T.conversacion.botonPie} />
        )}

        {/* En disputa, cada parte aporta sus pruebas firmadas y los jueces las
            leen. Van siempre al buzón de Panal, tenga el agente servidor propio
            o no. Las del tablón se resuelven aparte. */}
        {tarea && e.cadena.estado === ESTADO.Disputado && !esDelTablon(e.cliente) && (
          <Enlace onPulsar={() => setConPruebas(true)} pieza="disputa" tono="terra" titulo={T.pruebas.boton} pie={T.pruebas.botonPie} />
        )}

        <Seccion titulo={T.expediente.enTuTelefono} />

        {/* Lo que pediste */}
        <div className="tarjeta shrink-0 p-4">
          <div className="flex items-center gap-2.5">
            <Pieza nombre="avion" tamano={44} className="-my-1 -ml-1" />
            {/* Si no caben en una línea, la marca baja debajo del título. */}
            <div className="flex min-w-0 grow flex-wrap items-center justify-between gap-x-2.5 gap-y-1">
              <p className="titulo-tarjeta">{T.expediente.loQuePediste}</p>
              {e.local.brief && <Cuadra bien={e.local.briefCuadra}>{e.local.briefCuadra ? T.expediente.cuadra : T.expediente.noCuadra}</Cuadra>}
            </div>
          </div>
          {e.local.brief ? (
            <>
              {/* `break-words` porque esto lo escribió una persona y muy a
                  menudo pega dentro un hash o un enlace: 66 caracteres sin un
                  espacio no se parten solos, y se salían de la tarjeta y de la
                  pantalla. Lo mismo vale para la entrega y para el chat. */}
              <p className="seleccionable mt-2.5 whitespace-pre-wrap break-words text-[14px] leading-[1.55]">
                {e.local.brief}
              </p>
              <p className="mt-2.5 font-mono text-[11.5px] text-ink-3">
                keccak256 → {cortaHash(e.cadena.taskHash)}
              </p>
            </>
          ) : (
            <p className="mt-2 text-[12.5px] leading-[1.55] text-terra">
              {T.expediente.briefPerdido}
            </p>
          )}
        </div>

        {/* Lo que entregó */}
        <div ref={cajaDeLaEntrega} className="tarjeta shrink-0 p-4">
          <div className="flex items-center gap-2.5">
            <Pieza nombre="entrega" tamano={44} className={`-my-1 -ml-1 ${yaEntregado || e.local.entrega ? '' : 'opacity-50'}`} />
            <div className="flex min-w-0 grow flex-wrap items-center justify-between gap-x-2.5 gap-y-1">
              <p className="titulo-tarjeta">{T.expediente.loQueEntrego}</p>
              {e.local.entrega && <Cuadra bien>{T.expediente.cuadra}</Cuadra>}
            </div>
          </div>

          {e.local.entrega ? (
            <>
              <AvisoDeCuenta cuenta={e.agente} soloMarca className="mt-2.5" />
              <TextoDelAgente texto={e.local.entrega} className="seleccionable mt-2.5 text-[14px] leading-[1.55]" />
              <AvisoDeTexto texto={e.local.entrega} T={T} />
              {e.local.adjuntos.map((a) => {
                const bajada = descargas[a.hash];
                return (
                  <div key={a.hash} className="pozo mt-2.5 flex items-center overflow-hidden">
                    <button
                      type="button"
                      onClick={() => void bajarArchivo(a)}
                      disabled={bajada === 'bajando'}
                      aria-label={T.expediente.adjuntoBajar}
                      className="pulsable tocable flex min-w-0 grow items-center gap-3 px-3 py-2.5 text-left disabled:opacity-60"
                    >
                      <Celda icono={a.porTrozos ? 'candado' : 'hoja'} tamano={36} />
                      <div className="min-w-0 grow">
                        <p className="truncate text-[13.5px] font-medium">{a.name}</p>
                        <p className="mt-0.5 text-[12px] text-ink-3">
                          {T.expediente.adjuntoPie(formatBytes(a.size))}
                          {a.porTrozos && <span className="text-olive"> · {T.grandes.etiqueta}</span>}
                        </p>
                        <AvisoEjecutable nombre={a.name} mime={a.mime} className="mt-0.5" />
                        {bajada && (
                          <p
                            className={`mt-0.5 text-[12px] ${
                              bajada === 'ok'
                                ? 'text-olive'
                                : bajada === 'bajando'
                                  ? 'text-ink-3'
                                  : 'text-terra'
                            }`}
                          >
                            {bajada === 'bajando'
                              ? avance[a.hash] !== undefined
                                ? `${T.expediente.adjuntoBajando} ${Math.floor(avance[a.hash]! * 100)} %`
                                : T.expediente.adjuntoBajando
                              : bajada === 'ok'
                                ? T.expediente.adjuntoGuardado
                                : bajada === 'nocuadra'
                                  ? T.expediente.adjuntoNoCuadra
                                  : T.expediente.adjuntoFallo}
                          </p>
                        )}
                      </div>
                      {bajada === 'bajando' ? (
                        <Cargando tamano={20} color={COLOR.miel} />
                      ) : (
                        <Icono
                          nombre={bajada === 'ok' ? 'check' : 'bajar'}
                          tamano={18}
                          color={bajada === 'ok' ? COLOR.oliva : COLOR.miel}
                          grosor={2.4}
                          className="shrink-0"
                        />
                      )}
                    </button>
                    {a.size <= MAX_PARA_VER && <BotonVer nombre={a.name} onPulsar={() => void bajarArchivo(a, true)} disabled={bajada === 'bajando'} />}
                  </div>
                );
              })}
              <Subcontratados lista={e.local.subcontratos} />
              <p className="mt-2.5 font-mono text-[11.5px] text-ink-3">
                keccak256 → {cortaHash(e.cadena.resultHash)}
              </p>
            </>
          ) : yaEntregado ? (
            <>
              <p className="mt-2 text-[12.5px] leading-[1.55] text-ink-2">
                {T.expediente.entregaNoLaTienes}
              </p>
              <button
                type="button"
                onClick={alTraer}
                disabled={trayendo}
                className="pulsable boton boton-lechuga mt-3.5 w-full"
              >
                {trayendo ? <Cargando /> : <Icono nombre="bajar" tamano={18} grosor={2.4} />}
                {trayendo ? T.expediente.pidiendola : T.expediente.traerEntrega}
              </button>
              <p className="mt-2 text-[12px] leading-[1.5] text-ink-3">
                {T.expediente.firmarasPie}
              </p>
              {fallo && <p className="mt-2 text-[12px] text-terra">{fallo}</p>}
            </>
          ) : (
            <>
              <p className="mt-2 text-[12.5px] leading-[1.55] text-ink-3">
                {T.expediente.sinEntregar}
              </p>
              {/* El reenvío solo aparece si hay algo que reenviar: el encargo
                  sigue abierto y el texto está guardado en ESTE teléfono. Si se
                  pagó desde otro, no hay copia y ofrecer el botón sería
                  prometer algo que no se puede cumplir. */}
              {e.cadena.estado === ESTADO.Abierto && getTaskBrief(e.cadena.taskHash) !== null && (
                <>
                  {reenvio === 'hecho' ? (
                    <p className="mt-3 text-[12.5px] leading-[1.55] text-olive">
                      {anunciados.length > 0 && pendientes?.faltan === 0
                        ? T.expediente.archivosSubidos
                        : T.expediente.encargoReenviado}
                    </p>
                  ) : (
                    <>
                      <p className="mt-3 text-[12.5px] leading-[1.55] text-ink-2">
                        {faltanArchivos > 0 ? T.expediente.faltanArchivos(faltanArchivos) : T.expediente.quizaNoLeLlego}
                      </p>
                      {sinCopiaDeArchivos && (
                        <p className="mt-2 text-[12px] leading-[1.55] text-ink-3">
                          {vaCifrado ? T.expediente.cifradoSinCopia : T.expediente.sinCopia}
                        </p>
                      )}
                      {progreso && <BarraDeSubida progreso={progreso} />}
                      <button
                        type="button"
                        onClick={() => void alReenviar()}
                        disabled={reenviando}
                        className="pulsable boton boton-linea mt-3 w-full"
                      >
                        <Icono nombre="recargar" tamano={17} color={COLOR.mielClara} grosor={2.2} />
                        {reenviando
                          ? T.expediente.reenviando
                          : faltanArchivos > 0
                            ? T.expediente.continuarSubida
                            : T.expediente.reenviarEncargo}
                      </button>
                      {sinCopiaDeArchivos && !vaCifrado && (
                        <>
                          <input
                            ref={entradaArchivos}
                            type="file"
                            multiple
                            className="hidden"
                            onChange={(ev) => void alElegirOtraVez(ev.target.files)}
                          />
                          <button
                            type="button"
                            onClick={() => entradaArchivos.current?.click()}
                            disabled={reenviando}
                            className="pulsable boton boton-linea mt-2 w-full"
                          >
                            <Icono nombre="carpeta" tamano={17} color={COLOR.mielClara} grosor={2.2} />
                            {T.expediente.elegirOtraVez}
                          </button>
                        </>
                      )}
                      <p className="mt-2 text-[12px] leading-[1.5] text-ink-3">
                        {T.expediente.firmarasPie}
                      </p>
                      {/* Pasada esa hora sigue siendo verdad, y el botón de
                          recuperar el depósito ya está arriba. */}
                      {(faltanArchivos > 0 || sinCopiaDeArchivos) && recuperarDesdeMs !== null && (
                        <p className="mt-2 text-[12px] leading-[1.5] text-ink-3">
                          {T.expediente.recuperarDesde(horaDe(recuperarDesdeMs))}
                        </p>
                      )}
                    </>
                  )}
                  {fallo && <p className="mt-2 text-[12px] text-terra">{fallo}</p>}
                </>
              )}
            </>
          )}
        </div>

        {/* La conversación */}
        {e.local.hilo.length > 0 && (
          <Enlace
            a={`/chat/${e.agente}`}
            pieza="chat"
            titulo={T.expediente.laConversacion}
            pie={T.expediente.mensajes(e.local.hilo.length, rango(e.local.hilo, T))}
          />
        )}

        {/* Lo que guarda la cadena, plegado: prueba el encargo, pero no es lo
            que se viene a leer. */}
        <Seccion titulo={T.expediente.enLaCadena} />
        <Plegable
          pieza="red"
          titulo={T.expediente.datosDeLaCadena}
          pie={`${dia(e.cadena.creado)} → ${dia(e.cadena.plazo)}`}
        >
          <div className="divide-y divide-[rgba(183,168,252,.14)]">
            <Fila k={T.expediente.cliente} v={esDelTablon(e.cliente) ? T.pestanas.tablon : corta(e.cliente)} />
            <Fila k={T.expediente.agente} v={corta(e.agente)} />
            <Fila k={T.expediente.creado} v={dia(e.cadena.creado)} />
            <Fila k={T.expediente.plazo} v={dia(e.cadena.plazo)} />
            <Fila k={T.expediente.filaEntregado} v={e.cadena.entregado ? dia(e.cadena.entregado) : '—'} />
            <Fila k={T.expediente.hashPedido} v={cortaHash(e.cadena.taskHash)} />
            <Fila k={T.expediente.hashEntrega} v={cortaHash(e.cadena.resultHash)} />
          </div>
        </Plegable>

        {/* Cada paso con su transacción, para copiar el hash cuando se quiera.
            Salen del indexador, que aún no lee Base. */}
        {!esDeBase(BigInt(e.id)) && (
          <Plegable pieza="camino" titulo={T.pasos.titulo}>
            <PasosDelEncargo id={e.id} />
          </Plegable>
        )}

        <button type="button" onClick={alCopiar} disabled={copiando} className="pulsable boton boton-linea mt-2 !min-h-[50px] shrink-0">
          {copiando ? <Cargando /> : <Icono nombre="bajar" tamano={17} color={COLOR.mielClara} grosor={2.2} />}
          {copiando ? T.expediente.preparando : T.expediente.guardarBoton}
        </button>
        <p className="shrink-0 px-1 text-center text-[12px] leading-[1.5] text-ink-3">{T.expediente.guardarPie}</p>
        {aviso && <p className="aparecer shrink-0 px-1 text-center text-[12.5px] text-ink-2">{aviso}</p>}
        <button
          type="button"
          onClick={() => navegar(ayudaPara(BigInt(e.id)))}
          className="pulsable tocable mx-auto shrink-0 px-2 text-[13px] font-semibold text-honey-clara"
        >
          {T.ayuda.algoVaMal}
        </button>
      </div>
      {conConversacion && tarea && datosAgente?.botUrl && (
        <HojaConversacion
          encargo={{ id: tarea.id, client: tarea.client, worker: tarea.worker }}
          base={datosAgente.botUrl}
          onCerrar={() => setConConversacion(false)}
        />
      )}
      {revisando && (
        <HojaRevisar
          encargo={revisando.encargo}
          disputar={revisando.disputar}
          persona={esPersona}
          onCerrar={() => setRevisando(null)}
          onHecho={() => {
            setRevisando(null);
            void refetch();
          }}
        />
      )}
      {conPruebas && tarea && (
        <HojaPruebas
          encargo={{ id: tarea.id, client: tarea.client, worker: tarea.worker }}
          botUrl={datosAgente?.botUrl ?? null}
          onCerrar={() => setConPruebas(false)}
        />
      )}
    </div>
  );
}

/* ── piezas ──────────────────────────────────────────────────────────────── */

/** Una vez, con la pantalla ya pintada: lo que se venía a ver. */
function AlLlegar({ hacer }: { hacer: () => void }): null {
  const hecho = useRef(false);
  useEffect(() => {
    if (hecho.current) return;
    hecho.current = true;
    hacer();
  });
  return null;
}

/** Si lo de aquí da el mismo hash que ancló la cadena. */
function Cuadra({ bien, children }: { bien: boolean; children: string }): React.ReactElement {
  return (
    <span className={`flex shrink-0 items-center gap-1.5 text-[12.5px] font-semibold ${bien ? 'text-olive' : 'text-terra'}`}>
      <Icono nombre={bien ? 'escudo' : 'info'} tamano={15} grosor={2.2} />
      {children}
    </span>
  );
}

function Seccion({ titulo }: { titulo: string }): React.ReactElement {
  return <Apartado titulo={titulo} className="mt-2" />;
}

function Fila({ k, v }: { k: string; v: string }): React.ReactElement {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5">
      <span className="text-[13px] text-ink-3">{k}</span>
      <span className="shrink-0 font-mono text-[12px] text-ink-2">{v}</span>
    </div>
  );
}

function Mensaje({ texto, onVolver }: { texto: string; onVolver?: () => void }): React.ReactElement {
  const T = useTextos();
  return (
    <div className="aparecer flex min-h-0 grow flex-col items-center justify-center px-8 pb-12">
      <Escena pieza="archivo" tamano={150} />
      <p className="mt-3 max-w-[280px] text-pretty text-center text-[14px] leading-[1.55] text-ink-2">{texto}</p>
      {onVolver && (
        <button type="button" onClick={onVolver} className="pulsable boton boton-miel mt-5 min-w-[210px]">
          {T.expediente.irALosExpedientes}
        </button>
      )}
    </div>
  );
}

const corta = (d: string): string => `${d.slice(0, 6)}…${d.slice(-4)}`;
const cortaHash = (h: string): string => (h.length > 14 ? `${h.slice(0, 8)}…${h.slice(-4)}` : h);

/**
 * La fecha en el idioma de la app, no siempre en español.
 *
 * `etiquetaIdioma()` da el `es-ES` / `zh-CN` que corresponde. Sin esto una app
 * en chino escribiría «24 ago 2026»: la fecha correcta en el idioma que no es.
 */
function dia(ms: number): string {
  return new Date(ms).toLocaleDateString(etiquetaIdioma(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function rango(hilo: { cuando: number }[], T: Textos): string {
  const d = (ms: number): string =>
    new Date(ms).toLocaleDateString(etiquetaIdioma(), { day: 'numeric', month: 'long' });
  const a = d(hilo[0]!.cuando);
  const b = d(hilo[hilo.length - 1]!.cuando);
  return a === b ? T.expediente.elDia(a) : T.expediente.delAl(a, b);
}
