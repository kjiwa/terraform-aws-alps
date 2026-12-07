// Upstream's Vite config, with chunks merged by when the browser asks for them. Each
// asset request occupies a Lambda environment, so files fetched together beyond the
// account's concurrency limit of ten get 503s.
import upstream from "./vite.config.ts";

const { manualChunks, ...output } = upstream.build?.rollupOptions?.output ?? {};
if (typeof manualChunks !== "function") throw new Error("vite.config.ts: no manualChunks function to keep");

const language = (id) => id.match(/\/i18n\/([\w-]+)\.ts$/)?.[1];

// The merged chunks are large on purpose.
upstream.build.chunkSizeWarningLimit = 1200;
upstream.build.rollupOptions.output = {
  ...output,
  codeSplitting: {
    // Each group takes its modules' dependencies too, so the higher priority goes first.
    groups: [
      { name: "initial", tags: ["$initial"], priority: 3 },
      // A language's dictionaries load together at start.
      { name: (id) => language(id) && `i18n-${language(id)}`, debugName: "i18n", priority: 2 },
      // The composer is fetched while the first page is still loading.
      { name: "composer", test: /\/alps-floating-composer\.ts$/, priority: 1 },
      { name: manualChunks, debugName: "upstream" },
    ],
  },
};

export default upstream;
