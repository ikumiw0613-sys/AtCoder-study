import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as handleRatingGet } from '../api/rating';
import {
  isValidAtCoderUserId,
  parseAlgorithmRatingFromProfileHtml,
} from '../src/services/ratingParser';
import { fetchContests, fetchOfficialAlgorithmRating } from '../src/services/atcoder';
import { getPointsToNextColor, getRatingTier } from '../src/domain/difficulty';

describe('Official Algorithm rating parser & client', () => {
  it('validates AtCoder user IDs strictly', () => {
    expect(isValidAtCoderUserId('Ikupika')).toBe(true);
    expect(isValidAtCoderUserId('user_123')).toBe(true);
    expect(isValidAtCoderUserId('')).toBe(false);
    expect(isValidAtCoderUserId('../etc/passwd')).toBe(false);
    expect(isValidAtCoderUserId('user?foo=bar')).toBe(false);
  });

  it('extracts latest Rated Algorithm rating, highest rating, and contest IDs from rating_history', () => {
    const html = `
      <html><body>
        <script>var rating_history=[
          {"EndTime":1797169200,"NewRating":1019,"OldRating":995,"Place":2400,"ContestName":"ABC488","StandingsUrl":"/contests/abc488/standings?watching=Ikupika"},
          {"EndTime":1797774000,"NewRating":1029,"OldRating":1019,"Place":2133,"ContestName":"ABC489","StandingsUrl":"/contests/abc489/standings?watching=Ikupika"}
        ];</script>
      </body></html>
    `;
    const info = parseAlgorithmRatingFromProfileHtml(
      html,
      'Ikupika',
      'https://atcoder.jp/users/Ikupika?contestType=algo&lang=en',
    );
    expect(info.status).toBe('rated');
    expect(info.contestType).toBe('algo');
    expect(info.rating).toBe(1029);
    expect(info.highestRating).toBe(1029);
    expect(info.ratedMatches).toBe(2);
    expect(info.lastContestName).toBe('ABC489');
    expect(info.participatedContestIds).toEqual(['abc488', 'abc489']);

    // Verify tier and points remaining for Ikupika (1029 -> 緑, target 水 1200, remaining 171)
    const tier = getRatingTier(info.rating);
    expect(tier.id).toBe('green');
    expect(tier.labelJa).toBe('緑');
    expect(tier.nextTierLabelJa).toBe('水');
    expect(tier.nextTierMinRating).toBe(1200);
    expect(getPointsToNextColor(info.rating)).toBe(171);
  });

  it('falls back to second dl-table HTML parsing when rating_history script is absent', () => {
    const html = `
      <table class="dl-table">
        <tr><th>Country/Region</th><td>Japan</td></tr>
      </table>
      <table class="dl-table mt-2">
        <tr><th>Rating</th><td><span class='user-red'>2958</span></td></tr>
        <tr><th>Highest Rating</th><td><span class='user-red'>3092</span></td></tr>
        <tr><th>Rated Matches <span>?</span></th><td>37</td></tr>
      </table>
    `;
    const info = parseAlgorithmRatingFromProfileHtml(
      html,
      'chokudai',
      'https://atcoder.jp/users/chokudai?contestType=algo&lang=en',
    );
    expect(info.status).toBe('rated');
    expect(info.rating).toBe(2958);
    expect(info.highestRating).toBe(3092);
    expect(info.ratedMatches).toBe(37);
  });

  it('returns unrated when an existing user page has no Algorithm rating history', () => {
    const html = '<html><body><h3>Profile</h3></body></html>';
    const info = parseAlgorithmRatingFromProfileHtml(
      html,
      'new_user',
      'https://atcoder.jp/users/new_user?contestType=algo&lang=en',
    );
    expect(info.status).toBe('unrated');
    expect(info.rating).toBeNull();
    expect(info.ratedMatches).toBe(0);
  });

  it('never substitutes an estimated rating when /api/rating fails or returns 404', async () => {
    const failFetch = vi.fn(async () => new Response('Bad Gateway', { status: 502 }));
    const errInfo = await fetchOfficialAlgorithmRating(
      'Ikupika',
      failFetch as unknown as typeof fetch,
    );
    expect(errInfo.status).toBe('error');
    expect(errInfo.rating).toBeNull();
    expect(errInfo.errorMessage).toBeTruthy();

    const notFoundFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 'not_found',
            userId: 'ghost',
            contestType: 'algo',
            rating: null,
            highestRating: null,
            ratedMatches: 0,
            lastContestName: null,
            lastContestEndEpochSecond: null,
            participatedContestIds: null,
            sourceUrl: 'https://atcoder.jp/users/ghost?contestType=algo&lang=en',
            fetchedAt: '2026-01-01T00:00:00Z',
            errorMessage: 'not found',
          }),
          { status: 404, headers: { 'content-type': 'application/json' } },
        ),
    );
    const nfInfo = await fetchOfficialAlgorithmRating(
      'ghost',
      notFoundFetch as unknown as typeof fetch,
    );
    expect(nfInfo.status).toBe('not_found');
    expect(nfInfo.rating).toBeNull();
  });
});

describe('Resilient 3-tier contests metadata loading', () => {
  it('falls back to /data/contests.json when /api/contests and direct kenkoooo.com fail', async () => {
    const attemptedUrls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      attemptedUrls.push(url);
      if (url === '/api/contests') {
        return new Response('Unavailable', { status: 502 });
      }
      if (url.includes('kenkoooo.com')) {
        throw new TypeError('Failed to fetch (CORS)');
      }
      if (url === '/data/contests.json') {
        return new Response(
          JSON.stringify([
            { id: 'abc489', startEpochSecond: 1797768000, durationSecond: 6000, title: 'ABC489' },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const contests = await fetchContests(mockFetch as unknown as typeof fetch);
    expect(attemptedUrls).toEqual([
      '/api/contests',
      'https://kenkoooo.com/atcoder/resources/contests.json',
      '/data/contests.json',
    ]);
    expect(contests).toHaveLength(1);
    expect(contests[0]?.id).toBe('abc489');
  });
});

describe('Rating function HTTP contract', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('rejects invalid IDs without contacting AtCoder', async () => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    const response = await handleRatingGet(new Request('https://example.test/api/rating?user='));
    expect(response.status).toBe(400);
    expect((await response.json()).status).toBe('error');
    expect(upstream).not.toHaveBeenCalled();
  });

  it('returns official rating and cache headers from a valid profile', async () => {
    const upstream = vi.fn(
      async () =>
        new Response(
          '<script>var rating_history=[{"EndTime":1797774000,"NewRating":1029}];</script>',
        ),
    );
    vi.stubGlobal('fetch', upstream);
    const response = await handleRatingGet(
      new Request('https://example.test/api/rating?user=Ikupika'),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('cache-control')).toContain('s-maxage=900');
    expect(await response.json()).toMatchObject({
      status: 'rated',
      rating: 1029,
      contestType: 'algo',
    });
    expect(upstream).toHaveBeenCalledWith(
      'https://atcoder.jp/users/Ikupika?contestType=algo&lang=en',
      expect.any(Object),
    );
  });

  it('preserves upstream failure rather than inventing a rating', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('busy', { status: 503 })),
    );
    const response = await handleRatingGet(
      new Request('https://example.test/api/rating?user=Ikupika'),
    );
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ status: 'error', rating: null });
  });
});
