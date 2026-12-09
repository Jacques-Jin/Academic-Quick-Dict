import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { ErrorBoundary } from './components/shell/ErrorBoundary';
import { watchInstallPrompt } from './pwa/installPrompt';
import { registerServiceWorker } from './pwa/registerSW';
import './styles/tokens.css';
import './styles/base.css';
import './styles/boot.css';
import './styles/components.css';
import './styles/capture.css';
import './styles/origin.css';
import './styles/packs.css';
import './styles/motion.css';

const root = document.getElementById('root');
if (!root) throw new Error('缺少 #root 容器');

watchInstallPrompt();
registerServiceWorker();

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
);
