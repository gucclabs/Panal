import { COLOR as C } from './src/lib/colores.ts';

/**
 * Las clases de la app. Los colores salen de `src/lib/colores.ts`, que es donde
 * se explican: aquí solo se les pone nombre de clase.
 *
 * Son los de la web porque es la misma marca; la configuración es propia porque
 * la app no hereda ni el espaciado, ni las sombras, ni los componentes de la web.
 */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: C.suelo,
        franja: C.franja,
        raya: C.raya,
        carta: C.carta,
        hondo: C.hondo,
        grafito: C.grafito,
        ink: { DEFAULT: C.tinta, 2: C.arena, 3: C.arena2 },
        honey: { DEFAULT: C.miel, deep: C.mielHonda, clara: C.mielClara },
        dorado: C.dorado,
        marfil: C.marfil,
        lechuga: C.lechuga,
        olive: C.oliva,
        terra: { DEFAULT: C.terra, clara: C.terraClara, deep: C.terraHonda },
        monad: { DEFAULT: C.monad, deep: C.monadHondo, mist: C.lila },
        base: C.base,
        falta: C.falta,
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        acento: ['"Instrument Serif"', 'Georgia', 'serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        hoja: '0 -1px 0 rgba(183,168,252,.22), 0 -24px 60px -12px rgba(0,0,0,.8)',
        flota: '0 18px 40px -14px rgba(5,3,14,.9)',
      },
    },
  },
  plugins: [],
};
