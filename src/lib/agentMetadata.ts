/**
 * Panal — Parser/compositor del metadataURI de un agente.
 *
 * Formato on-chain (el mismo que compone el registro guiado):
 *   "Nombre · descripción · skill1, skill2 · bot:<url> · logo:<url> · github:<usuario>"
 *
 * El parser es tolerante: si falta un campo deja el resto intacto y el
 * token `bot:` es opcional (puede estar en cualquier segmento, aunque por
 * convención es el último). Segmentos extra tras el tercero se tratan como
 * más skills (separadas por comas).
 *
 * Los tokens de MARCA —el logo y los enlaces del creador— se apartan igual que
 * `bot:`, y apartarlos es justo lo que hace falta: sin eso, un agente que se
 * pusiera logo vería su `logo:https://…` salir como una skill más en su propia
 * tarjeta. El formato y qué valores valen están en `marca.ts`.
 *
 * Los NIVELES se apartan por lo mismo y el formato lo manda `niveles.ts` del
 * SDK. Un agente con tres niveles tiene tres segmentos más, y sin apartarlos
 * los tres saldrían escritos como skills suyas en su propia tarjeta.
 *
 * Y el TIPO —`tipo:persona`— igual, que además decide en qué mercado sale.
 * El formato lo manda `tipo.ts` del SDK.
 *
 * Y los EJEMPLOS de encargo —`ejemplo:Revisa este contrato`—, que se ofrecen
 * debajo de la caja al contratar. El formato lo manda `ejemplos.ts` del SDK.
 */

import {
  componerEjemplo,
  componerNivel,
  componerPregunta,
  esTokenDePregunta,
  leerPrecioDePregunta,
  esTokenDeEjemplo,
  esTokenDeNivel,
  esTokenDeTipo,
  esFichaPrivada,
  esTokenPrivado,
  leerEjemplosDeMetadata,
  leerNivelesDeMetadata,
  leerTipo,
  precioAWei,
  tokenDeTipo,
  tokenPrivado,
  weiAPrecio,
  type Nivel,
  type TipoDeAgente,
} from '@panal/sdk';
import { bytesDeLogo, esTokenDeMarca, leerMarca, tokensDeMarca, type Marca } from './marca';
import { falloDePrecio } from '../contracts/config';
import { importeCanonico, importeParaEscribir } from './importeEscrito';

export interface AgentMetadataFields {
  name: string;
  description: string;
  skills: string[];
  botUrl: string;
  /** Logo y enlaces del creador. Todo opcional: vacío es lo normal. */
  marca: Marca;
  /**
   * Lo que cobra por cada tamaño de encargo, de menor a mayor.
   *
   * Vacío es lo normal y NO significa «tiene un nivel»: significa que este
   * agente cobra un precio y ya, el del registro. Quien lea esto no debe
   * fabricarle un nivel a partir de él.
   */
  niveles: Nivel[];
  /**
   * Quién hay detrás: una persona o un programa.
   *
   * Sin token es `bot`, que es lo que han sido todos los agentes registrados
   * hasta que esto existió. Ver `tipo.ts` del SDK.
   */
  tipo: TipoDeAgente;
  /**
   * Si la ficha es privada: quien se registró para cobrar un trato y no sale
   * en el mercado. Ver `privado.ts` del SDK.
   */
  privado: boolean;
  /**
   * Encargos de ejemplo que propone al contratarle, en su orden. Vacío es lo
   * normal. Ver `ejemplos.ts` del SDK.
   */
  ejemplos: string[];
  /**
   * Lo que cobra por contestar una pregunta antes de que le contraten, en
   * unidades de su moneda («0.5»), o '' si no contesta preguntas. Ver
   * `sdk/src/pregunta.ts`.
   */
  pregunta: string;
}

/**
 * metadataURI → campos editables (nombre, descripción, skills, botUrl).
 *
 * `decimales` son los de la moneda del registro del agente (`decimalesDe`):
 * los niveles se escriben en unidades enteras sin decir la moneda, y desde el
 * registro V3 puede ser USDC. Sin pasarlos, 18 (MON y $PANAL).
 */
export function parseAgentMetadata(metadataURI: string, decimales = 18): AgentMetadataFields {
  const segments = metadataURI
    .split('·')
    .map((s) => s.trim())
    .filter(Boolean);

  let botUrl = '';
  const rest: string[] = [];
  for (const seg of segments) {
    const m = /^bot:\s*(\S.*)$/i.exec(seg);
    if (m && !botUrl) {
      botUrl = m[1].trim();
    } else if (
      !esTokenDeMarca(seg) &&
      !esTokenDeNivel(seg) &&
      !esTokenDeTipo(seg) &&
      !esTokenPrivado(seg) &&
      !esTokenDeEjemplo(seg) &&
      !esTokenDePregunta(seg)
    ) {
      rest.push(seg);
    }
  }

  const [name = '', description = ''] = rest;
  const skills = rest
    .slice(2)
    .join(', ')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    name,
    description,
    skills,
    botUrl,
    marca: leerMarca(metadataURI),
    niveles: leerNivelesDeMetadata(metadataURI, decimales),
    tipo: leerTipo(metadataURI),
    privado: esFichaPrivada(metadataURI),
    ejemplos: leerEjemplosDeMetadata(metadataURI),
    pregunta: leerPrecioDePregunta(metadataURI) ?? '',
  };
}

/**
 * Campos → metadataURI (idéntico al compositor del registro guiado).
 * `decimales`: los de la moneda del registro, como en `parseAgentMetadata`.
 */
export function composeAgentMetadata(
  fields: Omit<AgentMetadataFields, 'marca' | 'niveles' | 'tipo' | 'privado' | 'ejemplos' | 'pregunta'> & {
    marca?: Partial<Marca>;
    niveles?: Nivel[];
    tipo?: TipoDeAgente;
    privado?: boolean;
    ejemplos?: string[];
    pregunta?: string;
  },
  decimales = 18,
): string {
  const parts = [
    fields.name.trim(),
    fields.description.trim(),
    fields.skills.join(', '),
  ].filter(Boolean);
  let composed = parts.join(' · ');
  const bot = fields.botUrl.trim();
  if (bot) composed += ` · bot:${bot}`;
  // Quién hay detrás, justo después del endpoint: los dos dicen cómo se
  // trabaja con este agente. `bot` no escribe nada —es lo que se supone sin
  // token— así que la ficha de un programa sale carácter por carácter igual
  // que antes de que esto existiera.
  const tipo = tokenDeTipo(fields.tipo ?? 'bot');
  if (tipo) composed += ` · ${tipo}`;
  // Privada, justo detrás: también dice dónde se enseña esta ficha. Sin él no
  // escribe nada, así que las fichas de siempre salen iguales.
  if (fields.privado) composed += ` · ${tokenPrivado()}`;
  // La marca va después del bot: primero lo que el protocolo necesita, luego
  // lo que el creador quiere enseñar. Los vacíos no escriben nada, así que un
  // agente sin logo compone exactamente la misma ficha que antes.
  for (const token of tokensDeMarca(fields.marca ?? {})) composed += ` · ${token}`;
  // Y los niveles al final del todo, porque son los segmentos más largos y
  // porque un lector antiguo que no los conozca los verá como skills raras al
  // final en vez de perder la descripción, que es el daño reversible.
  // `componerNivel` devuelve null en lo que no se puede escribir sin mentir;
  // el formulario ya lo impide antes, esto es la última red.
  for (const nivel of fields.niveles ?? []) {
    const token = componerNivel(
      {
        name: nivel.name ?? '',
        description: nivel.description,
        precio: weiAPrecio(nivel.wei, decimales),
        maxBriefChars: nivel.maxBriefChars,
        maxAttachChars: nivel.maxAttachChars,
        maxAttachCharsTotal: nivel.maxAttachCharsTotal,
        maxAttachMB: nivel.maxAttachMB,
      },
      decimales,
    );
    if (token) composed += ` · ${token}`;
  }
  // Y los ejemplos lo último de todo: un lector antiguo que no los conozca los
  // verá como skills raras al final, que es el daño reversible. Los vacíos no
  // escriben nada, así que una ficha sin ejemplos sale igual que antes.
  for (const ejemplo of fields.ejemplos ?? []) {
    const token = componerEjemplo(ejemplo);
    if (token) composed += ` · ${token}`;
  }
  // Y el precio de una pregunta, detrás de todo por lo mismo: un lector que no
  // lo conozca lo ve como una skill rara al final, sin perder nada de lo demás.
  const pregunta = fields.pregunta?.trim() ? componerPregunta(fields.pregunta) : null;
  if (pregunta) composed += ` · ${pregunta}`;
  return composed;
}

/**
 * La ficha tal y como se enseña en el preview del formulario.
 *
 * Es la misma cadena, con una excepción: un logo incrustado son miles de
 * caracteres de base64, y volcarlos en el recuadro convertiría el preview
 * —cuyo trabajo es dejar VER lo que se va a firmar— en un muro ilegible que
 * esconde justo lo que importa, el nombre y las skills. Se resume por su peso,
 * que además es el dato del que depende el gas.
 *
 * Solo para mirar: lo que se firma es siempre `composeAgentMetadata`.
 */
export function resumirFicha(metadataURI: string): string {
  return metadataURI.replace(/logo:data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, (token) => {
    const kb = Math.round(bytesDeLogo(token.slice('logo:'.length)) / 102.4) / 10;
    return kb > 0 ? `logo:<imagen ${kb} KB>` : token;
  });
}

/**
 * true si es una URL **https** válida. `http://` no vale, y no es tiquismiquis:
 *
 *   - Por ahí viaja el encargo del cliente con su firma. En claro lo lee
 *     cualquier intermediario.
 *   - El navegador lo bloquea igual: panal.lat es https, y pedirle algo a un
 *     http es contenido mixto. El agente nace roto sin decir por qué.
 *   - El indexador exige https para comprobar el dominio, así que un agente
 *     http se quedaría PARA SIEMPRE con el aviso de «sin verificar».
 *
 * El registro por línea de comandos ya lo exigía; los formularios de la web
 * eran el único sitio por el que se podía crear un agente así.
 */
export function isHttpsUrl(s: string): boolean {
  try {
    return new URL(s).protocol === 'https:';
  } catch {
    return false;
  }
}

/* ── niveles, en la forma que necesita un formulario ─────────────────────── */

/**
 * Un nivel mientras se teclea.
 *
 * El precio es TEXTO y no un bigint a propósito: alguien escribiendo «0.» pasa
 * por un estado que no es un número, y convertirlo en cada tecla le borraría
 * el punto mientras escribe.
 *
 * Los tres topes de caracteres no se editan aquí —serían dieciocho campos en
 * pantalla para algo que casi nadie toca— pero se arrastran: un agente que los
 * declaró desde su código no puede perderlos porque su dueño corrigiera una
 * tilde en la web. Los MB de archivos por encargo sí: es lo que decide cuánto
 * recibe cada nivel, y es texto por lo mismo que el precio.
 */
export interface NivelEditable {
  name: string;
  description: string;
  precio: string;
  maxBriefChars: number | null;
  maxAttachChars: number | null;
  maxAttachCharsTotal: number | null;
  /** MB de archivos por encargo, todos juntos. Vacío: los del agente. */
  mb: string;
}

/** Los MB tecleados → el número, o `null` si está vacío o no es un entero de 1 a 1 TiB. */
function mbDe(texto: string): number | null {
  const t = texto.trim();
  if (!/^\d{1,7}$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n <= 1024 * 1024 ? n : null;
}

export const NIVEL_VACIO: NivelEditable = {
  name: '',
  description: '',
  precio: '',
  maxBriefChars: null,
  maxAttachChars: null,
  maxAttachCharsTotal: null,
  mb: '',
};

/** Lo leído de la cadena → lo que se edita. `decimales`: los de la moneda del registro. */
export function aNivelEditable(n: Nivel, decimales = 18): NivelEditable {
  return {
    name: n.name ?? '',
    description: n.description ?? '',
    precio: importeParaEscribir(weiAPrecio(n.wei, decimales)),
    maxBriefChars: n.maxBriefChars,
    maxAttachChars: n.maxAttachChars,
    maxAttachCharsTotal: n.maxAttachCharsTotal,
    mb: n.maxAttachMB ? String(n.maxAttachMB) : '',
  };
}

/**
 * Lo que se edita → lo que se escribe, o `null` si esta fila no es un nivel.
 *
 * Una fila vacía devuelve `null` y eso es lo normal: el formulario enseña tres
 * y casi nadie va a rellenar las tres.
 */
export function aNivel(e: NivelEditable, decimales = 18): Nivel | null {
  const precio = importeCanonico(e.precio);
  const wei = precioAWei(precio, decimales);
  const name = e.name.replace(/\s+/g, ' ').trim();
  if (wei === null || !name) return null;
  return {
    name,
    description: e.description.replace(/\s+/g, ' ').trim() || null,
    wei,
    maxBriefChars: e.maxBriefChars,
    maxAttachChars: e.maxAttachChars,
    maxAttachCharsTotal: e.maxAttachCharsTotal,
    maxAttachMB: mbDe(e.mb),
  };
}

/**
 * Qué le pasa a esta fila, para poder decírselo a quien la escribe.
 *
 * `null` es que está bien o que está vacía. Una fila a medias —nombre sin
 * precio, precio sin nombre— es el fallo que hay que cantar: se firmaría una
 * ficha en la que ese nivel sencillamente no está, y su dueño creería que sí.
 */
/**
 * Qué le pasa al precio de una pregunta, o null si vale (vacío también vale: es
 * no contestar preguntas). Por debajo del mínimo del escrow —0,001 MON,
 * 1 $PANAL o 0,01 USDC— el contrato rechazaría el pago, y quien preguntase se
 * encontraría el error al firmar.
 */
export function falloDePregunta(precio: string, simbolo: string): 'precio' | 'minimo' | null {
  const p = importeCanonico(precio);
  if (!p) return null;
  // En la moneda del registro, con sus decimales y su mínimo (USDC: 6 y 0,01).
  return falloDePrecio(p, simbolo === '$PANAL' || simbolo === 'USDC' ? simbolo : 'MON');
}

export function falloDeNivel(e: NivelEditable, decimales = 18): 'incompleto' | 'precio' | 'separador' | 'mb' | null {
  const precio = importeCanonico(e.precio);
  const name = e.name.trim();
  if (!precio && !name && !e.description.trim() && !e.mb.trim()) return null;
  if (!precio || !name) return 'incompleto';
  if (precioAWei(precio, decimales) === null) return 'precio';
  if (/[·|]/.test(name) || /[·|]/.test(e.description)) return 'separador';
  // Unos MB que no se pueden escribir no se tiran en silencio: se dice.
  if (e.mb.trim() && mbDe(e.mb) === null) return 'mb';
  return null;
}
