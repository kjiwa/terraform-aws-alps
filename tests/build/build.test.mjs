// Runs build.sh against stub tools: what it writes, when it deploys, which patches run
// and what the built frontend must satisfy.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { BUILD_DIR, SETTINGS, tempDir } from "./tree.mjs";

const PAGE = '<script src="/assets/a.js"></script><link href="/assets/a.css">';

const STUBS = {
  // init also makes the directory npm runs in.
  git: '[ "$3" = init ] && mkdir -p "$2/frontend"\n[ "$3" = rev-parse ] && printf "%s\\n" "$STUB_REF"\nexit 0',
  npm: '[ "$1" = run ] || exit 0\nmkdir -p dist/assets\ncp "$STUB_PAGE" dist/index.html\ncp "$STUB_SCRIPT" dist/assets/a.js\n: >dist/assets/a.css',
  go: '[ "$1" = test ] && printf "go %s\\n" "$*" >>"$STUB_LOG"\n[ "$1" = build ] || exit 0\nwhile [ "$#" -gt 1 ]; do\n  [ "$1" = -o ] && : >"$2"\n  shift\ndone',
  aws: 'printf "%s\\n" "$*" >>"$STUB_LOG"',
  uname: "echo Linux x86_64",
};

const fixture = ({ settings = {}, page = PAGE, script = "" } = {}) => {
  const root = tempDir("alps-build-test-");
  const [inputs, bin, tmp] = ["inputs", "bin", "tmp"].map((name) => join(root, name));
  for (const dir of [inputs, bin, tmp]) mkdirSync(dir);
  for (const file of ["build.sh", "run.sh", "vite.config.mjs"]) copyFileSync(join(BUILD_DIR, file), join(inputs, file));
  writeFileSync(join(inputs, "settings.json"), JSON.stringify({ ...SETTINGS, ...settings }));
  for (const name of ["patch-10-a", "patch-30-sso"]) {
    writeFileSync(
      join(inputs, `${name}.mjs`),
      `import { appendFileSync } from "node:fs";\nappendFileSync(process.env.STUB_LOG, "${name}\\n");\n`,
    );
  }
  for (const [name, body] of Object.entries(STUBS)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  writeFileSync(join(root, "page"), page);
  writeFileSync(join(root, "script"), script);
  return { root, inputs, bin, tmp, log: join(root, "log"), zip: join(root, "out/alps.zip") };
};

const build = (made, args, env = {}) => {
  const result = spawnSync("sh", [join(made.inputs, "build.sh"), ...args], {
    encoding: "utf8",
    cwd: made.root,
    env: {
      PATH: `${made.bin}${delimiter}${process.env.PATH}`,
      TMPDIR: made.tmp,
      STUB_LOG: made.log,
      STUB_REF: SETTINGS.alps_ref,
      STUB_PAGE: join(made.root, "page"),
      STUB_SCRIPT: join(made.root, "script"),
      ...env,
    },
  });
  return { ...result, log: existsSync(made.log) ? readFileSync(made.log, "utf8") : "" };
};

describe("build.sh", () => {
  test("writes the bundle and deploys nothing without FUNCTION_NAME", () => {
    const made = fixture();
    const result = build(made, ["out/alps.zip"]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(made.zip));
    assert.doesNotMatch(result.log, /update-function-code/);
  });

  test("deploys when FUNCTION_NAME is set", () => {
    const made = fixture();
    const result = build(made, [], { FUNCTION_NAME: "webmail" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.log, /lambda update-function-code --function-name webmail/);
    assert.match(result.log, /lambda wait function-updated/);
  });

  test("refuses to run with neither an output nor FUNCTION_NAME", () => {
    const result = build(fixture(), []);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /output zip or set FUNCTION_NAME/);
    assert.equal(result.log, "");
  });

  test("refuses to download a toolchain it cannot run", () => {
    const result = build(fixture(), ["out/alps.zip"], { NODE_VERSION: "24.0.0" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /NODE_VERSION and GO_VERSION download linux\/arm64 tools/);
  });

  test("runs every patch by default", () => {
    const result = build(fixture(), ["out/alps.zip"]);
    assert.equal(result.log, "patch-10-a\npatch-30-sso\n");
  });

  test("leaves out the patches skip_patches names", () => {
    const result = build(fixture({ settings: { skip_patches: ["patch-30-sso"] } }), ["out/alps.zip"]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.log, "patch-10-a\n");
  });

  test("runs the plugin tests for a patched reply-as sender, with no plugin in the inputs", () => {
    const made = fixture();
    writeFileSync(
      join(made.inputs, "patch-50-a.mjs"),
      'import { mkdirSync, writeFileSync } from "node:fs";\nconst dir = `${process.argv[2]}/plugins/base`;\nmkdirSync(dir, { recursive: true });\nwriteFileSync(`${dir}/reply_as.go`, "");\n',
    );
    const result = build(made, ["out/alps.zip"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.log, /^go test \.\/plugins\/\.\.\.$/m);
  });

  test("refuses a skip_patches name that is no patch", () => {
    const made = fixture({ settings: { skip_patches: ["patch-30-single-sign-on"] } });
    const result = build(made, ["out/alps.zip"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /names no patch: patch-30-single-sign-on/);
    assert.ok(!existsSync(made.zip));
  });

  test("refuses a page that asks for too many assets", () => {
    const page = Array.from({ length: 7 }, () => '<script src="/assets/a.js"></script>').join("");
    const made = fixture({ page });
    const result = build(made, ["out/alps.zip"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /first load asks for 7 assets/);
    assert.ok(!existsSync(made.zip));
  });

  test("refuses a build that names a file it lacks", () => {
    const made = fixture({ script: 'fetch("/site.webmanifest");' });
    const result = build(made, ["out/alps.zip"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /names files it lacks: \/site\.webmanifest/);
    assert.ok(!existsSync(made.zip));
  });
});
