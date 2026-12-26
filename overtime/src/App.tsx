import {
  BrowserRouter,
  HashRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router-dom';
import { shouldUseHashRouter } from './lib/routes';
import { AdminView } from './pages/AdminView';
import { RecorderView } from './pages/RecorderView';

export default function App() {
  const Router = shouldUseHashRouter() ? HashRouter : BrowserRouter;

  return (
    <Router>
      <Routes>
        <Route path="/" element={<AdminView />} />
        <Route path="/admin" element={<Navigate to="/" replace />} />
        <Route path="/record" element={<RecorderView />} />
        <Route path="/employee" element={<RecorderView />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  );
}
