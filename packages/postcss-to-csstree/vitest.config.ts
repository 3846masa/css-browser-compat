import path from 'node:path';

import { defineProject } from 'vitest/config';

export default defineProject({
  resolve: {
    alias: [{ find: '~', replacement: path.resolve(import.meta.dirname, 'src') }],
  },
  test: {
    exclude: ['**/node_modules/**', '**/*.skip.spec.ts'],
    include: ['**/*.spec.ts'],
    isolate: false,
  },
});
