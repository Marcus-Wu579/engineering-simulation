import {defineConfig} from 'vite';
import {resolve} from 'node:path';
export default defineConfig({base:'./',build:{rollupOptions:{input:{scene:resolve(import.meta.dirname,'index.html'),handoff:resolve(import.meta.dirname,'handoff.html')}}}});
