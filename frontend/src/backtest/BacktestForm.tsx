import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { getArtifact } from '../api/indexer';
import { SEED, validateArtifactSelection } from './artifactInput';

export interface RunParams {
  datasetId: string;
  strategyId: string;
  params: { fast: number; slow: number };
}

interface Props {
  onRun: (p: RunParams) => void;
}

type SlotValue = { mode: 'seed'; id: string } | { mode: 'other'; id: string };

function useArtifactSlot(wantKind: number, wsId: string) {
  const [slot, setSlot] = useState<SlotValue>({ mode: 'seed', id: '' });
  const [fetching, setFetching] = useState(false);
  const [valid, setValid] = useState<{ ok: boolean; reason?: string }>({ ok: false });

  // For seed mode, the id is pre-known and valid; validate immediately
  useEffect(() => {
    if (slot.mode === 'seed') {
      if (!slot.id) { setValid({ ok: false }); return; }
      // seed artifacts are trusted: validate inline without fetch
      setValid(validateArtifactSelection(
        { artifactId: slot.id, kind: wantKind, workspaceId: wsId },
        { wantKind, workspaceId: wsId },
      ));
      return;
    }
    // free-form: fetch then validate
    const id = slot.id.trim();
    if (!id) { setValid({ ok: false }); return; }
    let cancelled = false;
    setFetching(true);
    setValid({ ok: false });
    getArtifact(id)
      .then((a) => {
        if (cancelled) return;
        setValid(validateArtifactSelection(
          { artifactId: a.artifactId, kind: a.kind, workspaceId: a.workspaceId },
          { wantKind, workspaceId: wsId },
        ));
      })
      .catch(() => {
        if (!cancelled) setValid({ ok: false, reason: 'artifact not found on the indexer' });
      })
      .finally(() => { if (!cancelled) setFetching(false); });
    return () => { cancelled = true; };
  }, [slot, wantKind, wsId]);

  return { slot, setSlot, fetching, valid };
}

export function BacktestForm({ onRun }: Props) {
  const { wsId = '' } = useParams();
  const ds = useArtifactSlot(0, wsId);
  const st = useArtifactSlot(1, wsId);
  const [fast, setFast] = useState(10);
  const [slow, setSlow] = useState(30);

  const canRun = ds.valid.ok && st.valid.ok && fast > 0 && slow > fast;

  function handleRun(e: React.FormEvent) {
    e.preventDefault();
    if (!canRun) return;
    onRun({ datasetId: ds.slot.id, strategyId: st.slot.id, params: { fast, slow } });
  }

  return (
    <form onSubmit={handleRun} className="flex flex-col gap-4 p-4 max-w-lg">
      <ArtifactSlot
        label="Dataset"
        seedId={SEED.dataset}
        {...ds}
      />
      <ArtifactSlot
        label="Strategy"
        seedId={SEED.strategy}
        {...st}
      />
      <fieldset className="flex gap-4">
        <label className="flex flex-col gap-1 text-sm text-slate-400">
          Fast MA
          <input
            type="number" min={1} value={fast}
            onChange={(e) => setFast(Number(e.target.value))}
            className="w-20 rounded border border-border bg-surface px-2 py-1 text-text-hi"
            aria-label="Fast MA period"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-slate-400">
          Slow MA
          <input
            type="number" min={2} value={slow}
            onChange={(e) => setSlow(Number(e.target.value))}
            className="w-20 rounded border border-border bg-surface px-2 py-1 text-text-hi"
            aria-label="Slow MA period"
          />
        </label>
      </fieldset>
      {slow <= fast && (
        <p className="text-xs text-red-400">Slow MA must be greater than Fast MA.</p>
      )}
      <button
        type="submit"
        disabled={!canRun}
        className="h-9 rounded px-4 text-sm font-medium bg-cyan-700 text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-cyan-600"
      >
        Run
      </button>
    </form>
  );
}

interface SlotProps {
  label: string;
  seedId: string;
  slot: SlotValue;
  setSlot: (v: SlotValue) => void;
  fetching: boolean;
  valid: { ok: boolean; reason?: string };
}

function ArtifactSlot({ label, seedId, slot, setSlot, fetching, valid }: SlotProps) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-sm text-slate-400">{label}</label>
      <select
        value={slot.mode === 'seed' ? slot.id : '__other__'}
        onChange={(e) => {
          const v = e.target.value;
          if (v === '__other__') setSlot({ mode: 'other', id: '' });
          else setSlot({ mode: 'seed', id: v });
        }}
        className="rounded border border-border bg-surface px-2 py-1 text-sm text-text-hi"
        aria-label={`${label} selection`}
      >
        <option value="">— select —</option>
        <option value={seedId}>{`Demo seed (${seedId.slice(0, 10)}…)`}</option>
        <option value="__other__">Other…</option>
      </select>
      {slot.mode === 'other' && (
        <input
          type="text"
          placeholder="Artifact ID (0x…)"
          value={slot.id}
          onChange={(e) => setSlot({ mode: 'other', id: e.target.value })}
          className="rounded border border-border bg-surface px-2 py-1 text-sm text-text-hi placeholder:text-slate-600"
          aria-label={`${label} artifact ID`}
        />
      )}
      {fetching && <span className="text-xs text-slate-500">Validating…</span>}
      {!fetching && slot.id && !valid.ok && (
        <span className="text-xs text-red-400">{valid.reason ?? 'Invalid'}</span>
      )}
      {!fetching && valid.ok && (
        <span className="text-xs text-green-400">Valid</span>
      )}
    </div>
  );
}
