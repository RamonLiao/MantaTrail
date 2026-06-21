import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { vi } from 'vitest';
import { SideNav } from './SideNav';

function renderNav(onTogglePanel = vi.fn()) {
  render(
    <MemoryRouter initialEntries={['/w/0xw/lineage']}>
      <Routes>
        <Route path="/w/:wsId/*" element={<SideNav onTogglePanel={onTogglePanel} />} />
      </Routes>
    </MemoryRouter>,
  );
  return onTogglePanel;
}

// WHY: the user removed the panel's own arrow — the ONLY way to collapse the
// second-level panel is now re-clicking the active nav item, so that click must
// toggle (not re-navigate) or the panel becomes impossible to close.
test('re-clicking the active nav item toggles the panel', () => {
  const onTogglePanel = renderNav();
  fireEvent.click(screen.getByText('Lineage')); // already active
  expect(onTogglePanel).toHaveBeenCalledTimes(1);
});

// WHY: an inactive item must still navigate normally — toggling it instead would
// break primary navigation.
test('clicking an inactive nav item does not toggle the panel', () => {
  const onTogglePanel = renderNav();
  fireEvent.click(screen.getByText('Artifacts'));
  expect(onTogglePanel).not.toHaveBeenCalled();
});
