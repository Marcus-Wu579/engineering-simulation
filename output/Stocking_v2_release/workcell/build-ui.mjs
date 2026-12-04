import { constants, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const root = join(import.meta.dirname, 'frontend');
const modules = [join(root, 'node_modules'),
  resolve(import.meta.dirname, '../../_threejs-v16-work/project/node_modules')]
  .find(dir => existsSync(join(dir, 'vite/dist/node/index.js')));
if (!modules) throw new Error('Install the dependencies listed in frontend/package-lock.json first.');
const { build } = await import(pathToFileURL(join(modules, 'vite/dist/node/index.js')));
const outDir = join(import.meta.dirname, existsSync(join(import.meta.dirname, 'dist'))
  ? 'dist-' + randomUUID() : 'dist');
mkdirSync(outDir);
await build({
  root, base: './', configFile: false, envFile: false,
  resolve: { alias: [
    {find: /^three\/addons\//, replacement: join(modules, 'three/examples/jsm/').replaceAll('\\','/')},
    {find: /^three$/, replacement: join(modules, 'three/build/three.module.js')}
  ] },
  build: { outDir, emptyOutDir: false, rollupOptions: { input:
    ['index.html','handoff.html','execution-v2.html','交给算法同学.html'].map(name => join(root,name))
  } }
});
copyFileSync(join(outDir,'execution-v2.html'), join(outDir,'execution.html'), constants.COPYFILE_EXCL);
console.log(outDir);
