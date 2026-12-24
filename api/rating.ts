import {
  isValidAtCoderUserId,
  parseAlgorithmRatingFromProfileHtml,
  type OfficialRatingInfo,
} from '../src/services/ratingParser.js';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
};

/**
 * Vercel Serverless Function: GET /api/rating?user={userId}
 *
 * Fetches official AtCoder Algorithm rating from `https://atcoder.jp/users/{userId}?contestType=algo&lang=en`.
 * - Respects atcoder.jp/robots.txt (does NOT access Disallow'ed `/users/* /history/`).
 * - Strictly distinguishes Algorithm (`contestType=algo`) from Heuristic.
 * - Solves browser CORS restrictions on atcoder.jp with CDN caching.
 */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const userId = (url.searchParams.get('user') ?? '').trim();

  if (!isValidAtCoderUserId(userId)) {
    const body: OfficialRatingInfo = {
      status: 'error',
      userId,
      contestType: 'algo',
      rating: null,
      highestRating: null,
      ratedMatches: 0,
      lastContestName: null,
      lastContestEndEpochSecond: null,
      participatedContestIds: null,
      sourceUrl: '',
      fetchedAt: new Date().toISOString(),
      errorMessage: 'AtCoder ID の形式が不正です（半角英数字とアンダースコアのみ 1〜32 文字）。',
    };
    return new Response(JSON.stringify(body), { status: 400, headers: JSON_HEADERS });
  }

  const sourceUrl = `https://atcoder.jp/users/${encodeURIComponent(userId)}?contestType=algo&lang=en`;

  try {
    const upstream = await fetch(sourceUrl, {
      headers: {
        'User-Agent': 'AlgoNote/1.0 (+https://github.com/ikumiw0613-sys/AtCoder-study)',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (upstream.status === 404) {
      const body: OfficialRatingInfo = {
        status: 'not_found',
        userId,
        contestType: 'algo',
        rating: null,
        highestRating: null,
        ratedMatches: 0,
        lastContestName: null,
        lastContestEndEpochSecond: null,
        participatedContestIds: null,
        sourceUrl,
        fetchedAt: new Date().toISOString(),
        errorMessage: `AtCoder にユーザー「${userId}」が見つかりませんでした。`,
      };
      return new Response(JSON.stringify(body), {
        status: 404,
        headers: {
          ...JSON_HEADERS,
          'Cache-Control': 'public, s-maxage=300',
        },
      });
    }

    if (!upstream.ok) {
      const body: OfficialRatingInfo = {
        status: 'error',
        userId,
        contestType: 'algo',
        rating: null,
        highestRating: null,
        ratedMatches: 0,
        lastContestName: null,
        lastContestEndEpochSecond: null,
        participatedContestIds: null,
        sourceUrl,
        fetchedAt: new Date().toISOString(),
        errorMessage: `AtCoder 公式ページの取得に失敗しました (HTTP ${upstream.status})。`,
      };
      return new Response(JSON.stringify(body), { status: 502, headers: JSON_HEADERS });
    }

    const html = await upstream.text();
    const parsed = parseAlgorithmRatingFromProfileHtml(html, userId, sourceUrl);

    return new Response(JSON.stringify(parsed), {
      status: 200,
      headers: {
        ...JSON_HEADERS,
        'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=3600',
      },
    });
  } catch {
    const body: OfficialRatingInfo = {
      status: 'error',
      userId,
      contestType: 'algo',
      rating: null,
      highestRating: null,
      ratedMatches: 0,
      lastContestName: null,
      lastContestEndEpochSecond: null,
      participatedContestIds: null,
      sourceUrl,
      fetchedAt: new Date().toISOString(),
      errorMessage: 'AtCoder 公式レート取得時に通信エラーまたはタイムアウトが発生しました。',
    };
    return new Response(JSON.stringify(body), { status: 502, headers: JSON_HEADERS });
  }
}
