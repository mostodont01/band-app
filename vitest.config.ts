import { defineConfig } from 'vitest/config';

// Tests live next to the shared code; keep them independent of the client Vite root.
export default defineConfig({ test: { root: import.meta.dirname, include: ['shared/**/*.test.ts', 'server/**/*.test.ts', 'tests/**/*.test.ts'] } });
