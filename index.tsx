import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { AccountRecovery } from './views/patient/AccountRecovery';
import './index.css';

import { AuthProvider } from './AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/ToastProvider';
import { ThemeProvider } from './contexts/ThemeContext';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      {window.location.pathname.replace(/\/$/, '') === '/reset-password' ? <main className="min-h-screen bg-page py-12"><AccountRecovery reset /></main> : <ThemeProvider>
        <AuthProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuthProvider>
      </ThemeProvider>}
    </ErrorBoundary>
  </React.StrictMode>
);