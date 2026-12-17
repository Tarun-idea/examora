import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { toastInfo } from './services/toastStore.ts';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onNeedRefresh() {
      toastInfo(
        'App Updated',
        'A fresh version of ExamFlow is ready. Reload to apply the latest update.'
      );
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
