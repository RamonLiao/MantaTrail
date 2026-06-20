import '@testing-library/jest-dom/vitest';

// React Flow (Task 7) needs ResizeObserver, absent in jsdom.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
