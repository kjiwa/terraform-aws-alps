// Adds an encoding layer to the path segments Alps builds for mailbox names and DAV
// object paths. Alps encodes such a segment twice so a "/" survives Go's ServeMux
// decoding; API Gateway decodes the path once more before the Lambda sees it, so
// "[Gmail]/All Mail" would split into two segments and 404.
import { replaceOnce, rewrite, run } from "./lib/edit.mjs";

const encoders = {
  "frontend/src/utils/folders.ts": "name",
  "frontend/src/utils/fetch-utils.ts": "value",
};

run("patch-20-paths", (alpsDir) => {
  for (const [relPath, variable] of Object.entries(encoders)) {
    rewrite(alpsDir, relPath, (text) =>
      replaceOnce(
        text,
        `return encodeURIComponent(encodeURIComponent(${variable}));`,
        `return encodeURIComponent(encodeURIComponent(encodeURIComponent(${variable})));`,
      ),
    );
  }
});
