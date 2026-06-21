import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';

vi.mock('../verifier/VerifierEye', () => ({ VerifierEye: () => <div data-testid="verifier-eye" /> }));
import { NodeInspector } from './NodeInspector';

const artifact = { artifactId: 'art1', workspaceId: 'ws', kind: 2, walrusBlobIdHex: 'ab'.repeat(32), contentHashHex: 'c'.repeat(64) } as any;

describe('NodeInspector', () => {
  it('renders nothing when no artifact selected', () => {
    const { container } = render(<NodeInspector artifact={null} onClose={() => {}} />);
    expect(container.firstChild).toBeNull();
  });
  it('renders the VerifierEye and is positioned between TopBar and StatusBar', () => {
    const { getByTestId } = render(<NodeInspector artifact={artifact} onClose={() => {}} />);
    expect(getByTestId('verifier-eye')).toBeTruthy();
    const drawer = getByTestId('node-inspector');
    expect(drawer.className).toMatch(/top-12/);    // 48px TopBar
    expect(drawer.className).toMatch(/bottom-7/);   // 28px StatusBar
  });
  it('exposes a left-edge resize handle so the drawer width is draggable', () => {
    const { getByRole } = render(<NodeInspector artifact={artifact} onClose={() => {}} />);
    const handle = getByRole('separator', { name: /resize panel/i });
    expect(handle.className).toMatch(/cursor-col-resize/);
  });
  it('close button calls onClose', () => {
    const onClose = vi.fn();
    const { getByRole } = render(<NodeInspector artifact={artifact} onClose={onClose} />);
    fireEvent.click(getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
