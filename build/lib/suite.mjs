// The suite settings.json names: who the webmail belongs to and the apps beside it.
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { PatchError, readInput, replaceOnce, rewrite } from "./edit.mjs";

const COMPONENTS = "frontend/src/components";
const SOURCES = ["alps-suite-bar.ts", "suite-gate-styles.ts", "suite-header-styles.ts"];
const URL_PATTERN = /^https:\/\/[^/\s]\S*$/;

const isLink = (link) =>
  typeof link?.name === "string" && link.name !== "" && typeof link.url === "string" && URL_PATTERN.test(link.url);

// Null without a suite, which leaves the Alps header and cards as they are.
export const readSuite = ({ suite }) => {
  if (suite === undefined || suite === null) return null;
  const apps = suite.apps ?? [];
  if (!isLink(suite) || suite.url.includes("#") || !Array.isArray(apps) || !apps.every(isLink)) {
    throw new PatchError("settings.json: suite needs a name and url, and each app both; a url is https, and the home url has no #");
  }
  return { name: suite.name, url: suite.url, apps };
};

const barConfig = (suite, title) => ({
  name: suite.name,
  url: suite.url,
  label: suite.apps.some((app) => app.name === title) ? title : "Apps",
  links: [
    { name: "Home", url: suite.url, current: false },
    ...suite.apps.map(({ name, url }) => ({ name, url, current: name === title })),
  ],
});

const addSources = (alpsDir, inputsDir, suite, title) => {
  for (const name of SOURCES) writeFileSync(join(alpsDir, COMPONENTS, name), readInput(inputsDir, `suite/${name}`));
  const config = JSON.stringify(barConfig(suite, title), null, 2);
  writeFileSync(join(alpsDir, COMPONENTS, "suite-config.ts"), `export const SUITE = ${config};\n`);
};

// Appends a stylesheet to a component whose styles end with the named text.
const addStyles = (text, tail, name, from) => {
  const out = replaceOnce(text, `${tail}\n  \`];`, `${tail}\n  \`, ${name}];`);
  return `import { ${name} } from '${from}';\n${out}`;
};

const patchAppHeader = (alpsDir) =>
  rewrite(alpsDir, `${COMPONENTS}/app-header.ts`, (text) => {
    let out = replaceOnce(
      text,
      `\${!this.isMobile ? html\`
            <div class="logo">
              \${renderLogo()}
            </div>`,
      `<alps-suite-bar crowded></alps-suite-bar>
          \${!this.isMobile ? html\``,
    );
    out = replaceOnce(out, "import { logoStyles, renderLogo } from '../utils/branding';", "import './alps-suite-bar';");
    out = replaceOnce(out, "static styles = [motionStyles, logoStyles, css`", "static styles = [motionStyles, css`");
    const tail = "      --alps-input-bg: var(--bg-secondary, #f9fafb);\n    }";
    return addStyles(out, tail, "suiteTabStyles", "./suite-header-styles");
  });

const patchAlpsHeader = (alpsDir) =>
  rewrite(alpsDir, `${COMPONENTS}/alps-header.ts`, (text) =>
    addStyles(text, '    ::slotted([slot="center"]) {\n      width: 100%;\n    }', "suiteHeaderStyles", "./suite-header-styles"),
  );

// The bar already carries the logo, so the card keeps only a page's own icon.
const patchAuthCard = (alpsDir) =>
  rewrite(alpsDir, `${COMPONENTS}/alps-auth-card.ts`, (text) => {
    let out = replaceOnce(
      text,
      `      <div class="card">
        \${this.branded || this.icon ? html\`
          <div class="logo-container">
            \${this.branded ? renderLogo() : renderIcon(this.icon)}
          </div>
        \` : ''}`,
      `      <header class="suite-header"><alps-suite-bar></alps-suite-bar></header>
      <main class="gate-main">
      <div class="card">
        \${this.icon ? html\`
          <div class="logo-container">
            \${renderIcon(this.icon)}
          </div>
        \` : ''}`,
    );
    out = replaceOnce(out, "        <slot></slot>\n      </div>", "        <slot></slot>\n      </div>\n      </main>");
    out = replaceOnce(out, "import { logoStyles, renderLogo } from '../utils/branding';", "import './alps-suite-bar';");
    out = replaceOnce(out, "static styles = [logoStyles, css`", "static styles = [css`");
    const tail = "      .card {\n        border: none;\n        box-shadow: none;\n      }\n    }";
    return addStyles(out, tail, "suiteGateStyles", "./suite-gate-styles");
  });

const patchLoginStyles = (alpsDir) =>
  rewrite(alpsDir, "frontend/src/pages/login-page.ts", (text) =>
    addStyles(
      text,
      "    .spinner svg {\n      width: 100%;\n      height: 100%;\n      fill: currentColor;\n    }",
      "suiteLoginStyles",
      "../components/suite-gate-styles",
    ),
  );

const patchNoscript = (alpsDir, title) =>
  rewrite(alpsDir, "frontend/index.html", (text) =>
    replaceOnce(text, "Alps Webmail requires JavaScript", `${title} requires JavaScript`),
  );

// `escapedTitle` is the title as it may be placed in HTML.
export const patchSuite = (alpsDir, inputsDir, suite, title, escapedTitle) => {
  addSources(alpsDir, inputsDir, suite, title);
  patchAppHeader(alpsDir);
  patchAlpsHeader(alpsDir);
  patchAuthCard(alpsDir);
  patchLoginStyles(alpsDir);
  patchNoscript(alpsDir, escapedTitle);
};
