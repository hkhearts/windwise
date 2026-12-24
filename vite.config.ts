import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { windwiseMiddleware } from './server/windwiseHandler';

function windwiseApiPlugin(): Plugin {
  return {
    name: 'windwise-api-middleware',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void windwiseMiddleware(req, res, next);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), windwiseApiPlugin()],
  server: {
    port: 5173,
    open: false,
  },
});
