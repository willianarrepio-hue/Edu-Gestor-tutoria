import 'url-search-params-polyfill';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { DeviceModeProvider } from './contexts/DeviceModeContext';
import { ThemeProvider } from './contexts/ThemeContext';
import './index.css';

// Registra o Service Worker para suporte completo offline (App principal + Portal da Família)
registerSW({
  immediate: true,
  onOfflineReady() {
    console.info('EduManage pronto para uso off-line.');
  },
  onRegisterError(error) {
    console.warn('Aviso ao registrar Service Worker PWA:', error);
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <DeviceModeProvider>
        <App />
      </DeviceModeProvider>
    </ThemeProvider>
  </StrictMode>
);
