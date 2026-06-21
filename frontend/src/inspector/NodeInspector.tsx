import { useCallback, useState } from 'react';
import type { ArtifactRow } from '../domain/types';
import { VerifierEye } from '../verifier/VerifierEye';
import { artifactKindMeta } from '../domain/enums';

const MIN_W = 320;
const MAX_W = 760;
const DEFAULT_W = 420;

export function NodeInspector({ artifact, onClose }: { artifact: ArtifactRow | null; onClose: () => void }) {
  const [width, setWidth] = useState(DEFAULT_W);

  // Drag the left edge to resize. Hash rows can exceed the default width — widening
  // reveals the full 64-char hash without scrolling. Pointer events on window so the
  // drag keeps tracking even when the cursor leaves the thin handle.
  const onResizeStart = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const onMove = (ev: PointerEvent) => {
      const dx = startX - ev.clientX; // drag left → wider
      setWidth(Math.min(MAX_W, Math.max(MIN_W, startW + dx)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, [width]);

  if (!artifact) return null;
  const meta = artifactKindMeta(artifact.kind);
  return (
    <aside
      data-testid="node-inspector"
      style={{ width }}
      className="absolute right-0 top-12 bottom-7 z-40 overflow-y-auto border-l border-white/10 bg-[#0a0f1c]/95 p-4 backdrop-blur"
    >
      {/* left-edge resize handle */}
      <div
        role="separator"
        aria-label="Resize panel"
        aria-orientation="vertical"
        onPointerDown={onResizeStart}
        className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize bg-transparent hover:bg-cyan-400/40 active:bg-cyan-400/60"
      />
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white/90">{meta.label} artifact</h2>
        <button aria-label="Close" onClick={onClose} className="text-white/50 hover:text-white">✕</button>
      </div>
      <div className="mb-3 break-all font-mono text-[10px] text-white/40">{artifact.artifactId}</div>
      <VerifierEye artifact={artifact} />
    </aside>
  );
}
