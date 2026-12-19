import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative stier, så appen virker fra hvilken som helst mappe
  optimizeDeps: { exclude: ['web-ifc'] },
});
