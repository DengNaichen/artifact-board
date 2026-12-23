import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { initTheme } from './utils/theme';
import './styles/index.css';
import { App } from './App';

initTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
