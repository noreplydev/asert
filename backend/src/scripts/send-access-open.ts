import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { accessOpenEmail, consoleMailer, createResendMailer } from "../mailing/index.ts";

// Not PUBLIC_URL: in a developer's .env that is localhost, a dead link for whoever gets the mail.
const APP_URL = "https://asert.app/app";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Keeps a list under Resend's per-second request limit.
const PAUSE_MS = 600;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const required = (key: string) => process.env[key] || fail(`${key} is not set`);

const lines = (file: string) =>
  readFileSync(file, "utf8")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim().toLowerCase())
    .filter(Boolean);

const envFile = new URL("../../.env", import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const args = process.argv.slice(2);
const send = args.includes("--send");
const [target, name] = args.filter((a) => !a.startsWith("--"));
if (!target) fail("Usage: send-access-open.ts <email> [name] | <emails.txt>  [--url=…] [--send]");

const url = args.find((a) => a.startsWith("--url="))?.slice(6) ?? APP_URL;
if (!URL.canParse(url)) fail(`Not a valid URL: ${url}`);

const list = EMAIL.test(target) ? null : target;
if (list && !existsSync(list)) fail(`Neither an email nor a file: ${list}`);
if (list && name) fail("A name only goes with a single email.");

const emails = [...new Set(list ? lines(list) : [target])];
const invalid = emails.filter((e) => !EMAIL.test(e));
if (invalid.length) fail(`Nothing sent. Not valid emails:\n${invalid.map((e) => `  ${e}`).join("\n")}`);

// Written after each delivery, so running an interrupted list again skips whoever already got it.
const log = list && `${list}.sent`;
const already = new Set(log && existsSync(log) ? lines(log) : []);
const pending = emails.filter((e) => !already.has(e));
if (already.size) console.log(`Skipping ${emails.length - pending.length} already in ${log}.`);
if (!pending.length) fail("Nobody left to mail.");

// Dry by default: a mistyped address must cost nothing.
if (!send) {
  await consoleMailer.send(accessOpenEmail({ to: pending[0], name, url }));
  if (list) console.log(`\nWould go to ${pending.length}:\n${pending.map((e) => `  ${e}`).join("\n")}`);
  console.log("\nDry run: nothing sent. Add --send to deliver.");
  process.exit();
}

const from = required("EMAIL_FROM");
const mailer = createResendMailer(required("RESEND_API_KEY"), from);
let failed = 0;

for (const [i, to] of pending.entries()) {
  if (i) await sleep(PAUSE_MS);
  const progress = `[${i + 1}/${pending.length}] ${to}`;
  try {
    await mailer.send(accessOpenEmail({ to, name, url }));
  } catch (err) {
    failed++;
    console.error(`${progress} failed: ${err instanceof Error ? err.message : err}`);
    continue;
  }
  if (log) appendFileSync(log, `${to}\n`);
  console.log(`${progress} sent`);
}

console.log(`\nSent ${pending.length - failed} of ${pending.length} from ${from}.`);
if (failed) fail(`${failed} failed.${list ? " Run it again to retry only those." : ""}`);
