/**
 * Un S3 de mentira para las pruebas de los archivos grandes: lo justo de la
 * API de R2 que usa el buzón (subidas en partes, leer, borrar) y las URLs
 * firmadas que usan la web y la app. Comprueba las firmas con las cuentas de
 * `r2.ts` sobre la petición que llega de verdad: una parte de otro tamaño que
 * el firmado, una URL caducada o una cabecera cambiada dan 403, como en R2.
 *
 * Contesta con CORS abierto y `ETag` expuesta, como hay que configurar el
 * bucket de verdad, para poder probar también desde un navegador.
 *
 * Uso: `const s3 = await arrancarS3DePrueba()` → `s3.cfg` para `almacenR2`.
 */

import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { cabecerasFirmadas, urlFirmada, type ConfigR2 } from '../src/r2.js';

export interface S3DePrueba {
  cfg: ConfigR2;
  server: Server;
  objetos: Map<string, Buffer>;
  /** Las subidas abiertas, por id: sus partes. */
  subidas: Map<string, { clave: string; partes: Map<number, Buffer> }>;
  /** Peticiones rechazadas por firma, para comprobarlo en las pruebas. */
  rechazos: string[];
  cerrar(): Promise<void>;
}

async function cuerpoDe(req: IncomingMessage): Promise<Buffer> {
  const trozos: Buffer[] = [];
  for await (const t of req) trozos.push(t as Buffer);
  return Buffer.concat(trozos);
}

const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex');

export async function arrancarS3DePrueba(): Promise<S3DePrueba> {
  const objetos = new Map<string, Buffer>();
  const subidas = new Map<string, { clave: string; partes: Map<number, Buffer> }>();
  const rechazos: string[] = [];
  const secreto = { accessKeyId: 'PRUEBA', secretAccessKey: 'secreto-de-prueba', region: 'auto' };
  const bucket = 'panal-archivos';
  let n = 0;

  /** ¿La firma de esta petición es buena? Se rehace con lo que llegó. */
  const firmaBuena = (req: IncomingMessage, url: URL, cuerpo: Buffer): boolean => {
    const host = req.headers.host ?? '';
    const path = decodeURIComponent(url.pathname);
    const q = Object.fromEntries(url.searchParams);
    if (q['X-Amz-Signature']) {
      const fecha = q['X-Amz-Date']!;
      const cuando = new Date(`${fecha.slice(0, 4)}-${fecha.slice(4, 6)}-${fecha.slice(6, 8)}T${fecha.slice(9, 11)}:${fecha.slice(11, 13)}:${fecha.slice(13, 15)}Z`);
      const expira = Number(q['X-Amz-Expires']);
      if (Date.now() > cuando.getTime() + expira * 1000) return false;
      const firmadas = (q['X-Amz-SignedHeaders'] ?? '').split(';').filter((h) => h && h !== 'host');
      const headers = Object.fromEntries(firmadas.map((h) => [h, String(req.headers[h] ?? '')]));
      const query = Object.fromEntries(Object.entries(q).filter(([k]) => !k.startsWith('X-Amz-')));
      const rehecha = urlFirmada(secreto, { method: req.method!, host, path, query, headers }, expira, cuando);
      return new URL(rehecha).searchParams.get('X-Amz-Signature') === q['X-Amz-Signature'];
    }
    const auth = String(req.headers.authorization ?? '');
    const fecha = String(req.headers['x-amz-date'] ?? '');
    if (!auth || !fecha) return false;
    const cuando = new Date(`${fecha.slice(0, 4)}-${fecha.slice(4, 6)}-${fecha.slice(6, 8)}T${fecha.slice(9, 11)}:${fecha.slice(11, 13)}:${fecha.slice(13, 15)}Z`);
    const firmadas = (/SignedHeaders=([^,]+)/.exec(auth)?.[1] ?? '').split(';');
    const extra = Object.fromEntries(
      firmadas.filter((h) => !['host', 'x-amz-date', 'x-amz-content-sha256'].includes(h)).map((h) => [h, String(req.headers[h] ?? '')]),
    );
    const rehechas = cabecerasFirmadas(secreto, { method: req.method!, host, path, query: q, headers: extra }, cuerpo.length ? cuerpo : null, cuando);
    return rehechas.authorization === auth;
  };

  const server = createServer(async (req, res) => {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-expose-headers', 'ETag');
    res.setHeader('access-control-allow-methods', 'GET, PUT, HEAD');
    res.setHeader('access-control-allow-headers', 'content-type, range');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    const url = new URL(req.url ?? '/', 'http://x');
    const cuerpo = await cuerpoDe(req);
    if (!firmaBuena(req, url, cuerpo)) {
      rechazos.push(`${req.method} ${url.pathname}`);
      return res.writeHead(403).end('<Error><Code>SignatureDoesNotMatch</Code></Error>');
    }
    const prefijo = `/${bucket}/`;
    if (!url.pathname.startsWith(prefijo)) return res.writeHead(404).end();
    const clave = decodeURIComponent(url.pathname.slice(prefijo.length));
    const q = url.searchParams;

    if (req.method === 'POST' && q.has('uploads')) {
      const id = `subida-${++n}`;
      subidas.set(id, { clave, partes: new Map() });
      return res.writeHead(200).end(`<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`);
    }
    if (req.method === 'PUT' && q.has('uploadId')) {
      const s = subidas.get(q.get('uploadId')!);
      if (!s || s.clave !== clave) return res.writeHead(404).end('<Error><Code>NoSuchUpload</Code></Error>');
      s.partes.set(Number(q.get('partNumber')), cuerpo);
      return res.writeHead(200, { etag: `"${md5(cuerpo)}"` }).end();
    }
    if (req.method === 'POST' && q.has('uploadId')) {
      const s = subidas.get(q.get('uploadId')!);
      if (!s || s.clave !== clave) return res.writeHead(404).end('<Error><Code>NoSuchUpload</Code></Error>');
      const pedidas = [...cuerpo.toString().matchAll(/<PartNumber>(\d+)<\/PartNumber><ETag>([^<]*)<\/ETag>/g)];
      const trozos: Buffer[] = [];
      for (const [, num, etag] of pedidas) {
        const p = s.partes.get(Number(num));
        if (!p || etag!.replace(/&quot;/g, '"') !== `"${md5(p)}"`) return res.writeHead(400).end('<Error><Code>InvalidPart</Code></Error>');
        trozos.push(p);
      }
      objetos.set(clave, Buffer.concat(trozos));
      subidas.delete(q.get('uploadId')!);
      return res.writeHead(200).end('<CompleteMultipartUploadResult></CompleteMultipartUploadResult>');
    }
    if (req.method === 'DELETE' && q.has('uploadId')) {
      subidas.delete(q.get('uploadId')!);
      return res.writeHead(204).end();
    }
    if (req.method === 'DELETE') {
      objetos.delete(clave);
      return res.writeHead(204).end();
    }
    const o = objetos.get(clave);
    if (!o) return res.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>');
    if (req.method === 'HEAD') return res.writeHead(200, { 'content-length': String(o.length) }).end();
    if (req.method === 'GET') {
      const rango = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range ?? ''));
      if (rango) {
        const trozo = o.subarray(Number(rango[1]), Number(rango[2]) + 1);
        return res.writeHead(206, { 'content-length': String(trozo.length) }).end(trozo);
      }
      const disposicion = q.get('response-content-disposition');
      return res
        .writeHead(200, { 'content-length': String(o.length), ...(disposicion ? { 'content-disposition': disposicion } : {}) })
        .end(o);
    }
    res.writeHead(405).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const dir = server.address();
  if (!dir || typeof dir === 'string') throw new Error('sin puerto');
  return {
    cfg: { endpoint: `http://127.0.0.1:${dir.port}`, bucket, ...secreto },
    server,
    objetos,
    subidas,
    rechazos,
    cerrar: () => new Promise<void>((r) => server.close(() => r())),
  };
}
