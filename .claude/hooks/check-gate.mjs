#!/usr/bin/env node
// Stops Claude from calling app work finished until `npm run check` has judged these exact files.
//   SessionStart → remembers what the app looked like, so a session of only questions is left alone.
//   UserPromptSubmit → a new message from the owner gives a fresh set of attempts.
//   Stop         → if the app changed and has no verdict yet, sends Claude back to run the checks.
// It never loops for ever: after MAX_BLOCKS reminders it lets Claude stop.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const MAX_BLOCKS = 5;
const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const read = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };

try {
  const input = JSON.parse(readFileSync(0, "utf8") || "{}");
  const { fingerprint } = await import(path.join(root, "scripts", "fingerprint.mjs"));
  const session = String(input.session_id ?? "unknown").replace(/[^\w-]/g, "");
  const memory = path.join(root, ".check", `session-${session}.json`);
  const now = fingerprint(root);
  const save = (state) => { mkdirSync(path.dirname(memory), { recursive: true }); writeFileSync(memory, JSON.stringify(state)); };
  const state = read(memory);

  const resultFile = path.join(root, ".check", "result.json");

  if (input.hook_event_name === "SessionStart" || input.hook_event_name === "UserPromptSubmit") {
    save({ start: state?.start ?? now, blocks: 0 }); // keep the first picture if the session is resumed
    // Without this, work that once ended as exhausted would start the next task already exhausted.
    const last = read(resultFile);
    if (last && last.verdict !== "pass") rmSync(resultFile);
  } else if (input.hook_event_name === "Stop" && state && now !== state.start) {
    const result = read(resultFile);
    const judged = result?.fingerprint === now;
    let reason = null;
    if (!judged) reason = "The app changed and these exact files have not been checked. Run `npm run check`.";
    else if (result.verdict === "repair") reason = `The checks failed. Fix these defects, then run \`npm run check\` again:\n${JSON.stringify(result.defects, null, 1)}`;
    else if (result.notes?.length && state.told !== now) {
      // Say it once per version, then let Claude stop.
      save({ ...state, told: now });
      process.stdout.write(JSON.stringify({ decision: "block", reason: `Before you stop, tell the owner this in plain words:\n${result.notes.join("\n")}` }));
      process.exit(0);
    }
    // pass, stalled, exhausted and blocked are all allowed to stop. Only pass may be called done.
    if (reason && state.blocks < MAX_BLOCKS) {
      save({ ...state, blocks: state.blocks + 1 });
      process.stdout.write(JSON.stringify({ decision: "block", reason: `${reason} If the verdict is stalled, exhausted or blocked, stop and tell the owner plainly that it is not done, and why.` }));
    } else if (!reason) {
      save({ ...state, blocks: 0 });
    }
  }
} catch {
  // A broken hook must never block the owner's work.
}
