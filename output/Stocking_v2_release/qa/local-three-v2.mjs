// Reuse the project's installed copy when running the front-end tests with Node 24.
import { registerHooks } from 'node:module';
const three = new URL('../../_threejs-v16-work/project/node_modules/three/', import.meta.url);
registerHooks({resolve(specifier, context, next) {
  if (specifier === 'three') return next(new URL('build/three.module.js', three).href, context);
  if (specifier.startsWith('three/addons/'))
    return next(new URL('examples/jsm/' + specifier.slice('three/addons/'.length), three).href, context);
  return next(specifier, context);
}});
