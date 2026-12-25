export type OfficialRatingStatus = 'rated' | 'unrated' | 'not_found' | 'error';

export interface OfficialRatingInfo {
  status: OfficialRatingStatus;
  userId: string;
  contestType: 'algo';
  /** Official Algorithm rating from latest Rated Algorithm contest. Null unless status === 'rated'. */
  rating: number | null;
  highestRating: number | null;
  ratedMatches: number;
  lastContestName: string | null;
  lastContestEndEpochSecond: number | null;
  /** Rated Algorithm contest IDs parsed from profile rating_history (e.g. ['abc489', ...]) */
  participatedContestIds: string[] | null;
  sourceUrl: string;
  fetchedAt: string;
  errorMessage: string | null;
}

interface EmbeddedRatingHistoryEntry {
  EndTime?: unknown;
  NewRating?: unknown;
  OldRating?: unknown;
  ContestName?: unknown;
  StandingsUrl?: unknown;
}

const VALID_USER_ID_RE = /^[A-Za-z0-9_]{1,32}$/;

export function isValidAtCoderUserId(userId: string): boolean {
  return VALID_USER_ID_RE.test(userId);
}

function extractContestIdFromStandingsUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const match = url.match(/\/contests\/([A-Za-z0-9_-]+)\//);
  return match?.[1] ? match[1].toLowerCase() : null;
}

/**
 * Parse AtCoder official Algorithm rating from `https://atcoder.jp/users/{userId}?contestType=algo&lang=en`.
 *
 * Strategy:
 * 1. Primary: parse embedded `<script>var rating_history=[...];</script>` which contains ONLY Rated entries
 *    for the requested `contestType=algo` (strictly separated from Heuristic).
 * 2. Fallback: parse `<table class="dl-table mt-2">` Rating / Highest Rating / Rated Matches rows if
 *    the embedded script structure changes.
 * 3. If neither exists on a 200 OK user page, treat the user as `unrated` in Algorithm.
 */
export function parseAlgorithmRatingFromProfileHtml(
  html: string,
  userId: string,
  sourceUrl: string,
  fetchedAt: string = new Date().toISOString(),
): OfficialRatingInfo {
  // 1. Primary: structured `var rating_history = [...]` embedded in the Algorithm profile page
  const scriptMatch = html.match(/var\s+rating_history\s*=\s*(\[[\s\S]*?\]);/);
  if (scriptMatch?.[1]) {
    try {
      const parsed = JSON.parse(scriptMatch[1]) as unknown;
      if (Array.isArray(parsed)) {
        const validEntries = parsed.filter(
          (item): item is EmbeddedRatingHistoryEntry & { NewRating: number; EndTime: number } =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as EmbeddedRatingHistoryEntry).NewRating === 'number' &&
            Number.isFinite((item as EmbeddedRatingHistoryEntry).NewRating) &&
            typeof (item as EmbeddedRatingHistoryEntry).EndTime === 'number',
        );

        if (validEntries.length === 0) {
          return {
            status: 'unrated',
            userId,
            contestType: 'algo',
            rating: null,
            highestRating: null,
            ratedMatches: 0,
            lastContestName: null,
            lastContestEndEpochSecond: null,
            participatedContestIds: [],
            sourceUrl,
            fetchedAt,
            errorMessage: null,
          };
        }

        // Ensure latest Rated entry by EndTime (preserving order for equal EndTime)
        const sorted = [...validEntries].sort((a, b) => a.EndTime - b.EndTime);
        const latest = sorted[sorted.length - 1]!;
        let highest = sorted[0]!.NewRating;
        const contestIds = new Set<string>();
        for (const entry of sorted) {
          if (entry.NewRating > highest) highest = entry.NewRating;
          const cid = extractContestIdFromStandingsUrl(entry.StandingsUrl);
          if (cid) contestIds.add(cid);
        }

        return {
          status: 'rated',
          userId,
          contestType: 'algo',
          rating: Math.round(latest.NewRating),
          highestRating: Math.round(highest),
          ratedMatches: sorted.length,
          lastContestName: typeof latest.ContestName === 'string' ? latest.ContestName : null,
          lastContestEndEpochSecond: latest.EndTime,
          participatedContestIds: Array.from(contestIds),
          sourceUrl,
          fetchedAt,
          errorMessage: null,
        };
      }
    } catch {
      // Fall through to HTML table fallback parser
    }
  }

  // 2. Fallback: scan ALL `<table class="...dl-table...">` blocks
  // (AtCoder renders two dl-tables: profile info first, then `<table class="dl-table mt-2">` for Rating)
  const tableRe = /<table[^>]*class="[^"]*dl-table[^"]*"[^>]*>([\s\S]*?)<\/table>/g;
  const rowRe = /<tr>\s*<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/g;
  let rating: number | null = null;
  let highestRating: number | null = null;
  let ratedMatches = 0;

  for (const tableMatch of html.matchAll(tableRe)) {
    const tableHtml = tableMatch[1] ?? '';
    for (const m of tableHtml.matchAll(rowRe)) {
      const key = m[1]!
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const valText = m[2]!
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (key === 'Rating') {
        const numMatch = valText.match(/\b(\d{1,4})\b/);
        if (numMatch?.[1]) rating = Number(numMatch[1]);
      } else if (key === 'Highest Rating') {
        const numMatch = valText.match(/\b(\d{1,4})\b/);
        if (numMatch?.[1]) highestRating = Number(numMatch[1]);
      } else if (key.startsWith('Rated Matches')) {
        const numMatch = valText.match(/\b(\d+)\b/);
        if (numMatch?.[1]) ratedMatches = Number(numMatch[1]);
      }
    }
  }

  if (rating !== null) {
    return {
      status: 'rated',
      userId,
      contestType: 'algo',
      rating,
      highestRating: highestRating ?? rating,
      ratedMatches,
      lastContestName: null,
      lastContestEndEpochSecond: null,
      participatedContestIds: null,
      sourceUrl,
      fetchedAt,
      errorMessage: null,
    };
  }

  // User page exists (200 OK) with no Algorithm rating table/history -> unrated in Algorithm
  return {
    status: 'unrated',
    userId,
    contestType: 'algo',
    rating: null,
    highestRating: null,
    ratedMatches: 0,
    lastContestName: null,
    lastContestEndEpochSecond: null,
    participatedContestIds: null,
    sourceUrl,
    fetchedAt,
    errorMessage: null,
  };
}
