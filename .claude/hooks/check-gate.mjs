#!/usr/bin/env node
// Stops Claude from calling app work finished until `npm run check` has judged these exact files.
//   SessionStart → remembers what the app looked like, so a session of only questions is left alone.
//   Stop         → if the app changed and has no verdict yet, sends Claude back to run the checks.
// It never loops for ever: after MAX_BLOCKS reminders it lets Claude stop.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

  if (input.hook_event_name === "SessionStart") {
    if (!state) save({ start: now, blocks: 0 }); // keep the first one if the session is resumed
  } else if (input.hook_event_name === "Stop" && state && now !== state.start) {
    const result = read(path.join(root, ".check", "result.json"));
    const judged = result?.fingerprint === now;
    let reason = null;
    if (!judged) reason = "The app changed and these exact files have not been checked. Run `npm run check`.";
    else if (result.verdict === "repair") reason = `The checks failed. Fix these defects, then run \`npm run check\` again:\n${JSON.stringify(result.defects, null, 1)}`;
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
