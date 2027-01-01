#!/usr/bin/env node
// The app's definition of done, as checks that can fail. Run it with: npm run check
//
// It writes .check/result.json with one verdict:
//   pass       every check ran and passed
//   repair     something failed; the defects say what and where
//   stalled    the same defects came back after a change, so try another approach or ask
//   exhausted  still failing after MAX_ATTEMPTS different versions; stop and report it
//   blocked    a check could not run here, so nothing is proven
// Only "pass" exits with 0.
import { createHash } from "node:crypto";
import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { fingerprint } from "./fingerprint.mjs";

const run = promisify(execFile);
const MAX_ATTEMPTS = 4;
const PORT = 3100 + (process.pid % 900); // so two checkouts can be checked at once
// Ordinary pages are found in the build, so a new one is checked without anyone remembering it.
// List here only what the build can't guess: an example of each [slug] page, and links with odd values.
const EXAMPLES = ["/brf/gardesmasen", "/compare?a=gardesmasen&b=ekbacken", "/compare?a=%3Cscript%3E&b=x"];
const WIDTHS = [400, 1280];
const RESULT = ".check/result.json";

const defects = []; // the work order: what is wrong, where, and what to do
const notRun = [];
const passed = [];
const notes = []; // never a failure, but the owner has to be told
// `full` is the whole output. It decides whether a second failure is the same one or a new one.
const defect = (check, where, detail, action, full = detail) =>
  defects.push({ check, where, detail: String(detail).trim().slice(0, 600), action, id: createHash("sha256").update(`${check}@${where}@${full}`).digest("hex").slice(0, 12) });
/** Line numbers and timings move on every run, so they don't count as a difference. */
const steady = (text) => text.replace(/\d+/g, "#").replace(/#(\.#)?\s?(ms|s|min)\b/g, "#");

async function command(check, cmd, args, action) {
  try {
    await run(cmd, args, { maxBuffer: 20e6 });
    passed.push(check);
    return true;
  } catch (error) {
    const output = `${error.stdout ?? ""}\n${error.stderr ?? ""}`.trim() || error.message;
    defect(check, `${cmd} ${args.join(" ")}`, output.slice(-600), action, steady(output));
    return false;
  }
}

function secrets() {
  const before = defects.length;
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).split("\0").filter(Boolean);
  const patterns = [
    ["API key", /\b(sk-ant-[\w-]{20,}|sk-[A-Za-z0-9]{32,}|ghp_[A-Za-z0-9]{30,}|github_pat_\w{30,}|AKIA[0-9A-Z]{16})\b/],
    ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ["database password", /postgres(ql)?:\/\/[^\s:/"'<]+:[^\s@"'<]{4,}@(?!localhost|127\.)/],
    ["site login", /^SITE_PASSWORD=[^\s#]+/m],
  ];
  for (const file of files) {
    if (/(^|\/)\.env(\.|$)/.test(file) && !file.endsWith(".example")) defect("secrets", file, "An .env file would be committed.", "Remove it from git and change the values it held.");
    if (!existsSync(file) || /\.(png|jpe?g|ico|woff2?|pdf)$/.test(file)) continue;
    const text = readFileSync(file, "utf8");
    // Name the kind of secret, never print it.
    for (const [kind, pattern] of patterns) if (pattern.test(text)) defect("secrets", file, `Looks like a ${kind}.`, "Remove it and replace the real value at its source.");
  }
  if (defects.length === before) passed.push("secrets");
}

async function vulnerabilities() {
  let report;
  try {
    report = (await run("npm", ["audit", "--omit=dev", "--json"], { maxBuffer: 20e6 })).stdout;
  } catch (error) {
    report = error.stdout; // npm exits with 1 when it finds something
  }
  let found;
  try { found = JSON.parse(report).vulnerabilities; } catch { /* handled below */ }
  if (!found) return void notRun.push("vulnerabilities: npm's advisory list could not be reached");
  const serious = Object.values(found).filter((v) => ["high", "critical"].includes(v.severity));
  for (const v of serious) defect("vulnerabilities", v.name, `${v.severity} security advisory`, "Move to a patched version, then run everything again.");
  if (serious.length === 0) passed.push("vulnerabilities");
}

/** Says so when this branch changed the checks, or told a tool to look away. Passing that way isn't passing. */
function weakened() {
  let diff;
  try { diff = execFileSync("git", ["diff", "origin/main", "--", "src", "scripts", "eslint.config.mjs", "tsconfig.json", ".github/workflows"], { encoding: "utf8", maxBuffer: 20e6, stdio: ["ignore", "pipe", "ignore"] }); } catch { return; } // no origin/main here
  // git diff leaves out brand new files, so add their lines too.
  for (const file of execFileSync("git", ["ls-files", "-z", "--others", "--exclude-standard", "--", "src"], { encoding: "utf8" }).split("\0").filter((f) => /\.[cm]?[jt]sx?$/.test(f))) diff += readFileSync(file, "utf8").replace(/^/gm, "+");
  const rules = [...diff.matchAll(/^diff --git a\/(scripts\/(?:check|fingerprint)\.mjs|eslint\.config\.mjs|tsconfig\.json|\.github\/workflows\/\S+)/gm)].map((m) => m[1]);
  if (rules.length) notes.push(`This branch changes the checks themselves: ${rules.join(", ")}.`);
  const hushed = diff.match(/^\+(?!\+\+).*(?:\/\/|\/\*)\s*(?:eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck).*$/gm) ?? [];
  if (hushed.length) notes.push(`This branch silences a tool in ${hushed.length} place(s): ${hushed.map((l) => l.slice(1).trim().slice(0, 80)).join(" | ")}`);
}

/** Every page in the build, plus EXAMPLES. A [slug] page without an example is a defect. */
function pages() {
  const routes = Object.entries(JSON.parse(readFileSync(".next/app-path-routes-manifest.json", "utf8")))
    .filter(([file, route]) => file.endsWith("/page") && !route.startsWith("/_"))
    .map(([, route]) => route);
  for (const route of routes.filter((r) => r.includes("["))) {
    const shape = new RegExp(`^${route.replace(/\[\[?\.\.\.[^\]]+\]\]?/g, ".+").replace(/\[[^\]]+\]/g, "[^/?]+")}(\\?|$)`);
    if (!EXAMPLES.some((url) => shape.test(url))) defect("browser", route, "No example address, so this page was never opened.", "Add one to EXAMPLES in scripts/check.mjs.");
  }
  return [...new Set([...routes.filter((r) => !r.includes("[")), ...EXAMPLES])];
}

function loadPlaywright() {
  const roots = [process.cwd(), execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim()];
  for (const root of roots) {
    try { return createRequire(`${root}/x.js`)("playwright"); } catch { /* try the next place */ }
    try { return createRequire(import.meta.url)(`${root}/playwright`); } catch { /* try the next place */ }
  }
  return null;
}

/** Opens the production build in a real browser, the way a visitor would. */
async function browser() {
  const playwright = loadPlaywright();
  if (!playwright) return void notRun.push("browser: Playwright is not installed (npm i -g playwright && npx playwright install chromium)");
  // Throwaway login. The real one is never read.
  const login = { username: "check", password: "check-only" };
  const env = { ...process.env, SITE_USERNAME: login.username, SITE_PASSWORD: login.password };
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], { env, stdio: "ignore" });
  const base = `http://localhost:${PORT}`;
  let chrome;
  try {
    let locked = null;
    for (let i = 0; i < 60 && locked === null; i++) {
      if (server.exitCode !== null) break;
      locked = await fetch(base).then((r) => r.status, () => null);
      if (locked === null) await new Promise((r) => setTimeout(r, 250));
    }
    if (locked === null) return void defect("browser", "next start", "The built site did not start.", "Run npm run build && npm start and read the error.");
    const before = defects.length;
    if (locked !== 401) defect("browser", "/", `Without a login the site answered ${locked}, not 401.`, "The password protection in src/proxy.ts is not working.");

    const path = "/opt/pw-browsers/chromium";
    chrome = await playwright.chromium.launch(existsSync(path) ? { executablePath: path } : {});
    const urls = pages();
    opened.push(...urls);
    const links = new Map(); // address -> the page it was found on
    await Promise.all(WIDTHS.map(async (width) => {
      const context = await chrome.newContext({ viewport: { width, height: 900 }, httpCredentials: login });
      for (const url of urls) {
        const where = `${url} at ${width}px`;
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
        const response = await page.goto(base + url, { waitUntil: "networkidle" });
        if (!response?.ok()) defect("browser", where, `Status ${response?.status()}`, "The page must load.");
        const seen = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, headings: document.querySelectorAll("h1").length, links: [...document.querySelectorAll("a[href]")].map((a) => a.href.split("#")[0]) }));
        for (const link of seen.links) if (link.startsWith(`${base}/`) && !links.has(link)) links.set(link, url);
        if (seen.overflow > 0) defect("browser", where, `Scrolls sideways by ${seen.overflow}px`, "Find the element wider than the screen.");
        if (seen.headings !== 1) defect("browser", where, `${seen.headings} main headings (h1)`, "A page needs exactly one.");
        if (errors.length) defect("browser", where, errors.join(" | ").replaceAll(base, ""), "Fix the console error.");
        await page.close();
      }
    }));
    const authorization = `Basic ${Buffer.from(`${login.username}:${login.password}`).toString("base64")}`;
    await Promise.all([...links].map(async ([link, from]) => {
      const status = await fetch(link, { headers: { authorization } }).then((r) => r.status, () => "no answer");
      if (status !== 200) defect("browser", link.replace(base, ""), `A link on ${from} leads here and answers ${status}.`, "Fix or remove the link.");
    }));
    if (defects.length === before) passed.push("browser");
  } finally {
    await chrome?.close();
    server.kill();
  }
}

const opened = [];
const started = Date.now();
const print = fingerprint();
let last = {};
try { last = JSON.parse(readFileSync(RESULT, "utf8")); } catch { /* first run */ }

secrets();
weakened();
const [built] = await Promise.all([
  command("build", "npm", ["run", "build"], "Fix the build error."),
  command("lint", "npx", ["eslint", "src", "scripts"], "Fix what eslint names."),
  vulnerabilities(),
]);
if (built) {
  // Route types come from the build, so this has to follow it.
  await Promise.all([command("types", "npx", ["tsc", "--noEmit"], "Fix the type error."), browser()]);
} else {
  notRun.push("types: needs a working build", "browser: needs a working build");
}

const signature = defects.map((d) => d.id).sort().join(" ");
const sameFiles = last.fingerprint === print;
const attempt = last.verdict && last.verdict !== "pass" ? last.attempt + (sameFiles ? 0 : 1) : 1;
let verdict = "pass";
if (defects.length) {
  const sameDefects = last.signature === signature;
  if (sameFiles && sameDefects) verdict = last.verdict; // re-running without a change proves nothing new
  else if (attempt >= MAX_ATTEMPTS) verdict = "exhausted";
  else verdict = sameDefects ? "stalled" : "repair";
}
if (!defects.length && notRun.length) verdict = "blocked";
if (fingerprint() !== print) {
  verdict = "blocked";
  notRun.push("The files changed while the checks were running. Run them again.");
}

const result = { verdict, fingerprint: print, attempt, passed, defects, notRun, notes, opened, signature, finishedAt: new Date().toISOString() };
mkdirSync(".check", { recursive: true });
writeFileSync(RESULT, JSON.stringify(result, null, 2));

console.log(`\nVerdict: ${verdict.toUpperCase()} (attempt ${attempt} of ${MAX_ATTEMPTS}, ${Math.round((Date.now() - started) / 1000)}s)`);
console.log(`Passed: ${passed.join(", ") || "nothing"}`);
if (opened.length) console.log(`Pages opened: ${opened.join(", ")}`);
for (const d of defects) console.log(`\nFAILED ${d.check}: ${d.where}\n  ${d.detail}\n  To do: ${d.action}`);
for (const n of notes) console.log(`\nTELL THE OWNER ${n}`);
for (const n of notRun) console.log(`\nNOT RUN ${n}`);
process.exit(verdict === "pass" ? 0 : 1);
