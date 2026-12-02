import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SessionProvider } from './session';
import { App, AppErrorBoundary } from './App';
import './console.css';
const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15000, refetchOnWindowFocus: true }, mutations: { retry: false, gcTime: 0 } } });
createRoot(document.getElementById('root')!).render(<StrictMode><AppErrorBoundary><QueryClientProvider client={client}><BrowserRouter><SessionProvider><App /></SessionProvider></BrowserRouter></QueryClientProvider></AppErrorBoundary></StrictMode>);

