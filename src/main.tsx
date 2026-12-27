import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Apply saved theme before first render to avoid a light-mode flash
try {
  if (localStorage.getItem('carwaan_theme') === 'black') {
    document.documentElement.classList.add('dark');
  }
} catch {
  // Ignore storage error
}

createRoot(document.getElementById('root')!).render(<App />);
