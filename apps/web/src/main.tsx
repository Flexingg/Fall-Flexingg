import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installAppVisibility } from './lib/appVisibility';
import { AuthProvider } from './lib/auth';
import { reloadForStaleChunk } from './lib/chunkReload';
import { initTheme } from './lib/theme';
import { installNetworkRecovery, queryClient } from './lib/queryClient';
import '@fontsource-variable/archivo/wdth.css';
import './styles/global.css';

initTheme();

// A screen's file (or its styles) is gone after an update: get the new page, once.
window.addEventListener('vite:preloadError', (e) => {
  if (navigator.onLine !== false && reloadForStaleChunk()) e.preventDefault();
});

installNetworkRecovery();
installAppVisibility();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
