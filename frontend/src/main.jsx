import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';

const CACHE_KEY = 'twiggy_query_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 15; // 15 minutes
const PERSISTED_ROOTS = new Set(['restaurants', 'menu', 'carts', 'me']);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 3,
      gcTime: 1000 * 60 * 30,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// Hydrate cached queries from localStorage for instant first render
try {
  const raw = localStorage.getItem(CACHE_KEY);
  if (raw) {
    const entries = JSON.parse(raw);
    const now = Date.now();
    for (const entry of entries) {
      if (now - entry.updatedAt <= CACHE_TTL_MS) {
        queryClient.setQueryData(entry.queryKey, entry.data, {
          updatedAt: entry.updatedAt,
        });
      }
    }
  }
} catch {
  localStorage.removeItem(CACHE_KEY);
}

// Persist key query results to localStorage (debounced)
let saveTimer = null;
queryClient.getQueryCache().subscribe(() => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const token = localStorage.getItem('twiggy_token');
      if (!token) {
        localStorage.removeItem(CACHE_KEY);
        return;
      }
      const queries = queryClient
        .getQueryCache()
        .getAll()
        .filter(
          (q) =>
            q.state.status === 'success' &&
            q.state.data !== undefined &&
            PERSISTED_ROOTS.has(q.queryKey[0])
        )
        .slice(0, 25)
        .map((q) => ({
          queryKey: q.queryKey,
          data: q.state.data,
          updatedAt: q.state.dataUpdatedAt,
        }));
      localStorage.setItem(CACHE_KEY, JSON.stringify(queries));
    } catch {
      // Ignore storage quota errors
    }
  }, 400);
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>
);
