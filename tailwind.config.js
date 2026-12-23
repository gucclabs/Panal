/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ["class"],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Panal: el amarillo del logo, su dorado, negro y carbón, y nada que se
        // transparente. El blanco es para la letra y los dibujos. Los neutros son
        // violetas, muy oscuros: los de la app.
        // El suelo de la página y su franja: el violeta de Monad mezclado con oscuro,
        // como la tarjeta del saldo de la app. Van en variables (index.css), para
        // cambiarlos en un solo sitio. `raya` es una línea sobre el suelo; `line`,
        // dentro de una tarjeta.
        paper: "rgb(var(--suelo) / <alpha-value>)",
        cream: "rgb(var(--franja) / <alpha-value>)",
        raya: "rgb(var(--raya) / <alpha-value>)",
        // La tarjeta, y los oscuros de dentro: el hueco, el lado del dibujo, una opción.
        carta: "rgb(var(--carta) / <alpha-value>)",
        hondo: "#0c0a17",
        lado: "#0f0c1a",
        sand: "#252237",
        line: "#383450",
        // Las tintas son variables: dentro de un botón claro (index.css) el mismo
        // `text-ink` sale oscuro sin tocar el componente.
        ink: {
          DEFAULT: "rgb(var(--tinta) / <alpha-value>)",
          2: "rgb(var(--tinta-2) / <alpha-value>)",
          3: "rgb(var(--tinta-3) / <alpha-value>)",
        },
        honey: {
          DEFAULT: "#E29A2E",
          deep: "#C98420",
          soft: "#2D2449",
          // Etiquetas, @nombres y recuentos: lo que acompaña a un título.
          clara: "#F0D09A",
        },
        // El de las gráficas y los dibujos.
        marfil: "#F4EFE6",
        // La segunda opción: opaca, y se ve que es un botón.
        grafito: { DEFAULT: "#2f2b44", 2: "#3f3a58" },
        // Señales pequeñas: en línea, comprobado. Nunca un bloque ni un botón.
        olive: { DEFAULT: "#92A268", soft: "#0c0a17" },
        terra: { DEFAULT: "#D0704A", soft: "#371C13" },
        coal: {
          DEFAULT: "rgb(var(--pie) / <alpha-value>)",
          line: "#383450",
          text: "rgb(var(--tinta) / <alpha-value>)",
          mute: "#B5AC9E",
        },
        // Monad — púrpura de marca oficial (#836EF9, brand kit monad.xyz)
        monad: {
          DEFAULT: "#836EF9",
          deep: "#6A4FF0",
          dusk: "#4A2FC7",
          mist: "#B7A8FC",
          soft: "#E9E4FF",
        },
        // Base — su azul, claro para que se lea sobre lo oscuro. Solo en la letra.
        azul: "#8FB0FF",
        // shadcn semantic tokens (mapeados a la paleta cálida en index.css)
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive) / <alpha-value>)",
          foreground: "hsl(var(--destructive-foreground) / <alpha-value>)",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
      },
      fontFamily: {
        // Las listas están en index.css: cambian con la escritura de cada idioma.
        display: ["var(--letra-titulo)"],
        sans: ["var(--letra-texto)"],
        mono: ["var(--letra-codigo)"],
      },
      borderRadius: {
        xl: "calc(var(--radius) + 4px)",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        xs: "calc(var(--radius) - 6px)",
      },
      boxShadow: {
        xs: "0 1px 2px 0 rgb(0 0 0 / 0.05)",
        card: "0 1px 2px rgba(0,0,0,.4), 0 12px 32px -12px rgba(0,0,0,.5)",
        "card-hover": "0 1px 2px rgba(0,0,0,.45), 0 20px 48px -12px rgba(0,0,0,.7)",
        warm: "0 8px 30px -8px rgba(0,0,0,.5)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "caret-blink": {
          "0%,70%,100%": { opacity: "1" },
          "20%,50%": { opacity: "0" },
        },
        marquee: {
          from: { transform: "translateX(0)" },
          to: { transform: "translateX(-50%)" },
        },
        heartbeat: {
          "0%, 100%": { transform: "scaleY(0.35)", opacity: "0.5" },
          "50%": { transform: "scaleY(1)", opacity: "1" },
        },
        "ping-soft": {
          "0%": { transform: "scale(1)", opacity: "0.7" },
          "80%, 100%": { transform: "scale(2.4)", opacity: "0" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        "spin-slow": {
          from: { transform: "rotate(0deg)" },
          to: { transform: "rotate(360deg)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "caret-blink": "caret-blink 1.25s ease-out infinite",
        marquee: "marquee 38s linear infinite",
        heartbeat: "heartbeat 2.2s ease-in-out infinite",
        "ping-soft": "ping-soft 1.8s cubic-bezier(0,0,.2,1) infinite",
        shimmer: "shimmer 2.4s linear infinite",
        "spin-slow": "spin-slow 1.1s linear infinite",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
}
