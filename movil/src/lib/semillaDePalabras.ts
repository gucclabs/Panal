/**
 * Aparte de `llavero.ts` para poder probarlo sin el chip ni Capacitor
 * (scripts/test-movil-firmas.ts lo compara con `mnemonicToSeedSync`).
 */

/**
 * La semilla BIP-39 de unas palabras: PBKDF2-HMAC-SHA512, 2.048 vueltas, sal
 * «mnemonic» y sin frase extra, como `mnemonicToSeedSync`. Con el WebCrypto del teléfono: no hace falta
 * otra librería.
 */
export async function semillaDePalabras(frase: string): Promise<Uint8Array> {
  const t = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', t.encode(frase.normalize('NFKD')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-512', salt: t.encode('mnemonic'), iterations: 2048 },
    base,
    512,
  );
  return new Uint8Array(bits);
}

