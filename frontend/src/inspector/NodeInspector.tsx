import type { ArtifactRow } from '../domain/types';
import { VerifierEye } from '../verifier/VerifierEye';
import { artifactKindMeta } from '../domain/enums';

export function NodeInspector({ artifact, onClose }: { artifact: ArtifactRow | null; onClose: () => void }) {
  if (!artifact) return null;
  const meta = artifactKindMeta(artifact.kind);
  return (
    <aside
      data-testid="node-inspector"
      className="absolute right-0 top-12 bottom-7 z-40 w-[380px] overflow-y-auto border-l border-white/10 bg-[#0a0f1c]/95 p-4 backdrop-blur"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white/90">{meta.label} artifact</h2>
        <button aria-label="Close" onClick={onClose} className="text-white/50 hover:text-white">✕</button>
      </div>
      <div className="mb-3 break-all font-mono text-[10px] text-white/40">{artifact.artifactId}</div>
      <VerifierEye artifact={artifact} />
    </aside>
  );
}
