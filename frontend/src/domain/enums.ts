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
