// Replaces Alps's sign-in form with single sign-on. The login route sends the visitor
// to /sso/start; after a deliberate sign-out it shows a "Signed out" view with links
// to sign in again and back to the portal. `#/login?password` still shows the stock
// form as a break-glass way in.
//
// With a suite in settings.json, Sign Out goes to the suite's `#/sign-out` instead, so the
// view is left for the idle sign-out, and its link back leads to the suite's home.
import { PatchError, readSettings, replaceOnce, rewrite, run } from "./lib/edit.mjs";
import { readSuite } from "./lib/suite.mjs";

const NOTICE_IMPORT = "import { takeLoginNotice, type LoginNotice } from '../utils/login-notice';";
const RENDER_HEAD = "  render() {\n    return html`\n      <alps-auth-card\n        branded";
const STYLE_ANCHOR = "    @keyframes shake {";

const portalUrl = (settings) => {
  const url = settings.portal_url;
  if (typeof url !== "string" || !/^https:\/\/[^\s'"`<>\\]+$/.test(url)) {
    throw new PatchError("settings.json: portal_url must be an https URL");
  }
  return url;
};

// The notices a deliberate sign-out leaves, including the idle sign-out. An expiry
// goes straight back through single sign-on.
const noticeSource = (url) => `import { takeLoginNotice as takeStoredNotice, type LoginNotice } from '../utils/login-notice';

const SSO_SIGNED_OUT: string[] = ['signedOut', 'signedOutDraftsKept', 'inactivitySignedOut', 'inactivitySignedOutDraftsKept'];
const SSO_PORTAL_URL = ${JSON.stringify(url)};
const ssoPasswordForm = () => window.location.hash.includes('?password');

function takeLoginNotice(): LoginNotice | null {
  const notice = takeStoredNotice();
  if (!ssoPasswordForm() && !SSO_SIGNED_OUT.includes(notice ?? '')) window.location.replace('/sso/start');
  return notice;
}`;

const STOCK_CARD = `<alps-auth-card branded title="Signed out">`;
const SUITE_CARD = `<alps-auth-card
        title="Signed out"
        subtitle=\${this.i18nStore?.t(\`login.\${this.notice}\`) ?? ''}>`;

const signedOutView = (card) => `  private ssoSignedOut() {
    if (ssoPasswordForm() || !SSO_SIGNED_OUT.includes(this.notice ?? '')) return null;
    return html\`
      ${card}
        <div class="sso-actions">
          <a class="sso-primary" href="/sso/start">Sign in again</a>
          <a class="sso-secondary" href=\${SSO_PORTAL_URL}>Back to the portal</a>
        </div>
      </alps-auth-card>
    \`;
  }

  render() {
    const signedOut = this.ssoSignedOut();
    if (signedOut) return signedOut;
    return html\`
      <alps-auth-card
        branded`;

const styles = `    .sso-actions {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin-top: 24px;
    }

    .sso-actions a {
      display: block;
      padding: 8px 12px;
      border-radius: var(--btn-radius, var(--radius-md, 6px));
      text-align: center;
      text-decoration: none;
      font-size: 14px;
    }

    .sso-primary {
      background: var(--accent-fill, var(--accent-color, #2563eb));
      border: 1px solid var(--accent-fill-border, transparent);
      color: var(--on-accent, #ffffff);
    }

    .sso-secondary {
      border: 1px solid var(--border-color, #e5e7eb);
      color: var(--accent-color, #2563eb);
    }

${STYLE_ANCHOR}`;

const suiteSignOut = (alpsDir, suiteUrl) => {
  rewrite(alpsDir, "frontend/src/components/alps-header.ts", (text) => {
    const out = replaceOnce(
      text,
      "import { setLoginNotice } from '../utils/login-notice';",
      "import { setLoginNotice, takeLoginNotice } from '../utils/login-notice';",
    );
    return replaceOnce(
      out,
      "window.location.hash = '#/login'; // Return to login page",
      `// The suite's sign-out ends single sign-on too. The notice is dropped so a
    // later visit does not show a stale card.
    takeLoginNotice();
    window.location.replace(${JSON.stringify(`${suiteUrl}#/sign-out`)});`,
    );
  });
};

run("patch-30-sso", (alpsDir, inputsDir) => {
  const settings = readSettings(inputsDir);
  const url = portalUrl(settings);
  const suite = readSuite(settings);
  rewrite(alpsDir, "frontend/src/pages/login-page.ts", (text) => {
    let out = replaceOnce(text, NOTICE_IMPORT, noticeSource(suite?.url ?? url));
    out = replaceOnce(out, RENDER_HEAD, signedOutView(suite ? SUITE_CARD : STOCK_CARD));
    return replaceOnce(out, STYLE_ANCHOR, styles);
  });
  if (suite) suiteSignOut(alpsDir, suite.url);
});
