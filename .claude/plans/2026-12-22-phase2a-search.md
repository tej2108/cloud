# Plan: Phase 2a, search from any page and `/api/search`
Status: shipped
Date: 2026-12-22
Preview: https://claude.ai/artifact/9Asc8qWAX4GGA8Djs6WSsB

## Where this sits
Phase 2 was "a search route, and ingest". That is two features with different risks, so it is split:
- **2a (this plan):** the search route and a search button in the header. No database, no new dependency.
- **2b (next plan):** saving a graded report to the index. It needs Phase 1's database, which is not merged as of today (branch `claude/awesome-shannon-uxcpqw`, 5 commits ahead of `main`).

## Goal
Visitors can only search on the start page. Let them find an association from any page, through a server route that can later sit in front of real data.

## What the visitor will see
- A magnifier button at the right end of the header on every page. From 1280px it reads "Search associations".
- It opens a panel with one search box. Results appear while typing, from two characters: grade, name, district, score. Choosing one opens its report.
- It forgives accents and typos, exactly as the start page does ("gard" finds Gärdesmåsen; "glasbrukt" finds Glasbruket).
- No match: a link to grade it yourself on `/analyse`. A pasted listing link: a pointer to the start page, which handles links. Server error: a short message and "Try again".
- Below 768px, Method leaves the top nav (it stays in the footer) and the nav uses its short labels. Below 480px the "Trapphus" wordmark hides and the logo stays (Phase 1 already makes that same wordmark change).
- The start page's own search box stays as it is.

## How it works
- `GET /api/search?q=gard` returns `{ query, total, results: [{ slug, name, district, grade, score }] }`, best match first, at most 6 results; `total` is the number of matches.
- `q` is trimmed. Under 2 or over 80 characters returns status 400 with `{ error }`.
- The ranking moves out of `brf-index.tsx` into one shared function, so the start page and the route cannot disagree.
- The route is behind the site login, because `src/proxy.ts` covers every path.

## Privacy
- New: what is typed in the header search goes to our own server, and may appear in the host's request logs. Today's start-page search never leaves the browser, and that does not change.
- Pasted listing links are recognised in the browser and not sent.
- PDFs are not touched by this plan. They are still read on the device and never uploaded.

## Changes, file by file
- `src/lib/search.ts` (new): `rankBrfs(rows, query)`, the scoring now inside `brf-index.tsx` (name score, or 0.6 for a district match), sorted best first.
- `src/app/api/search/route.ts` (new): validates `q`, calls `rankBrfs` over `RATED`, returns only the five public fields.
- `src/components/site-search.tsx` (new, client): the button and the panel (native `<dialog>`).
- `src/components/brf-index.tsx`: use the shared scoring. No visible change.
- `src/app/layout.tsx`: place the button; hide the wordmark below 480px.
- `src/components/site-nav.tsx`: hide Method and use short labels below 768px.

## Slices
### Slice A: ranking and route (parallel with B)
- Files: `src/lib/search.ts`, `src/app/api/search/route.ts`, `src/components/brf-index.tsx`
- Do: as above. Read `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md` first.
- Done when: for every query in Verification, the route's order equals the start page's match order before the change.

### Slice B: button and panel (parallel with A)
- Files: `src/components/site-search.tsx`, `src/app/layout.tsx`, `src/components/site-nav.tsx`
- Do: wait 200ms after typing, cancel the previous request so an old answer cannot replace a newer one, use `parseLookup` to catch links before sending. Results are ordinary links. Close on choosing a result, Escape or a click outside, and return focus to the button.
- Done when: it matches the approved preview.

## Decisions for the owner
1. **Scope.** Recommended: search now, ingest as its own plan after Phase 1 is merged. Alternative: both in one pull request, which is harder to review and has to wait for the database.
2. **Phone header.** Recommended: search button in, Method out of the top nav (still in the footer). Alternative: keep Method and leave search off phones, where the start page box is one tap away.

## If Phase 1 merges first (or later)
This branch starts from `main` and needs nothing from Phase 1. Both change `layout.tsx` and `site-nav.tsx` by a few lines. If Phase 1 merges first, merge `main` in, resolve those lines and read through its `listBrfs()`. The header is sized for Phase 1's extra "Saved" link.

## Risks and unknowns
- With 11 demo associations a server search is no faster than filtering in the browser. The gain today is reach (every page); the route earns its keep when the data grows.
- The header is tight at 360px once "Saved" arrives. Measured in the mockup; measure again in the real app.

## Verification
- [ ] `/api/search?q=` for `gard`, `kop`, `södermalm`, `vasa`, `glasbrukt`, `bjorken`: same matches in the same order as the start page; `bjorken` gives an empty list.
- [ ] `q` missing, 1 character, and 81 characters give 400. `<script>` text shows as text.
- [ ] Without the login the route answers 401.
- [ ] Panel: type, open a result, Escape, click outside, focus returns; works by keyboard alone.
- [ ] A pasted Hemnet link sends no request. Slow answers arriving out of order never show stale results.
- [ ] 360, 375, 390, 400, 640, 768, 1024, 1280px: header fits with no sideways scroll, with four links and with "Saved" added.
- [ ] Start page search behaves as before.
- [ ] `npm run build`, lint and `tsc` pass; pages that were pre-built still are.

## Out of scope
Ingest and any upload, links in the header search, search filters, rate limiting (the site is behind a login), real association data.

## Owner's decisions (2026-12-22)
- Approved as shown: search first, ingest planned separately; on phones Method moves out of the top nav and stays in the footer.

## Outcome (2026-12-22)
- Built by two Sonnet builders, checked by a separate Sonnet verifier in Chromium, then code-reviewed. The verifier failed it on one point: links without https ("Look at hemnet.se/…", `m.hemnet.se/…`) were sent to the server. Fixed, with four review findings: a "Searching…" state, old results can't be clicked while new ones load, "Brf" alone asks for more instead of reporting a miss, and link text inside a message gets the right instruction. The fixes were re-tested in Chromium by the main session, not by the verifier.
- The panel has a few messages the preview didn't show, and the button is 44px tall at desktop width (the preview drew 40px).
- Not tested: Safari, Firefox, real phones, screen readers.
- Found, not changed: a listing link with a broken `%` escape crashes the start page (existing bug in `src/lib/lookup.ts`). Next.js 16.4.0 has published security advisories, two of them critical; 16.5.3 fixes them. That upgrade is its own change.
