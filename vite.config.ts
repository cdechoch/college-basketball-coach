import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// base './' keeps every asset path relative, so the build works at
// username.github.io/any-repo-name/ without editing this file.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), tailwindcss(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  build: {
    target: 'es2022',
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    chunkSizeWarningLimit: 2600,
    rollupOptions: mode === 'single' ? {} : { output: { manualChunks: { three: ['three'], rapier: ['@dimforge/rapier3d-compat'] } } },
  },
}));
