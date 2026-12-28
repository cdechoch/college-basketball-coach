import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// A new deploy deletes the old build's files. A tab still running the old build
// reloads once to pick up the new one. The career is saved as the page closes.
window.addEventListener('vite:preloadError', () => {
  try {
    if (Date.now() - Number(sessionStorage.getItem('cbb-reloaded') ?? 0) < 30_000) return;
    sessionStorage.setItem('cbb-reloaded', String(Date.now()));
  } catch { return; }
  location.reload();
});

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
