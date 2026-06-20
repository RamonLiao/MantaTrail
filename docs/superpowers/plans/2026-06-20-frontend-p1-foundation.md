# MantaTrail Frontend — Plan 1: Foundation + Read-only Lineage DAG

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the MantaTrail web app so it boots, applies the bioluminescent design tokens, connects to the live indexer REST, and renders the known testnet lineage DAG (dataset→strategy→result) read-only.

**Architecture:** New `frontend/` Vite + React + TS SPA, separate from `offchain/`. Data via TanStack Query against the existing indexer reader REST (`offchain/src/indexer/reader/routes.ts`). DAG via `@xyflow/react` (React Flow v12) with a deterministic Dagre layout. No wallet/signing/verify yet — those are Plan 2/3. This plan produces the visual + data backbone everything else hangs on.

**Tech Stack:** Vite, React 18, TypeScript, Tailwind CSS v3, Vitest + @testing-library/react + jsdom, @tanstack/react-query, react-router-dom, @xyflow/react, @dagrejs/dagre, @mysten/dapp-kit (provider only, no signing this plan).

## Global Constraints

(Copied verbatim from spec `docs/superpowers/specs/2026-06-20-frontend-design.md`; every task implicitly includes these.)

- **Brand**: MantaTrail. Tagline `Every backtest leaves a trail you can prove.`
- **Style**: dark bioluminescent deep-sea. Tokens in §3 + §8.4 (this plan, Task 2).
- **Fonts** (spec §8.4): UI = **Geist**, data/mono = **Geist Mono**. Self-host or define fallback; NOT Inter.
- **Cyan semantic split** (spec §3.1): primary `#22d3ee` ≠ result-node `#2dd4bf` ≠ verified `#34d399`. Never one cyan for all three.
- **Artifact kind enum** (from `move/quantlab/sources/artifact.move`): 0 dataset, 1 strategy, 2 result, 3 review, 4 model. Unknown → `other` fallback (color `#64748b`, generic icon, raw-number label). NEVER assume only 0–2.
- **Transform kind enum** (from `move/quantlab/sources/lineage.move`): 0 ingestion, 1 backtest, 2 review, 3 iteration. Unknown → raw-number label.
- **Edge direction**: `fromArtifact → toArtifact` = parent → child (drives layout + future animation direction).
- **u64 fields are strings** (createdAtMs, price, etc.) — keep as string/bigint; convert to Number only in safe range.
- **No emojis** in code/markup/text (use SVG/icon primitives). **No fake data** in any placeholder.
- **a11y**: kind never encoded by color alone (icon + text label too). Animate only `transform`/`opacity`. Full-height sections use `min-h-[100dvh]` not `h-screen`.
- **Workspace-scoped routing**: `/w/:wsId/...`; query keys include `wsId`.
- Indexer REST base URL from env `VITE_INDEXER_URL` (default `http://localhost:8742`).

## File Structure

```
frontend/
  package.json, vite.config.ts, tsconfig.json, tailwind.config.ts, postcss.config.js, index.html
  src/
    main.tsx                      # React root + providers
    app/
      App.tsx                     # router
      routes.tsx                  # route table
    styles/tokens.css             # design tokens (CSS vars)
    domain/
      enums.ts                    # ARTIFACT_KIND, TRANSFORM_KIND + display maps
      enums.test.ts
      types.ts                    # ArtifactRow/EdgeRow/WorkspaceRow/Graph (mirror indexer types)
    api/
      client.ts                   # fetchJson + base URL
      indexer.ts                  # typed endpoint fns
      indexer.test.ts
      queries.ts                  # TanStack Query hooks
    shell/
      AppShell.tsx                # TopBar+SideNav+StatusBar+Outlet
      TopBar.tsx  SideNav.tsx  StatusBar.tsx
    lineage/
      layout.ts                   # dagre layout (pure)
      layout.test.ts
      LineageCanvas.tsx           # React Flow wrapper
      ArtifactNode.tsx            # custom node
      lineagePage.tsx             # route page: fetch graph → canvas
  src/test/setup.ts               # jsdom + RTL matchers
```

---

### Task 1: Scaffold Vite + React + TS + Tailwind + Vitest

**Files:**
- Create: `frontend/package.json`, `frontend/vite.config.ts`, `frontend/tsconfig.json`, `frontend/tailwind.config.ts`, `frontend/postcss.config.js`, `frontend/index.html`, `frontend/src/main.tsx`, `frontend/src/app/App.tsx`, `frontend/src/styles/tokens.css`, `frontend/src/test/setup.ts`
- Test: `frontend/src/app/App.test.tsx`

**Interfaces:**
- Produces: a buildable app; `App` component rendering a smoke element; `npm run -w frontend test` runs Vitest.

- [ ] **Step 1: Create the project + install deps**

```bash
cd frontend 2>/dev/null || mkdir frontend && cd frontend
npm init -y
npm install react react-dom react-router-dom @tanstack/react-query @xyflow/react @dagrejs/dagre @mysten/dapp-kit @mysten/sui
npm install -D vite @vitejs/plugin-react typescript @types/react @types/react-dom \
  vitest jsdom @testing-library/react @testing-library/jest-dom @testing-library/user-event \
  tailwindcss@^3 postcss autoprefixer
```

- [ ] **Step 2: Write config files**

`frontend/vite.config.ts`:
```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
  },
});
```

`frontend/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022", "lib": ["ES2022", "DOM", "DOM.Iterable"], "module": "ESNext",
    "moduleResolution": "Bundler", "jsx": "react-jsx", "strict": true,
    "noUnusedLocals": true, "noUnusedParameters": true, "noEmit": true,
    "esModuleInterop": true, "skipLibCheck": true, "types": ["vitest/globals", "@testing-library/jest-dom"]
  },
  "include": ["src"]
}
```

`frontend/postcss.config.js`:
```js
export default { plugins: { tailwindcss: {}, autoprefixer: {} } };
```

`frontend/tailwind.config.ts`:
```ts
import type { Config } from 'tailwindcss';
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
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
```

`frontend/index.html`:
```html
<!doctype html>
<html lang="en">
  <head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>MantaTrail</title>
  </head>
  <body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body>
</html>
```

- [ ] **Step 3: Write tokens.css + test setup + entry**

`frontend/src/styles/tokens.css`:
```css
@tailwind base;
@tailwind components;
@tailwind utilities;

:root { color-scheme: dark; }
html, body, #root { height: 100%; }
body { background: #060a14; color: #cbd5e1; font-family: Geist, system-ui, sans-serif; }
```

`frontend/src/test/setup.ts`:
```ts
import '@testing-library/jest-dom/vitest';
```

`frontend/src/app/App.tsx`:
```tsx
export function App() {
  return <div data-testid="app-root">MantaTrail</div>;
}
```

`frontend/src/main.tsx`:
```tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import { App } from './app/App';

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>,
);
```

Add to `frontend/package.json` scripts: `"dev": "vite"`, `"build": "tsc && vite build"`, `"test": "vitest run"`, `"test:watch": "vitest"`, `"typecheck": "tsc --noEmit"`. Set `"type": "module"`.

- [ ] **Step 4: Write the smoke test**

`frontend/src/app/App.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react';
import { App } from './App';

test('App renders the brand root', () => {
  render(<App />);
  expect(screen.getByTestId('app-root')).toHaveTextContent('MantaTrail');
});
```

- [ ] **Step 5: Run test + typecheck**

Run: `cd frontend && npm test && npm run typecheck`
Expected: 1 passing test; tsc exits 0.

- [ ] **Step 6: Commit**

```bash
cd /Users/ramonliao/Documents/Code/Project/Web3/Hackathon/2026_Sui_Overflow/Tracks/3-Walrus/02-quant-lab
echo "frontend/node_modules/" >> .gitignore; echo "frontend/dist/" >> .gitignore
git add frontend/ .gitignore
git commit -m "feat(frontend): scaffold Vite+React+TS+Tailwind+Vitest (MantaTrail P1 T1)"
```

---

### Task 2: Domain enums + display maps

**Files:**
- Create: `frontend/src/domain/enums.ts`, `frontend/src/domain/types.ts`
- Test: `frontend/src/domain/enums.test.ts`

**Interfaces:**
- Produces:
  - `artifactKindMeta(kind: number): { key: string; label: string; colorVar: string }`
  - `transformKindLabel(kind: number): string`
  - types `ArtifactRow, EdgeRow, WorkspaceRow, ListingRow, SubscriptionRow, Graph` (mirror `offchain/src/indexer/types.ts`).

- [ ] **Step 1: Write the failing test**

`frontend/src/domain/enums.test.ts`:
```ts
import { artifactKindMeta, transformKindLabel } from './enums';

test('known artifact kinds map to label + color', () => {
  expect(artifactKindMeta(0)).toEqual({ key: 'dataset', label: 'Dataset', colorVar: 'kind-dataset' });
  expect(artifactKindMeta(2)).toEqual({ key: 'result', label: 'Result', colorVar: 'kind-result' });
  expect(artifactKindMeta(4)).toEqual({ key: 'model', label: 'Model', colorVar: 'kind-other' });
});

test('unknown artifact kind falls back to other with raw-number label', () => {
  expect(artifactKindMeta(99)).toEqual({ key: 'other', label: 'Kind 99', colorVar: 'kind-other' });
});

test('transform kinds map to labels, unknown shows raw number', () => {
  expect(transformKindLabel(1)).toBe('Backtest');
  expect(transformKindLabel(7)).toBe('Transform 7');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/domain/enums.test.ts`
Expected: FAIL — cannot find module './enums'.

- [ ] **Step 3: Write minimal implementation**

`frontend/src/domain/enums.ts`:
```ts
// Mirror of move/quantlab/sources/artifact.move (KIND_*) + lineage.move (TF_*).
const ARTIFACT_KIND: Record<number, { key: string; label: string; colorVar: string }> = {
  0: { key: 'dataset', label: 'Dataset', colorVar: 'kind-dataset' },
  1: { key: 'strategy', label: 'Strategy', colorVar: 'kind-strategy' },
  2: { key: 'result', label: 'Result', colorVar: 'kind-result' },
  3: { key: 'review', label: 'Review', colorVar: 'kind-other' },
  4: { key: 'model', label: 'Model', colorVar: 'kind-other' },
};

export function artifactKindMeta(kind: number) {
  return ARTIFACT_KIND[kind] ?? { key: 'other', label: `Kind ${kind}`, colorVar: 'kind-other' };
}

const TRANSFORM_KIND: Record<number, string> = {
  0: 'Ingestion', 1: 'Backtest', 2: 'Review', 3: 'Iteration',
};

export function transformKindLabel(kind: number): string {
  return TRANSFORM_KIND[kind] ?? `Transform ${kind}`;
}
```

`frontend/src/domain/types.ts`:
```ts
// Mirror of offchain/src/indexer/types.ts read-model rows. u64 = string.
export interface ArtifactRow {
  artifactId: string; workspaceId: string; kind: number;
  walrusBlobIdHex: string; contentHashHex: string;
  creator: string; createdAtMs: string; encrypted: boolean;
}
export interface EdgeRow {
  edgeId: string; workspaceId: string; fromArtifact: string; toArtifact: string;
  transformKind: number; createdAtMs: string;
}
export interface WorkspaceRow { workspaceId: string; owner: string; name: string; createdAtMs: string; }
export interface Graph { nodes: ArtifactRow[]; edges: EdgeRow[]; }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/domain/enums.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/domain
git commit -m "feat(frontend): artifact/transform kind enums + read-model types (P1 T2)"
```

---

### Task 3: API client + typed indexer endpoints

**Files:**
- Create: `frontend/src/api/client.ts`, `frontend/src/api/indexer.ts`
- Test: `frontend/src/api/indexer.test.ts`

**Interfaces:**
- Consumes: types from `domain/types.ts`.
- Produces:
  - `fetchJson<T>(path: string): Promise<T>` (client.ts; throws `ApiError{status,body}` on non-2xx)
  - `getWorkspaces(): Promise<WorkspaceRow[]>`
  - `getGraph(wsId: string): Promise<Graph>`
  - `getHealth(): Promise<{ cursor: string | null }>`

- [ ] **Step 1: Write the failing test**

`frontend/src/api/indexer.test.ts`:
```ts
import { afterEach, vi } from 'vitest';
import { getWorkspaces, getGraph } from './indexer';
import { ApiError } from './client';

afterEach(() => vi.restoreAllMocks());

function mockFetch(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300, status, json: async () => body,
  }));
}

test('getWorkspaces unwraps the {workspaces} envelope', async () => {
  mockFetch(200, { workspaces: [{ workspaceId: '0xw', owner: '0xo', name: 'demo', createdAtMs: '1' }] });
  const ws = await getWorkspaces();
  expect(ws).toHaveLength(1);
  expect(ws[0].workspaceId).toBe('0xw');
});

test('getGraph returns nodes+edges', async () => {
  mockFetch(200, { nodes: [], edges: [] });
  expect(await getGraph('0xw')).toEqual({ nodes: [], edges: [] });
});

test('non-2xx throws ApiError with status', async () => {
  mockFetch(404, { error: 'workspace not found' });
  await expect(getGraph('0xbad')).rejects.toBeInstanceOf(ApiError);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/api/indexer.test.ts`
Expected: FAIL — cannot find module './indexer'.

- [ ] **Step 3: Write minimal implementation**

`frontend/src/api/client.ts`:
```ts
const BASE = import.meta.env.VITE_INDEXER_URL ?? 'http://localhost:8742';

export class ApiError extends Error {
  constructor(public status: number, public body: unknown) {
    super(`API ${status}`);
  }
}

export async function fetchJson<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}
```

`frontend/src/api/indexer.ts`:
```ts
import { fetchJson } from './client';
import type { Graph, WorkspaceRow } from '../domain/types';

export const getHealth = () => fetchJson<{ cursor: string | null }>('/health');
export const getWorkspaces = async () =>
  (await fetchJson<{ workspaces: WorkspaceRow[] }>('/workspaces')).workspaces;
export const getGraph = (wsId: string) =>
  fetchJson<Graph>(`/workspaces/${wsId}/graph`);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/api/indexer.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/api
git commit -m "feat(frontend): indexer REST client + typed endpoints (P1 T3)"
```

---

### Task 4: Query hooks + providers

**Files:**
- Create: `frontend/src/api/queries.ts`, `frontend/src/app/Providers.tsx`
- Modify: `frontend/src/main.tsx` (wrap App in Providers)
- Test: `frontend/src/api/queries.test.tsx`

**Interfaces:**
- Consumes: `getWorkspaces`, `getGraph`, `getHealth`.
- Produces: `useWorkspaces()`, `useGraph(wsId)`, `useHealth()` (TanStack Query hooks; keys `['workspaces']`, `['graph', wsId]`, `['health']`); `<Providers>` wrapping QueryClientProvider + dapp-kit SuiClientProvider + WalletProvider (testnet).

- [ ] **Step 1: Write the failing test**

`frontend/src/api/queries.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { useGraph } from './queries';

afterEach(() => vi.restoreAllMocks());

test('useGraph fetches and exposes the graph', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true, status: 200, json: async () => ({ nodes: [{ artifactId: '0xa' }], edges: [] }),
  }));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useGraph('0xw'), { wrapper });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(result.current.data?.nodes).toHaveLength(1);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/api/queries.test.tsx`
Expected: FAIL — cannot find module './queries'.

- [ ] **Step 3: Write minimal implementation**

`frontend/src/api/queries.ts`:
```ts
import { useQuery } from '@tanstack/react-query';
import { getGraph, getHealth, getWorkspaces } from './indexer';

export const useWorkspaces = () => useQuery({ queryKey: ['workspaces'], queryFn: getWorkspaces });
export const useGraph = (wsId: string) =>
  useQuery({ queryKey: ['graph', wsId], queryFn: () => getGraph(wsId), enabled: !!wsId });
export const useHealth = () =>
  useQuery({ queryKey: ['health'], queryFn: getHealth, refetchInterval: 5000 });
```

`frontend/src/app/Providers.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SuiClientProvider, WalletProvider, createNetworkConfig } from '@mysten/dapp-kit';
import { getFullnodeUrl } from '@mysten/sui/client';
import '@mysten/dapp-kit/dist/index.css';

const { networkConfig } = createNetworkConfig({ testnet: { url: getFullnodeUrl('testnet') } });
const queryClient = new QueryClient();

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <SuiClientProvider networks={networkConfig} defaultNetwork="testnet">
        <WalletProvider>{children}</WalletProvider>
      </SuiClientProvider>
    </QueryClientProvider>
  );
}
```

Update `frontend/src/main.tsx` to wrap: `<StrictMode><Providers><App /></Providers></StrictMode>`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/api/queries.test.tsx && npm run typecheck`
Expected: PASS (1 test); tsc 0.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/api/queries.ts frontend/src/app/Providers.tsx frontend/src/main.tsx
git commit -m "feat(frontend): query hooks + Query/dapp-kit providers (P1 T4)"
```

---

### Task 5: App shell + routing

**Files:**
- Create: `frontend/src/shell/AppShell.tsx`, `frontend/src/shell/TopBar.tsx`, `frontend/src/shell/SideNav.tsx`, `frontend/src/shell/StatusBar.tsx`, `frontend/src/app/routes.tsx`
- Modify: `frontend/src/app/App.tsx` (mount router)
- Test: `frontend/src/shell/AppShell.test.tsx`

**Interfaces:**
- Consumes: `useHealth()`, `useWorkspaces()`.
- Produces: `<AppShell>` (TopBar + SideNav + StatusBar + `<Outlet/>`); routes `/` (redirect to first ws lineage), `/w/:wsId/lineage`.

- [ ] **Step 1: Write the failing test**

`frontend/src/shell/AppShell.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, vi } from 'vitest';
import { AppShell } from './AppShell';

afterEach(() => vi.restoreAllMocks());

test('AppShell renders brand, nav items, and status bar', () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ cursor: 'tok', workspaces: [] }) }));
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/w/0xw/lineage']}>
        <Routes><Route path="/w/:wsId" element={<AppShell />}><Route path="lineage" element={<div>page</div>} /></Route></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByText('MantaTrail')).toBeInTheDocument();
  expect(screen.getByRole('navigation')).toBeInTheDocument();
  expect(screen.getByText('Lineage')).toBeInTheDocument();
  expect(screen.getByTestId('status-bar')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/shell/AppShell.test.tsx`
Expected: FAIL — cannot find module './AppShell'.

- [ ] **Step 3: Write minimal implementation**

`frontend/src/shell/TopBar.tsx`:
```tsx
export function TopBar() {
  return (
    <header className="h-12 flex items-center px-4 border-b border-border bg-surface">
      <span className="font-ui font-semibold text-text-hi">MantaTrail</span>
      <span className="ml-auto text-xs text-text-mid font-mono">testnet</span>
    </header>
  );
}
```

`frontend/src/shell/SideNav.tsx`:
```tsx
import { NavLink, useParams } from 'react-router-dom';

const ITEMS = [
  { to: 'lineage', label: 'Lineage' },
  { to: 'artifacts', label: 'Artifacts' },
  { to: 'backtest', label: 'Backtest' },
  { to: 'market', label: 'Marketplace' },
  { to: 'agents', label: 'Agents' },
  { to: 'settings', label: 'Settings' },
];

export function SideNav() {
  const { wsId } = useParams();
  return (
    <nav className="w-[220px] border-r border-border bg-surface py-2" aria-label="Primary">
      {ITEMS.map((i) => (
        <NavLink key={i.to} to={`/w/${wsId}/${i.to}`}
          className={({ isActive }) =>
            `flex items-center h-9 px-3 text-sm ${isActive ? 'text-glow-cyan bg-selected' : 'text-text-mid hover:text-text-hi'}`}>
          {i.label}
        </NavLink>
      ))}
    </nav>
  );
}
```

`frontend/src/shell/StatusBar.tsx`:
```tsx
import { useHealth } from '../api/queries';

export function StatusBar() {
  const { data } = useHealth();
  return (
    <footer data-testid="status-bar"
      className="h-7 flex items-center px-3 gap-3 border-t border-border bg-surface text-[11px] font-mono text-text-mid">
      <span className={data?.cursor ? 'text-ok' : 'text-text-lo'}>● indexer {data?.cursor ? 'synced' : 'idle'}</span>
      {data?.cursor && <span className="truncate max-w-[240px]">cursor {data.cursor}</span>}
      <span className="ml-auto">testnet</span>
    </footer>
  );
}
```

`frontend/src/shell/AppShell.tsx`:
```tsx
import { Outlet } from 'react-router-dom';
import { TopBar } from './TopBar';
import { SideNav } from './SideNav';
import { StatusBar } from './StatusBar';

export function AppShell() {
  return (
    <div className="flex flex-col h-full bg-abyss">
      <TopBar />
      <div className="flex flex-1 min-h-0">
        <SideNav />
        <main className="flex-1 min-w-0 overflow-auto"><Outlet /></main>
      </div>
      <StatusBar />
    </div>
  );
}
```

`frontend/src/app/routes.tsx`:
```tsx
import { Navigate, useParams } from 'react-router-dom';
import { useWorkspaces } from '../api/queries';
import { LineagePage } from '../lineage/lineagePage';

export function RootRedirect() {
  const { data, isLoading } = useWorkspaces();
  if (isLoading) return <div className="p-6 text-text-mid">Loading workspaces…</div>;
  const first = data?.[0];
  if (!first) return <div className="p-6 text-text-mid">No workspaces yet.</div>;
  return <Navigate to={`/w/${first.workspaceId}/lineage`} replace />;
}

export { LineagePage };
export function useWsId() { return useParams().wsId as string; }
```

Update `frontend/src/app/App.tsx`:
```tsx
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AppShell } from '../shell/AppShell';
import { RootRedirect, LineagePage } from './routes';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/w/:wsId" element={<AppShell />}>
          <Route path="lineage" element={<LineagePage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
```

Note: the old `App.test.tsx` smoke test expects `app-root`; update it to assert `getByText('MantaTrail')` under a router, OR delete it now that AppShell.test covers render. Update it:
```tsx
import { render, screen } from '@testing-library/react';
import { App } from './App';
import { Providers } from './Providers';
import { vi } from 'vitest';
vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ workspaces: [] }) }));
test('App boots to a no-workspace state', async () => {
  render(<Providers><App /></Providers>);
  expect(await screen.findByText(/No workspaces|Loading workspaces/)).toBeInTheDocument();
});
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/shell src/app && npm run typecheck`
Expected: PASS; tsc 0. (LineagePage is a stub until Task 7 — create a temporary `frontend/src/lineage/lineagePage.tsx` exporting `export function LineagePage() { return <div>lineage</div>; }` to satisfy the import; Task 7 replaces it.)

- [ ] **Step 5: Commit**

```bash
git add frontend/src/shell frontend/src/app frontend/src/lineage/lineagePage.tsx
git commit -m "feat(frontend): app shell (TopBar/SideNav/StatusBar) + workspace routing (P1 T5)"
```

---

### Task 6: Dagre layout (pure function)

**Files:**
- Create: `frontend/src/lineage/layout.ts`
- Test: `frontend/src/lineage/layout.test.ts`

**Interfaces:**
- Consumes: `Graph` from `domain/types`.
- Produces: `layoutGraph(graph: Graph): { nodes: PositionedNode[]; edges: FlowEdge[] }` where `PositionedNode = { id: string; position: {x:number;y:number}; data: { artifact: ArtifactRow } }` and `FlowEdge = { id: string; source: string; target: string; label: string }`. Deterministic top-down layout; `source=fromArtifact`, `target=toArtifact`.

- [ ] **Step 1: Write the failing test**

`frontend/src/lineage/layout.test.ts`:
```ts
import { layoutGraph } from './layout';
import type { Graph } from '../domain/types';

const g: Graph = {
  nodes: [
    { artifactId: '0xds', workspaceId: '0xw', kind: 0, walrusBlobIdHex: '', contentHashHex: '', creator: '', createdAtMs: '1', encrypted: false },
    { artifactId: '0xst', workspaceId: '0xw', kind: 1, walrusBlobIdHex: '', contentHashHex: '', creator: '', createdAtMs: '2', encrypted: false },
    { artifactId: '0xre', workspaceId: '0xw', kind: 2, walrusBlobIdHex: '', contentHashHex: '', creator: '', createdAtMs: '3', encrypted: false },
  ],
  edges: [
    { edgeId: '0xe1', workspaceId: '0xw', fromArtifact: '0xds', toArtifact: '0xre', transformKind: 1, createdAtMs: '3' },
    { edgeId: '0xe2', workspaceId: '0xw', fromArtifact: '0xst', toArtifact: '0xre', transformKind: 1, createdAtMs: '3' },
  ],
};

test('layout positions every node and is deterministic', () => {
  const a = layoutGraph(g);
  const b = layoutGraph(g);
  expect(a.nodes).toHaveLength(3);
  expect(a.nodes.every((n) => Number.isFinite(n.position.x) && Number.isFinite(n.position.y))).toBe(true);
  expect(a).toEqual(b); // deterministic
});

test('edges preserve parent->child direction and label', () => {
  const { edges } = layoutGraph(g);
  const e = edges.find((x) => x.id === '0xe1')!;
  expect(e.source).toBe('0xds');
  expect(e.target).toBe('0xre');
  expect(e.label).toBe('Backtest');
});

test('result node sits below its parents (top-down)', () => {
  const { nodes } = layoutGraph(g);
  const y = (id: string) => nodes.find((n) => n.id === id)!.position.y;
  expect(y('0xre')).toBeGreaterThan(y('0xds'));
  expect(y('0xre')).toBeGreaterThan(y('0xst'));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/lineage/layout.test.ts`
Expected: FAIL — cannot find module './layout'.

- [ ] **Step 3: Write minimal implementation**

`frontend/src/lineage/layout.ts`:
```ts
import Dagre from '@dagrejs/dagre';
import type { ArtifactRow, Graph } from '../domain/types';
import { transformKindLabel } from '../domain/enums';

export interface PositionedNode { id: string; position: { x: number; y: number }; data: { artifact: ArtifactRow }; }
export interface FlowEdge { id: string; source: string; target: string; label: string; }

const NODE_W = 180;
const NODE_H = 64;

export function layoutGraph(graph: Graph): { nodes: PositionedNode[]; edges: FlowEdge[] } {
  const g = new Dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'TB', nodesep: 60, ranksep: 80 });
  // Sort for deterministic layout regardless of API ordering.
  const nodes = [...graph.nodes].sort((a, b) => a.artifactId.localeCompare(b.artifactId));
  const edges = [...graph.edges].sort((a, b) => a.edgeId.localeCompare(b.edgeId));
  for (const n of nodes) g.setNode(n.artifactId, { width: NODE_W, height: NODE_H });
  for (const e of edges) g.setEdge(e.fromArtifact, e.toArtifact);
  Dagre.layout(g);
  return {
    nodes: nodes.map((artifact) => {
      const p = g.node(artifact.artifactId);
      return { id: artifact.artifactId, position: { x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 }, data: { artifact } };
    }),
    edges: edges.map((e) => ({ id: e.edgeId, source: e.fromArtifact, target: e.toArtifact, label: transformKindLabel(e.transformKind) })),
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/lineage/layout.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lineage/layout.ts frontend/src/lineage/layout.test.ts
git commit -m "feat(frontend): deterministic dagre lineage layout (P1 T6)"
```

---

### Task 7: Lineage DAG canvas + custom node + page

**Files:**
- Create: `frontend/src/lineage/ArtifactNode.tsx`, `frontend/src/lineage/LineageCanvas.tsx`
- Modify: `frontend/src/lineage/lineagePage.tsx` (replace Task 5 stub)
- Test: `frontend/src/lineage/LineageCanvas.test.tsx`

**Interfaces:**
- Consumes: `layoutGraph`, `artifactKindMeta`, `useGraph`, `useWsId`.
- Produces: `<LineageCanvas graph={Graph} />`; `<LineagePage>` route page (fetch → empty/loading/error/canvas).

- [ ] **Step 1: Write the failing test**

`frontend/src/lineage/LineageCanvas.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react';
import { LineageCanvas } from './LineageCanvas';
import type { Graph } from '../domain/types';

const g: Graph = {
  nodes: [
    { artifactId: '0xdsxxxx', workspaceId: '0xw', kind: 0, walrusBlobIdHex: 'aa', contentHashHex: 'bb', creator: '0xc', createdAtMs: '1', encrypted: false },
    { artifactId: '0xrexxxx', workspaceId: '0xw', kind: 2, walrusBlobIdHex: 'cc', contentHashHex: 'dd', creator: '0xc', createdAtMs: '3', encrypted: false },
  ],
  edges: [{ edgeId: '0xe1', workspaceId: '0xw', fromArtifact: '0xdsxxxx', toArtifact: '0xrexxxx', transformKind: 1, createdAtMs: '3' }],
};

test('renders a node per artifact with kind label (not color-only)', () => {
  render(<div style={{ width: 800, height: 600 }}><LineageCanvas graph={g} /></div>);
  expect(screen.getByText('Dataset')).toBeInTheDocument();
  expect(screen.getByText('Result')).toBeInTheDocument();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && npx vitest run src/lineage/LineageCanvas.test.tsx`
Expected: FAIL — cannot find module './LineageCanvas'.

- [ ] **Step 3: Write minimal implementation**

`frontend/src/lineage/ArtifactNode.tsx`:
```tsx
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { artifactKindMeta } from '../domain/enums';
import type { ArtifactRow } from '../domain/types';

export function ArtifactNode({ data }: NodeProps<{ artifact: ArtifactRow }>) {
  const meta = artifactKindMeta(data.artifact.kind);
  const short = `${data.artifact.artifactId.slice(0, 6)}…${data.artifact.artifactId.slice(-4)}`;
  return (
    <div className="w-[180px] rounded-[10px] border border-border bg-raised px-3 py-2"
         style={{ borderLeft: `3px solid var(--tw-color, currentColor)` }}>
      <Handle type="target" position={Position.Top} />
      <div className="flex items-center gap-2">
        <span aria-hidden className={`inline-block w-2 h-2 rounded-full bg-${meta.colorVar}`} />
        <span className={`text-xs font-medium text-${meta.colorVar}`}>{meta.label}</span>
      </div>
      <div className="mt-1 font-mono text-[11px] text-text-mid">{short}</div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
```

`frontend/src/lineage/LineageCanvas.tsx`:
```tsx
import { useMemo } from 'react';
import { ReactFlow, Background, Controls, type Node, type Edge } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { layoutGraph } from './layout';
import { ArtifactNode } from './ArtifactNode';
import type { Graph } from '../domain/types';

const nodeTypes = { artifact: ArtifactNode };

export function LineageCanvas({ graph }: { graph: Graph }) {
  const { nodes, edges } = useMemo(() => {
    const laid = layoutGraph(graph);
    const flowNodes: Node[] = laid.nodes.map((n) => ({ id: n.id, type: 'artifact', position: n.position, data: n.data }));
    const flowEdges: Edge[] = laid.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, label: e.label }));
    return { nodes: flowNodes, edges: flowEdges };
  }, [graph]);
  return (
    <div className="w-full h-full">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView proOptions={{ hideAttribution: true }}>
        <Background color="#1e2a44" gap={24} />
        <Controls />
      </ReactFlow>
    </div>
  );
}
```

`frontend/src/lineage/lineagePage.tsx` (replace stub):
```tsx
import { useParams } from 'react-router-dom';
import { useGraph } from '../api/queries';
import { LineageCanvas } from './LineageCanvas';

export function LineagePage() {
  const wsId = useParams().wsId as string;
  const { data, isLoading, isError } = useGraph(wsId);
  if (isLoading) return <div className="p-6 text-text-mid">Loading lineage…</div>;
  if (isError) return <div className="p-6 text-error">Failed to load lineage.</div>;
  if (!data || data.nodes.length === 0)
    return <div className="p-6 text-text-mid">No artifacts yet. Run your first backtest to start a trail.</div>;
  return <div className="h-full"><LineageCanvas graph={data} /></div>;
}
```

Note: React Flow needs a sized parent in jsdom; the test wraps it in an 800×600 div. If `ResizeObserver` is undefined in jsdom, add to `src/test/setup.ts`:
```ts
globalThis.ResizeObserver ??= class { observe(){} unobserve(){} disconnect(){} } as unknown as typeof ResizeObserver;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && npx vitest run src/lineage/LineageCanvas.test.tsx && npm run typecheck`
Expected: PASS; tsc 0.

- [ ] **Step 5: Manual real-data smoke (gate)**

Start the indexer reader against testnet (per `offchain/src/indexer/E2E.md`), then:
```bash
cd frontend && VITE_INDEXER_URL=http://localhost:8742 npm run dev
```
Open the app; confirm it redirects to the first workspace's lineage and renders the known 2026-06-15 testnet DAG (DATASET `0xf78316…` + STRATEGY `0x7611…` → result `0xcd5c7e…`, two backtest edges). Record result in `tasks/progress.md`.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lineage
git commit -m "feat(frontend): read-only lineage DAG on live indexer data (P1 T7)"
```

---

## Self-Review

**Spec coverage (P1 slice of spec §1–§3, §8.3–§8.4):**
- App shell TopBar/SideNav/StatusBar (§1) → Task 5. ✓
- Workspace-scoped routing (§1) → Task 5. ✓
- Design tokens / cyan split / Geist fonts (§3.1–3.2, §8.4) → Task 1–2. ✓
- Kind/transform enums + unknown fallback (§8.3) → Task 2. ✓
- Edge direction parent→child (§8.3) → Task 6 (asserted). ✓
- Read-only Lineage DAG on real indexer (§2.1) → Task 7. ✓
- a11y: kind not color-only (§8.4) → Task 7 (label + dot, asserted by test). ✓
- StatusBar live cursor (§1) → Task 5. ✓
- **Deferred to later plans (NOT in P1, intentionally):** Verifier's Eye/tamper (§2.6 → P3), backtest/sign/tx-lifecycle (§2.3, §8.1 → P2), zkLogin+gas (§8.1 → P3), marketplace/agents/landing (§2.4–2.5, §4 → P4), photon/swim-in motion (§3.6 → P2/P4). These are listed so the reviewer knows the omission is deliberate.

**Placeholder scan:** none — every step has full code/commands.

**Type consistency:** `Graph/ArtifactRow/EdgeRow` defined Task 2, used identically in Tasks 3/6/7. `layoutGraph` signature stable between Task 6 def and Task 7 use. `useGraph(wsId)` consistent Tasks 4→7.

**Known watch-points for the implementer:**
- React Flow v12 import is `@xyflow/react` (NOT `reactflow`). `NodeProps` generic typing may differ slightly by patch — if the `data` generic errors, type the node `data` via a module-level interface instead.
- Tailwind dynamic class `bg-${meta.colorVar}` must be safelisted (Tailwind purges dynamic strings). Add to `tailwind.config.ts` `safelist: ['bg-kind-dataset','bg-kind-strategy','bg-kind-result','bg-kind-other','text-kind-dataset','text-kind-strategy','text-kind-result','text-kind-other']`.

## Execution Handoff
See bottom of this message for execution options.
