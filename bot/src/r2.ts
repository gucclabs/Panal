/**
 * Panal — los archivos grandes en Cloudflare R2.
 *
 * Los archivos de más de 25 MB (hasta 300 MB) no pasan por este servidor: el
 * teléfono o la web los suben directamente a R2 con URLs firmadas que da el
 * buzón, y los bajan igual. El buzón decide QUIÉN puede subir o bajar —las
 * mismas comprobaciones que para los pequeños— y firma; R2 guarda los bytes.
 *
 * Solo se guardan archivos cifrados por trozos (`sdk/src/cifrado.ts`, v2): ni
 * Cloudflare ni Panal pueden leerlos. Por eso no pasan por el antivirus del
 * buzón, que no ve dentro de lo cifrado; los revisa el dispositivo de quien los
 * abre (`revisarArchivo`).
 *
 * Habla la API de S3 de R2 con firmas AWS Signature V4, escritas aquí con
 * `node:crypto` para no meter un SDK de AWS entero por cuatro llamadas. Las
 * firmas se prueban con los ejemplos de la documentación de AWS
 * (`scripts/test-grandes.ts`).
 *
 *   R2_ACCOUNT_ID         la cuenta de Cloudflare (sale en el panel de R2)
 *   R2_ACCESS_KEY_ID      la clave de un token de R2 con «Object Read & Write»
 *   R2_SECRET_ACCESS_KEY  su secreto
 *   R2_BUCKET             el bucket (por defecto `panal-archivos`)
 *   R2_ENDPOINT           solo para pruebas: otro servidor S3
 *
 * Sin las tres primeras no hay archivos grandes y el buzón funciona como antes.
 */

import { createHash, createHmac } from 'node:crypto';

export interface ConfigR2 {
  /** `https://<cuenta>.r2.cloudflarestorage.com`, sin barra final. */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** R2 usa `auto`. */
  region: string;
}

export function configR2DelEntorno(env: NodeJS.ProcessEnv = process.env): ConfigR2 | null {
  const cuenta = env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const endpoint = env.R2_ENDPOINT?.trim() || (cuenta ? `https://${cuenta}.r2.cloudflarestorage.com` : '');
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint: endpoint.replace(/\/+$/, ''),
    bucket: env.R2_BUCKET?.trim() || 'panal-archivos',
    accessKeyId,
    secretAccessKey,
    region: env.R2_REGION?.trim() || 'auto',
  };
}

/* ── AWS Signature V4 ───────────────────────────────────────────────────── */

const sha256Hex = (d: string | Uint8Array): string => createHash('sha256').update(d).digest('hex');
const hmac = (k: string | Buffer, d: string): Buffer => createHmac('sha256', k).update(d).digest();

/** El URI-encode de S3: todo menos A-Z a-z 0-9 - _ . ~ (y `/` en las rutas). */
function codificar(s: string, barra = true): string {
  return encodeURIComponent(s)
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(barra ? /%2F/g : /(?!)/g, '/');
}

function fechas(cuando: Date): { amz: string; dia: string } {
  const amz = cuando.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return { amz, dia: amz.slice(0, 8) };
}

function claveDeFirma(secreto: string, dia: string, region: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secreto}`, dia), region), 's3'), 'aws4_request');
}

export interface Peticion {
  method: string;
  host: string;
  /** La ruta SIN codificar: `/bucket/clave`. */
  path: string;
  query?: Record<string, string>;
  /** Cabeceras que entran en la firma, además de `host`. En minúsculas. */
  headers?: Record<string, string>;
}

function canonica(p: Peticion, query: Record<string, string>, headers: Record<string, string>, payload: string) {
  const firmadas = Object.keys(headers).sort();
  const consulta = Object.keys(query)
    .sort()
    .map((k) => `${codificar(k, false)}=${codificar(query[k]!, false)}`)
    .join('&');
  const lineas = [
    p.method,
    codificar(p.path),
    consulta,
    firmadas.map((h) => `${h}:${headers[h]!.trim().replace(/\s+/g, ' ')}\n`).join(''),
    firmadas.join(';'),
    payload,
  ];
  return { texto: lineas.join('\n'), firmadas: firmadas.join(';'), consulta };
}

/**
 * Una URL firmada (firma en la consulta), para dársela a quien sube o baja.
 * Con `content-length` entre las cabeceras, R2 rechaza un cuerpo de otro
 * tamaño: así cada parte de una subida mide lo que el buzón autorizó.
 */
export function urlFirmada(
  cfg: Pick<ConfigR2, 'accessKeyId' | 'secretAccessKey' | 'region'>,
  p: Peticion,
  expiraS: number,
  cuando = new Date(),
  esquema = 'https',
): string {
  const { amz, dia } = fechas(cuando);
  const alcance = `${dia}/${cfg.region}/s3/aws4_request`;
  const headers = { host: p.host, ...(p.headers ?? {}) };
  const query: Record<string, string> = {
    ...(p.query ?? {}),
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${cfg.accessKeyId}/${alcance}`,
    'X-Amz-Date': amz,
    'X-Amz-Expires': String(expiraS),
    'X-Amz-SignedHeaders': Object.keys(headers).sort().join(';'),
  };
  const c = canonica(p, query, headers, 'UNSIGNED-PAYLOAD');
  const aFirmar = ['AWS4-HMAC-SHA256', amz, alcance, sha256Hex(c.texto)].join('\n');
  const firma = createHmac('sha256', claveDeFirma(cfg.secretAccessKey, dia, cfg.region)).update(aFirmar).digest('hex');
  return `${esquema}://${p.host}${codificar(p.path)}?${c.consulta}&X-Amz-Signature=${firma}`;
}

/** Las cabeceras de una petición firmada en `Authorization`, para las que hace el propio buzón. */
export function cabecerasFirmadas(
  cfg: Pick<ConfigR2, 'accessKeyId' | 'secretAccessKey' | 'region'>,
  p: Peticion,
  cuerpo: Uint8Array | string | null,
  cuando = new Date(),
): Record<string, string> {
  const { amz, dia } = fechas(cuando);
  const alcance = `${dia}/${cfg.region}/s3/aws4_request`;
  const payload = cuerpo === null ? sha256Hex('') : sha256Hex(cuerpo);
  const headers = { host: p.host, 'x-amz-content-sha256': payload, 'x-amz-date': amz, ...(p.headers ?? {}) };
  const c = canonica(p, p.query ?? {}, headers, payload);
  const aFirmar = ['AWS4-HMAC-SHA256', amz, alcance, sha256Hex(c.texto)].join('\n');
  const firma = createHmac('sha256', claveDeFirma(cfg.secretAccessKey, dia, cfg.region)).update(aFirmar).digest('hex');
  const { host: _host, ...resto } = headers;
  return {
    ...resto,
    authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${alcance}, SignedHeaders=${c.firmadas}, Signature=${firma}`,
  };
}

/* ── el bucket ─────────────────────────────────────────────────────────── */

export interface ParteSubida {
  n: number;
  etag: string;
}

/** Lo que el buzón necesita de R2. Una interfaz para poder probarlo con otro S3. */
export interface AlmacenGrande {
  /** Empieza una subida en partes y da su id. */
  crearSubida(clave: string): Promise<string>;
  /** La URL con la que se sube la parte `n` (desde 1), que tiene que medir `largo` bytes. */
  urlDeParte(clave: string, subida: string, n: number, largo: number, expiraS: number): string;
  completar(clave: string, subida: string, partes: ParteSubida[]): Promise<void>;
  abortar(clave: string, subida: string): Promise<void>;
  /** El tamaño del objeto, o null si no está. */
  tamano(clave: string): Promise<number | null>;
  /** Los bytes del objeto, a pedazos según llegan. */
  leer(clave: string): Promise<AsyncIterable<Uint8Array>>;
  /** Los primeros `n` bytes del objeto. */
  leerPrincipio(clave: string, n: number): Promise<Uint8Array>;
  /** La URL con la que se baja, que se baja como archivo y no se abre. */
  urlDeDescarga(clave: string, expiraS: number): string;
  borrar(clave: string): Promise<void>;
}

class ErrorDeR2 extends Error {
  constructor(
    que: string,
    readonly status: number,
    cuerpo: string,
  ) {
    super(`R2 ${que}: ${status} ${cuerpo.slice(0, 200)}`);
  }
}

const etiquetaXml = (xml: string, tag: string): string | null =>
  new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)?.[1] ?? null;

const escaparXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function almacenR2(cfg: ConfigR2, fetchImpl: typeof fetch = fetch): AlmacenGrande {
  const url = new URL(cfg.endpoint);
  const host = url.host;
  const esquema = url.protocol.replace(':', '');
  const ruta = (clave: string) => `/${cfg.bucket}/${clave}`;

  const pedir = async (
    que: string,
    method: string,
    clave: string,
    query: Record<string, string> = {},
    cuerpo: string | null = null,
    extra: Record<string, string> = {},
  ): Promise<Response> => {
    const p: Peticion = { method, host, path: ruta(clave), query, headers: extra };
    const headers = cabecerasFirmadas(cfg, p, cuerpo);
    const qs = Object.keys(query)
      .sort()
      .map((k) => `${codificar(k, false)}=${codificar(query[k]!, false)}`)
      .join('&');
    const r = await fetchImpl(`${esquema}://${host}${codificar(p.path)}${qs ? `?${qs}` : ''}`, {
      method,
      headers,
      ...(cuerpo !== null ? { body: cuerpo } : {}),
      signal: AbortSignal.timeout(method === 'GET' ? 600_000 : 30_000),
    });
    if (!r.ok && !(method === 'DELETE' && r.status === 404) && !(method === 'HEAD' && r.status === 404)) {
      throw new ErrorDeR2(que, r.status, await r.text().catch(() => ''));
    }
    return r;
  };

  return {
    async crearSubida(clave) {
      const r = await pedir('crear subida', 'POST', clave, { uploads: '' }, null, {
        'content-type': 'application/octet-stream',
      });
      const id = etiquetaXml(await r.text(), 'UploadId');
      if (!id) throw new ErrorDeR2('crear subida', r.status, 'sin UploadId');
      return id;
    },
    urlDeParte(clave, subida, n, largo, expiraS) {
      return urlFirmada(
        cfg,
        {
          method: 'PUT',
          host,
          path: ruta(clave),
          query: { partNumber: String(n), uploadId: subida },
          headers: { 'content-length': String(largo) },
        },
        expiraS,
        new Date(),
        esquema,
      );
    },
    async completar(clave, subida, partes) {
      const xml =
        '<CompleteMultipartUpload>' +
        partes
          .map((p) => `<Part><PartNumber>${p.n}</PartNumber><ETag>${escaparXml(p.etag)}</ETag></Part>`)
          .join('') +
        '</CompleteMultipartUpload>';
      const r = await pedir('completar', 'POST', clave, { uploadId: subida }, xml, { 'content-type': 'application/xml' });
      // S3 puede contestar 200 con un <Error> dentro.
      const texto = await r.text();
      if (texto.includes('<Error>')) throw new ErrorDeR2('completar', r.status, texto);
    },
    async abortar(clave, subida) {
      await pedir('abortar', 'DELETE', clave, { uploadId: subida });
    },
    async tamano(clave) {
      const r = await pedir('tamaño', 'HEAD', clave);
      if (r.status === 404) return null;
      const n = Number(r.headers.get('content-length'));
      return Number.isFinite(n) ? n : null;
    },
    async leer(clave) {
      const r = await pedir('leer', 'GET', clave);
      if (!r.body) throw new ErrorDeR2('leer', r.status, 'sin cuerpo');
      return r.body as unknown as AsyncIterable<Uint8Array>;
    },
    async leerPrincipio(clave, n) {
      const r = await pedir('leer el principio', 'GET', clave, {}, null, { range: `bytes=0-${n - 1}` });
      return new Uint8Array(await r.arrayBuffer());
    },
    urlDeDescarga(clave, expiraS) {
      return urlFirmada(
        cfg,
        {
          method: 'GET',
          host,
          path: ruta(clave),
          query: {
            'response-content-disposition': 'attachment',
            'response-content-type': 'application/octet-stream',
          },
        },
        expiraS,
        new Date(),
        esquema,
      );
    },
    async borrar(clave) {
      await pedir('borrar', 'DELETE', clave);
    },
  };
}
