import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import './tokens/tokens.css';
import './tokens/apple.css';
import './tokens/hud.css';
import './styles/base.css';
import { App } from './ProductionApp';
import { refuseApiCalls, SAMPLE_ONLY } from './publicPath';
import { armFirstPaint } from './shell/solar/firstPaint';

function FirstPaintSignal() {
  useEffect(() => {
    armFirstPaint();
  }, []);
  return null;
}

if (SAMPLE_ONLY) refuseApiCalls();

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
