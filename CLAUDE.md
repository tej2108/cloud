@AGENTS.md

# How we work on this repo

The owner is a UX designer learning to be a UX engineer. Be honest and plain, never patronising.

**Every change to the app goes through the `plan-then-build` skill** (`.claude/skills/plan-then-build/SKILL.md`): plan and visual preview first, the owner approves, Sonnet subagents build and verify, then ship. Nothing under `src/` is edited before approval. The only exceptions are questions, lessons, analysis and trivial one-line fixes, and the skill says how to handle those.

**Done means `npm run check` says PASS on these exact files.** It builds, lints, checks types, looks for secrets and serious security advisories, and opens every page in a real browser at phone and desktop width. A Stop hook sends you back if the app changed and was not checked. If the verdict is stalled, exhausted or blocked, say so plainly and do not call the work done. Never weaken a check to make it pass. When the owner has to correct the same kind of thing twice, add a check for it to `scripts/check.mjs`. New pages are found by themselves; a new `[slug]` page needs an example in `EXAMPLES` there. Pass on every "TELL THE OWNER" line it prints.

Other rules already in force:
- Develop and push only on the branch the session was given. Do not open pull requests unless asked.
- The site login lives in `.env.local` and the host's settings. Never print it, commit it or put it in artifacts or handoffs.
- Long sessions: the `handoff` skill and its hooks write `.claude/handoff/HANDOFF.md`.
