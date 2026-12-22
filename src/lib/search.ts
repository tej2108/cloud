// How a typed query is ranked against the index. Shared by the start page and
// /api/search, so the two cannot disagree. Pure functions, no data import.

import { fold, nameScore, type Matchable } from "./lookup";
import type { Grade } from "./score";

/** Shortest and longest query /api/search accepts, after trimming. */
export const MIN_QUERY = 2;
export const MAX_QUERY = 80;

export interface SearchResult {
  slug: string;
  name: string;
  district: string;
  grade: Grade;
  /** The association's health score, 0–100 (not how well it matched) */
  score: number;
}

export interface SearchResponse {
  query: string;
  /** Number of matches, which can be more than the results returned */
  total: number;
  results: SearchResult[];
}

/**
 * How well a row matches, 0–1: the name score, or 0.6 for a district match.
 * A query with no letters or digits ("!!") folds to "", which every district
 * contains; the start page relies on that, so it is not guarded here.
 */
export function matchScore(query: string, row: Matchable) {
  if (!query) return 0;
  return Math.max(nameScore(query, row.name), fold(row.district).includes(fold(query)) ? 0.6 : 0);
}

/** The matching rows, best first; ties keep their order. A query with nothing to match on finds nothing. */
export function rankBrfs<T extends Matchable>(rows: T[], query: string): { row: T; score: number }[] {
  if (!fold(query)) return [];
  return rows
    .map((row) => ({ row, score: matchScore(query, row) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score);
}
