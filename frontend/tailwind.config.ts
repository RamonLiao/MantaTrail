import type { Config } from 'tailwindcss';
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  safelist: [
    'bg-kind-dataset', 'bg-kind-strategy', 'bg-kind-result', 'bg-kind-other',
    'text-kind-dataset', 'text-kind-strategy', 'text-kind-result', 'text-kind-other',
  ],
  theme: {
    extend: {
      colors: {
        abyss: '#060a14', surface: '#0c1322', raised: '#11192a', selected: '#162238',
        border: '#1e2a44',
        'glow-cyan': '#22d3ee', 'glow-purple': '#a78bfa',
        'kind-dataset': '#38bdf8', 'kind-strategy': '#a78bfa', 'kind-result': '#2dd4bf', 'kind-other': '#64748b',
        ok: '#34d399', warn: '#e7b85c', error: '#e97878',
        'text-hi': '#f1f5f9', 'text-body': '#cbd5e1', 'text-mid': '#94a3b8', 'text-lo': '#71809a',
      },
      fontFamily: { ui: ['Geist', 'system-ui', 'sans-serif'], mono: ['"Geist Mono"', 'ui-monospace', 'monospace'] },
    },
  },
  plugins: [],
} satisfies Config;
