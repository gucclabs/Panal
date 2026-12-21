/**
 * La paleta del lienzo de diseño, y solo eso.
 *
 * Los valores son los mismos que la web (paper, honey, monad…) porque es la
 * misma marca; la configuración es propia porque la app no hereda ni el
 * espaciado, ni las sombras, ni los componentes de la web.
 */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#121019',
        cream: '#1A1726',
        sand: '#232035',
        line: '#342E4A',
        noche: '#14111E',
        // `ink-3` y los dos avisos van más claros que en la web (21-dic-2026):
        // aquí se leen a 11 px sobre fondo oscuro y al sol, y con los de la web
        // el contraste se quedaba justo.
        ink: { DEFAULT: '#F2EFFA', 2: '#CBC6DF', 3: '#A39CBD' },
        honey: { DEFAULT: '#E29A2E', deep: '#D9982B', soft: '#2E2510', line: '#4A3A18' },
        olive: '#A2B972',
        terra: { DEFAULT: '#E0805A', deep: '#B94E2B' },
        // Lo que espera a que alguien lo acepte (`lib/estados.ts`).
        cielo: '#8FA8FF',
        monad: { DEFAULT: '#836EF9', deep: '#6A4FF0', mist: '#B7A8FC' },
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      backgroundImage: {
        monad: 'linear-gradient(120deg, #836ef9 0%, #6a4ff0 55%, #5b3de8 100%)',
        // La acción principal de toda la app, en el color de la marca (2-dic-2026).
        miel: 'linear-gradient(120deg, #F2B552 0%, #E29A2E 55%, #D4861C 100%)',
      },
      boxShadow: {
        monad: '0 1px 0 rgba(255,255,255,.22) inset, 0 8px 24px -8px rgba(131,110,249,.55)',
        miel: '0 1px 0 rgba(255,255,255,.28) inset, 0 8px 24px -8px rgba(226,154,46,.5)',
        hoja: '0 -1px 0 rgba(183,168,252,.16), 0 -18px 50px -12px rgba(0,0,0,.75)',
      },
    },
  },
  plugins: [],
};
