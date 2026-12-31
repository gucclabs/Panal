/**
 * Panal — qué wallets se le ofrecen a quien pulsa "Conectar".
 *
 * Parece una lista y es la puerta de entrada: si aquí sobra una entrada, el
 * usuario pulsa un botón que no puede funcionar; si falta, no puede entrar.
 *
 * Hay dos familias, y las dos hacen falta:
 *
 *   - INYECTADAS. MetaMask, Trust Wallet, Rabby… Existen solo si algo las ha
 *     puesto en la página: una extensión de escritorio, o el navegador propio
 *     de una wallet. Llegan por EIP-6963 o por conector dirigido.
 *   - WALLETCONNECT. No depende de nada inyectado, y es la única que sirve en
 *     el Chrome o el Safari de un teléfono.
 *
 * Vive fuera del componente para poder probarla: el orden y las exclusiones de
 * aquí abajo se razonan mal leyendo JSX.
 */

/** ID del injected genérico (window.ethereum sin objetivo concreto). */
export const GENERIC_INJECTED_ID = 'injected';
/** ID del conector de WalletConnect. */
export const WALLETCONNECT_ID = 'walletConnect';

/**
 * ¿Esta sesión de WalletConnect es con la app de Panal haciendo de wallet de
 * la web? Hasta la 2.59.0 la app lo hacía, y aprobaba siempre su método propio
 * `panal_abrirPoscuantico`; ninguna otra wallet lo aprueba. Desde la 2.60.0 ya
 * no lo hace, y la web cierra esas sesiones (`WalletProvider`): una que quedó
 * de antes se quedaría sin nadie que conteste, y con una app sin actualizar
 * seguiría hablando con lo que se quitó.
 */
export function esSesionConLaApp(
  p: { session?: { namespaces?: Record<string, { methods?: string[] } | undefined> } } | null | undefined,
): boolean {
  return Object.values(p?.session?.namespaces ?? {}).some((n) => !!n?.methods?.includes('panal_abrirPoscuantico'));
}

/** Lo que se necesita de un conector para decidir si se ofrece. */
export interface ConectorOfrecible {
  id: string;
  name: string;
  icon?: string | undefined;
}

/**
 * Las wallets que se pueden ofrecer, en el orden en que se enseñan.
 *
 * @param conectores    Los de wagmi, tal cual.
 * @param hayInyectada  Si de verdad hay un `window.ethereum` detrás.
 */
export function elegirWallets<T extends ConectorOfrecible>(conectores: readonly T[], hayInyectada: boolean): T[] {
  const wc = conectores.filter((c) => c.id === WALLETCONNECT_ID);
  const inyectados = conectores.filter((c) => c.id !== WALLETCONNECT_ID);

  // Deduplicadas por nombre: Trust Wallet puede llegar por EIP-6963 y por su
  // conector dirigido a la vez. Se prefiere la que trae icono, que es la
  // descubierta y la que el usuario reconoce de un vistazo.
  const porNombre = new Map<string, T>();
  for (const c of inyectados) {
    if (c.id === GENERIC_INJECTED_ID) continue;
    const clave = c.name.trim().toLowerCase();
    const previa = porNombre.get(clave);
    if (!previa || (!previa.icon && c.icon)) porNombre.set(clave, c);
  }
  const especificas = [...porNombre.values()];

  // El injected genérico es el último recurso: solo si no hay ninguna wallet
  // con nombre, y solo si hay algo inyectado de verdad. El conector existe
  // SIEMPRE en la lista de wagmi, aunque no haya nada detrás, y ofrecerlo
  // entonces es ofrecer un botón que lanza ConnectorNotFoundError.
  const detectadas =
    especificas.length > 0
      ? especificas
      : hayInyectada
        ? inyectados.filter((c) => c.id === GENERIC_INJECTED_ID)
        : [];

  // WalletConnect al final, a propósito: quien tiene su wallet en este mismo
  // navegador no debería tener que buscarla debajo de un QR.
  return [...detectadas, ...wc];
}

/**
 * Wallets que firman lo mismo dos veces seguidas, por el identificador con que
 * se presentan (EIP-6963) o por el nombre que dan por WalletConnect. La clave
 * de cifrado sale de una firma, así que con estas no hace falta comprobarlo
 * (`firmaSiempreIgual`) y la primera vez se pide una firma menos.
 */
const FIRMA_FIJA_ID = new Set(['io.metamask', 'io.metamask.mobile', 'com.trustwallet.app', 'io.rabby', 'app.phantom', 'com.brave.wallet', 'me.rainbow']);
const FIRMA_FIJA_NOMBRE = /^(metamask|trust wallet|rabby|phantom|brave wallet|rainbow|ledger)\b/i;

/** ¿Se sabe ya que esta wallet firma siempre igual? Si no, se comprueba. */
export async function firmaFijaConocida(
  conector: { id: string; name: string; getProvider?: () => Promise<unknown> } | null | undefined,
): Promise<boolean> {
  if (!conector) return false;
  if (conector.id !== WALLETCONNECT_ID) return FIRMA_FIJA_ID.has(conector.id);
  const p = (await conector.getProvider?.().catch(() => null)) as { session?: { peer?: { metadata?: { name?: unknown } } } } | null | undefined;
  const nombre = p?.session?.peer?.metadata?.name;
  return typeof nombre === 'string' && FIRMA_FIJA_NOMBRE.test(nombre.trim());
}
