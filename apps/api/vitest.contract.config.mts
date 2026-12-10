import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/contract/**/*.contract.test.ts'],
    // reflect-metadata for Nest; no-network: no test reaches the network through fetch (A4).
    setupFiles: ['reflect-metadata', 'test/helpers/no-network.ts'],
    // Contract tests share one database, so files run one at a time.
    fileParallelism: false,
  },
});
