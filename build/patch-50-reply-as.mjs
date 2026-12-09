// With reply_as_pattern in settings.json, an address matching it is a sender the account may
// choose without saving it as an identity, under no display name. The frontend offers it to
// answer a message that names it, and the base plugin accepts it (sources in reply-as/).
// Without the pattern the patch does nothing.
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PatchError, readSettings, replaceOnce, rewrite, run } from "./lib/edit.mjs";

const IDENTITIES = "frontend/src/utils/identities.ts";
const COMPOSER = "frontend/src/components/alps-floating-composer.ts";
const READER = "frontend/src/components/message-reader.ts";
const BASE = "plugins/base";

const readPattern = (settings) => {
  const pattern = settings.reply_as_pattern;
  if (pattern === undefined || pattern === null) return null;
  try {
    if (typeof pattern !== "string" || pattern === "") throw new Error("must be a non-empty string");
    new RegExp(pattern);
  } catch (error) {
    throw new PatchError(`settings.json: reply_as_pattern: ${error.message}`);
  }
  return pattern;
};

const replaceAll = (alpsDir, relPath, pairs) =>
  rewrite(alpsDir, relPath, (text) => pairs.reduce((out, [anchor, replacement]) => replaceOnce(out, anchor, replacement), text));

const patchIdentities = (alpsDir, pattern) =>
  replaceAll(alpsDir, IDENTITIES, [
    [
      "/** The identity `address` names, if it is one. */\n",
      `const REPLY_AS = new RegExp(${JSON.stringify(`^(?:${pattern})$`)}, 'i');

/** \`address\` as a sender that needs no saved identity, when the pattern matches it. */
const replyAsIdentity = (address: string): Identity | null => {
  const canonical = identityAddress(address);
  return canonical && REPLY_AS.test(canonical) ? { name: '', address: canonical } : null;
};

/** The identity \`address\` names, if it is one. */
`,
    ],
    [
      "return identities?.find((identity) => sameAddress(identity.address, address)) ?? null;\n}\n\n/**\n * A sender",
      "return identities?.find((identity) => sameAddress(identity.address, address)) ?? replyAsIdentity(address);\n}\n\n/**\n * A sender",
    ],
    ["if (!envelope || !identities?.length) return undefined;", "if (!envelope) return undefined;"],
    [
      "  identities: readonly Identity[] | undefined,\n): string | undefined {\n",
      "  identities: readonly Identity[] | undefined,\n  mine = false,\n): string | undefined {\n",
    ],
    // The pattern cannot tell whose an address is: the account and the saved identities come
    // first, and a From counts only on mail the folder says the user wrote.
    [
      "  for (const address of [envelope.From?.[0], ...(envelope.To ?? []), ...(envelope.Cc ?? [])].map(envelopeAddress)) {\n",
      `  const [from, ...to] = [envelope.From?.[0], ...(envelope.To ?? []), ...(envelope.Cc ?? [])].map(envelopeAddress);
  const listed = (a: string) => sameAddress(a, own) || !!identities?.some((identity) => sameAddress(identity.address, a));
  const recipients = [...to.filter(listed), ...to.filter((a) => !listed(a))];
  for (const address of mine || listed(from) ? [from, ...recipients] : recipients) {
`,
    ],
  ]);

// The matched address is remembered for its composer: once the account is picked, nothing
// else holds it.
const patchComposer = (alpsDir) =>
  replaceAll(alpsDir, COMPOSER, [
    [
      "import { findIdentity, sameAddress, senderLabel } from '../utils/identities';",
      "import { findIdentity, sameAddress, senderLabel, type Identity } from '../utils/identities';",
    ],
    [
      "  /**\n   * The From row:",
      "  private _replyAs?: { composer: string; sender: Identity };\n\n  /**\n   * The From row:",
    ],
    [
      `    const identities = settings.identities ?? [];
    if (identities.length === 0) return '';
`,
      `    const saved = settings.identities ?? [];
    const chosen = findIdentity(saved, this.instance.from);
    if (chosen && !saved.includes(chosen)) this._replyAs = { composer: this.instance.id, sender: chosen };
    const matched = this._replyAs?.composer === this.instance.id ? this._replyAs.sender : undefined;
    const identities = matched && !saved.some((identity) => sameAddress(identity.address, matched.address)) ? [...saved, matched] : saved;
    if (identities.length === 0) return '';
`,
    ],
    ["    const chosen = findIdentity(identities, this.instance.from);\n    const label", "    const label"],
    [
      "senderLabel(identity.name || accountName, identity.address)",
      "senderLabel(identity === matched ? '' : identity.name || accountName, identity.address)",
    ],
  ]);

const quoteCall = (message, self) => `${message}.hasHtml,
        dateFormat,
        hourFormat,
        this.ownAddresses(${self})`;

// Only the address the answer is sent from: another match may be someone else's.
const patchReader = (alpsDir) =>
  replaceAll(alpsDir, READER, [
    ["private ownAddresses(): string[] {", "private ownAddresses(envelope: any, mine: boolean): string[] {"],
    [
      "...(state?.identities ?? []).map(identity => identity.address),",
      "...(state?.identities ?? []).map(identity => identity.address),\n      this.senderFor(envelope, mine) ?? '',",
    ],
    [
      "private senderFor(envelope: any): string | undefined {",
      `private wrote(mailbox: string): boolean {
    return ['sent', 'drafts'].includes(mailboxRoleByName(mailbox || '', this.mailboxes) ?? '');
  }

  private senderFor(envelope: any, mine: boolean): string | undefined {`,
    ],
    [
      "ownAddress(state) || activeUsername() || '', state?.identities);",
      "ownAddress(state) || activeUsername() || '', state?.identities, mine);",
    ],
    [
      quoteCall("this", ""),
      quoteCall("this", "this.message.Envelope, this.wrote(this.message.Mailbox || this.mailbox)"),
    ],
    [quoteCall("item", ""), quoteCall("item", "item.message.Envelope, this.wrote(item.mailbox)")],
    [
      "from: this.senderFor(this.message.Envelope),",
      "from: this.senderFor(this.message.Envelope, this.wrote(this.message.Mailbox || this.mailbox)),",
    ],
    ["from: this.senderFor(item.message.Envelope),", "from: this.senderFor(item.message.Envelope, this.wrote(item.mailbox)),"],
    ["from: this.senderFor({ From: msg.Envelope?.From }),", "from: this.senderFor({ From: msg.Envelope?.From }, true),"],
  ]);

const patchBase = (alpsDir, inputsDir, pattern) => {
  rewrite(alpsDir, `${BASE}/routes.go`, (text) =>
    replaceOnce(
      text,
      '\t\treturn "", false, fmt.Errorf("%q: %w", address, errSenderNotAllowed)\n',
      '\t\tif isReplyAs(address) {\n\t\t\treturn address, true, nil\n\t\t}\n\t\treturn "", false, fmt.Errorf("%q: %w", address, errSenderNotAllowed)\n',
    ));
  cpSync(join(inputsDir, "reply-as"), join(alpsDir, BASE), { recursive: true });
  writeFileSync(
    join(alpsDir, BASE, "reply_as_pattern.go"),
    `package alpsbase\n\nconst replyAsPattern = ${JSON.stringify(pattern)}\n`,
  );
};

run("patch-50-reply-as", (alpsDir, inputsDir) => {
  const pattern = readPattern(readSettings(inputsDir));
  if (pattern === null) return;
  patchIdentities(alpsDir, pattern);
  patchComposer(alpsDir);
  patchReader(alpsDir);
  patchBase(alpsDir, inputsDir, pattern);
});
