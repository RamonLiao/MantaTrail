import { render, screen } from '@testing-library/react';
import { App } from './App';

test('App renders the brand root', () => {
  render(<App />);
  expect(screen.getByTestId('app-root')).toHaveTextContent('MantaTrail');
});
