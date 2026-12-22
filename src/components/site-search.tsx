"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { coreName, parseLookup } from "@/lib/lookup";
import { MAX_QUERY, MIN_QUERY, type SearchResponse } from "@/lib/search";
import { GradeChip } from "./grade";
import { SearchIcon } from "./icons";

const DEBOUNCE_MS = 200;
/** Room for a pasted listing link, so it is recognised instead of cut off. */
const MAX_INPUT = 2000;

const BUTTON =
  "inline-flex h-10 items-center rounded-lg bg-brand px-3.5 text-sm font-semibold text-white hover:bg-brand-ink";

/** Anything that looks like a web address, wherever it sits in the text. */
const LINK = /:\/\/|\bwww\.|\.(se|com|nu)\b/i;
const LISTING_SITE = /\b(hemnet|booli)\.se\b/i;

type Kind = "name" | "listing" | "listing-in-text" | "other-url";

/**
 * What the text is. Stricter than parseLookup, because links must never be sent to the server:
 * it also catches them inside other text ("Look at https://…", as share buttons write it),
 * without https, and with a broken %-escape (where parseLookup throws).
 */
function readKind(text: string): Kind {
  if (!LINK.test(text)) return "name";
  try {
    // The start page reads links with parseLookup, so only this kind can be pasted there as it is.
    if (parseLookup(text).kind === "listing") return "listing";
  } catch {
    return "other-url";
  }
  return LISTING_SITE.test(text) ? "listing-in-text" : "other-url";
}

/** True when the text is something the server should be asked about. */
function isSearchable(text: string) {
  return readKind(text) === "name" && text.length >= MIN_QUERY && text.length <= MAX_QUERY;
}

/** The search button in the header, and the panel it opens. */
export function SiteSearch() {
  const [q, setQ] = useState("");
  /** The last answer from the server. Kept while the next one loads, to avoid flicker. */
  const [answer, setAnswer] = useState<SearchResponse | "error" | null>(null);
  const [busy, setBusy] = useState(false);

  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const request = useRef<AbortController | null>(null);
  /** So that a text selection dragged out of the panel doesn't count as a click outside. */
  const pressedOutside = useRef(false);

  const cancel = () => {
    window.clearTimeout(timer.current);
    request.current?.abort();
  };

  const close = () => dialog.current?.close();

  useEffect(() => {
    const box = dialog.current;
    // Back and forward change the page under an open panel.
    const leave = () => box?.close();
    window.addEventListener("popstate", leave);
    return () => {
      window.removeEventListener("popstate", leave);
      window.clearTimeout(timer.current);
      request.current?.abort();
    };
  }, []);

  const search = async (query: string) => {
    const controller = new AbortController();
    request.current = controller;
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`Search failed: ${res.status}`);
      const data: SearchResponse = await res.json();
      if (controller.signal.aborted) return;
      setAnswer(data);
    } catch {
      if (controller.signal.aborted) return;
      setAnswer("error");
    }
    setBusy(false);
  };

  const type = (value: string) => {
    cancel();
    setQ(value);
    const text = value.trim();
    const searchable = isSearchable(text);
    setBusy(searchable);
    if (!searchable) {
      setAnswer(null);
      return;
    }
    setAnswer((a) => (a === "error" ? null : a));
    timer.current = window.setTimeout(() => search(text), DEBOUNCE_MS);
  };

  const retry = () => {
    cancel();
    setAnswer(null);
    setBusy(true);
    input.current?.focus();
    search(q.trim());
  };

  const reset = () => {
    cancel();
    setQ("");
    setAnswer(null);
    setBusy(false);
    button.current?.focus({ preventScroll: true });
  };

  const text = q.trim();
  const kind = readKind(text);
  const tooLong = kind === "name" && text.length > MAX_QUERY;
  const found = answer !== "error" ? answer : null;

  /** Only words like "Brf" or "HSB" so far: that's an unfinished name, not a miss. */
  const unfinished = found?.total === 0 && !coreName(found.query);

  // What the panel says when there is no list to show.
  const message =
    kind === "listing"
      ? "That’s a listing link. The start page can read those."
      : kind === "listing-in-text"
        ? "That’s a listing link. Paste only the link, starting with https://, on the start page."
        : kind === "other-url"
          ? "That’s not a Hemnet or Booli link. Type the association’s name instead."
          : tooLong
            ? "That’s too long. Try a shorter name."
            : answer === "error"
              ? "Search isn’t responding right now."
              : null;
  const hint = busy
    ? "Searching…"
    : unfinished
      ? "Keep typing the association’s name."
      : "Type at least two letters of a name or district.";

  const announcement =
    message ??
    (!found
      ? busy
        ? hint
        : ""
      : unfinished
        ? hint
        : found.total === 0
          ? `No match for ${found.query}`
          : `${found.total} ${found.total === 1 ? "association" : "associations"} found`);

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => dialog.current?.showModal()}
        aria-label="Search associations"
        aria-haspopup="dialog"
        className="-mr-2.5 flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg text-sm text-ink-2 hover:text-ink sm:mr-0 xl:border xl:border-line-2 xl:bg-surface-2 xl:px-3.5 xl:hover:border-ink"
      >
        <SearchIcon className="h-[22px] w-[22px] xl:h-5 xl:w-5" />
        <span className="hidden xl:inline">Search associations</span>
      </button>

      <dialog
        ref={dialog}
        aria-label="Search associations"
        onClose={reset}
        onPointerDown={(e) => {
          pressedOutside.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          // The content fills the dialog, so only the backdrop targets the dialog itself.
          if (pressedOutside.current && e.target === e.currentTarget) close();
        }}
        className="mx-auto mt-3 max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-[560px] overflow-y-auto rounded-[10px] bg-surface text-ink backdrop:bg-ink/40 sm:mt-19 sm:max-h-[calc(100dvh-6rem)]"
      >
        <div>
          <div className="flex h-14 items-center gap-2.5 border-b border-line pl-4 pr-2 focus-within:border-brand">
            <SearchIcon className="h-5 w-5 shrink-0 text-ink-3" />
            <label htmlFor="site-search" className="sr-only">Association name or district</label>
            <input
              ref={input}
              id="site-search"
              // Not type="search": there, Escape empties the box before it closes the panel.
              type="text"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              spellCheck={false}
              maxLength={MAX_INPUT}
              value={q}
              onChange={(e) => type(e.target.value)}
              placeholder="Name or district"
              className="h-11 min-w-0 flex-1 bg-transparent text-base placeholder:text-ink-3 focus-visible:outline-none!"
            />
            <button
              type="button"
              onClick={close}
              className="h-11 shrink-0 rounded-lg px-2 text-[13px] font-medium text-ink-2 hover:text-ink"
            >
              Close
            </button>
          </div>

          <p className="sr-only" role="status">{announcement}</p>

          {/* While a new answer loads, the old one can't be clicked, and fades if the wait is noticeable. */}
          <div
            aria-busy={busy}
            inert={busy && found != null}
            className={busy && found ? "opacity-50 transition-opacity delay-200" : ""}
          >
            {message ? (
              <div className="p-4">
                <p className="text-sm">{message}</p>
                {(kind === "listing" || kind === "listing-in-text") && (
                  <Link href="/" onNavigate={close} className={`mt-3 ${BUTTON}`}>
                    Go to the start page
                  </Link>
                )}
                {kind === "name" && !tooLong && (
                  <button type="button" onClick={retry} className={`mt-3 ${BUTTON}`}>
                    Try again
                  </button>
                )}
              </div>
            ) : !found || unfinished ? (
              <p className="p-4 text-sm text-ink-3">{hint}</p>
            ) : found.total === 0 ? (
              <div className="p-4">
                <p className="break-words text-sm">
                  <strong className="font-semibold">{found.query}</strong> isn’t in the index. You can still grade it
                  from its annual report.
                </p>
                <Link
                  href={`/analyse?brf=${encodeURIComponent(found.query)}`}
                  onNavigate={close}
                  className={`mt-3 ${BUTTON}`}
                >
                  Grade it yourself
                </Link>
              </div>
            ) : (
              <>
                <ul className="divide-y divide-line">
                  {found.results.map((r) => (
                    <li key={r.slug}>
                      <Link
                        href={`/brf/${r.slug}`}
                        onNavigate={close}
                        className="flex items-center gap-3 px-4 py-3 hover:bg-brand-tint focus-visible:bg-brand-tint focus-visible:-outline-offset-2"
                      >
                        <GradeChip grade={r.grade} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{r.name}</span>
                          <span className="block text-[13px] text-ink-3">{r.district}</span>
                        </span>
                        <span className="tabular text-sm">{r.score}/100</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                {found.total > found.results.length && (
                  <p className="border-t border-line px-4 py-3 text-xs text-ink-3">
                    Showing {found.results.length} of {found.total}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
