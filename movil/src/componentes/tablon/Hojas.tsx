/**
 * Las hojas del tablón en la app. Todo lo que cuesta dinero o compromete a
 * alguien pasa por una: es la pantalla de confirmar que la wallet del
 * teléfono no tiene. Publicar y elegir, además, arman en `signingPolicy.ts`
 * exactamente lo que enseñan; sin eso no se firma.
 */

import { useEffect, useRef, useState } from 'react';
import { useSignMessage } from 'wagmi';
import { keccak256, parseUnits, toBytes, type Address, type Hex } from 'viem';
import {
  CATEGORIAS_TABLON,
  MAX_TEXTO_ANUNCIO,
  ModoTablon,
  anuncioPara,
  appendAttachmentsManifest,
  attachmentFrom,
  cifrarTexto,
  CADENA_BASE,
  parseAttachmentsManifest,
  parseFilesManifest,
  problemaConArchivos,
  stripFilesManifest,
  type Acceso,
  type ArchivoParaSubir,
  type AudienciaTablon,
  type EncargoConReglas,
  type OfertaConReglas,
  type Destinatario,
} from '@panal/sdk';
import { useWallet } from '@/hooks/useWallet';
import { NATIVE_CURRENCY, PANAL_TOKEN_ADDRESS, cadenaDeTarea, decimalesDe } from '@/contracts/config';
import { useCadenaDelTablon } from '~/lib/cadenaDelTablon';
import { useReglasDelTablon } from '@/hooks/useTablonReglas';
import {
  buzonAceptaArchivos,
  buzonAceptaElTablon,
  buzonDelTablon,
  credencialTablon,
  credencialVigente,
  dejarEntrega,
  enTablon,
  entregaConArchivos,
  entregarEnEscrow,
  firmarYEsperar,
  guardarTextos,
  leerEncargoConFirma,
  permitirToken,
  REVISION_AL_PUBLICAR_S,
  simboloDe,
  monedasTablonEn,
  versionParaPublicar,
  versionDelEncargo,
  subirArchivosDelTablon,
  TxRevertida,
  type CredencialTablon,
} from '@/lib/tablonReglas';
import { apuntarPublicacion, guardarAntesDePublicar, publicacionCompleta, terminarPublicacion, type Publicado } from '@/lib/publicarEnTablon';
import { TxNoAparece } from '@/lib/esperarRecibo';
import { claveDePublicacion, leerEnCurso } from '@/lib/pagosEnCurso';
import { usePagoEnMarcha } from '@/hooks/usePagoEnMarcha';
import PagoEnviado from '~/componentes/PagoEnviado';
import { abrirBytes, abrirTexto, cifrarArchivos, clavePublicaDe, publicarMiClave } from '@/lib/cifrado';
import { darAccesoAlElegido, darAccesoALosArbitrosDelTablon } from '@/lib/accesos';
import AvisoDeCuenta from '~/componentes/AvisoDeCuenta';
import AvisoDeTexto from '~/componentes/AvisoDeTexto';
import BotonDenunciar from '~/componentes/BotonDenunciar';
import Hoja, { Boton, Fila, Nota, Tarjeta } from '~/componentes/Hoja';
import Dolares from '~/componentes/Dolares';
import Icono from '~/componentes/Icono';
import { Acciones, Casilla, Cifra, Espera, Estrellas, Exito, Problema } from '~/componentes/PiezasDeHoja';
import { etiquetaTarea } from '@/lib/escrow';
import HojaPruebas from '~/componentes/HojaPruebas';
import { SIN_PAGOS } from '~/lib/canal';
import { permitirSoltar, permitirTablon } from '~/lib/signingPolicy';
import type { useFirmaTablon } from '~/lib/usarFirmaTablon';
import { explicarFallo } from '~/lib/usarFirmaTablon';
import { monto } from '~/lib/formato';
import { useTextos } from '~/i18n/idiomas';
import { ElegirArchivos, ListaDeArchivos } from './Archivos';
import { Etiqueta } from './Piezas';
import { piezaDeCategoria } from '~/lib/dibujoDeCategoria';
import { ahoraS, duracion, fecha } from './util';
import { importeCanonico, importeParaEscribir, unidadesParaEscribir } from '@/lib/importeEscrito';
import LecturaDeImporte from '@/components/LecturaDeImporte';
import TextoDelAgente from '@/components/TextoDelAgente';
import Frase from '~/componentes/Frase';
import CampoImporte from '~/componentes/CampoImporte';
import FichaCategoria from '~/componentes/FichaCategoria';
import { FichaOpcion, OpcionMoneda } from '~/componentes/Opciones';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { Escena } from '~/componentes/Vacio';
import { DIBUJO_DE_CATEGORIA } from '~/lib/dibujoDeCategoria';

type Firma = ReturnType<typeof useFirmaTablon>;

export type HojaAbierta =
  | { tipo: 'coger'; job: EncargoConReglas }
  | { tipo: 'oferta'; job: EncargoConReglas; previa?: OfertaConReglas }
  /** `confidencial`: al elegir, se le da acceso al encargo a quien se elige. */
  | { tipo: 'elegir'; job: EncargoConReglas; oferta: OfertaConReglas; nombre: string; confidencial?: boolean }
  | { tipo: 'aprobar'; job: EncargoConReglas }
  /** `confidencial`: al disputar, se le da acceso a quien decide. */
  | { tipo: 'disputar'; job: EncargoConReglas; confidencial?: boolean; resultHash?: Hex }
  | { tipo: 'texto'; titulo: string; texto: string }
  /**
   * La entrega, para su cliente, ya abierta si iba cifrada, con sus archivos
   * y la firma con que se leyó. Si iba cifrada, sus archivos también.
   */
  | { tipo: 'entrega'; job: EncargoConReglas; texto: string; cred: CredencialTablon; cifrado?: boolean; accesos?: Acceso[] }
  /** `confidencial`: el encargo se lee con el acceso del cliente, y se entrega cifrado. */
  | { tipo: 'entregar'; job: EncargoConReglas; confidencial?: boolean }
  /**
   * Las pruebas de su disputa, para su cliente o para quien lo cogió. Van bajo
   * quien lo cogió, por la tarea del escrow; el encargo le dice al buzón quién
   * es el cliente de verdad, que en el escrow es el contrato del tablón.
   */
  | { tipo: 'pruebas'; job: EncargoConReglas }
  | { tipo: 'publicar' };

const CAMPO = 'campo seleccionable w-full px-4 py-3 text-[15px] leading-[1.5] text-ink';

/** «1,5» o «1.5» → wei; `null` si no es un número. */
/** Con los decimales de la moneda: un encargo del tablón puede ir en USDC (6). */
function aWei(texto: string, decimales = 18): bigint | null {
  const t = importeCanonico(texto);
  return new RegExp(`^\\d+(\\.\\d{1,${decimales}})?$`).test(t) ? parseUnits(t, decimales) : null;
}

export default function HojasDelTablon({
  hoja,
  firma,
  onCerrar,
}: {
  hoja: HojaAbierta | null;
  firma: Firma;
  onCerrar: () => void;
}): React.ReactElement | null {
  if (!hoja) return null;
  switch (hoja.tipo) {
    case 'coger':
      return <HojaCoger job={hoja.job} firma={firma} onCerrar={onCerrar} />;
    case 'oferta':
      return <HojaOferta job={hoja.job} previa={hoja.previa} firma={firma} onCerrar={onCerrar} />;
    case 'elegir':
      return <HojaElegir job={hoja.job} oferta={hoja.oferta} nombre={hoja.nombre} confidencial={!!hoja.confidencial} firma={firma} onCerrar={onCerrar} />;
    case 'aprobar':
      return <HojaAprobar job={hoja.job} firma={firma} onCerrar={onCerrar} />;
    case 'disputar':
      return <HojaDisputar job={hoja.job} confidencial={!!hoja.confidencial} resultHash={hoja.resultHash ?? null} firma={firma} onCerrar={onCerrar} />;
    case 'texto':
      return <HojaTexto titulo={hoja.titulo} texto={hoja.texto} onCerrar={onCerrar} />;
    case 'entrega':
      return <HojaEntrega job={hoja.job} texto={hoja.texto} cred={hoja.cred} cifrado={!!hoja.cifrado} accesos={hoja.accesos ?? []} onCerrar={onCerrar} />;
    case 'entregar':
      return <HojaEntregar job={hoja.job} confidencial={!!hoja.confidencial} firma={firma} onCerrar={onCerrar} />;
    case 'pruebas':
      return (
        <HojaPruebas
          encargo={{ id: hoja.job.escrowTaskId, client: hoja.job.cliente, worker: hoja.job.agente, jobId: hoja.job.id }}
          onCerrar={onCerrar}
        />
      );
    case 'publicar':
      // En Play no existe: con `SIN_PAGOS` fijado al compilar, la hoja ni
      // siquiera viaja dentro del paquete.
      return SIN_PAGOS ? null : <HojaPublicar firma={firma} onCerrar={onCerrar} />;
  }
}

/** El error de la última firma, dentro de la hoja que la pidió. */
function Fallo({ firma }: { firma: Firma }) {
  if (!firma.resultado || firma.resultado.bien) return null;
  return <Problema>{firma.resultado.texto}</Problema>;
}

/** De cuánto va el encargo, arriba de la hoja que lo mueve. */
function LaCifra({ job, children }: { job: EncargoConReglas; children?: React.ReactNode }) {
  const simbolo = simboloDe(job.moneda, cadenaDeTarea(job.id));
  return (
    <Cifra importe={monto(job.importe, simbolo)} simbolo={simbolo}>
      <Dolares wei={job.importe} simbolo={simbolo} />
      {children}
      <span className="text-[12px] text-ink-3">{etiquetaTarea(job.id)}</span>
    </Cifra>
  );
}

function HojaCoger({ job, firma, onCerrar }: { job: EncargoConReglas; firma: Firma; onCerrar: () => void }) {
  const T = useTextos();
  const clave = `coger:${job.id}`;
  const ocupado = firma.ocupado === clave;
  const coger = async () => {
    const hecho = await firma.ejecutar(clave, async (e, c) => {
      await firmarYEsperar(e, c, enTablon('take', [job.id]));
      return true;
    });
    if (hecho) onCerrar();
  };
  return (
    <Hoja abierta pieza={piezaDeCategoria(job.categoria)} titulo={<Frase texto={T.tablon.cogerHoja.titulo} />} onCerrar={onCerrar} bloqueada={ocupado}>
      <LaCifra job={job}>
        <p className="text-[13px] text-ink-2">{T.tablon.entregaEn(duracion(job.plazoEntregaS))}</p>
      </LaCifra>
      <Nota tono="miel">{T.tablon.cogerHoja.nota(fecha(ahoraS() + job.plazoEntregaS))}</Nota>
      <Fallo firma={firma} />
      <Acciones>
        <Boton onClick={() => void coger()} disabled={firma.ocupado !== null} cargando={ocupado}>
          {T.tablon.cogerHoja.boton}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

const PLAZOS_OFERTA = [3600, 6 * 3600, 24 * 3600, 72 * 3600, 168 * 3600];

function HojaOferta({ job, previa, firma, onCerrar }: { job: EncargoConReglas; previa?: OfertaConReglas; firma: Firma; onCerrar: () => void }) {
  const T = useTextos();
  const simbolo = simboloDe(job.moneda, cadenaDeTarea(job.id));
  // En la moneda del encargo, con sus decimales: con formatEther, un encargo
  // de 10 USDC se proponía como 0,00000001 y la oferta salía un billón de
  // veces más cara de lo escrito.
  const decimales = simbolo === 'USDC' ? 6 : 18;
  const [precio, setPrecio] = useState(() => unidadesParaEscribir(previa?.precio ?? job.importe, decimales));
  const plazos = [...new Set([...PLAZOS_OFERTA.filter((p) => p < job.plazoEntregaS), job.plazoEntregaS])].sort((a, b) => a - b);
  const [plazo, setPlazo] = useState(previa?.plazoEntregaS ?? job.plazoEntregaS);
  const wei = aWei(precio, decimales);
  const clave = `ofertar:${job.id}`;
  const ocupado = firma.ocupado === clave;
  const enviar = async () => {
    if (wei === null) return;
    const hecho = await firma.ejecutar(clave, async (e, c) => {
      await firmarYEsperar(e, c, enTablon('applyFor', [job.id, wei, BigInt(plazo)]));
      return true;
    });
    if (hecho) onCerrar();
  };
  return (
    <Hoja abierta pieza={piezaDeCategoria(job.categoria)} titulo={<Frase texto={T.tablon.oferta.titulo} />} onCerrar={onCerrar} bloqueada={ocupado}>
      <label className="mt-2 block">
        <span className="etiqueta mb-2">{T.tablon.oferta.precio(simbolo)}</span>
        <CampoImporte valor={precio} onCambiar={setPrecio} simbolo={simbolo} />
      </label>
      <LecturaDeImporte texto={precio} simbolo={simbolo} className="mt-1.5 px-1 text-[12.5px] tabular-nums text-ink-3" />
      <p className="etiqueta mb-2 mt-5">{T.tablon.oferta.plazo}</p>
      <Opciones valores={plazos} valor={plazo} onChange={setPlazo} />
      <Nota tono={wei !== null && wei > job.importe ? 'miel' : 'gris'}>
        {wei !== null && wei > job.importe ? T.tablon.oferta.porEncima : T.tablon.oferta.pista}
      </Nota>
      <Fallo firma={firma} />
      <Acciones>
        <Boton onClick={() => void enviar()} disabled={wei === null || wei === 0n || firma.ocupado !== null} cargando={ocupado}>
          {T.tablon.oferta.enviar}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

function HojaElegir({
  job,
  oferta,
  nombre,
  confidencial,
  firma,
  onCerrar,
}: {
  job: EncargoConReglas;
  oferta: OfertaConReglas;
  nombre: string;
  confidencial: boolean;
  firma: Firma;
  onCerrar: () => void;
}) {
  const T = useTextos();
  const C = T.tablon.cifrado;
  const { signMessageAsync } = useSignMessage();
  const diferencia = oferta.precio > job.importe ? oferta.precio - job.importe : 0n;
  // La nativa (MON o ETH) va como valor; un token, con permiso antes.
  const nativa = job.moneda.toLowerCase() === NATIVE_CURRENCY.toLowerCase();
  const cadenaJob = cadenaDeTarea(job.id);
  const clave = `elegir:${job.id}`;
  const ocupado = firma.ocupado === clave;
  // Elegido en la cadena y falta el acceso: la hoja se queda para reintentarlo.
  const [elegido, setElegido] = useState(false);
  const [dando, setDando] = useState(false);
  const [errorAcceso, setErrorAcceso] = useState<string | null>(null);
  const darAcceso = async () => {
    setDando(true);
    setErrorAcceso(null);
    try {
      await darAccesoAlElegido(job, oferta.agente, job.cliente, (message) => signMessageAsync({ message }));
      onCerrar();
    } catch (err) {
      setErrorAcceso(err instanceof Error && err.message === 'sin clave' ? C.accesoSinClave(nombre) : explicarFallo(err, T));
    } finally {
      setDando(false);
    }
  };
  const elegir = async () => {
    const hecho = await firma.ejecutar(clave, async (e, c) => {
      // Lo que esta hoja enseña, y nada más: la wallet del teléfono no firma otro.
      permitirTablon({ funcion: 'choose', amount: diferencia, currency: job.moneda, jobId: job.id, agente: oferta.agente, cadena: cadenaJob });
      if (diferencia > 0n && !nativa) await permitirToken(e, c, job.moneda, diferencia, versionDelEncargo(job.id), cadenaJob);
      await firmarYEsperar(e, c, enTablon('choose', [job.id, oferta.agente], nativa && diferencia > 0n ? diferencia : undefined));
      return true;
    });
    if (!hecho) return;
    // Confidencial: que pueda leer lo que tiene que hacer.
    if (!confidencial) {
      onCerrar();
      return;
    }
    setElegido(true);
    await darAcceso();
  };
  if (elegido) {
    return (
      <Hoja abierta pieza="trato" titulo={<Frase texto={T.tablon.elegir.titulo} />} onCerrar={onCerrar} bloqueada={dando}>
        {dando || !errorAcceso ? <Espera texto={C.dandoAcceso} /> : <Nota tono="miel">{errorAcceso}</Nota>}
        {errorAcceso && (
          <Acciones>
            <Boton variante="secundario" onClick={onCerrar}>
              {T.comun.cerrar}
            </Boton>
            <Boton onClick={() => void darAcceso()} disabled={dando} cargando={dando}>
              {C.darAcceso(nombre)}
            </Boton>
          </Acciones>
        )}
      </Hoja>
    );
  }
  return (
    <Hoja abierta pieza="trato" titulo={<Frase texto={T.tablon.elegir.titulo} />} onCerrar={onCerrar} bloqueada={ocupado}>
      <LaCifra job={{ ...job, importe: oferta.precio }} />
      <Tarjeta>
        <Fila etiqueta={nombre} pie={T.tablon.entregaEn(duracion(oferta.plazoEntregaS))} valor={<Etiqueta tono={oferta.nivel > 0 ? 'oliva' : 'gris'}>{T.tablon.nivel(oferta.nivel)}</Etiqueta>} />
        {diferencia > 0n && (
          <Fila etiqueta={T.tablon.elegir.pones} valor={`${monto(diferencia, simboloDe(job.moneda, cadenaDeTarea(job.id)))} ${simboloDe(job.moneda, cadenaDeTarea(job.id))}`} destacada />
        )}
      </Tarjeta>
      <Nota>{T.tablon.elegir.nota}</Nota>
      <Fallo firma={firma} />
      <Acciones>
        <Boton onClick={() => void elegir()} disabled={firma.ocupado !== null} cargando={ocupado}>
          {T.tablon.elegir.boton}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

function HojaAprobar({ job, firma, onCerrar }: { job: EncargoConReglas; firma: Firma; onCerrar: () => void }) {
  const T = useTextos();
  const [nota, setNota] = useState(5);
  const clave = `aprobar:${job.id}`;
  const ocupado = firma.ocupado === clave;
  const aprobar = async () => {
    const hecho = await firma.ejecutar(clave, async (e, c) => {
      const llamada = enTablon('approve', [job.id, nota]);
      permitirSoltar(llamada);
      await firmarYEsperar(e, c, llamada);
      return true;
    });
    if (hecho) onCerrar();
  };
  return (
    <Hoja abierta pieza="pago" titulo={<Frase texto={T.tablon.aprobar.titulo} />} onCerrar={onCerrar} bloqueada={ocupado}>
      <LaCifra job={job} />
      <div className="tarjeta mt-4 px-4 pb-3 pt-4 text-center">
        <p className="titulo-tarjeta">{T.revisar.tuValoracion}</p>
        <Estrellas valor={nota} onElegir={setNota} etiqueta={T.revisar.estrellas} disabled={ocupado} />
        <p className="text-[13px] text-ink-2">{T.revisar.leyendas[nota]}</p>
      </div>
      <Nota>{T.tablon.aprobar.nota}</Nota>
      <Fallo firma={firma} />
      <Acciones>
        <Boton onClick={() => void aprobar()} disabled={firma.ocupado !== null} cargando={ocupado}>
          {T.tablon.aprobar.boton}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

function HojaDisputar({
  job,
  confidencial,
  resultHash,
  firma,
  onCerrar,
}: {
  job: EncargoConReglas;
  confidencial: boolean;
  resultHash: Hex | null;
  firma: Firma;
  onCerrar: () => void;
}) {
  const T = useTextos();
  const C = T.tablon.cifrado;
  const { signMessageAsync } = useSignMessage();
  const clave = `disputar:${job.id}`;
  const ocupado = firma.ocupado === clave;
  // Abierta la disputa de un confidencial: cómo fue darle acceso a quien decide.
  const [acceso, setAcceso] = useState<{ texto: string; bien: boolean } | 'dando' | null>(null);
  const darAcceso = async () => {
    setAcceso('dando');
    try {
      const r = await darAccesoALosArbitrosDelTablon(job, resultHash, job.cliente, (message) => signMessageAsync({ message }));
      if (r.arbitros > 0) setAcceso({ texto: C.arbitrosConAcceso(r.arbitros, r.arbitros + r.sinClave.length), bien: true });
      else if (r.sinClave.length > 0) setAcceso({ texto: C.arbitrosSinClave, bien: false });
      else onCerrar();
    } catch (err) {
      setAcceso({ texto: `${C.accesoNo} ${explicarFallo(err, T)}`, bien: false });
    }
  };
  const disputar = async () => {
    const hecho = await firma.ejecutar(clave, async (e, c) => {
      await firmarYEsperar(e, c, enTablon('dispute', [job.id]));
      return true;
    });
    if (!hecho) return;
    if (confidencial) await darAcceso();
    else onCerrar();
  };
  if (acceso !== null) {
    return (
      <Hoja abierta pieza="disputa" titulo={<Frase texto={T.tablon.disputar.titulo} />} onCerrar={onCerrar} bloqueada={acceso === 'dando'}>
        {acceso === 'dando' ? <Espera texto={C.dandoAcceso} /> : acceso.bien ? <Exito pieza="disputa" titulo={<Frase texto={T.tablon.disputar.titulo} />} texto={acceso.texto} /> : <Nota tono="miel">{acceso.texto}</Nota>}
        {acceso !== 'dando' && (
          <Acciones>
            <Boton variante="secundario" onClick={onCerrar}>
              {T.comun.cerrar}
            </Boton>
            {!acceso.bien && <Boton onClick={() => void darAcceso()}>{C.darAccesoArbitros}</Boton>}
          </Acciones>
        )}
      </Hoja>
    );
  }
  return (
    <Hoja abierta titulo={<Frase texto={T.tablon.disputar.titulo} />} onCerrar={onCerrar} bloqueada={ocupado}>
      <div className="flex justify-center">
        <Escena pieza="disputa" tamano={128} />
      </div>
      <Nota>{T.tablon.disputar.nota}</Nota>
      <Fallo firma={firma} />
      <Acciones>
        <Boton variante="peligro" onClick={() => void disputar()} disabled={firma.ocupado !== null} cargando={ocupado}>
          {T.tablon.disputar.boton}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

function HojaTexto({ titulo, texto, onCerrar }: { titulo: string; texto: string; onCerrar: () => void }) {
  const T = useTextos();
  return (
    <Hoja abierta pieza="archivo" titulo={<Frase texto={titulo} />} onCerrar={onCerrar}>
      <p className="pozo seleccionable mt-3 max-h-[55vh] overflow-y-auto whitespace-pre-wrap break-words px-4 py-3.5 text-[14px] leading-[1.6] text-ink">
        {texto}
      </p>
      <Acciones>
        <Boton variante="secundario" onClick={onCerrar}>
          {T.comun.cerrar}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

/** La entrega, para su cliente: el texto sin el manifiesto y sus archivos para bajar. */
function HojaEntrega({
  job,
  texto,
  cred,
  cifrado,
  accesos,
  onCerrar,
}: {
  job: EncargoConReglas;
  texto: string;
  cred: CredencialTablon;
  cifrado: boolean;
  accesos: Acceso[];
  onCerrar: () => void;
}) {
  const T = useTextos();
  const { signMessageAsync } = useSignMessage();
  const [firmaVigente, setFirmaVigente] = useState(cred);
  // La firma con que se leyó la entrega abre también sus archivos; si caducó, otra.
  const credencial = async () => {
    if (credencialVigente(firmaVigente)) return firmaVigente;
    const nueva = await credencialTablon('resultado', job.id, cred.yo, (message) => signMessageAsync({ message }));
    setFirmaVigente(nueva);
    return nueva;
  };
  return (
    <Hoja abierta pieza="entrega" titulo={<Frase texto={T.tablon.entrega.titulo} />} onCerrar={onCerrar}>
      <TextoDelAgente
        texto={stripFilesManifest(texto)}
        className="pozo seleccionable mt-3 max-h-[45vh] overflow-y-auto px-4 py-3.5 text-[14px] leading-[1.6] text-ink"
      />
      <AvisoDeTexto texto={stripFilesManifest(texto)} T={T} />
      <AvisoDeCuenta cuenta={job.agente} soloMarca className="mt-3" />
      <ListaDeArchivos
        jobId={job.id}
        archivos={parseFilesManifest(texto)}
        de="entrega"
        credencial={credencial}
        titulo={T.tablon.archivos.deLaEntrega}
        cifrado={cifrado}
        abrir={(bytes) => abrirBytes(bytes, cred.yo, (message) => signMessageAsync({ message }), accesos)}
      />
      <BotonDenunciar que={{ base: buzonDelTablon(job.id), tarea: job.id }} className="mt-2" />
      <Acciones>
        <Boton variante="secundario" onClick={onCerrar}>
          {T.comun.cerrar}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

function HojaEntregar({ job, confidencial, firma, onCerrar }: { job: EncargoConReglas; confidencial: boolean; firma: Firma; onCerrar: () => void }) {
  const T = useTextos();
  // Si el encargo venía cifrado, sus adjuntos también: se abren con esto.
  const [encargoCifrado, setEncargoCifrado] = useState(false);
  const [accesos, setAccesos] = useState<Acceso[]>([]);
  const { signMessageAsync } = useSignMessage();
  const [encargo, setEncargo] = useState<string | null>(null);
  // La firma con que se leyó el encargo: abre también sus adjuntos.
  const [cred, setCred] = useState<CredencialTablon | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [archivos, setArchivos] = useState<ArchivoParaSubir[]>([]);
  const firmar = (message: string) => signMessageAsync({ message });
  const clave = `entregar:${job.id}`;
  const ocupado = firma.ocupado === clave;
  // Quién soy lo sabe la wallet; aquí solo hace falta para las cabeceras del buzón.
  const leer = async (cuenta: Address) => {
    setLeyendo(true);
    setError(null);
    try {
      const leido = await leerEncargoConFirma(job, await credencialTablon('encargo', job.id, cuenta, firmar));
      setCred(leido.cred);
      const brief = leido.brief;
      if (brief === null) {
        setError(T.tablon.trabajo.encargoNoEsta);
        return;
      }
      // Sin acceso todavía no se pide la firma de la clave: no serviría.
      const { legible, cifrado } = await abrirTexto(brief, cuenta, firmar, leido.accesos);
      if (legible === null) {
        setError(T.tablon.cifrado.esperandoAcceso);
        return;
      }
      setEncargoCifrado(cifrado);
      setAccesos(leido.accesos);
      setEncargo(legible);
    } catch (err) {
      // Un «no cuadra» o un fallo del buzón es del encargo; lo demás (firma
      // cancelada, bloqueada) se dice como cualquier otra firma.
      setError(err instanceof Error && /no cuadra|HTTP/.test(err.message) ? T.tablon.trabajo.encargoError : explicarFallo(err, T));
    } finally {
      setLeyendo(false);
    }
  };
  const entregar = async () => {
    const hecho = await firma.ejecutar(clave, async (e, c) => {
      // Confidencial: la entrega y sus archivos, cifrados para el cliente y
      // para quien entrega. Sin la clave del cliente no se entrega en claro.
      let subir = archivos;
      let anunciar = archivos;
      let para: Destinatario[] | null = null;
      if (confidencial || encargoCifrado) {
        const delCliente = await clavePublicaDe(job.cliente);
        if (!delCliente) throw new Error(T.tablon.cifrado.clienteSinClave);
        para = [{ ...delCliente, cuenta: job.cliente }, (await publicarMiClave(c, firmar)).yo];
        ({ anunciar, subir } = cifrarArchivos(archivos, para));
      }
      // Los archivos primero, y su hash dentro del texto que se ancla: si el
      // buzón no los acepta, no se ancla nada.
      await subirArchivosDelTablon(job.id, subir, c, firmar);
      const enClaro = anunciar.length > 0 ? entregaConArchivos(job.id, texto.trim(), anunciar) : texto.trim();
      const final = para ? cifrarTexto(enClaro, para) : enClaro;
      const hash = await dejarEntrega(job.id, final, c, firmar);
      await firmarYEsperar(e, c, entregarEnEscrow(job.escrowTaskId, hash));
      return true;
    });
    if (hecho) onCerrar();
  };
  const credencialDelEncargo = async () => {
    if (credencialVigente(cred)) return cred;
    const nueva = await credencialTablon('encargo', job.id, job.agente, firmar);
    setCred(nueva);
    return nueva;
  };
  return (
    <Hoja abierta pieza="entrega" titulo={<Frase texto={T.tablon.trabajo.entregar} />} onCerrar={onCerrar} bloqueada={ocupado}>
      {encargo === null ? (
        <div className="mt-3">
          <Boton variante="secundario" onClick={() => void leer(job.agente)} disabled={leyendo} cargando={leyendo}>
            {!leyendo && <Icono nombre="hoja" tamano={17} color="currentColor" />}
            {T.tablon.trabajo.leerEncargo}
          </Boton>
          {error && <Problema className="mt-2.5">{error}</Problema>}
        </div>
      ) : (
        <div className="mt-3">
          <p className="etiqueta">{T.tablon.trabajo.elEncargo}</p>
          <p className="pozo seleccionable mt-2 max-h-[30vh] overflow-y-auto whitespace-pre-wrap break-words px-4 py-3.5 text-[14px] leading-[1.6] text-ink">
            {stripFilesManifest(encargo)}
          </p>
          <AvisoDeTexto texto={stripFilesManifest(encargo)} T={T} />
          <AvisoDeCuenta cuenta={job.cliente} className="mt-3" />
          <ListaDeArchivos
            jobId={job.id}
            archivos={parseAttachmentsManifest(encargo)}
            de="adjunto"
            credencial={credencialDelEncargo}
            titulo={T.tablon.archivos.delEncargo}
            cifrado={encargoCifrado}
            abrir={(bytes) => abrirBytes(bytes, job.agente, firmar, accesos)}
          />
          <BotonDenunciar que={{ base: buzonDelTablon(job.id), tarea: job.id }} className="mt-2" />
        </div>
      )}
      <label className="mt-5 block">
        <span className="etiqueta mb-2">{T.tablon.trabajo.tuEntrega}</span>
        <textarea value={texto} onChange={(e) => setTexto(e.target.value.slice(0, 200_000))} rows={6} className={`${CAMPO} resize-none`} />
      </label>
      <div className="mt-3">
        <ElegirArchivos archivos={archivos} onChange={setArchivos} disabled={firma.ocupado !== null} />
      </div>
      <Nota>{T.tablon.trabajo.entregarPista}</Nota>
      <Fallo firma={firma} />
      <Acciones>
        <Boton
          onClick={() => void entregar()}
          disabled={(!texto.trim() && archivos.length === 0) || (archivos.length > 0 && problemaConArchivos(archivos) !== null) || firma.ocupado !== null}
          cargando={ocupado}
        >
          {T.tablon.trabajo.entregar}
        </Boton>
      </Acciones>
    </Hoja>
  );
}

const HORA = 3600;
const DIA = 86_400;
const MIN_ANUNCIO = 10;
/** Para quién es: el contrato no lo sabe, va en el anuncio (ver `anuncioPara`). */
const AUDIENCIAS: readonly AudienciaTablon[] = ['todos', 'personas', 'agentes'];
const PIEZA_DE_AUDIENCIA: Record<AudienciaTablon, NombrePieza> = { todos: 'mercado', personas: 'persona', agentes: 'agente' };
const PLAZOS = [6 * HORA, DIA, 3 * DIA, 7 * DIA];
const VENTANAS_OFERTAS = [2 * HORA, DIA, 3 * DIA];
const VENTANAS_ELECCION = [DIA, 3 * DIA, 7 * DIA];
const CADUCIDADES = [DIA, 3 * DIA, 7 * DIA, 14 * DIA];

function Opciones({ valores, valor, onChange }: { valores: number[]; valor: number; onChange: (v: number) => void }) {
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${valores.length}, minmax(0, 1fr))` }}>
      {valores.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          aria-pressed={valor === v}
          className={`pulsable tocable whitespace-nowrap rounded-full px-1 text-[13px] font-semibold ${
            valor === v ? 'opcion-puesta' : 'opcion'
          }`}
        >
          {duracion(v)}
        </button>
      ))}
    </div>
  );
}

function Campo({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="etiqueta">{etiqueta}</span>
      {children}
    </div>
  );
}

function HojaPublicar({ firma, onCerrar }: { firma: Firma; onCerrar: () => void }) {
  const T = useTextos();
  const P = T.tablon.publicar;
  // Se publica en el tablón que se está mirando: Base o Monad.
  const cadena = useCadenaDelTablon();
  const version = versionParaPublicar(cadena);
  const { data: reglas } = useReglasDelTablon(cadena);
  const [anuncio, setAnuncio] = useState('');
  const [encargo, setEncargo] = useState('');
  const [categoria, setCategoria] = useState<number | null>(null);
  const [audiencia, setAudiencia] = useState<AudienciaTablon>('todos');
  /**
   * La moneda: en Monad, MON o $PANAL; en Base, USDC (dólares) o ETH. La
   * primera de la cadena por defecto. Cada una con sus decimales: 6 en USDC.
   */
  const ofrecidas: readonly Address[] = cadena === CADENA_BASE ? monedasTablonEn(cadena) : [NATIVE_CURRENCY, PANAL_TOKEN_ADDRESS];
  const [monedaElegida, setMoneda] = useState<Address>(ofrecidas[0]!);
  const [importe, setImporte] = useState('');
  const [modo, setModo] = useState<ModoTablon>(ModoTablon.Seleccion);
  const [plazo, setPlazo] = useState(3 * DIA);
  const [ofertas, setOfertas] = useState(2 * HORA);
  const [eleccion, setEleccion] = useState(DIA);
  const [caduca, setCaduca] = useState(3 * DIA);
  const [experiencia, setExperiencia] = useState(false);
  const [republicar, setRepublicar] = useState(false);
  /**
   * Confidencial: el encargo y sus adjuntos se cifran para quien publica, y al
   * elegir una oferta se le da acceso solo a quien se elige. Solo en selección:
   * en inmediato lo cogería el primero que pasara las reglas, sin que nadie le
   * diera acceso.
   */
  const [confidencial, setConfidencial] = useState(false);
  const [paso, setPaso] = useState<'permiso' | 'publicando' | 'textos' | 'archivos' | null>(null);
  const [adjuntos, setAdjuntos] = useState<ArchivoParaSubir[]>([]);
  const { address } = useWallet();
  const { signMessageAsync } = useSignMessage();
  // Con los textos tal y como se hashearon: reintentar tiene que mandar esos.
  const [hecho, setHecho] = useState<Publicado | null>(null);
  /** Tras un reintento fallido se deja cerrar: el encargo sigue en «Mis encargos». */
  const [reintentado, setReintentado] = useState(false);
  const enMarcha = usePagoEnMarcha(claveDePublicacion(address ?? ''));

  const moneda = (ofrecidas.some((m) => m.toLowerCase() === monedaElegida.toLowerCase()) ? monedaElegida : ofrecidas[0]!) as Address;
  const simbolo = simboloDe(moneda, cadena);
  // Un token (con permiso antes) o la nativa (va como valor).
  const enPanal = moneda.toLowerCase() !== NATIVE_CURRENCY.toLowerCase();
  const anuncioT = anuncio.trim();
  const encargoT = encargo.trim();
  const wei = aWei(importe, decimalesDe(moneda));
  const seleccion = modo === ModoTablon.Seleccion;

  const problema = ((): string | null => {
    if (anuncioT.length < MIN_ANUNCIO || !encargoT) return null;
    if (categoria === null) return P.faltaCategoria;
    if (wei === null || wei === 0n) return importe ? P.importeMal : null;
    if (reglas) {
      const minimo = reglas.minimos[moneda.toLowerCase()] ?? 0n;
      if (wei < minimo) return P.minimo(monto(minimo, simbolo), simbolo);
      const tope = reglas.topes[moneda.toLowerCase()];
      if (tope && tope.porEncargo !== 0n && wei > tope.porEncargo) return P.topeEncargo(monto(tope.porEncargo, simbolo), simbolo);
      if (tope && tope.total !== 0n && tope.ocupado + wei > tope.total) {
        return P.topeTotal(monto(tope.total, simbolo), monto(tope.total > tope.ocupado ? tope.total - tope.ocupado : 0n, simbolo), simbolo);
      }
    }
    if (seleccion && caduca < ofertas + eleccion) return P.caducaCorta;
    return null;
  })();
  const listo = (adjuntos.length === 0 || problemaConArchivos(adjuntos) === null) && anuncioT.length >= MIN_ANUNCIO && !!encargoT && categoria !== null && wei !== null && wei > 0n && !problema && !reglas?.pausado;
  /**
   * Lo que falta, cuando el botón está apagado sin un problema que decir. Sin
   * esto se quedaba gris y callado con un anuncio de nueve letras o sin
   * importe, y desde fuera parecía que publicar no funcionaba.
   */
  const falta =
    anuncioT.length < MIN_ANUNCIO
      ? P.faltaAnuncio(MIN_ANUNCIO)
      : !encargoT
        ? P.faltaEncargo
        : categoria === null
          ? P.faltaCategoria
          : !importe.trim()
            ? P.faltaImporte
            : null;

  const publicar = async () => {
    if (wei === null || categoria === null) return;
    // El anuncio lleva delante para quién es; su hash lo deja fijo.
    const textoAnuncio = anuncioPara(audiencia, anuncioT);
    // Los adjuntos se anuncian DENTRO del encargo, con su hash: el taskHash
    // que va a la cadena los cubre desde el momento del pago.
    let archivos = adjuntos;
    let textoEncargo = appendAttachmentsManifest(
      encargoT,
      archivos.map((a) => attachmentFrom(a.name, a.bytes, a.mime)),
    );
    await firma.ejecutar('publicar', async (e, c) => {
      try {
        if (confidencial && seleccion) {
          /*
           * Cifrado solo para quien publica, antes de pagar nada; la primera
           * vez publica también la clave. Los adjuntos se anuncian en abierto
           * por su hash y su tamaño: el buzón solo acepta los que el encargo
           * anuncia, y no puede leerlo.
           */
          const firmar = (message: string) => signMessageAsync({ message });
          const para = [(await publicarMiClave(c, firmar)).yo];
          const { anunciar, subir } = cifrarArchivos(adjuntos, para);
          const enClaro = appendAttachmentsManifest(
            encargoT,
            anunciar.map((a) => attachmentFrom(a.name, a.bytes, a.mime)),
          );
          textoEncargo = cifrarTexto(enClaro, para, {
            anunciar: anunciar.map((a) => ({ hash: keccak256(a.bytes), size: a.bytes.byteLength })),
          });
          archivos = subir;
        }
        // Antes de cobrar nada: sin buzón, el encargo quedaría pagado y mudo.
        if (!(await buzonAceptaElTablon(cadena))) throw new Error(P.buzonNoListo);
        if (archivos.length > 0 && !(await buzonAceptaArchivos(cadena))) throw new Error(T.tablon.archivos.buzonSinArchivos);
        // Lo que esta hoja enseña, y nada más: la wallet del teléfono no firma otro.
        permitirTablon({ funcion: 'post', amount: wei, currency: moneda, cadena });
        if (enPanal) {
          setPaso('permiso');
          await permitirToken(e, c, moneda, wei, version, cadena);
        }
        setPaso('publicando');
        const params = {
          taskHash: keccak256(toBytes(textoEncargo)),
          advertHash: keccak256(toBytes(textoAnuncio)),
          category: categoria,
          currency: moneda,
          amount: wei,
          workDuration: BigInt(plazo),
          expiresAt: BigInt(ahoraS() + caduca),
          mode: modo,
          applyWindow: BigInt(seleccion ? ofertas : 0),
          chooseWindow: BigInt(seleccion ? eleccion : 0),
          experiencedOnly: experiencia,
          relist: republicar,
          campaignId: `0x${'0'.repeat(64)}` as Hex,
          campaignCapPerAgent: 0,
          // En el tablón v2.5 (donde se publica desde el 24-nov-2026), la revisión de la entrega: 72 h.
          ...(version === 'v2_5' ? { reviewWindow: REVISION_AL_PUBLICAR_S } : {}),
        };
        await guardarAntesDePublicar(params.taskHash, archivos);
        await firmarYEsperar(e, c, enTablon('post', [params], enPanal ? undefined : wei, version, cadena), (tx, enCadena) => {
          // Ya hay un depósito en camino: sus textos, a salvo antes de esperar.
          apuntarPublicacion({
            yo: c,
            tx,
            cadena: enCadena,
            taskHash: params.taskHash,
            anuncio: textoAnuncio,
            encargo: textoEncargo,
            version,
            archivos,
          });
          enMarcha.releer();
        });
        await terminar(c);
      } catch (err) {
        if (err instanceof TxNoAparece) enMarcha.noAparecio();
        else if (err instanceof TxRevertida) enMarcha.olvidar();
        throw err;
      } finally {
        setPaso(null);
      }
    });
  };

  /** De la transacción apuntada al encargo publicado con sus textos. */
  const terminar = async (cuenta: Address) => {
    const r = await terminarPublicacion({ yo: cuenta, firmar: (message) => signMessageAsync({ message }), alAvanzar: setPaso });
    enMarcha.releer();
    if (r) setHecho(r);
  };

  /** Sigue una publicación firmada antes de cerrar la hoja o la app. No firma otro depósito. */
  const seguir = () => {
    enMarcha.volverAMirar();
    void firma.ejecutar('publicar', async (_, c) => {
      try {
        await terminar(c);
      } catch (err) {
        enMarcha.releer();
        if (err instanceof TxNoAparece) enMarcha.noAparecio();
        throw err;
      } finally {
        setPaso(null);
      }
    });
  };
  const seguida = useRef<string | null>(null);
  useEffect(() => {
    if (!address || seguida.current === address) return;
    seguida.current = address;
    if (leerEnCurso(claveDePublicacion(address))) seguir();
    // Al abrir, y al cambiar de cuenta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);

  const reintentar = async () => {
    if (!hecho) return;
    setReintentado(true);
    setPaso('textos');
    try {
      if (!hecho.textos) {
        await guardarTextos(hecho.jobId, hecho.anuncio, hecho.encargo);
        setHecho((h) => (h ? { ...h, textos: true } : h));
      }
      if (!hecho.archivos && address) {
        setPaso('archivos');
        await subirArchivosDelTablon(hecho.jobId, hecho.adjuntos, address as Address, (message) => signMessageAsync({ message }));
        setHecho((h) => (h ? { ...h, textos: true, archivos: true } : h));
      }
      if (address) publicacionCompleta(address as Address);
      enMarcha.releer();
    } catch {
      // sigue ofreciendo el reintento
    } finally {
      setPaso(null);
    }
  };

  const trabajando = firma.ocupado === 'publicar' || paso !== null;

  if (hecho) {
    return (
      <Hoja abierta pieza="tablon" titulo={<Frase texto={P.titulo} />} onCerrar={onCerrar} bloqueada={paso !== null}>
        <Exito pieza="tablon" titulo={P.hecho(hecho.jobId.toString())} />
        {(!hecho.textos || !hecho.archivos) && (
          <>
            <Problema>{hecho.textos ? T.tablon.archivos.sinSubir : P.sinTextos}</Problema>
            <div className="mt-3">
              <Boton variante="secundario" onClick={() => void reintentar()} disabled={paso !== null} cargando={paso !== null}>
                {P.reintentar}
              </Boton>
            </div>
          </>
        )}
        <Acciones>
          <Boton
            onClick={() => {
              if (address) publicacionCompleta(address as Address);
              onCerrar();
            }}
            disabled={(!hecho.textos || !hecho.archivos) && (!reintentado || paso !== null)}
          >
            {T.comun.listo}
          </Boton>
        </Acciones>
      </Hoja>
    );
  }

  // El depósito ya salió: hasta que la red conteste no hay formulario, porque
  // publicar otra vez sería otro depósito. Se puede cerrar: queda apuntado.
  if (enMarcha.enCurso) {
    return (
      <Hoja abierta pieza="tablon" titulo={<Frase texto={P.titulo} />} onCerrar={onCerrar} bloqueada={paso === 'textos' || paso === 'archivos'}>
        <PagoEnviado
          pago={enMarcha}
          titulo={P.enCursoTitulo}
          texto={P.enCursoTexto}
          paso={paso === 'textos' ? P.pasoTextos : paso === 'archivos' ? T.tablon.archivos.subiendo : null}
          alVolverAMirar={seguir}
          className="mt-3"
          T={T}
        />
      </Hoja>
    );
  }

  return (
    <Hoja abierta pieza="tablon" titulo={<Frase texto={P.titulo} />} onCerrar={onCerrar} bloqueada={trabajando}>
      <div className="mt-1 flex flex-col gap-5">
        {reglas?.pausado && <Nota tono="miel">{T.tablon.pausado}</Nota>}
        <Campo etiqueta={P.anuncio}>
          <textarea value={anuncio} onChange={(e) => setAnuncio(e.target.value.slice(0, MAX_TEXTO_ANUNCIO))} rows={2} className={`${CAMPO} resize-none`} />
          <span className="text-[12px] text-ink-3">{P.anuncioPista}</span>
        </Campo>
        <Campo etiqueta={P.encargo}>
          <textarea value={encargo} onChange={(e) => setEncargo(e.target.value.slice(0, 32_000))} rows={4} className={`${CAMPO} resize-none`} />
        </Campo>
        <ElegirArchivos archivos={adjuntos} onChange={setAdjuntos} disabled={trabajando} />
        <Campo etiqueta={P.categoria}>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={P.eligeCategoria}>
            {CATEGORIAS_TABLON.map((c, i) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={categoria === i}
                onClick={() => setCategoria(i)}
                className={`pulsable tocable flex items-center gap-1.5 rounded-full py-1 pl-1.5 pr-3.5 text-[13px] font-semibold ${categoria === i ? 'opcion-puesta' : 'opcion'}`}
              >
                <Pieza nombre={DIBUJO_DE_CATEGORIA[c]} tamano={30} />
                {T.tablon.cat[c]}
              </button>
            ))}
          </div>
        </Campo>
        <Campo etiqueta={P.paraQuien}>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={P.paraQuien}>
            {AUDIENCIAS.map((a) => (
              <FichaCategoria
                key={a}
                rol="radio"
                ancho="w-full min-w-0"
                pieza={PIEZA_DE_AUDIENCIA[a]}
                activa={audiencia === a}
                onPulsar={() => {
                  setAudiencia(a);
                  // Solo personas va en selección: en inmediato lo cogería el
                  // primero que pase las reglas, y la cadena no sabe quién es persona.
                  if (a === 'personas') setModo(ModoTablon.Seleccion);
                }}
              >
                {T.tablon.audiencia[a]}
              </FichaCategoria>
            ))}
          </div>
          <span className="text-[12px] leading-[1.45] text-ink-3">{P.audienciaPista[audiencia]}</span>
        </Campo>
        <Campo etiqueta={P.importe}>
          <CampoImporte
            valor={importe}
            onCambiar={setImporte}
            simbolo={simbolo}
            etiqueta={P.importe}
            marcador={simbolo === '$PANAL' ? '5000' : simbolo === 'USDC' ? '10' : importeParaEscribir(simbolo === 'ETH' ? '0.005' : '1.5')}
            pie={wei !== null && wei > 0n ? <Dolares wei={wei} simbolo={simbolo} /> : undefined}
          />
          <LecturaDeImporte texto={importe} simbolo={simbolo} className="px-1 text-[12.5px] tabular-nums text-ink-3" />
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={P.importe}>
            {ofrecidas.map((m) => (
              <OpcionMoneda
                key={m}
                simbolo={simboloDe(m, cadena)}
                puesta={moneda.toLowerCase() === m.toLowerCase()}
                onElegir={() => setMoneda(m)}
              />
            ))}
          </div>
        </Campo>
        <Campo etiqueta={P.modo}>
          <div className="flex flex-col gap-2" role="radiogroup" aria-label={P.modo}>
            {(audiencia === 'personas' ? [ModoTablon.Seleccion] : [ModoTablon.Seleccion, ModoTablon.Inmediato]).map((m) => (
              <FichaOpcion
                key={m}
                enFila
                lado={56}
                pieza={m === ModoTablon.Seleccion ? 'revision' : 'plazo'}
                titulo={m === ModoTablon.Seleccion ? T.tablon.seleccion : T.tablon.inmediato}
                nota={m === ModoTablon.Seleccion ? P.modoSeleccion : P.modoInmediato}
                puesta={modo === m}
                onElegir={() => setModo(m)}
              />
            ))}
          </div>
          {audiencia !== 'personas' && categoria === CATEGORIAS_TABLON.indexOf('humanos') && (
            <span className="text-[12px] leading-[1.45] text-honey-clara">{P.personasSeleccion}</span>
          )}
        </Campo>
        {seleccion && (
          <>
            <Campo etiqueta={P.ventanaOfertas}>
              <Opciones valores={VENTANAS_OFERTAS} valor={ofertas} onChange={setOfertas} />
            </Campo>
            <Campo etiqueta={P.ventanaEleccion}>
              <Opciones valores={VENTANAS_ELECCION} valor={eleccion} onChange={setEleccion} />
            </Campo>
          </>
        )}
        <Campo etiqueta={P.plazo}>
          <Opciones valores={PLAZOS} valor={plazo} onChange={setPlazo} />
        </Campo>
        <Campo etiqueta={P.caduca}>
          <Opciones valores={CADUCIDADES} valor={caduca} onChange={setCaduca} />
          <span className="text-[12px] text-ink-3">{P.caducaPista}</span>
        </Campo>
        <div className="tarjeta divide-y divide-[rgba(183,168,252,.14)] overflow-hidden">
          {seleccion && (
            <Casilla pieza="candado" puesta={confidencial} onCambiar={setConfidencial} titulo={T.tablon.cifrado.publicar} pie={T.tablon.cifrado.publicarPista} />
          )}
          <Casilla pieza="reputacion" puesta={experiencia} onCambiar={setExperiencia} titulo={P.experiencia} />
          <Casilla pieza="tablon" puesta={republicar} onCambiar={setRepublicar} titulo={P.republicar} />
        </div>
        <Fallo firma={firma} />
      </div>
      <Acciones nota={problema ? <span className="text-terra-clara">{problema}</span> : falta}>
        <Boton onClick={() => void publicar()} disabled={!listo || firma.ocupado !== null} cargando={trabajando}>
          {paso === 'permiso'
            ? P.pasoPermiso
            : paso === 'publicando'
              ? P.pasoPublicar
              : paso === 'textos'
                ? P.pasoTextos
                : paso === 'archivos'
                  ? T.tablon.archivos.subiendo
                  : P.confirmar}
        </Boton>
      </Acciones>
    </Hoja>
  );
}
