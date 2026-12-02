import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig(({ mode }) => { const env = loadEnv(mode, process.cwd(), ''); return { plugins: [react(), tailwindcss()], server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': { target: env.ANYGROK_API_TARGET || 'http://127.0.0.1:4100', changeOrigin: false } } }, preview: { host: '127.0.0.1', port: 5173 }, build: { target: 'es2022', sourcemap: false } }; });

