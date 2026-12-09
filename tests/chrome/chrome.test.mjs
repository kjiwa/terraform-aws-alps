// Renders the webmail and the bridge's pages and asserts that named elements equal the
// suite kit's tokens, read from the rendered page, so the kit and the app cannot drift.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright";
import { FIXTURE_THEME } from "./fixture.mjs";
import { serve, USER } from "./serve.mjs";

const WIDTHS = [393, 1280];
const SCHEMES = ["light", "dark"];
const TOLERANCE = 0.51;
const SIGNED_OUT = "inactivitySignedOut";
const TABS = ["Messages", "Contacts", "Calendar", "Tasks", "DMARC"];

let server;
let browser;

before(async () => {
  server = await serve();
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

// `heard` collects the console's messages from before the page loads.
async function open({ width, scheme, path, ready, signedIn = false, notice, heard, prepare }) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, locale: "en-US", reducedMotion: "reduce" });
  if (signedIn) await context.addCookies([{ name: "alps_logged_in", value: "1", url: server.url }]);
  if (notice) await context.addInitScript((value) => sessionStorage.setItem("alps-login-notice", value), notice);
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  if (heard) page.on("console", (message) => heard.push(message.text()));
  await prepare?.(page);
  await page.goto(`${server.url}${path}`);
  await page.waitForSelector(ready);
  await page.evaluate(() => document.fonts.ready);
  return page;
}

const mailbox = (options) => open({ ...options, path: "/#/mailbox/INBOX", ready: "alps-header .suite-switch", signedIn: true });
const signedOut = (options) => open({ ...options, path: "/#/login", ready: "alps-auth-card .sso-primary", notice: SIGNED_OUT });
const bridge = (options, name) => open({ ...options, path: `/bridge/${name}`, ready: ".gate" });

// Resolves a kit expression, such as "calc(var(--bar) + 1px)", to pixels in the page.
const px = (page, expression) =>
  page.evaluate((value) => {
    const probe = document.createElement("div");
    probe.style.cssText = `position:absolute;visibility:hidden;width:${value}`;
    document.body.append(probe);
    const width = probe.getBoundingClientRect().width;
    probe.remove();
    return width;
  }, expression);

const token = (page, name) => page.evaluate((key) => getComputedStyle(document.documentElement).getPropertyValue(key).trim(), name);

// The computed value of a property when it is set to a token, for comparison with an element's.
const resolved = (page, property, expression) =>
  page.evaluate(([name, value]) => {
    const probe = document.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden";
    probe.style[name] = value;
    document.body.append(probe);
    const result = getComputedStyle(probe)[name];
    probe.remove();
    return result;
  }, [property, expression]);

const rect = (page, selector) =>
  page.locator(selector).first().evaluate((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x, y, width, height };
  });

const style = (page, selector, property) => page.locator(selector).first().evaluate((node, name) => getComputedStyle(node)[name], property);

function near(actual, expected, message) {
  assert.ok(Math.abs(actual - expected) <= TOLERANCE, `${message}: ${actual} is not ${expected}`);
}

async function assertToken(page, property, selector, expression) {
  assert.equal(await style(page, selector, property), await resolved(page, property, expression), `${selector} ${property} is ${expression}`);
}

async function assertBarHeight(page, selector) {
  near((await rect(page, selector)).height, await px(page, "calc(var(--bar) + 1px)"), `${selector} height includes its border`);
}

const texts = (page, selector) => page.locator(selector).evaluateAll((nodes) => nodes.map((node) => node.textContent.trim()));

// The runs of visible text under an element, through shadow roots and slots, that are not
// set in the page's body font. A heading takes the display font instead.
const fontScan = (page, selector) =>
  page.locator(selector).first().evaluate((root) => {
    const probe = document.createElement("div");
    probe.style.fontFamily = "var(--font-heading)";
    document.body.append(probe);
    const display = getComputedStyle(probe).fontFamily;
    probe.remove();
    const body = getComputedStyle(document.body).fontFamily;
    const strays = [];
    let seen = 0;
    const shown = (node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()].some((box) => box.width > 1 && box.height > 1);
    };
    const check = (element, text) => {
      seen += 1;
      const expected = element.closest("h1, h2, h3, h4, h5, h6") ? display : body;
      const actual = getComputedStyle(element).fontFamily;
      const name = `${element.getRootNode().host?.localName ?? "document"} ${element.localName}.${element.className}`;
      if (actual !== expected) strays.push(`${name} "${text.slice(0, 30)}": ${actual}`);
    };
    const children = (element) => {
      if (element.shadowRoot) return element.shadowRoot.childNodes;
      const assigned = element.localName === "slot" ? element.assignedNodes() : [];
      return assigned.length > 0 ? assigned : element.childNodes;
    };
    const walk = (node, parent) => {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.textContent.trim() && getComputedStyle(parent).visibility === "visible" && shown(node)) check(parent, node.textContent.trim());
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || ["style", "script", "svg", "option"].includes(node.localName)) return;
      if (node.localName === "select" || node.localName === "textarea" || (node.localName === "input" && !["checkbox", "radio", "hidden"].includes(node.type))) {
        if (node.getClientRects().length > 0) check(node, node.value || node.placeholder || node.localName);
        return;
      }
      for (const child of children(node)) walk(child, node);
    };
    walk(root, root.parentElement ?? root);
    return { seen, strays };
  });

async function strayFonts(page, selector) {
  const { seen, strays } = await fontScan(page, selector);
  assert.ok(seen > 0, `${selector} shows text`);
  return strays;
}

// Every form control in the document and its shadow roots that is left in the font the
// browser gives its element, which a shadow root without styles shows. `hosts` names the
// components whose controls were looked at.
const controlScan = (page) =>
  page.evaluate(() => {
    const host = document.createElement("div");
    const bare = host.attachShadow({ mode: "open" });
    document.body.append(host);
    const fallback = Object.fromEntries(
      ["button", "input", "select", "textarea"].map((tag) => [tag, getComputedStyle(bare.appendChild(document.createElement(tag))).fontFamily]),
    );
    host.remove();
    const strays = [];
    const hosts = new Set();
    const walk = (root) => {
      const owner = root.host?.localName ?? "document";
      for (const element of root.querySelectorAll("*")) {
        if (element.localName in fallback) {
          hosts.add(owner);
          if (!element.style.fontFamily && getComputedStyle(element).fontFamily === fallback[element.localName]) {
            strays.push(`${owner} ${element.localName}.${element.className} "${(element.placeholder || element.textContent).trim().slice(0, 30)}"`);
          }
        }
        if (element.shadowRoot) walk(element.shadowRoot);
      }
    };
    walk(document);
    return { strays, hosts: [...hosts] };
  });

async function openAccountPanel(page) {
  await page.locator("user-profile-menu .suite-avatar").click();
  const panel = "user-profile-menu alps-popup .popup-content";
  await page.locator(panel).waitFor({ state: "visible" });
  return panel;
}

async function openFolderMenu(page) {
  if (page.viewportSize().width < 768) await page.locator("alps-header alps-icon-btn[icon=sidebar]").click();
  const row = page.locator("alps-folder-list .folder-item", { hasText: "Projects" });
  await row.hover();
  await row.locator("alps-icon-btn.kebab-btn").click();
  const panel = "alps-folder-list .folder-actions alps-popup[open] .popup-content";
  await page.locator(panel).first().waitFor({ state: "visible" });
  return panel;
}

// Every section of the settings window in turn; a phone goes back to the list between them.
async function eachSettingsSection(page, visit) {
  await openAccountPanel(page);
  await page.locator("user-profile-menu .dropdown-item", { hasText: "Settings" }).click();
  const frame = "settings-window .window-frame";
  await page.locator(`${frame} alps-category-item`).first().waitFor();
  const sections = await page.locator(`${frame} alps-category-item`).count();
  for (let index = 0; index < sections; index += 1) {
    const item = page.locator(`${frame} alps-category-item`).nth(index);
    const label = (await item.innerText()).trim();
    await item.click();
    await page.locator(`${frame} .category-title`, { hasText: label }).waitFor();
    await page.waitForLoadState("networkidle");
    await visit(frame, index);
    if (page.viewportSize().width <= 768) await page.locator(`${frame} .back-to-sections`).click();
  }
}

// The sidebar of each section, a current row and another, and how to know it is drawn.
const SIDEBARS = [
  { view: "mailbox/INBOX", current: '.folder-item[title="Inbox"]', other: '.folder-item[title="Drafts"]' },
  { view: "contacts", current: ".category-item >> nth=0", other: ".category-item >> nth=1" },
  { view: "tasks", current: 'button.nav-item[data-list="all"]', other: 'button.nav-item[data-list="today"]' },
];
const CALENDAR_ROW = ".calendar-item";

// On a phone the sidebar is a drawer.
async function openSidebar(page, view, ready) {
  if (!page.url().endsWith(`#/${view}`)) await page.goto(`${server.url}/#/${view}`);
  if (page.viewportSize().width < 768) await page.locator("alps-header alps-icon-btn[icon=sidebar]:visible").click();
  await page.locator(ready).first().waitFor();
}

async function assertNavBox(page, selector) {
  await assertToken(page, "borderTopLeftRadius", selector, "var(--radius)");
  await assertToken(page, "borderTopRightRadius", selector, "var(--radius)");
  await assertToken(page, "paddingLeft", selector, "var(--space-2)");
  await assertToken(page, "paddingRight", selector, "var(--space-2)");
  await assertToken(page, "marginBottom", selector, "var(--space-1)");
  assert.equal(await style(page, selector, "boxShadow"), "none", `${selector} casts no shadow`);
  const height = (await rect(page, selector)).height;
  assert.ok(height >= (await px(page, "var(--target)")) - TOLERANCE, `${selector} is a target tall, not ${height}`);
}

async function assertNavRow(page, selector, current) {
  await assertToken(page, "backgroundColor", selector, current ? "var(--nav-current)" : "transparent");
  await assertToken(page, "color", selector, current ? "var(--nav-current-text)" : "var(--text)");
  assert.equal(await style(page, selector, "fontWeight"), current ? "600" : "400", `${selector} weight`);
  await assertToken(page, "fontSize", selector, "var(--text-control)");
  await assertNavBox(page, selector);
}

// Reduced motion leaves every property a transition of a few microseconds, which a
// computed style read before the next frame still shows at its start.
const settle = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

async function assertHover(page, selector) {
  await page.locator(selector).first().hover();
  await settle(page);
  await assertToken(page, "backgroundColor", selector, "var(--nav-hover)");
}

// The ring sits inside the row, where a scrolling sidebar cannot clip it. A key press
// first, so that the browser draws the focus it is then given.
async function assertRing(page, row, control = row) {
  await page.keyboard.press("Shift");
  await page.locator(control).first().focus();
  await settle(page);
  assert.equal(await style(page, row, "outlineStyle"), "solid", `${row} shows a ring`);
  assert.equal(await style(page, row, "outlineWidth"), "3px");
  assert.equal(await style(page, row, "outlineOffset"), "-3px");
  await assertToken(page, "outlineColor", row, "var(--focus)");
}

// The WCAG ratio of an element's text to what is painted behind it, each fill composited
// from the document down, whatever colour space it is written in.
const contrast = (page, selector) =>
  page.locator(selector).first().evaluate((node) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const draw = canvas.getContext("2d", { willReadFrequently: true });
    const paint = (color) => {
      draw.fillStyle = color;
      draw.fillRect(0, 0, 1, 1);
    };
    const luminance = () => {
      const [r, g, b] = [...draw.getImageData(0, 0, 1, 1).data].map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const fills = [];
    for (let element = node; element; element = element.parentElement ?? element.getRootNode().host) {
      fills.unshift(getComputedStyle(element).backgroundColor);
    }
    paint("#ffffff");
    fills.forEach(paint);
    const behind = luminance();
    paint(getComputedStyle(node).color);
    const text = luminance();
    return (Math.max(text, behind) + 0.05) / (Math.min(text, behind) + 0.05);
  });

const themeColor = (name, scheme) =>
  FIXTURE_THEME.match(new RegExp(`--${name}: light-dark\\((#\\w+), (#\\w+)\\)`))[scheme === "light" ? 1 : 2];

async function assertGatePage(page, bar) {
  await assertBarHeight(page, bar);
  assert.equal(await page.locator(`${bar} .suite-home`).count(), 1, "the bar holds the home link");
  assert.equal(await page.locator(`${bar} .suite-switch, ${bar} .suite-avatar, ${bar} .suite-links`).count(), 0, "and nothing else");
  await assertToken(page, "backgroundColor", bar, "var(--surface)");
  const gate = await rect(page, ".gate");
  const width = await px(page, "var(--gate-width)");
  assert.ok(gate.width <= width + TOLERANCE, `the card is at most ${width} wide, not ${gate.width}`);
  if (page.viewportSize().width > 600) near(gate.width, width, "the card is the gate width");
  assert.equal(await style(page, ".gate", "borderTopWidth"), "1px");
  await assertToken(page, "borderTopLeftRadius", ".gate", "var(--radius)");
  await assertToken(page, "backgroundColor", ".gate", "var(--surface)");
}

for (const width of [320, 360, 393, 480]) {
  for (const label of ["Mail", "Correspondence and more"]) {
    test(`at ${width}px the header's parts keep apart with the app called ${label}`, async () => {
      const page = await mailbox({ width, scheme: "light" });
      await page.locator("alps-suite-bar .suite-switch .menu-text").evaluate((node, text) => { node.textContent = text; }, label);
      const [bar, search, account] = await Promise.all(["alps-suite-bar", "alps-header .center-section", "alps-header .right-section"].map((selector) => rect(page, selector)));
      const gap = await px(page, "var(--space-2)");
      assert.ok(bar.x + bar.width + gap <= search.x + TOLERANCE, `the switcher ends at ${bar.x + bar.width}, the search box starts at ${search.x}`);
      assert.ok(search.width >= 96, `the search box is ${search.width} wide`);
      assert.ok(search.x + search.width + gap <= account.x + TOLERANCE, "the search box ends before the account button");
      assert.ok(account.x + account.width <= width, "the account button is on the page");
      const button = await rect(page, "alps-suite-bar .suite-switch");
      assert.ok(button.x + button.width <= bar.x + bar.width + TOLERANCE, "the switcher stays inside the bar");
      const home = (await rect(page, "alps-suite-bar .suite-home")).width;
      if (width < 384) assert.equal(home, 0, "below 24rem the switcher's menu is the way home");
      else assert.ok(home >= (await px(page, "var(--target)")) - TOLERANCE, "the home link shows");
    });
  }
}

test("a screen without hover gets no row hover", async () => {
  const context = await browser.newContext({ viewport: { width: 393, height: 900 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  await context.addCookies([{ name: "alps_logged_in", value: "1", url: server.url }]);
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  await page.goto(`${server.url}/#/mailbox/INBOX`);
  const row = '.folder-item[title="Drafts"]';
  await openSidebar(page, "mailbox/INBOX", row);
  assert.equal(await page.evaluate(() => matchMedia("(hover: none)").matches), true, "the context has no hover");
  await page.locator(row).first().hover();
  await settle(page);
  await assertToken(page, "backgroundColor", row, "transparent");
});

test("no form control is left in the browser's font", async () => {
  const page = await mailbox({ width: 1280, scheme: "light" });
  const strays = new Set();
  // `owner` is a component of the surface, so a surface that did not render fails.
  const look = async (owner) => {
    const found = await controlScan(page);
    assert.ok(found.hosts.includes(owner), `${owner} has controls on show, among ${found.hosts}`);
    for (const stray of found.strays) strays.add(stray);
  };
  const visit = async (view, ready) => {
    await page.goto(`${server.url}/#/${view}`);
    await page.locator(ready).first().waitFor();
  };

  await look("alps-input");
  await page.getByText("Lunch on Thursday?").first().click();
  const picker = "alps-folder-selector-popup.desktop-only";
  await page.locator(`${picker} alps-icon-btn`).click();
  await page.locator(`${picker} input.search-input`).waitFor();
  await look("alps-folder-selector-popup");
  await page.keyboard.press("Escape");
  await page.locator("alps-create-button").first().click();
  await page.locator("alps-message-composer").waitFor();
  await look("alps-message-composer");
  await page.locator("alps-emoji-selector-popup alps-icon-btn").click();
  await page.locator("unicode-emoji-picker input.search-input").waitFor({ state: "attached" });
  await look("unicode-emoji-picker");
  await page.keyboard.press("Escape");
  await page.locator("alps-floating-composer alps-icon-btn[icon=x]").first().click();

  await visit("contacts", "alps-contacts-list");
  await page.locator("alps-create-button").first().click();
  await page.locator("alps-contact-view .add-field-btn").first().waitFor();
  await look("alps-contact-view");
  await visit("calendar", "alps-create-button");
  await page.locator("alps-create-button").first().click();
  await page.locator("calendar-event-modal input").first().waitFor();
  await look("calendar-event-modal");
  await visit("tasks", "alps-create-button");
  await page.locator("alps-create-button").first().click();
  await page.locator("task-modal input").first().waitFor();
  await look("task-modal");

  await visit("mailbox/INBOX", "alps-header .suite-switch");
  await eachSettingsSection(page, () => look("alps-icon-btn"));

  assert.deepEqual([...strays], [], "every control takes a font from the page");
});

for (const width of WIDTHS) {
  for (const scheme of SCHEMES) {
    describe(`${width}px ${scheme}`, () => {
      const view = { width, scheme };

      test("the kit declares its scale", async () => {
        const page = await mailbox(view);
        for (const name of ["--space-3", "--text-md", "--text-sm", "--radius", "--mark", "--bar", "--target", "--menu-width", "--gate-width", "--sidebar", "--control", "--text-control", "--nav-hover", "--nav-current", "--nav-current-text"]) {
          assert.notEqual(await token(page, name), "", `${name} is declared`);
        }
        assert.equal(await token(page, "--sidebar"), "16rem");
        assert.equal(await token(page, "--control"), "2rem");
      });

      test("the header matches the kit", async () => {
        const page = await mailbox(view);
        await assertBarHeight(page, "alps-header");
        for (const side of ["paddingLeft", "paddingRight"]) {
          near(parseFloat(await style(page, "alps-header .header-container", side)), await px(page, "var(--space-3)"), `header ${side}`);
        }
        const mark = await rect(page, "alps-suite-bar .suite-mark");
        near(mark.width, await px(page, "var(--mark)"), "mark width");
        near(mark.height, await px(page, "var(--mark)"), "mark height");
        await assertToken(page, "fontSize", "alps-suite-bar .suite-name", "var(--text-md)");
        assert.equal(await style(page, "alps-suite-bar .suite-name", "fontWeight"), "700");
        await assertToken(page, "backgroundColor", "alps-header", "var(--surface)");
        await assertToken(page, "backgroundColor", "body", "var(--bg)");
      });

      test("the switcher is one button that names this app, and its menu lists the suite", async () => {
        const page = await mailbox(view);
        const button = "alps-suite-bar .suite-switch";
        assert.equal((await page.locator(button).innerText()).trim(), "Mail");
        await assertToken(page, "minHeight", button, "var(--target)");
        near((await rect(page, button)).height, await px(page, "var(--target)"), "switcher height");
        assert.equal(await page.locator("alps-suite-bar .suite-links, alps-suite-bar a.navlink").count(), 0, "no inline links");
        await page.locator(button).click();
        const panel = "alps-suite-bar alps-popup .popup-content";
        await page.locator(panel).waitFor({ state: "visible" });
        near((await rect(page, panel)).width, await px(page, "var(--menu-width)"), "switcher panel width");
        assert.deepEqual(await texts(page, "alps-suite-bar .dropdown-item"), ["Home", "Docs", "Mail", "Files"]);
        assert.equal(await page.locator('alps-suite-bar .dropdown-item[aria-current="page"]').innerText(), "Mail");
        assert.equal(await page.locator("alps-suite-bar .dropdown-item[aria-current]").count(), 1);
      });

      test("the section tabs follow the kit's links", async () => {
        const page = await mailbox(view);
        if (width < 768) {
          assert.equal(await page.locator("app-header .nav-tab").count(), 0, "a phone has no tabs");
          return;
        }
        assert.deepEqual(await texts(page, "app-header .nav-tab"), TABS);
        for (const [index] of TABS.entries()) {
          const tab = `app-header li:nth-child(${index + 1}) .nav-tab`;
          await assertToken(page, "fontSize", tab, "var(--text-md)");
          await assertToken(page, "color", tab, "var(--text)");
          assert.equal(await style(page, tab, "borderBottomWidth"), "3px");
          assert.ok((await rect(page, tab)).height >= (await px(page, "var(--target)")) - TOLERANCE, "tab is a target tall");
        }
        await assertToken(page, "borderBottomColor", 'app-header .nav-tab[aria-current="page"]', "var(--accent)");
        assert.equal(await style(page, 'app-header .nav-tab[aria-current="page"]', "fontWeight"), "700");
        assert.equal(await style(page, "app-header li:nth-child(2) .nav-tab", "borderBottomColor"), "rgba(0, 0, 0, 0)");
      });

      test("the search box keeps room", async () => {
        const page = await mailbox(view);
        assert.ok((await rect(page, "alps-header .center-section")).width >= 96, "the search box is at least 96px wide");
        const name = (await rect(page, "alps-suite-bar .suite-name")).width;
        if (view.width < 480) {
          assert.equal(name, 1, "a phone's bar shows the mark without the wordmark");
          const search = (await rect(page, "alps-header .center-section")).width;
          assert.ok(search >= 112, `which leaves the search box 7rem, not ${search}`);
        } else {
          assert.ok(name > 1, "the wordmark shows");
        }
      });

      test("the account button is initials, and the bar does not show the name", async () => {
        const page = await mailbox(view);
        const button = "user-profile-menu .suite-avatar";
        assert.equal((await page.locator(button).innerText()).trim(), USER.slice(0, 2).toUpperCase());
        const box = await rect(page, button);
        near(box.width, await px(page, "var(--target)"), "avatar width");
        near(box.height, await px(page, "var(--target)"), "avatar height");
        assert.equal(await style(page, button, "borderTopWidth"), "1px");
        await assertToken(page, "borderTopLeftRadius", button, "var(--radius)");
        for (const hidden of [".user-name-text", ".user-address-text", "alps-avatar"]) {
          assert.equal(await page.locator(`user-profile-menu ${hidden}`).first().isVisible(), false, `${hidden} is not in the bar`);
        }
        assert.ok(Boolean(await page.locator(button).getAttribute("aria-label")), "the button is named");
      });

      test("the menus are set in the body font", async () => {
        const page = await mailbox(view);
        assert.match(await style(page, "body", "fontFamily"), /monospace/, "the fixture's body font reached the page");
        const strays = await strayFonts(page, await openAccountPanel(page));
        await page.keyboard.press("Escape");
        await page.locator("alps-suite-bar .suite-switch").click();
        await page.locator("alps-suite-bar alps-popup .popup-content").waitFor({ state: "visible" });
        strays.push(...(await strayFonts(page, "alps-suite-bar alps-popup .popup-content")));
        await page.keyboard.press("Escape");
        strays.push(...(await strayFonts(page, await openFolderMenu(page))));
        assert.deepEqual(strays, [], "every menu is set in the body font");
      });

      test("every section of the settings window is set in the body font", async () => {
        const page = await mailbox(view);
        const strays = new Set();
        await eachSettingsSection(page, async (frame) => {
          for (const stray of await strayFonts(page, frame)) strays.add(stray);
        });
        assert.deepEqual([...strays], [], "every section is set in the body font");
      });

      test("the account panel opens with the identity", async () => {
        const page = await mailbox(view);
        await page.locator("user-profile-menu .suite-avatar").click();
        const panel = "user-profile-menu alps-popup .popup-content";
        await page.locator(panel).waitFor({ state: "visible" });
        near((await rect(page, panel)).width, await px(page, "var(--menu-width)"), "panel width");
        assert.equal(await style(page, panel, "borderTopWidth"), "1px");
        assert.equal(await style(page, panel, "boxShadow"), "none");
        await assertToken(page, "borderTopLeftRadius", panel, "var(--radius)");
        await assertToken(page, "backgroundColor", panel, "var(--surface)");
        const identity = await rect(page, "user-profile-menu .menu-identity");
        assert.ok(identity.y < (await rect(page, "user-profile-menu .dropdown-item")).y, "the identity row is first");
        assert.match(await page.locator("user-profile-menu .menu-identity").innerText(), new RegExp(USER.slice(0, 12)));
        const items = page.locator("user-profile-menu .dropdown-item");
        assert.ok((await items.count()) >= 3);
        for (const index of await items.evaluateAll((nodes) => nodes.map((_, at) => at))) {
          const item = `user-profile-menu .dropdown-item >> nth=${index}`;
          assert.ok((await rect(page, item)).height >= (await px(page, "var(--target)")) - TOLERANCE, `item ${index} is a target tall`);
          await assertToken(page, "fontSize", item, "var(--text-control)");
          await assertToken(page, "borderTopLeftRadius", item, "var(--radius)");
        }
      });

      test("a primary button takes the kit's text size, radius and height", async () => {
        const page = await mailbox(view);
        const button = 'alps-button[variant="primary"] button';
        await assertToken(page, "fontSize", button, "var(--text-control)");
        await assertToken(page, "borderTopLeftRadius", button, "var(--radius)");
        assert.ok((await rect(page, button)).height >= (await px(page, "var(--control)")) - TOLERANCE, "at least --control tall");
      });

      test("the sidebar is the kit's width, with a rule at its edge", async () => {
        const page = await mailbox(view);
        if (width < 768) return;
        near((await rect(page, "alps-sidebar.desktop-sidebar")).width, await px(page, "var(--sidebar)"), "sidebar width");
        const edge = "alps-sidebar.desktop-sidebar .sidebar";
        assert.equal(await style(page, edge, "borderInlineEndWidth"), "1px");
        await assertToken(page, "borderInlineEndColor", edge, "var(--border)");
      });

      test("the sidebar row colours are mixed from the theme", async () => {
        const page = await mailbox(view);
        const [bg, text, accent] = ["bg", "text", "accent"].map((name) => themeColor(name, scheme));
        for (const [name, mix] of [
          ["--nav-hover", `color-mix(in srgb, ${text} 7%, transparent)`],
          ["--nav-current", `color-mix(in srgb, ${accent} 14%, ${bg})`],
          ["--nav-current-text", `color-mix(in srgb, ${accent} 80%, ${text})`],
        ]) {
          assert.equal(await resolved(page, "backgroundColor", `var(${name})`), await resolved(page, "backgroundColor", mix), name);
        }
      });

      for (const { view: section, current, other } of SIDEBARS) {
        test(`the ${section} sidebar's rows are the kit's`, async () => {
          const page = await mailbox(view);
          await openSidebar(page, section, current);
          await assertNavRow(page, current, true);
          await assertNavRow(page, other, false);
          await assertHover(page, other);
          await page.locator(current).first().hover();
          await settle(page);
          await assertNavRow(page, current, true);
        });
      }

      test("the count on the current row is legible", async () => {
        const page = await mailbox(view);
        await openSidebar(page, "mailbox/INBOX", '.folder-item[title="Inbox"]');
        const folder = await contrast(page, '.folder-item[title="Inbox"] .folder-badge');
        assert.ok(folder >= 4.5, `the folder's count is ${folder.toFixed(2)}:1`);
        const other = await mailbox(view);
        await openSidebar(other, "contacts", ".category-item");
        await other.locator(".category-control >> nth=1").click();
        if (width < 768) await other.locator("alps-header alps-icon-btn[icon=sidebar]:visible").click();
        await other.locator(".category-item.active .category-badge").waitFor();
        await settle(other);
        const category = await contrast(other, ".category-item.active .category-badge");
        assert.ok(category >= 4.5, `the category's count is ${category.toFixed(2)}:1`);
        const third = await mailbox(view);
        const count = 'button.nav-item[data-list="all"] .count';
        await openSidebar(third, "tasks", count);
        await assertToken(third, "color", count, "var(--nav-current-text)");
        const task = await contrast(third, count);
        assert.ok(task >= 4.5, `the task list's count is ${task.toFixed(2)}:1`);
      });

      test("a task list's row is a sidebar row", async () => {
        const page = await mailbox(view);
        await openSidebar(page, "tasks", "button.nav-item.task-list");
        await assertNavRow(page, "button.nav-item.task-list", false);
      });

      test("a calendar's row takes the sidebar row's box and hover", async () => {
        const page = await mailbox(view);
        await openSidebar(page, "calendar", CALENDAR_ROW);
        await assertNavBox(page, CALENDAR_ROW);
        await assertHover(page, CALENDAR_ROW);
        await assertRing(page, CALENDAR_ROW, `${CALENDAR_ROW} .calendar-control`);
        // At the default root size the kit's text and Alps's 14px agree. Without reduced
        // motion's transitions, which a change of root size sets off at every level.
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.evaluate(() => { document.documentElement.style.fontSize = "20px"; });
        await settle(page);
        await assertToken(page, "fontSize", `${CALENDAR_ROW} .calendar-control span`, "var(--text-control)");
      });

      test("every sidebar row shows the keyboard's ring", async () => {
        const page = await mailbox(view);
        await openSidebar(page, "mailbox/INBOX", '.folder-item[title="Drafts"]');
        await assertRing(page, '.folder-item[title="Drafts"]', '.folder-item[title="Drafts"] .folder-name');
        await assertRing(page, '.folder-item[title="Inbox"]', '.folder-item[title="Inbox"] .folder-name');
        await assertRing(page, "button.folder-item.more-row");
        const other = await mailbox(view);
        await openSidebar(other, "contacts", ".category-item");
        await assertRing(other, ".category-item >> nth=1", ".category-control >> nth=1");
        const third = await mailbox(view);
        await openSidebar(third, "tasks", "button.nav-item");
        await assertRing(third, 'button.nav-item[data-list="today"]');
      });

      test("nested folders keep their expander and are sidebar rows", async () => {
        const page = await mailbox(view);
        const parent = '.folder-item[title^="Projects"]';
        await openSidebar(page, "mailbox/INBOX", parent);
        const toggle = `${parent} .folder-toggle-btn`;
        const child = '.folder-item[title="Planting plan"]';
        await page.locator(toggle).click();
        await page.locator(child).waitFor();
        await assertNavRow(page, child, false);
        const [row, button] = [await rect(page, parent), await rect(page, toggle)];
        assert.ok(button.x >= row.x && button.y >= row.y && button.y + button.height <= row.y + row.height, "the expander is inside its row");
        near(button.width, 30, "the expander keeps its width");
        assert.ok((await rect(page, child)).x > row.x, "a child is indented");
        await page.locator(`${child} .folder-toggle-btn`).click();
        await page.locator('.folder-item[title="Seed orders"]').waitFor();
        await page.locator(toggle).click();
        await page.locator(child).waitFor({ state: "detached" });
        await page.locator("button.folder-item.more-row").click();
        await assertNavRow(page, '.folder-item[title="Old mailing lists"]', false);
        // More is a control rather than a folder, and keeps its muted text.
        const more = "button.folder-item.more-row";
        await assertNavBox(page, more);
        await assertToken(page, "fontSize", more, "var(--text-control)");
        await assertToken(page, "color", more, "var(--muted)");
      });

      test("the settings list's rows are the kit's", async () => {
        const page = await mailbox(view);
        const row = (id) => `settings-window alps-category-item[data-category="${id}"]`;
        const phone = width < 768;
        await openAccountPanel(page);
        await page.locator("user-profile-menu .dropdown-item", { hasText: "Settings" }).click();
        await page.locator(row("general")).waitFor();
        // Off the row that appeared under the pointer.
        await page.mouse.move(0, 0);
        await settle(page);
        await assertNavRow(page, row("general"), !phone);
        await assertNavRow(page, row("reading"), false);
        await assertHover(page, row("reading"));
        await assertRing(page, row("appearance"));
        await page.locator(row("reading")).click();
        if (phone) await page.locator("settings-window .back-to-sections").click();
        await page.mouse.move(0, 0);
        await settle(page);
        await assertNavRow(page, row("reading"), !phone);
        await assertNavRow(page, row("general"), false);
      });

      test("a collapsed sidebar shows each row's icon", async () => {
        if (width < 768) return;
        const page = await mailbox(view);
        for (const [section, icon] of [
          ["mailbox/INBOX", '.folder-item[title="Inbox"] .folder-icon'],
          ["contacts", ".category-icon .icon"],
          ["tasks", "button.nav-item svg"],
          ["calendar", ".calendar-checkbox"],
        ]) {
          await openSidebar(page, section, icon);
          const collapsed = page.locator("alps-sidebar[collapsed]:visible");
          if (!(await collapsed.count())) await page.locator("alps-sidebar:visible .collapse-btn").click();
          await collapsed.waitFor();
          await page.mouse.move(900, 600);
          await page.waitForTimeout(300);
          near((await rect(page, `${icon}:visible`)).x, 8, `${section}'s icon sits 8px inside the strip`);
        }
      });

      test("the signed-out card is a gate page", async () => {
        const page = await signedOut(view);
        await assertGatePage(page, "alps-auth-card .suite-bar");
        assert.ok((await rect(page, "alps-auth-card .sso-primary")).height >= (await px(page, "var(--target)")) - TOLERANCE);
        assert.ok((await rect(page, "alps-auth-card alps-suite-bar .suite-name")).width > 1, "a gate page keeps the wordmark");
      });

      for (const name of ["failure", "not-found"]) {
        test(`the bridge's ${name} page is a gate page`, async () => {
          const heard = [];
          const page = await bridge({ ...view, heard }, name);
          await assertGatePage(page, ".suite-bar");
          near((await rect(page, ".suite-mark")).width, await px(page, "var(--mark)"), "mark width");
          assert.ok((await page.locator(".suite-mark").evaluate((node) => node.naturalWidth)) > 0, "the icon loads under the page's policy");
          await assertToken(page, "backgroundColor", "body", "var(--bg)");
          assert.deepEqual(heard.filter((text) => /Content Security Policy|Refused/.test(text)), []);
        });
      }
    });
  }
}

const ALIAS = "seeds.k3x9q@example.test";
const MEMBER = "robin@example.test";
const DISPLAY_NAME = "Alex Gardener";
const isolated = (address) => `\u2066${address}\u2069`;

const envelopeAddress = (address) => {
  const [Mailbox, Host] = address.split("@");
  return { Name: "", Mailbox, Host };
};

// The inbox stands in for Sent: it is the one mailbox the fixture can open.
const markSent = (json) => {
  const mailboxes = [...(json.Mailboxes ?? []), json.Mailbox, json.Inbox].filter(Boolean);
  for (const mailbox of mailboxes) {
    if (mailbox.Mailbox === "INBOX") mailbox.Attrs = ["\\Sent"];
    else if (mailbox.Mailbox === "Sent") mailbox.Attrs = [];
  }
};

const SEND = "alps-floating-composer .send-actions alps-button[variant=primary]";

// Opens a reply to the second message, readdressed to `to`, optionally resent `from` or in a
// mailbox the server marks as `sent`, from an account with a display
// name and no saved identity.
async function replyTo(to, action, { from, sent } = {}) {
  const readdress = (message) => {
    if (message.UID !== "2") return;
    message.Envelope.To = to.map(envelopeAddress);
    if (from) message.Envelope.From = [envelopeAddress(from)];
  };
  const prepare = async (page) => {
    await page.route(/\/mailboxes\/INBOX(\/messages\/2)?(\?.*)?$/, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      for (const message of json.Messages ?? [json.Message]) readdress(message);
      if (sent) markSent(json);
      await route.fulfill({ response, json });
    });
    await page.route(/\/mailboxes(\?.*)?$/, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      if (sent) markSent(json);
      await route.fulfill({ response, json });
    });
    await page.route(/\/settings$/, (route) => route.fulfill({ json: { Settings: { from: DISPLAY_NAME } } }));
    await page.route(/\/messages$/, (route) => route.fulfill({ json: {} }));
  };
  const page = await mailbox({ width: 1280, scheme: "light", prepare });
  await page.getByText("Lunch on Thursday?").first().click();
  await page.locator("alps-message-reader .dropdown-item", { hasText: action }).first().dispatchEvent("click");
  await page.locator(SEND).waitFor();
  return page;
}

const SENDER = "alps-floating-composer select.sender-select";

const formFields = (request) =>
  Object.fromEntries([...(request.postData() ?? "").matchAll(/name="([^"]+)"\r\n\r\n([\s\S]*?)\r\n--/g)].map(([, name, value]) => [name, value]));

const isSend = (request) => request.method() === "POST" && /\/messages$/.test(request.url()) && !formFields(request).save_as_draft;

// The fields Send posts, once the time to undo it has passed.
async function send(page) {
  const posted = page.waitForRequest(isSend, { timeout: 20000 });
  await page.locator(SEND).click();
  return formFields(await posted);
}

describe("replying from an address that matches the reply-as pattern", () => {
  test("offers it without a display name and sends from it, addressing everyone else", async () => {
    const page = await replyTo([ALIAS, MEMBER], "Reply All");
    const selected = page.locator(`${SENDER} option:checked`);
    assert.equal(await selected.textContent(), isolated(ALIAS));
    assert.equal(await page.locator(`${SENDER} option`).count(), 2);
    const fields = await send(page);
    assert.equal(fields.from, ALIAS);
    assert.equal(fields.reply_to, undefined);
    assert.match(fields.to, /sender@example\.test/);
    assert.match(fields.to, new RegExp(MEMBER));
    assert.doesNotMatch(`${fields.to},${fields.cc}`, new RegExp(ALIAS));
  });

  test("keeps it on offer after the account is picked", async () => {
    const page = await replyTo([ALIAS], "Reply");
    await page.locator(SENDER).selectOption(USER);
    await page.locator(SENDER).selectOption(ALIAS);
    await page.locator(SENDER).selectOption(USER);
    assert.equal((await send(page)).from, undefined);
  });

  const THEIRS = "tools.p2m9x@example.test";

  for (const [name, to] of [["the account", [USER, MEMBER]], ["a list", ["list@lists.test"]]]) {
    test(`answers someone else's matching address, sent to ${name}, from the account and back to them`, async () => {
      const page = await replyTo(to, "Reply", { from: THEIRS });
      assert.equal(await page.locator(SENDER).count(), 0);
      const fields = await send(page);
      assert.equal(fields.from, undefined);
      assert.equal(fields.to, THEIRS);
    });
  }

  test("keeps someone else's matching address among the recipients when the account is one too", async () => {
    const page = await replyTo([THEIRS, USER], "Reply All");
    const fields = await send(page);
    assert.equal(fields.from, undefined);
    assert.match(`${fields.to},${fields.cc}`, new RegExp(THEIRS));
  });

  test("follows up on mail sent from a matching address from that address", async () => {
    const page = await replyTo([MEMBER], "Reply", { from: ALIAS, sent: true });
    assert.equal((await send(page)).from, ALIAS);
  });

  test("leaves a member's address that does not match alone", async () => {
    const page = await replyTo([MEMBER], "Reply");
    assert.equal(await page.locator(SENDER).count(), 0);
    assert.equal((await send(page)).from, undefined);
  });
});
