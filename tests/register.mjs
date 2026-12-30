// Resolves the bare specifier 'three' (an import map entry in index.html) for Node's test runner.
// Usage: node --import ./tests/register.mjs --test tests/
import { registerHooks } from 'node:module';
const three = new URL('../vendor/three.module.min.js', import.meta.url).href;
registerHooks({ resolve: (spec, ctx, next) => (spec === 'three' ? { url: three, shortCircuit: true } : next(spec, ctx)) });
