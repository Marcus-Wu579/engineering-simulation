import {defineConfig} from 'vite';
import {resolve} from 'node:path';
export default defineConfig({base:'./',build:{rollupOptions:{input:{scene:resolve(import.meta.dirname,'index.html'),handoff:resolve(import.meta.dirname,'handoff.html'),execution:resolve(import.meta.dirname,'execution.html'),next:resolve(import.meta.dirname,'交给算法同学.html')}}}});

