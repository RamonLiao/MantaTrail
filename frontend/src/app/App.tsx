import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AppShell } from '../shell/AppShell';
import { RootRedirect, LineagePage } from './routes';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/w/:wsId" element={<AppShell />}>
          <Route path="lineage" element={<LineagePage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
