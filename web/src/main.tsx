import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import './tokens/tokens.css';
import './tokens/apple.css';
import './tokens/hud.css';
import './styles/base.css';
import { App } from './ProductionApp';
import { armFirstPaint } from './shell/solar/firstPaint';

function FirstPaintSignal() {
  useEffect(() => {
    armFirstPaint();
  }, []);
  return null;
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Missing #root mount element');
}

createRoot(rootEl).render(
  <StrictMode>
    <FirstPaintSignal />
    <App />
  </StrictMode>,
);
