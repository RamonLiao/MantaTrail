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
