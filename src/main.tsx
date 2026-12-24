import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';
import './styles.css';
import './study.css';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const sw = navigator.serviceWorker;
  let controlled = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (controlled && location.hash.startsWith('#/u/')) location.reload();
    controlled = !!sw.controller;
  });
  void sw.register('./sw.js', { updateViaCache: 'none' }).catch(()=>console.warn('Çevrimdışı kullanım etkinleştirilemedi.'));
}
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
