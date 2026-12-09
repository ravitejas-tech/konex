/** @type {import('tailwindcss').Config} */
const tone = (name) => ({
  DEFAULT: `var(--tone-${name})`,
  strong: `var(--tone-${name}-strong)`,
  ink: `var(--tone-${name}-ink)`,
})

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        background: 'var(--background)',
        foreground: 'var(--foreground)',
        card: { DEFAULT: 'var(--card)', foreground: 'var(--foreground)' },
        popover: { DEFAULT: 'var(--card)', foreground: 'var(--foreground)' },
        primary: { DEFAULT: 'var(--primary)', foreground: 'var(--primary-foreground)' },
        secondary: { DEFAULT: 'var(--secondary)', foreground: 'var(--foreground)' },
        muted: { DEFAULT: 'var(--muted)', foreground: 'var(--muted-foreground)' },
        accent: { DEFAULT: 'var(--accent)', foreground: 'var(--accent-foreground)' },
        destructive: { DEFAULT: 'var(--destructive)', foreground: 'var(--destructive-foreground)' },
        border: 'var(--border)',
        input: 'var(--muted)',
        ring: 'var(--primary)',
        sidebar: {
          DEFAULT: 'var(--secondary)',
          foreground: 'var(--foreground)',
          border: 'var(--border)',
        },
        tone: {
          sky: tone('sky'),
          peach: tone('peach'),
          butter: tone('butter'),
          mint: tone('mint'),
          rose: tone('rose'),
          pistachio: tone('pistachio'),
        },
      },
      fontFamily: {
        sans: ['Nunito', 'system-ui', 'sans-serif'],
        display: ['Fredoka', 'Nunito', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        card: '28px',
        tile: '20px',
        control: '16px',
      },
      boxShadow: {
        clay: '12px 14px 28px rgba(30,42,59,.10), -10px -10px 22px rgba(255,255,255,.9), inset -6px -7px 12px rgba(30,42,59,.05), inset 6px 7px 12px rgba(255,255,255,.95)',
        'clay-sm': '6px 8px 16px rgba(30,42,59,.10), -6px -6px 14px rgba(255,255,255,.9), inset -3px -4px 8px rgba(30,42,59,.05), inset 3px 4px 8px rgba(255,255,255,.95)',
        tile: '0 14px 24px -10px rgba(30,42,59,.30), inset -6px -8px 14px rgba(0,0,0,.07), inset 6px 8px 14px rgba(255,255,255,.6)',
        blob: '0 10px 18px -6px rgba(30,42,59,.35), inset -5px -7px 12px rgba(0,0,0,.18), inset 5px 7px 12px rgba(255,255,255,.45)',
        well: 'inset 6px 7px 14px rgba(30,42,59,.10), inset -6px -7px 14px rgba(255,255,255,.95)',
        btn: '0 12px 20px -8px rgba(19,121,111,.6), inset -4px -6px 10px rgba(0,0,0,.2), inset 4px 6px 10px rgba(255,255,255,.3)',
        sheet: '0 -16px 40px rgba(30,42,59,.18), inset 0 6px 12px rgba(255,255,255,.9)',
      },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'sheet-up': { from: { transform: 'translateY(24px)', opacity: '0' }, to: { transform: 'translateY(0)', opacity: '1' } },
      },
      animation: {
        shimmer: 'shimmer 1.5s infinite',
        'fade-in': 'fade-in 200ms ease-out',
        'sheet-up': 'sheet-up 220ms ease-out',
      },
    },
  },
  plugins: [],
}
