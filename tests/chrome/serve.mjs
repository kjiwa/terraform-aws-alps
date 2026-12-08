// Serves the frontend that build.sh built, with a stubbed Alps API, and the sign-in
// bridge's own pages as the bridge makes them. Run directly, it listens on $PORT.
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPages } from "../../lambda/bridge/http.mjs";
import { FIXTURE_SETTINGS, FIXTURE_SUITE, FIXTURE_THEME } from "./fixture.mjs";

const WORK = join(dirname(fileURLToPath(import.meta.url)), ".work");
const TYPES = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".html": "text/html; charset=utf-8",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

export const USER = "alexandria.featherstonehaugh@a-very-long-mail-domain.example.test";

const folder = (Mailbox, Total = 0, Unseen = 0, Attrs = []) => ({
  Mailbox, Delim: "/", Attrs, Total, Unseen, Subscribed: true, UIDValidity: 1, UIDNext: 100,
});

const MAILBOXES = [
  folder("INBOX", 128456, 12873),
  folder("Drafts", 2, 0, ["\\Drafts"]),
  folder("Sent", 311, 0, ["\\Sent"]),
  folder("Archive", 9000, 0, ["\\Archive"]),
  folder("Junk", 3, 3, ["\\Junk"]),
  folder("Trash", 0, 0, ["\\Trash"]),
  folder("Projects with an exceptionally long folder name that goes on", 5, 1),
  folder("Projects with an exceptionally long folder name that goes on/Planting plan", 40, 12),
  folder("Projects with an exceptionally long folder name that goes on/Planting plan/Seed orders", 2),
  { ...folder("Old mailing lists", 7), Subscribed: false },
];

const message = (UID, name, Subject, Flags = []) => ({
  UID: String(UID),
  Mailbox: "INBOX",
  Flags,
  HasAttachments: false,
  Preview: "The quick brown fox jumps over the lazy dog and keeps going well past the edge of the row.",
  Envelope: {
    Date: "2026-12-01T10:00:00Z",
    Subject,
    From: [{ Name: name, Mailbox: "sender", Host: "example.test" }],
    To: [{ Name: "", Mailbox: "alex", Host: "example.test" }],
  },
});

const MESSAGES = [
  message(3, "Maximiliana Oyelaran-Whitcombe of the Allotment Committee", "Minutes, and a very long subject line that has to be truncated inside the list row"),
  message(2, "Sam", "Lunch on Thursday?", ["\\Seen"]),
  message(1, "Backups", "Nightly backup completed: 1,048,576,000 files", ["\\Seen", "\\Flagged"]),
];

const PLUGINS = ["base", "caldav", "carddav", "managesieve", "gpg", "dmarc"];

const CALENDARS = [{ name: "Personal", description: "", path: "/calendars/personal/" }];

const TASKS = [
  { uid: "1", title: "Order seed potatoes", allDay: false, status: "needs-action", path: "/calendars/personal/1.ics", calendarPath: "/calendars/personal/" },
];

const listing = () => ({
  Title: "Inbox", Username: USER, Address: USER, Mailbox: MAILBOXES[0], Inbox: MAILBOXES[0], Mailboxes: MAILBOXES,
  MailboxesVersion: "1", Messages: MESSAGES, Total: MESSAGES.length, Threaded: false, Page: 0, MessagesPerPage: 50,
});

const opened = (uid) => {
  const found = MESSAGES.find((entry) => entry.UID === uid);
  return {
    Message: found, Part: { MIMEType: "text/plain", Path: [1] }, Flags: found.Flags, Attachments: [], HasHTML: false, HasText: true,
    Body: "Hello,\n\nThe minutes are below, with a link: https://example.test/a/very/long/path/that/does/not/break/anywhere/at/all/0123456789012345678901234567890123456789\n\nThanks,\nMax",
  };
};

const api = (path) => {
  if (path === "/session") {
    return { Username: USER, Address: USER, PasswordChangeEnabled: false, EnabledPlugins: PLUGINS, ActivePlugins: PLUGINS, MaxAttachmentMiB: 4 };
  }
  if (path === "/mailboxes") return { Mailboxes: MAILBOXES, MailboxesVersion: "1" };
  if (path === "/mailboxes/INBOX") return listing();
  if (path === "/settings") return { Settings: { ui: { unsubscribedFolders: ["Old mailing lists"] } } };
  if (path === "/settings/2fa") return {};
  if (path === "/accounts") return { accounts: [] };
  if (path === "/contacts") return { contacts: [] };
  if (path === "/calendar/calendars") return { calendars: CALENDARS };
  if (path === "/calendar/events") return { events: [] };
  if (path === "/calendar/tasks") return { tasks: TASKS, calendars: CALENDARS };
  const open = path.match(/^\/mailboxes\/INBOX\/messages\/(\d+)$/);
  return open ? opened(open[1]) : null;
};

const brand = () => ({
  title: FIXTURE_SETTINGS.title,
  suite: FIXTURE_SUITE,
  theme_css: FIXTURE_THEME,
  suite_css: readFileSync(join(WORK, "suite-kit.css"), "utf8"),
  fonts: [],
});

export const serve = (port = 0) => {
  const pages = createPages(brand(), FIXTURE_SETTINGS.portal_url);
  const dist = join(WORK, "dist");
  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://x");
    if (url.pathname.startsWith("/bridge/")) {
      const page = url.pathname.endsWith("failure") ? pages.failure(502) : pages.notFound();
      response.writeHead(200, page.headers);
      return response.end(page.body);
    }
    const body = api(url.pathname);
    if (body) {
      response.writeHead(200, { "content-type": "application/json" });
      return response.end(JSON.stringify(body));
    }
    const file = join(dist, url.pathname === "/" ? "index.html" : url.pathname);
    if (file.startsWith(dist) && existsSync(file) && statSync(file).isFile()) {
      response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      return response.end(readFileSync(file));
    }
    response.writeHead(404, { "content-type": "application/json" });
    return response.end("{}");
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() });
    });
  });
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await serve(Number(process.env.PORT ?? 0));
  console.log(`serving ${url}`);
}
