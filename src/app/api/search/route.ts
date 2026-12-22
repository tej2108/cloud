// GET /api/search?q= — associations matching a name or district, best first.
// Behind the site login like every other path (see src/proxy.ts).

import { RATED } from "@/lib/brfs";
import { MAX_QUERY, MIN_QUERY, rankBrfs, type SearchResponse } from "@/lib/search";

const MAX_RESULTS = 6;

export function GET(request: Request) {
  const query = (new URL(request.url).searchParams.get("q") ?? "").trim();
  if (query.length < MIN_QUERY || query.length > MAX_QUERY) {
    return Response.json({ error: `Search with ${MIN_QUERY} to ${MAX_QUERY} characters.` }, { status: 400 });
  }

  const matches = rankBrfs(RATED, query);
  const body: SearchResponse = {
    query,
    total: matches.length,
    // Pick the public fields by hand, so nothing else about an association leaks into the response.
    results: matches.slice(0, MAX_RESULTS).map(({ row }) => ({
      slug: row.slug,
      name: row.name,
      district: row.district,
      grade: row.assessment.grade,
      score: row.assessment.score,
    })),
  };
  return Response.json(body);
}
