interface RawContest {
  id?: unknown;
  start_epoch_second?: unknown;
  duration_second?: unknown;
  title?: unknown;
}

const CONTESTS_UPSTREAM = 'https://kenkoooo.com/atcoder/resources/contests.json';

/**
 * Vercel Serverless Function: GET /api/contests
 *
 * Proxies AtCoder Problems `contests.json` server-side to avoid intermittent
 * CloudFront CORS cache mismatches in browsers, trims unused fields, and caches at the edge.
 */
export async function GET(): Promise<Response> {
  try {
    const upstream = await fetch(CONTESTS_UPSTREAM, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'AlgoNote/1.0 (+https://github.com/ikumiw0613-sys/AtCoder-study)',
      },
      signal: AbortSignal.timeout(12000),
    });

    if (!upstream.ok) {
      return new Response(
        JSON.stringify({ error: `Upstream returned HTTP ${upstream.status}` }),
        {
          status: 502,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        },
      );
    }

    const raw = (await upstream.json()) as unknown;
    if (!Array.isArray(raw)) {
      return new Response(JSON.stringify({ error: 'Invalid upstream format' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    const trimmed = (raw as RawContest[])
      .filter(
        (c) =>
          typeof c.id === 'string' &&
          typeof c.start_epoch_second === 'number' &&
          typeof c.duration_second === 'number',
      )
      .map((c) => ({
        id: (c.id as string).toLowerCase(),
        startEpochSecond: c.start_epoch_second as number,
        durationSecond: c.duration_second as number,
        title: typeof c.title === 'string' ? c.title : (c.id as string),
      }));

    return new Response(JSON.stringify(trimmed), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  } catch {
    return new Response(
      JSON.stringify({ error: 'Failed to fetch contests metadata from upstream' }),
      {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      },
    );
  }
}
