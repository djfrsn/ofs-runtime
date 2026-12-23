import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The tests run in UTC on every machine. Set here, in the process that starts the workers: a worker
// thread takes the zone of its process, and a `TZ` set inside one has no effect.
process.env["TZ"] = "UTC";

export default defineConfig({
  plugins: [react()],
  test: {
    // Each UI file gets a fresh worker and DOM. Threads avoid a new Node process
    // per file. The root suite keeps separate processes for its process-level tests.
    pool: "threads",
    isolate: true,
    environment: "happy-dom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test-setup.ts"],
    testTimeout: 15_000,
    // The floor of this package (docs/quality.md). Nothing here is pinned: new code meets it.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/main.tsx"],
      reporter: ["text-summary", "json-summary"],
      thresholds: {
        branches: 80,
        functions: 90,
        lines: 90,
        statements: 90,
      },
    },
  },
});
