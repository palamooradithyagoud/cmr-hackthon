import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ChittiBotPage } from './pages/ChittiBotPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<ChittiBotPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
