// Minimal TypeScript module loader for node:test — transpiles src/ files on the fly
// (CommonJS) and resolves relative imports, so tests run without a bundler.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');
const nodeRequire = createRequire(path.join(ROOT, 'package.json'));
const cache = new Map();

function resolveFile(from, spec) {
  const base = path.resolve(path.dirname(from), spec);
  for (const ext of ['', '.ts', '.tsx', '/index.ts']) {
    const f = base + ext;
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  }
  throw new Error(`Cannot resolve ${spec} from ${from}`);
}

export function load(file, mocks = {}) {
  const abs = path.isAbsolute(file) ? file : path.join(ROOT, file);
  const key = abs + JSON.stringify(Object.keys(mocks));
  if (cache.has(key)) return cache.get(key);
  const src = fs.readFileSync(abs, 'utf8');
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    fileName: abs,
  });
  const module = { exports: {} };
  cache.set(key, module.exports);
  const req = (spec) => {
    if (spec in mocks) return mocks[spec];
    if (spec.startsWith('.')) return load(resolveFile(abs, spec), mocks);
    return nodeRequire(spec);
  };
  new Function('exports', 'require', 'module', outputText)(module.exports, req, module);
  cache.set(key, module.exports);
  return module.exports;
}
