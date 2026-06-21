import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { artifactKindMeta } from '../domain/enums';
import type { ArtifactRow } from '../domain/types';
import { useVerify } from '../verifier/useVerify';
import { VerifyBadge } from '../verifier/VerifyBadge';

export type ArtifactFlowNode = Node<{ artifact: ArtifactRow }, 'artifact'>;

export function ArtifactNode({ data }: NodeProps<ArtifactFlowNode>) {
  const meta = artifactKindMeta(data.artifact.kind);
  const short = `${data.artifact.artifactId.slice(0, 6)}…${data.artifact.artifactId.slice(-4)}`;
  const { outcome } = useVerify(data.artifact);
  return (
    <div className="w-[180px] rounded-[10px] border border-border bg-raised px-3 py-2"
         style={{ borderLeft: `3px solid var(--tw-color, currentColor)` }}>
      <Handle type="target" position={Position.Top} />
      <div className="flex items-center gap-2">
        <span aria-hidden className={`inline-block w-2 h-2 rounded-full bg-${meta.colorVar}`} />
        <span className={`text-xs font-medium text-${meta.colorVar}`}>{meta.label}</span>
      </div>
      <div className="mt-1 font-mono text-[11px] text-text-mid">{short}</div>
      <div className="mt-1"><VerifyBadge verifyState={outcome.state} /></div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
