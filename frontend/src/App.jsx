import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import RequireAuth from './auth/RequireAuth';

const Login = lazy(() => import('./pages/Login'));
const Genie = lazy(() => import('./pages/Genie'));
const ConnectClaude = lazy(() => import('./pages/ConnectClaude'));

function PageLoader() {
  return (
    <div
      style={{
        minHeight: '100svh',
        display: 'grid',
        placeItems: 'center',
        background: 'var(--bg)',
        color: 'var(--ink-muted)',
        fontWeight: 600,
      }}
    >
      Loading Twiggy Genie...
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/"
            element={
              <RequireAuth>
                <Genie />
              </RequireAuth>
            }
          />
          <Route
            path="/connect-claude"
            element={
              <RequireAuth>
                <ConnectClaude />
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
