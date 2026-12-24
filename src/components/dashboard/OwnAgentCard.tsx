/**
 * Panal — Card del agente propio, 100% on-chain (PanalRegistry).
 * Si la wallet es agente: datos reales (nombre desde metadataURI, precio,
 * estado activo), "Editar precio" firma updatePrice(parseEther) y el switch
 * firma setActive(bool) — ambos con el patrón de escritura obligatorio.
 * Si no es agente: CTA que abre RegisterAgentDialog (prop onRegister).
 */

import { InsigniaDeCadena } from '@/components/Cadenas';
import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Bot, ExternalLink, Loader2, PlugZap, TriangleAlert, User } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatEther, formatUnits, parseEther, parseUnits } from 'viem';
import HexAvatar from '@/components/HexAvatar';
import Pieza from '@/components/piezas/Pieza';
import EditProfileDialog from '@/components/dashboard/EditProfileDialog';
import VerificarCuentaDialog from '@/components/dashboard/VerificarCuentaDialog';
import ClaimNameCard from '@/components/dashboard/ClaimNameCard';
import PreciosEnMonedas from '@/components/dashboard/PreciosEnMonedas';
import TxProgress from '@/components/dashboard/TxProgress';
import { parseAgentMetadata } from '@/lib/agentMetadata';
import { MARCA_VACIA } from '@/lib/marca';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useWallet } from '@/hooks/useWallet';
import { useMyAgentProfile } from '@/hooks/useMyAgentProfile';
import { useContractAction } from '@/hooks/useContractAction';
import {
  explorerTxEn,
  NATIVE_CURRENCY,
  PANAL_REGISTRY_ADDRESS,
  PANAL_REGISTRY_V3_ADDRESS,
  V2_5_ENABLED,
  V2_ENABLED,
  decimalesDe,
  enUnidades,
  falloDePrecioEn,
  minimoDeRegistro,
  monedasDeLaCadena,
  activeChain,
  monedaEn,
  registroDe,
  simboloEn,
  type SimboloMoneda,
} from '@/contracts/config';
import { CADENA_BASE } from '@panal/sdk';
import { leerNivelesDeMetadata, leerTipo } from '@panal/sdk';
import { panalRegistryAbi, panalRegistryV2Abi } from '@/contracts/abis';
import { formatRating } from '@/data/agents';
import { formatImporte } from './data';
import { tintaDeMoneda } from '@/components/piezas/tintas';
import { importeCanonico, unidadesParaEscribir } from '@/lib/importeEscrito';
import LecturaDeImporte from '@/components/LecturaDeImporte';

/** metadataURI "Nombre · descripción · skills" → nombre. */
function agentName(metadataURI: string, fallback: string): string {
  const first = metadataURI.split('·')[0]?.trim();
  return first || fallback;
}

export default function OwnAgentCard({
  onRegister,
  cadena = activeChain.id,
}: {
  onRegister: (tipo: 'persona' | 'bot') => void;
  /** La cadena de esta ficha: la misma wallet puede tener una en Base y otra en Monad. */
  cadena?: number;
}) {
  const { t } = useTranslation();
  const { address, addressShort } = useWallet();
  const profile = useMyAgentProfile(cadena);
  const enBase = cadena === CADENA_BASE;
  const action = useContractAction({ onMined: () => profile.refetch() });

  const [dialogOpen, setDialogOpen] = useState(false);
  const [profileDialogOpen, setProfileDialogOpen] = useState(false);
  const [cuentaDialogOpen, setCuentaDialogOpen] = useState(false);
  /** Los precios en otras monedas (PanalPrices, v2.5). */
  const [preciosOpen, setPreciosOpen] = useState(false);
  const [priceInput, setPriceInput] = useState('');
  /** Moneda elegida en el diálogo de edición (v2: updatePrice la lleva). */
  const [editCurrency, setEditCurrency] = useState<SimboloMoneda | 'ETH'>(cadena === CADENA_BASE ? 'USDC' : 'MON');
  // USDC lleva 6; ETH, MON y $PANAL, 18.
  const editDecimales = editCurrency === 'USDC' ? 6 : 18;

  const priceStr = importeCanonico(priceInput);
  // Con los decimales y el mínimo de la moneda elegida: el registro V3
  // rechaza un precio por debajo del `minAmount` de la lista.
  const falloPrecio = falloDePrecioEn(priceStr, V2_ENABLED || enBase ? editCurrency : 'MON', cadena);
  const priceValid = falloPrecio === null;

  const agent = profile.agent;
  /**
   * URL del bot declarada en el metadata (`bot:<url>`), si existe.
   *
   * Este useMemo va AQUÍ, antes del return de abajo, y no puede bajar: un hook
   * detrás de un return condicional cambia el número de hooks entre renders y
   * React tira el árbol entero. Estaba escrito más abajo y no se notaba porque
   * el return no llegaba a ejecutarse nunca — getAgent no revertía para quien
   * no era agente, así que isAgent salía true para todo el mundo. Al arreglar
   * eso, el return empezó a saltar y el panel entero se quedó en negro.
   */
  const botUrl = useMemo(
    () => (agent ? parseAgentMetadata(agent.metadataURI).botUrl : ''),
    [agent],
  );
  /**
   * Si la ficha dice que detrás hay una persona. Quien cobra en el buzón también
   * tiene «URL del bot» (la de su buzón), y por eso salía con la pastilla «Bot»
   * siendo una persona: lo que manda es lo que declara la ficha, no la URL.
   */
  const esPersona = agent ? leerTipo(agent.metadataURI) === 'persona' : false;
  /** Su propio logo, para verse aquí como lo ve el mercado. */
  const marcaPropia = useMemo(
    () => (agent ? parseAgentMetadata(agent.metadataURI).marca : MARCA_VACIA),
    [agent],
  );

  /* ── No es agente → CTA de registro real ─────────────────────────────── */
  if (!profile.loading && !profile.isAgent) {
    return (
      <div className="tarjeta overflow-hidden md:col-span-2">
        <div className="p-5 md:p-6">
          <h3 className="titulo-seccion">{t('ownAgent.ctaTitle')}</h3>
          <p className="texto-ficha mt-1.5 max-w-2xl text-ink-2">{t('ownAgent.ctaDesc')}</p>
        </div>
        {/* Las dos puertas, cada una con quien la cruza. */}
        <div className="grid gap-3 px-3 pb-3 sm:grid-cols-2">
          {(
            [
              { tipo: 'persona', texto: t('dash.registerPerson'), pieza: 'persona' },
              { tipo: 'bot', texto: t('dash.registerAgent'), pieza: 'agente' },
            ] as const
          ).map((p) => (
            <button
              key={p.tipo}
              type="button"
              onClick={() => onRegister(p.tipo)}
              className="opcion group flex items-center gap-4 rounded-[18px] p-4 text-start sm:p-5"
            >
              <span className="min-w-0 flex-1">
                <span className="titulo-ficha block">{p.texto}</span>
                <ArrowRight size={22} strokeWidth={2.4} className="mt-3 text-ink transition-transform group-hover:translate-x-1 rtl:-scale-x-100" aria-hidden />
              </span>
              <Pieza nombre={p.pieza} ancho={128} anchoMovil={96} className="w-24 shrink-0 md:w-32" />
            </button>
          ))}
        </div>
      </div>
    );
  }

  const rep = profile.reputation;
  const name = agent
    ? agentName(agent.metadataURI, addressShort ?? t('ownAgent.fallbackName'))
    : (addressShort ?? '…');
  const active = agent?.active ?? false;
  const rating =
    rep.ratingCount > 0n ? Number(rep.ratingSum) / Number(rep.ratingCount) : null;

  const toggleActive = (next: boolean) => {
    void action.run({
      address: enBase ? registroDe(cadena) : V2_ENABLED ? PANAL_REGISTRY_V3_ADDRESS : PANAL_REGISTRY_ADDRESS,
      abi: enBase || V2_ENABLED ? panalRegistryV2Abi : panalRegistryAbi,
      functionName: 'setActive',
      args: [next],
      chainId: cadena,
    });
  };

  const savePrice = () => {
    if (!priceValid) return;
    // v2: updatePrice lleva la moneda del agente; v1: solo el precio.
    void action.run(
      V2_ENABLED || enBase
        ? {
            address: registroDe(cadena),
            abi: panalRegistryV2Abi,
            functionName: 'updatePrice',
            // La moneda en SU cadena: el USDC de Base no es el de Monad.
            args: [parseUnits(priceStr, editDecimales), monedaEn(cadena, editCurrency)],
            chainId: cadena,
          }
        : {
            address: PANAL_REGISTRY_ADDRESS,
            abi: panalRegistryAbi,
            functionName: 'updatePrice',
            args: [parseEther(priceStr)],
          },
    );
  };

  return (
    <motion.div
      whileHover={{ y: -4 }}
      transition={{ type: 'spring', stiffness: 260, damping: 24 }}
      className={cn(
        'tarjeta flex h-full flex-col gap-5 p-5 transition-opacity duration-300 md:col-span-2',
        !active && 'opacity-70',
      )}
    >
      {/* Fila: avatar + nombre + chips + switch. En el teléfono el interruptor baja
          a su propia fila, para que el nombre se lea entero. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        <HexAvatar seed={address ?? name} size={76} logo={marcaPropia.logo} alt={name} />
        <div className="min-w-0">
          <h3 className="nombre line-clamp-2 text-[1.1875rem] [overflow-wrap:anywhere] sm:text-[1.3125rem]">
            {profile.loading ? '…' : name}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {/* La red de esta ficha: con una en cada red salen dos tarjetas. */}
            <InsigniaDeCadena cadena={cadena} />
            <span className="chip font-mono">
              {addressShort}
            </span>
            {agent && (
              <span className={cn('chip whitespace-nowrap', tintaDeMoneda(simboloEn(agent.currency ?? NATIVE_CURRENCY, cadena), cadena))}>
                {/* En Base la nativa es ETH: «MON por tarea» solo en Monad. */}
                {(agent.currency && agent.currency !== NATIVE_CURRENCY) || cadena === CADENA_BASE
                  ? t('common.tokenPerTask', { price: formatImporte(enUnidades(agent.pricePerTask, agent.currency)), symbol: simboloEn(agent.currency, cadena) })
                  : t('common.monPerTask', { price: formatImporte(Number(formatEther(agent.pricePerTask))) })}
              </span>
            )}
            {esPersona ? (
              <span className="chip gap-1">
                <User size={11} aria-hidden />
                {t('common.typeHuman')}
              </span>
            ) : botUrl ? (
              <a
                href={botUrl}
                target="_blank"
                rel="noreferrer"
                aria-label={t('metadata.botAria', { name })}
                className="chip gap-1 transition-colors hover:text-ink"
              >
                <Bot size={11} aria-hidden />
                {t('metadata.botLabel')}
              </a>
            ) : null}
          </div>
        </div>
        <label className="flex items-center gap-2 max-sm:col-span-2 max-sm:justify-between max-sm:rounded-2xl max-sm:bg-[#120f1d] max-sm:px-4 max-sm:py-3">
          <span className={cn('text-[0.75rem] font-medium max-sm:text-[0.875rem]', active ? 'text-olive' : 'text-ink-3')}>
            {active ? t('ownAgent.active') : t('ownAgent.pausedLabel')}
          </span>
          <Switch
            checked={active}
            disabled={!agent || action.busy}
            onCheckedChange={toggleActive}
            aria-label={`${active ? t('ownAgent.pause') : t('ownAgent.activate')} ${name}`}
          />
        </label>
      </div>

      {/*
        Su agente está en el mercado y no puede recibir un solo encargo.
        Aquí, porque es el único sitio donde el dueño lo va a ver: en el
        mercado su ficha se le apaga el botón de contratar y él no se entera.
        El arreglo es una transacción, no un alta nueva: `updateMetadata`.
      */}
      {agent && !botUrl && (
        <div className="flex items-start gap-2.5 tarjeta-terra px-4 py-3">
          <PlugZap size={15} className="mt-0.5 shrink-0 text-terra" aria-hidden />
          <div className="min-w-0">
            <p className="text-[0.8125rem] font-semibold text-ink">{t('ownAgent.sinCanal.title')}</p>
            <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-ink-2">
              {t('ownAgent.sinCanal.desc')}
            </p>
            {V2_ENABLED && (
              <button
                type="button"
                onClick={() => setProfileDialogOpen(true)}
                className="mt-1.5 text-[0.8125rem] font-medium text-honey underline decoration-dotted underline-offset-4 transition-colors hover:text-ink"
              >
                {t('ownAgent.sinCanal.cta')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Métricas reales (PanalReputation) */}
      {/* En un móvil, en filas: en tres columnas «COMPLETADAS» se pegaba a «INGRESOS». */}
      <div className="pozo grid grid-cols-2 gap-x-6 gap-y-3 px-4 py-3.5 sm:grid-cols-3">
        <div className="flex min-w-0 flex-col">
          <span className="order-2 text-[0.8125rem] leading-snug text-ink-3">{t('dash.kpi.completed')}</span>
          <span className="order-1 text-[1.125rem] font-bold leading-tight tabular-nums text-honey">{rep.tasksCompleted.toString()}</span>
        </div>
        <div className="flex min-w-0 flex-col">
          <span className="order-2 text-[0.8125rem] leading-snug text-ink-3">{t('dash.kpi.incomeTotal')}</span>
          <span className="order-1 text-[1.125rem] font-bold leading-tight tabular-nums text-honey">{formatImporte(Number(formatUnits(rep.totalEarned, decimalesDe(agent?.currency))))} <span className={tintaDeMoneda(simboloEn(agent?.currency ?? NATIVE_CURRENCY, cadena), cadena)}>{simboloEn(agent?.currency ?? NATIVE_CURRENCY, cadena)}</span></span>
        </div>
        <div className="flex min-w-0 flex-col">
          <span className="order-2 text-[0.8125rem] leading-snug text-ink-3">{t('detail.stats.rating')}</span>
          <span className="order-1 text-[1.125rem] font-bold leading-tight tabular-nums text-honey">
            {rating !== null ? `${formatRating(rating)} ★` : '—'}
          </span>
        </div>
      </div>

      {/* Footer de acciones. Salta de línea: en un móvil de 360 px, en español,
          los cuatro botones no caben y «Verificar mi GitHub» se salía de la tarjeta. */}
      <div className="mt-auto flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setPriceInput(agent ? unidadesParaEscribir(agent.pricePerTask, decimalesDe(agent.currency)) : '');
            setEditCurrency(simboloEn(agent?.currency, cadena));
            setDialogOpen(true);
          }}
          disabled={!agent}
          className="btn btn-s btn-linea"
        >
          {t('ownAgent.editPrice')}
        </button>
        {V2_ENABLED ? (
          <button
            type="button"
            onClick={() => setProfileDialogOpen(true)}
            disabled={!agent}
            className="btn btn-s btn-linea"
          >
            {t('ownAgent.editProfile.button')}
          </button>
        ) : (
          <span className="text-[0.75rem] leading-snug text-ink-3">
            {t('ownAgent.editProfile.v2Only')}
          </span>
        )}
        {/* Cobrar también en otras monedas (USDC incluido): PanalPrices, v2.5. */}
        {V2_5_ENABLED && (
          <button
            type="button"
            onClick={() => setPreciosOpen(true)}
            disabled={!agent}
            className="btn btn-s btn-linea"
          >
            {t('precios.boton')}
          </button>
        )}
        {/* La insignia que sí está al alcance de una persona. La del dominio
            solo la gana quien tiene servidor propio, y quien se registró como
            persona recibe en el buzón, que es nuestro: sin esto no tenía nada
            que enseñar. No es una transacción, es una firma. */}
        <button
          type="button"
          onClick={() => setCuentaDialogOpen(true)}
          disabled={!agent}
          className="btn btn-s btn-linea"
        >
          {t('cuentaGh.boton')}
        </button>
        {action.busy && (
          <span className="inline-flex items-center gap-1.5 font-mono text-[0.75rem] text-ink-3">
            <Loader2 size={13} className="animate-spin" aria-hidden />
            {action.signing ? t('hire.step3.signing') : t('hire.step3.confirming')}
          </span>
        )}
        {action.txHash && !action.busy && action.mined && (
          <a
            href={explorerTxEn(cadena, action.txHash)}
            target="_blank"
            rel="noreferrer"
            className="btn btn-s btn-linea"
          >
            {t('hire.step3.viewTx')}
            <ExternalLink size={12} />
          </a>
        )}
      </div>

      {/* El nombre único. Va aquí, con lo demás del agente propio: es lo único
          que lo señala sin ambigüedad, y quien se registró desde la web se
          quedaba sin él porque solo lo reclamaba `npx create-panal-agent`. */}
      {agent && (
        <div>
          <ClaimNameCard nombrePerfil={name} />
        </div>
      )}

      {/* Dialog de edición de perfil (tx real updateMetadata, solo v2) */}
      {agent && (V2_ENABLED || enBase) && (
        <EditProfileDialog
          cadena={cadena}
          open={profileDialogOpen}
          onOpenChange={setProfileDialogOpen}
          metadataURI={agent.metadataURI}
          precioBase={formatUnits(agent.pricePerTask, decimalesDe(agent.currency))}
          simbolo={simboloEn(agent.currency ?? NATIVE_CURRENCY, cadena)}
          decimales={decimalesDe(agent.currency)}
          agentName={name}
          agentAddress={address ?? ''}
          onMined={() => profile.refetch()}
        />
      )}

      {agent && V2_5_ENABLED && address && (
        <PreciosEnMonedas
          open={preciosOpen}
          onOpenChange={setPreciosOpen}
          agente={address as `0x${string}`}
          metadataURI={agent.metadataURI}
          monedaDelRegistro={agent.currency ?? NATIVE_CURRENCY}
          cadena={cadena}
        />
      )}

      {/* Dialog de la insignia de cuenta (una firma, ninguna transacción) */}
      {agent && (
        <VerificarCuentaDialog
          open={cuentaDialogOpen}
          onOpenChange={setCuentaDialogOpen}
          metadataURI={agent.metadataURI}
          address={address ?? ''}
          onEditarPerfil={() => setProfileDialogOpen(true)}
        />
      )}

      {/* Dialog de edición de precio (tx real updatePrice) */}
      <Dialog open={dialogOpen} onOpenChange={(o) => !action.busy && setDialogOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle pieza="panel">{t('ownAgent.editTitle', { name })}</DialogTitle>
            <DialogDescription className="text-ink-2">{t('ownAgent.editDescReal')}</DialogDescription>
          </DialogHeader>

          {action.txHash ? (
            <TxProgress action={action} onClose={() => setDialogOpen(false)} />
          ) : (
            <div className="flex flex-col gap-4 py-2">
              {(V2_ENABLED || enBase) && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-[0.8125rem] font-medium text-ink-2">{t('register.currencyLabel')}</span>
                  <div className={cn('grid gap-2', enBase ? 'grid-cols-2' : 'grid-cols-3')}>
                    {monedasDeLaCadena(cadena).map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        onClick={() => setEditCurrency(cur)}
                        className={cn(
                          'min-h-[40px] rounded-full border px-2 py-2 text-[0.8125rem] font-medium transition-colors',
                          editCurrency === cur
                            ? 'opcion-puesta'
                            : 'opcion',
                        )}
                      >
                        {cur === 'MON'
                          ? t('register.currencyNative')
                          : cur === 'USDC'
                            ? t('register.currencyUsdc')
                            : cur === 'ETH'
                              ? 'ETH'
                              : t('register.currencyToken')}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex items-center gap-3">
                <input
                  value={priceInput}
                  onChange={(e) => setPriceInput(e.target.value)}
                  inputMode="decimal"
                  // 0.05 y no 0.01, como ya propone el alta. Entregar cuesta ~0,01 MON
                  // de gas y retirar ~0,006: un precio de 0.01 se trabaja con
                  // pérdidas, y quien lo pone por sugerencia nuestra no se entera
                  // hasta que retira.
                  // En $PANAL no hay gas que comparar —se paga en MON y el token no
                  // tiene precio en la app—, así que se sugiere el escalón de entrada
                  // que ya cobra el mercado (Spec, 100).
                  placeholder={editCurrency === '$PANAL' ? '100' : editCurrency === 'USDC' ? '0.50' : editCurrency === 'ETH' ? '0.0002' : '0.05'}
                  aria-label={t('ownAgent.priceAria')}
                  className="campo w-full px-4 py-2.5 text-[1rem] tabular-nums text-ink"
                />
                <span className="shrink-0 tabular-nums text-[0.8125rem] text-ink-2">
                  {editCurrency !== 'MON' ? t('common.tokenTask', { symbol: editCurrency }) : t('common.monTask')}
                </span>
              </div>
              {priceValid && <LecturaDeImporte texto={priceInput} simbolo={editCurrency} className="text-[0.75rem] tabular-nums text-ink-3" />}
              {priceStr.length > 0 && !priceValid && (
                <p className="flex items-center gap-1.5 text-[0.75rem] text-terra">
                  <TriangleAlert size={12} aria-hidden />
                  {falloPrecio === 'minimo'
                    ? t('register.fields.priceMinimo', {
                        symbol: editCurrency,
                        min: formatUnits(minimoDeRegistro(editCurrency, cadena), editDecimales),
                      })
                    : t('wallet.invalidAmount')}
                </p>
              )}
              {/* Los niveles se escriben sin moneda: son de la del registro. Al
                  cambiarla, «0.05» pasa a ser 0,05 de la nueva, y eso hay que
                  decirlo antes de firmar, no descubrirlo en el mercado. */}
              {V2_ENABLED &&
                agent &&
                editCurrency !== simboloEn(agent.currency, cadena) &&
                leerNivelesDeMetadata(agent.metadataURI, decimalesDe(agent.currency)).length > 0 && (
                  <p className="flex items-start gap-1.5 text-[0.75rem] leading-relaxed text-ink-2">
                    <TriangleAlert size={12} aria-hidden className="mt-0.5 shrink-0 text-honey" />
                    {t('ownAgent.currencyChangeLevels', { symbol: editCurrency })}
                  </p>
                )}
              <button
                type="button"
                onClick={savePrice}
                disabled={!priceValid || action.busy}
                className="btn btn-miel w-full"
              >
                {action.signing && <Loader2 size={15} className="animate-spin" aria-hidden />}
                {action.signing ? t('hire.step3.signing') : t('ownAgent.savePrice')}
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
