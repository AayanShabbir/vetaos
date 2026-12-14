import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './tokens/tokens.css';
import './tokens/apple.css';
import './tokens/hud.css';
import './styles/base.css';
import { App } from './App';
import { markFirstPaint } from './shell/solar/firstPaint';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Missing #root mount element');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Non-hero 4k planet decodes wait until the mounted UI has painted a frame.
const signalAfterFirstPaint = () => {
  requestAnimationFrame(() => {
    if (rootEl.childElementCount === 0) {
      signalAfterFirstPaint();
      return;
    }
    requestAnimationFrame(markFirstPaint);
  });
};
signalAfterFirstPaint();
