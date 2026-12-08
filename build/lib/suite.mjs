// The suite settings.json names: who the webmail belongs to and the apps beside it, and
// the suite kit (suite.css) that shapes the header, the menus, the buttons and the cards.
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { PatchError, readInput, replaceOnce, rewrite } from "./edit.mjs";

const COMPONENTS = "frontend/src/components";
const SOURCES = [
  "alps-suite-bar.ts", "suite-app-styles.ts", "suite-controls.css", "suite-controls.ts", "suite-gate-styles.ts",
  "suite-header-styles.ts", "suite-nav-styles.ts",
];
const KIT_VERSION_LINE = "/* suite-kit 1 */";

// The kit names its colours as the portal's theme does; Alps's own names for them are
// aliased here, once. --on-accent and --focus follow the theme bundle when it sets them.
const KIT_ALIASES = `
:root {
  --bg: var(--bg-primary);
  --surface: var(--bg-secondary);
  --text: var(--text-primary);
  --muted: var(--text-secondary);
  --border: var(--border-color);
  --accent: var(--accent-color);
  --on-accent: #ffffff;
  --focus: var(--accent-color);
  --danger: var(--error);
  --font-display: var(--font-heading);
}
`;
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

// The kit's tokens that upstream's own controls take through its custom properties.
export const KIT_BUNDLE_TOKENS = {
  "btn-radius": "var(--radius)",
  "input-radius": "var(--radius)",
  "btn-font-size": "var(--text-control)",
  "input-font-size": "var(--text-control)",
};

const readKit = (inputsDir) => {
  const kit = readInput(inputsDir, "suite.css");
  if (kit.split(/\r?\n/, 1)[0] !== KIT_VERSION_LINE) {
    throw new PatchError(`suite.css: the first line must be ${KIT_VERSION_LINE}`);
  }
  return kit.replace(/\r\n?/g, "\n");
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

const addSources = (alpsDir, inputsDir, suite, title, kit) => {
  for (const name of SOURCES) writeFileSync(join(alpsDir, COMPONENTS, name), readInput(inputsDir, `suite/${name}`));
  const config = JSON.stringify(barConfig(suite, title), null, 2);
  writeFileSync(join(alpsDir, COMPONENTS, "suite-config.ts"), `export const SUITE = ${config};\n`);
  writeFileSync(
    join(alpsDir, COMPONENTS, "suite-kit.ts"),
    `import { unsafeCSS } from 'lit';\n\nexport const suiteKit = unsafeCSS(${JSON.stringify(kit)});\n`,
  );
};

// The kit's tokens, the aliases that point its colours at Alps's and the controls' font,
// for the whole page.
const patchIndexCss = (alpsDir, inputsDir, kit) =>
  rewrite(alpsDir, "frontend/src/index.css", (text) =>
    `${text}\n${kit}${KIT_ALIASES}\n${readInput(inputsDir, "suite/suite-controls.css")}`,
  );

const withImport = (text, name, from) => `import { ${name} } from '${from}';\n${text}`;

// Appends a stylesheet to a component whose styles end with the named text, and then with
// `close`, which differs with a component's indentation.
const addStyles = (text, tail, name, from, close = "\n  `];") => {
  const closed = close.replace(/,?(\s*)\];$/, `, ${name}$1];`);
  return withImport(replaceOnce(text, `${tail}${close}`, `${tail}${closed}`), name, from);
};

const patchAppHeader = (alpsDir) =>
  rewrite(alpsDir, `${COMPONENTS}/app-header.ts`, (text) => {
    let out = replaceOnce(
      text,
      `\${!this.isMobile ? html\`
            <div class="logo">
              \${renderLogo()}
            </div>`,
      `<alps-suite-bar></alps-suite-bar>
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
      `      <header class="suite-bar"><alps-suite-bar home-only></alps-suite-bar></header>
      <main class="gate-main">
      <div class="gate">
      <div class="gate-body">
        \${this.icon ? html\`
          <div class="logo-container">
            \${renderIcon(this.icon)}
          </div>
        \` : ''}`,
    );
    out = replaceOnce(out, "        <slot></slot>\n      </div>", "        <slot></slot>\n      </div>\n      </div>\n      </main>");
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

// Before the app's own modules, so the first component to render already has the rule.
const patchEntry = (alpsDir) =>
  rewrite(alpsDir, "frontend/src/main.ts", (text) => `import './components/suite-controls';\n${text}`);

const patchNoscript = (alpsDir, title) =>
  rewrite(alpsDir, "frontend/index.html", (text) =>
    replaceOnce(text, "Alps Webmail requires JavaScript", `${title} requires JavaScript`),
  );

// The popup's panel, and the rows every menu draws with popupStyles.
const patchPopup = (alpsDir) =>
  rewrite(alpsDir, `${COMPONENTS}/alps-popup.ts`, (text) => {
    const rows = replaceOnce(text, "    margin: 4px 0;\n  }\n`;", "    margin: 4px 0;\n  }\n  ${suiteItemStyles}\n`;");
    const tail = "      border-color: transparent var(--bg-primary, #ffffff) transparent transparent;\n    }\n";
    const out = addStyles(rows, tail, "suitePanelStyles", "./suite-app-styles");
    return withImport(out, "suiteItemStyles", "./suite-app-styles");
  });

const patchButton = (alpsDir) =>
  rewrite(alpsDir, `${COMPONENTS}/alps-button.ts`, (text) =>
    addStyles(text, "      white-space: nowrap;\n    }", "suiteButtonStyles", "./suite-app-styles"),
  );

const SOURCE_TRIGGER = `<alps-icon-btn
            slot="trigger"
            .icon=\${'dotsThreeVertical'}
            title=\${notice
              ? this.i18nStore?.t('userMenu.profileOptionsNotice', { notice })
              : this.i18nStore?.t('userMenu.profileOptions')}
          ></alps-icon-btn>`;

// The account button is the kit's initials button, and the panel opens with who is signed in.
const SUITE_TRIGGER = `<button
            type="button"
            class="suite-avatar"
            slot="trigger"
            title=\${notice
              ? this.i18nStore?.t('userMenu.profileOptionsNotice', { notice })
              : this.i18nStore?.t('userMenu.profileOptions')}
            aria-label=\${notice
              ? this.i18nStore?.t('userMenu.profileOptionsNotice', { notice })
              : this.i18nStore?.t('userMenu.profileOptions')}
          >\${Array.from((this.username || displayName).split('@')[0]).slice(0, 2).join('')}</button>
          <div class="menu-identity">
            <span class="menu-identity-name"><bdi>\${displayName}</bdi></span>
            \${displayName !== this.username ? html\`<span class="menu-identity-detail"><bdi dir="ltr">\${this.username}</bdi></span>\` : ''}
          </div>`;

const patchUserMenu = (alpsDir) =>
  rewrite(alpsDir, `${COMPONENTS}/user-profile-menu.ts`, (text) => {
    let out = replaceOnce(text, SOURCE_TRIGGER, SUITE_TRIGGER);
    out = replaceOnce(
      out,
      `this.shadowRoot?.querySelector('alps-icon-btn[slot="trigger"]')
      ?.shadowRoot?.querySelector<HTMLButtonElement>('button')?.focus();`,
      `this.shadowRoot?.querySelector<HTMLButtonElement>('button[slot="trigger"]')?.focus();`,
    );
    return addStyles(out, "      .user-info {\n        gap: 0;\n      }\n    }", "suiteUserMenuStyles", "./suite-app-styles");
  });

const patchSidebarWidth = (alpsDir) =>
  rewrite(alpsDir, "frontend/src/pages/mailbox-page.ts", (text) =>
    replaceOnce(text, "const SIDEBAR_WIDTH_DEFAULT = 250;", "const SIDEBAR_WIDTH_DEFAULT = 256;"),
  );

const NAV_STYLES = "../../../frontend/src/components/suite-nav-styles";

// Every sidebar list: the file, what its styles end with, and the row styles it takes.
const SIDEBARS = [
  [`${COMPONENTS}/folder-list.ts`, "    .dropdown-item.submenu-trigger .caret-icon svg {\n      width: 12px;\n      height: 12px;\n    }", "suiteFolderStyles", "./suite-nav-styles"],
  [`${COMPONENTS}/alps-category-item.ts`, "      text-overflow: ellipsis;\n      white-space: nowrap;\n    }", "suiteSectionStyles", "./suite-nav-styles"],
  ["plugins/carddav/frontend/contacts-categories.ts", "      fill: currentColor;\n    }", "suiteCategoryStyles", NAV_STYLES],
  ["plugins/caldav/frontend/tasks-page.ts", "                .toolbar h2 {\n                    font-size: 18px;\n                }\n            }", "suiteTaskStyles", NAV_STYLES, "\n        `,\n    ];"],
  ["plugins/caldav/frontend/calendar-page.ts", "            overflow: hidden;\n            position: relative;\n        }", "suiteCalendarStyles", NAV_STYLES, "\n    `];"],
];

const patchSidebars = (alpsDir) => {
  for (const [file, tail, name, from, close] of SIDEBARS) {
    rewrite(alpsDir, file, (text) => addStyles(text, tail, name, from, close));
  }
};

// `escapedTitle` is the title as it may be placed in HTML.
export const patchSuite = (alpsDir, inputsDir, suite, title, escapedTitle) => {
  const kit = readKit(inputsDir);
  addSources(alpsDir, inputsDir, suite, title, kit);
  patchIndexCss(alpsDir, inputsDir, kit);
  patchEntry(alpsDir);
  patchAppHeader(alpsDir);
  patchAlpsHeader(alpsDir);
  patchAuthCard(alpsDir);
  patchLoginStyles(alpsDir);
  patchPopup(alpsDir);
  patchButton(alpsDir);
  patchUserMenu(alpsDir);
  patchSidebarWidth(alpsDir);
  patchSidebars(alpsDir);
  patchNoscript(alpsDir, escapedTitle);
};
