/** @type {import('tailwindcss').Config} */

// Dark black theme. `gray` is a neutral (untinted) scale so every existing
// gray-* class reads as ink on black; the named colors are the app's surfaces,
// from the page up to popups. Hovers use white at low opacity (white/[0.04]
// to white/[0.08]) so they tint a row rather than paint a block.
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        gray: {
          50: '#fafafa',
          100: '#f4f4f5',
          200: '#e4e4e7',
          300: '#d4d4d8',
          400: '#a1a1aa',
          500: '#85858e', // muted text: 5.3:1 on the page
          600: '#3f3f46',
          700: '#27272a',
          800: '#18181b',
          900: '#0f0f11',
          950: '#09090b',
        },
        'chat-bg': '#0a0a0a',   // page
        'sidebar-bg': '#000000', // sidebar, research panel
        sunken: '#0e0e10',       // code, quoted input
        surface: '#121214',      // cards on the page
        field: '#151517',        // text fields, the message box
        elevated: '#1a1a1d',     // menus, dialogs, the user's bubble
        'elevated-hover': '#26262a',
        'user-msg': '#1a1a1d',
        'assistant-msg': '#0a0a0a',
      }
    },
  },
  plugins: [],
}
