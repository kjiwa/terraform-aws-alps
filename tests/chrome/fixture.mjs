// A neutral deployment: no real names, colours as light-dark() pairs, a suite of three apps.
export const FIXTURE_THEME = `:root {
  --bg: light-dark(#ffffff, #121212);
  --surface: light-dark(#f4f4f5, #1e1e1f);
  --text: light-dark(#1a1a1a, #f2f2f2);
  --muted: light-dark(#4d4d4d, #b8b8b8);
  --border: light-dark(#767676, #8a8a8a);
  --accent: light-dark(#1d4ed8, #8ab4ff);
  --on-accent: light-dark(#ffffff, #0b1220);
  --focus: light-dark(#1d4ed8, #8ab4ff);
  --font-body: ui-monospace, monospace;
}
`;

export const FIXTURE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#1d4ed8"/><path d="M8 22 16 8l8 14z" fill="#ffffff"/></svg>`;

export const FIXTURE_SUITE = {
  name: "Example Cooperative of Neighbourhood Gardeners",
  url: "https://example.test/",
  apps: [
    { name: "Docs", url: "https://docs.example.test/" },
    { name: "Mail", url: "https://mail.example.test/" },
    { name: "Files", url: "https://files.example.test/" },
  ],
};

export const FIXTURE_SETTINGS = {
  title: "Mail",
  host: "mail.example.test",
  portal_url: "https://example.test/",
  suite: FIXTURE_SUITE,
  fonts: [],
  reply_as_pattern: "^[a-z0-9-]+\\.[a-z0-9]{5}@example\\.test$",
};
