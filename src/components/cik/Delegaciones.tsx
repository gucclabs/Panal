/**
 * Panal — /cik: delegaciones EIP-7702.
 *
 * Con EIP-7702 una cuenta normal ejecuta, en su propia dirección, el código de
 * otro contrato. Ese contrato puede llevarse todo lo que la cuenta tiene sin
 * pedir un solo permiso: así se vació la hot wallet Binance 14 el 29 de octubre
 * de 2026, según la cadena y las noticias, y así trabajan en Monad los
 * barredores sobre las cuentas cuya clave es pública.
 *
 * Una sola casilla para los dos momentos que importan: con una CUENTA, a quién
 * está delegada (antes de mandarle nada); con un CONTRATO, qué pasaría si
 * delegaras en él (antes de firmar la autorización). Lo dice `CiDelegate` en la
 * cadena, con reglas fijas sobre el código del delegado; la página no calcula
 * el veredicto, solo dice por qué sale, con las mismas reglas.
 *
 * Un TOKEN no pasa por ahí: nadie delega en el código de un token, y ese código
 * cumple la regla del barredor sin serlo. Se dice que es un token y se ofrece
 * analizarlo como tal, arriba.
 */

import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUp, ArrowUpRight, Coins, Loader2, ShieldAlert, ShieldCheck, ShieldQuestion, ShieldX } from 'lucide-react';
import type { Address } from 'viem';
import { publicClient, EXPLORER_ADDRESS } from '@/contracts/config';
import { CIK, SOURCIFY } from '@/contracts/cik';
import {
  BANDERAS_DELEGACION,
  DELEGADOS_CONOCIDOS,
  VEREDICTOS_DELEGACION,
  corta,
  delegacionDe,
  type Delegacion,
} from '@/lib/cik';
import { cn } from '@/lib/utils';
import { BOTON_MIEL, CAMPO } from '@/components/tablon/util';
import { direccionPegada } from './comun';
import Frase from '@/components/piezas/Frase';
import Pieza from '@/components/piezas/Pieza';

/**
 * Dos casos reales: una cuenta de anvil/Foundry, cuya clave es pública y por eso
 * tiene siempre un barredor dentro, y el contrato de MetaMask, que no cambia. De una
 * cuenta «delegada a MetaMask» no hay ejemplo a propósito: la que había era también
 * de anvil, y el 25-dic-2026 llevaba ya el mismo barredor.
 */
const EJEMPLOS: { clave: string; direccion: Address }[] = [
  { clave: 'ejemploBarredor', direccion: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' },
  { clave: 'ejemploContrato', direccion: '0x63c0c19a282a1B52b07dD5a65b58948A07DAE32B' },
];

const TONO: Record<(typeof VEREDICTOS_DELEGACION)[number], string> = {
  ninguna: 'border-line bg-hondo text-ink-2',
  conocido: 'border-olive bg-olive-soft text-olive',
  desconocido: 'border-honey bg-honey-soft text-honey',
  barredor: 'border-terra bg-terra-soft text-terra',
};

const ICONO = { ninguna: ShieldQuestion, conocido: ShieldCheck, desconocido: ShieldAlert, barredor: ShieldX };

/** Bits de `CiDelegate`, para decir por qué sale cada veredicto con sus mismas reglas (`_judge`). */
const CUENTA = 1 | 2; // isValidSignature, validateUserOp
const MUEVE = 4 | 8 | 16 | 32; // CALL, DELEGATECALL, SELFDESTRUCT, CREATE
const VACIA = 64 | 128; // SELFBALANCE, transfer
const DELEGATECALL = 8;
const SIN_CODIGO = 512;
const CADENA = 1024;
const GRANDE = 2048;

export default function Delegaciones({ onAnalizarToken }: { onAnalizarToken?: (direccion: Address) => void }) {
  const { t } = useTranslation();
  const [texto, setTexto] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<{ direccion: Address; d: Delegacion } | null>(null);

  const lanzar = async (direccion: Address) => {
    setCargando(true);
    setError(null);
    try {
      setResultado({ direccion, d: await delegacionDe(publicClient as never, direccion) });
    } catch {
      setResultado(null);
      setError(t('cik.delegacion.error'));
    } finally {
      setCargando(false);
    }
  };

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    const d = direccionPegada(texto);
    if (!d) return setError(t('cik.analizar.malaDireccion'));
    void lanzar(d);
  };

  return (
    <section id="delegaciones" className="scroll-mt-20 bg-paper py-16 md:py-24">
      <div className="container-hive">
        <h2 className="display-l max-w-3xl text-balance"><Frase texto={t('cik.delegacion.title')} /></h2>
        <p className="bajada mt-4 max-w-2xl">{t('cik.delegacion.sub')}</p>

        <div className="tarjeta celdas-en-la-esquina mt-8 flex items-center gap-10 overflow-hidden !rounded-[28px] p-5 md:p-8">
          <div className="flex min-w-0 flex-1 flex-col items-start gap-5">
            <form onSubmit={enviar} className="flex w-full flex-col gap-3 sm:flex-row">
              <input
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                placeholder={t('cik.delegacion.hueco')}
                spellCheck={false}
                autoComplete="off"
                aria-label={t('cik.delegacion.hueco')}
                className={cn(CAMPO, 'py-3 font-mono')}
              />
              <button type="submit" disabled={cargando || !texto.trim()} className={cn(BOTON_MIEL, 'shrink-0 px-6 py-3 text-[0.9375rem]')}>
                {cargando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <ShieldQuestion size={16} aria-hidden />}
                {t('cik.delegacion.boton')}
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2 text-[0.8125rem] text-ink-3">
              <span>{t('cik.analizar.ejemplos')}</span>
              {EJEMPLOS.map((e) => (
                <button
                  key={e.direccion}
                  type="button"
                  disabled={cargando}
                  onClick={() => {
                    setTexto(e.direccion);
                    void lanzar(e.direccion);
                  }}
                  className="btn btn-s btn-linea"
                >
                  {t(`cik.delegacion.${e.clave}`)}
                </button>
              ))}
            </div>

            {error && <p className="text-[0.875rem] text-terra">{error}</p>}
          </div>
          <Pieza nombre="wallet" ancho={176} className="hidden w-44 shrink-0 rtl:-scale-x-100 lg:block" />
        </div>

        {resultado && (
          <div className="mt-4">
            <ResultadoDelegacion direccion={resultado.direccion} d={resultado.d} onAnalizarToken={onAnalizarToken} />
          </div>
        )}
      </div>
    </section>
  );
}

/** El veredicto de `CiDelegate`, por qué sale, qué hacer y lo que se ve en el código. Lo usa también el analizador. */
export function ResultadoDelegacion({
  direccion,
  d,
  onAnalizarToken,
}: {
  direccion: Address;
  d: Delegacion;
  onAnalizarToken?: (direccion: Address) => void;
}) {
  const { t, i18n } = useTranslation();
  if (d.tipo === 'token') return <ResultadoToken direccion={direccion} simbolo={d.simbolo ?? ''} onAnalizar={onAnalizarToken} />;

  const veredicto = VEREDICTOS_DELEGACION[d.veredicto] ?? 'desconocido';
  const Icono = ICONO[veredicto];
  const nombre = d.delegado ? DELEGADOS_CONOCIDOS[d.delegado.toLowerCase()] : undefined;
  const banderas = BANDERAS_DELEGACION.filter((b) => d.banderas & b.bit);
  const razon = razonDe(d, veredicto, nombre, t);
  const consejo =
    veredicto === 'ninguna' ? t('cik.delegacion.consejo.ninguna') : t(`cik.delegacion.consejo.${d.tipo}.${veredicto}`);

  return (
    <div className="tarjeta p-5 md:p-7">
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="min-w-0">
          <p className="font-mono text-[0.8125rem] text-ink-3">
            {t(`cik.delegacion.tipo.${d.tipo}`)} · {corta(direccion)}
          </p>
          <div className={cn('mt-3 inline-flex items-center gap-2 rounded-full border-2 px-4 py-2', TONO[veredicto])}>
            <Icono size={19} aria-hidden />
            <span className="text-[1.0625rem] font-semibold">{t(`cik.delegacion.veredicto.${veredicto}`)}</span>
          </div>

          <p className="mt-4 text-[1.0625rem] font-medium leading-relaxed text-ink">{consejo}</p>

          {razon && (
            <div className="mt-5">
              <h3 className="titulo-ficha">{t('cik.delegacion.porQue')}</h3>
              <p className="texto-ficha mt-1.5 text-ink-2">{razon}</p>
            </div>
          )}
        </div>

        {(d.delegado || banderas.length > 0) && (
          <div className="flex min-w-0 flex-col gap-5 border-line max-lg:border-t max-lg:pt-5 lg:border-s lg:ps-10">
            {d.delegado && (
              <dl className="flex flex-col gap-4 text-[0.9375rem]">
                <div>
                  <dt className="text-[0.8125rem] text-ink-3">{t(d.tipo === 'cuenta' ? 'cik.delegacion.delegadoA' : 'cik.delegacion.contrato')}</dt>
                  <dd className="mt-0.5 min-w-0">
                    <a
                      href={EXPLORER_ADDRESS(d.delegado)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-ink hover:text-honey"
                    >
                      {corta(d.delegado)}
                      <ArrowUpRight size={13} aria-hidden />
                    </a>
                    {nombre && <span className="ms-2 text-ink-2">· {nombre}</span>}
                  </dd>
                </div>
                {d.tamano > 0 && (
                  <div>
                    <dt className="text-[0.8125rem] text-ink-3">{t('cik.delegacion.codigo')}</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums text-honey">
                      {t('cik.delegacion.bytes', { n: d.tamano.toLocaleString(i18n.language) })}
                    </dd>
                  </div>
                )}
              </dl>
            )}
            {banderas.length > 0 && (
              <div>
                <p className="text-[0.8125rem] text-ink-3">{t('cik.delegacion.seVe')}</p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {banderas.map((b) => (
                    <li key={b.bit} className="rounded-full border border-line bg-hondo px-2.5 py-1 text-[0.75rem] text-ink-2">
                      {t(`cik.delegacion.bandera.${b.clave}`)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      <p className="mt-6 border-t border-line pt-4 text-[0.75rem] leading-[1.6] text-ink-3">
        {t('cik.delegacion.fuente')}{' '}
        <a href={SOURCIFY(CIK.delegate)} target="_blank" rel="noreferrer" className="font-mono hover:text-honey">
          CiDelegate {corta(CIK.delegate)}
        </a>
      </p>
    </div>
  );
}

/**
 * Por qué sale este veredicto, en el mismo orden en que lo decide `_judge`:
 * conocido; sin código; otra cuenta delegada; demasiado grande para recorrerlo;
 * forma de barredor; y si no, lo que más pesa de lo que se ve.
 */
function razonDe(
  d: Delegacion,
  veredicto: (typeof VEREDICTOS_DELEGACION)[number],
  nombre: string | undefined,
  t: (clave: string, o?: Record<string, unknown>) => string,
): string | null {
  const lista = (mascara: number) =>
    BANDERAS_DELEGACION.filter((b) => d.banderas & b.bit & mascara)
      .map((b) => t(`cik.delegacion.bandera.${b.clave}`))
      .join(', ');
  const f = d.banderas;
  if (veredicto === 'ninguna') return null;
  if (veredicto === 'conocido') return t('cik.delegacion.razon.conocido', { nombre: nombre ?? corta(d.delegado ?? '') });
  if (veredicto === 'barredor') return t('cik.delegacion.razon.barredor', { mueve: lista(MUEVE), vacia: lista(VACIA) });
  if (f & SIN_CODIGO) return t('cik.delegacion.razon.sinCodigo');
  if (f & CADENA) return t('cik.delegacion.razon.cadena');
  if (f & GRANDE) return t('cik.delegacion.razon.grande');
  if (f & CUENTA) return t('cik.delegacion.razon.cuentaDesconocida', { cuales: lista(CUENTA) });
  if (f & DELEGATECALL) return t('cik.delegacion.razon.proxy');
  return t('cik.delegacion.razon.otro');
}

/** Un token pegado en la casilla de delegaciones: qué es, por qué no se juzga aquí y dónde sí. */
function ResultadoToken({
  direccion,
  simbolo,
  onAnalizar,
}: {
  direccion: Address;
  simbolo: string;
  onAnalizar?: (direccion: Address) => void;
}) {
  const { t } = useTranslation();
  const nombre = simbolo || t('cik.delegacion.sinSimbolo');
  return (
    <div className="tarjeta p-5 md:p-6">
      <p className="font-mono text-[0.8125rem] text-ink-3">
        {t('cik.delegacion.tipo.token')} · {corta(direccion)}
      </p>
      <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-line bg-hondo px-3.5 py-1.5 text-ink-2">
        <Coins size={16} aria-hidden />
        <span className="text-[0.9375rem] font-semibold">
          {simbolo ? `${t('cik.delegacion.veredicto.token')} · ${simbolo}` : t('cik.delegacion.veredicto.token')}
        </span>
      </div>
      <div className="mt-4 max-w-2xl">
        <p className="text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ink-3">{t('cik.delegacion.porQue')}</p>
        <p className="texto-ficha mt-1.5 text-ink-2">{t('cik.delegacion.razon.token', { simbolo: nombre })}</p>
      </div>
      <p className="texto-ficha mt-4 max-w-2xl font-medium text-ink-2">{t('cik.delegacion.consejo.token')}</p>
      {onAnalizar && (
        <button type="button" onClick={() => onAnalizar(direccion)} className={cn(BOTON_MIEL, 'mt-5 px-5 py-2.5')}>
          <ArrowUp size={15} aria-hidden />
          {t('cik.delegacion.analizarToken')}
        </button>
      )}
      <p className="mt-5 text-[0.75rem] leading-[1.6] text-ink-3">
        <a href={EXPLORER_ADDRESS(direccion)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono hover:text-honey">
          {direccion}
          <ArrowUpRight size={13} aria-hidden />
        </a>
      </p>
    </div>
  );
}
