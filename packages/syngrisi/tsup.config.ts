import { defineConfig } from 'tsup';

export default defineConfig({
  entry: [
    "src/server/**/*.ts",
    "src/server.ts",
    "src/config.ts",
    "src/server/**/*.mts",
    "src/tasks/**/*.ts"
  ],
  format: ['esm'],
  splitting: false,
  sourcemap: true,
  clean: true,
  target: 'es2022',
  platform: 'node',
  // Node's built-in SQLite module requires the node: prefix.
  removeNodeProtocol: false,
  // pino / pino-http are used by src/server/lib/httpLogger.ts; keep them external.
  external: ['pino', 'pino-http'],
});
