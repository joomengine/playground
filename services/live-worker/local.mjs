import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Reuse the exact Miniflare version locked for the other Playground Worker.
const { Miniflare } = createRequire(new URL('../network-worker/package.json', import.meta.url))('miniflare');
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');

export function createLiveWorker({ port = 0, bindings = {}, outbound } = {}) {
  const config = JSON.parse(read('wrangler.jsonc'));
  const modules = Object.fromEntries([config.main, 'room.mjs', 'ice.mjs'].map(name => [name, { type: 'esm', contents: read(name) }]));
  const env = {}, exports = {};
  for (const [key, value] of Object.entries(bindings)) env[key] = { type: 'text', value };
  for (const { name, class_name: exportName } of config.durable_objects.bindings) {
    env[name] = { type: 'durable-object', worker: config.name, exportName };
    exports[exportName] = { type: 'durable-object', storage: 'sqlite' };
  }
  for (const { name, namespace_id: namespace, simple } of config.ratelimits) env[name] = { type: 'rate-limit', namespace, simple };
  return new Miniflare({
    cf: false, host: '127.0.0.1', port, enableDevRegistry: false,
    workers: [{
      config: {
        name: config.name, compatibilityDate: config.compatibility_date, env, exports,
        manifest: { mainModule: config.main, modulesRoot: fileURLToPath(new URL('./', import.meta.url)), modules },
      },
      ...(outbound ? { dev: { outboundService: { type: 'node-handler', handler: outbound } } } : {}),
    }],
  });
}
