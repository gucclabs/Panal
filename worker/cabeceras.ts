/**
 * Las cabeceras de seguridad de `public/_headers` (bloque `/*`), repetidas.
 *
 * Cloudflare no aplica `_headers` a lo que responde un Worker, y las páginas de
 * `/agente/*` las responde el Worker. Sin esto, la ficha de un agente —desde la
 * que se contrata y se firma— saldría sin CSP y sin la protección contra
 * marcos. `scripts/test-vista-previa-web.ts` comprueba que son las mismas que
 * las de `_headers`: si se toca una, hay que tocar la otra.
 */
export const CABECERAS: Readonly<Record<string, string>> = {
  'Strict-Transport-Security': 'max-age=63072000',
  'Access-Control-Allow-Origin': '*',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'sha256-TXUCEufZ5M7uxixpqItmaH2GusutYszt19Q5jiE44u8=' 'sha256-vRk43ulMH1FLUd19Mj9YMDKZdaICFNpyaPIF37Ilios='; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' https: data: blob:; font-src 'self' data: https://fonts.gstatic.com; media-src 'self' https: blob:; connect-src 'self' https: wss: data: blob:; worker-src 'self' blob:; frame-src 'self' https://verify.walletconnect.com https://verify.walletconnect.org; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy':
    'accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), hid=(), idle-detection=(), local-fonts=(), magnetometer=(), microphone=(), midi=(), payment=(), screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
};
