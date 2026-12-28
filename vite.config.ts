import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** The one-file build leaves out the in-browser voice, which would add 25 MB to it. */
const noVoice = { name: 'no-voice', enforce: 'pre' as const, resolveId: (id: string) => (id.includes('localVoice.worker') ? '\0no-voice' : null), load: (id: string) => (id === '\0no-voice' ? 'export default class { constructor() { throw new Error("The one-file version does not include this."); } }' : null) };

// base './' keeps every asset path relative, so the build works at
// username.github.io/any-repo-name/ without editing this file.
export default defineConfig(({ mode }) => ({
  base: './',
  publicDir: mode === 'single' ? false : 'public',
  plugins: [react(), tailwindcss(), ...(mode === 'single' ? [noVoice, viteSingleFile()] : [])],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    chunkSizeWarningLimit: 2600,
    rollupOptions: mode === 'single' ? {} : { output: { manualChunks: { three: ['three'], rapier: ['@dimforge/rapier3d-compat'] } } },
  },
}));
