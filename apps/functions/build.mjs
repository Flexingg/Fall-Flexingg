// Bundles the functions with @gauntlet/shared inlined (it ships TypeScript source), leaving the
// Firebase SDKs as real dependencies that Cloud Functions installs from package.json.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  external: ['firebase-admin', 'firebase-functions'],
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});

// Firebase deploys `lib/` on its own (firebase.json: functions.source), so it gets a package.json
// with only the runtime dependencies: npm there can't read pnpm's `workspace:` versions.
import { readFileSync, writeFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
writeFileSync(
  'lib/package.json',
  JSON.stringify(
    {
      name: pkg.name,
      private: true,
      type: 'module',
      main: 'index.js',
      engines: pkg.engines,
      dependencies: pkg.dependencies,
    },
    null,
    2,
  ) + '\n',
);
