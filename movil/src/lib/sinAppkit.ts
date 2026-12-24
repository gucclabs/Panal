/**
 * El sitio de `@reown/appkit/core` en la app: vacío a propósito.
 *
 * El proveedor de WalletConnect solo lo carga para pintar SU ventana con el QR
 * (`showQrModal: true`), y Panal pinta la suya (`src/contracts/config.ts`, con
 * `false`). Eran unos 800 KB dentro del APK que no se ejecutaban nunca. Si algún
 * día se enciende esa ventana, esto falla diciendo por qué.
 */
export function createAppKit(): never {
  throw new Error('La ventana de WalletConnect no va en la app: ver sinAppkit.ts');
}
