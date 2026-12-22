// Vercel Function: forwards the three poe.ninja PoE 2 endpoints the site needs.
// poe.ninja sends no CORS headers, so the browser cannot call it directly. Responses are cached on
// Vercel's CDN for 10 minutes (poe.ninja itself caches for 10), so many visitors cost poe.ninja
// about one request per category per 10 minutes.
//
// vercel.json rewrites /api/ninja/<path>?<query> to /api/ninja?path=<path>&<query>.
// In `npm run dev`, vite.config.ts proxies /api/ninja/* to poe.ninja the same way.

const UPSTREAM = 'https://poe.ninja/poe2/api/'

/** The only paths forwarded: this is not an open proxy. */
export const ALLOWED_PATHS = new Set([
  'data/index-state',
  'economy/exchange/current/overview',
  'economy/stash/current/item/overview',
])

/**
 * Builds the poe.ninja URL for a request to this function, or returns an error message.
 * @param {URL} url
 * @returns {{ upstream: URL } | { error: string }}
 */
export function buildUpstream(url) {
  // The rewrite puts the path in ?path=; read it from the URL itself too in case the function
  // sees the original /api/ninja/<path> address.
  const fromUrl = url.pathname.startsWith('/api/ninja/') ? url.pathname.slice('/api/ninja/'.length) : ''
  const path = (url.searchParams.get('path') || decodeURIComponent(fromUrl)).replace(/^\/+|\/+$/g, '')
  if (!ALLOWED_PATHS.has(path)) return { error: 'unknown path' }

  const upstream = new URL(path, UPSTREAM)
  if (path !== 'data/index-state') {
    const league = url.searchParams.get('league') ?? ''
    const type = url.searchParams.get('type') ?? ''
    if (!league || league.length > 80) return { error: 'bad league' }
    if (!/^[A-Za-z]{1,40}$/.test(type)) return { error: 'bad type' }
    upstream.searchParams.set('league', league)
    upstream.searchParams.set('type', type)
  }
  return { upstream }
}

/**
 * @param {Request} request
 * @returns {Promise<Response>}
 */
export async function GET(request) {
  const built = buildUpstream(new URL(request.url))
  if ('error' in built) {
    return Response.json({ error: built.error }, { status: 400 })
  }

  let response
  try {
    response = await fetch(built.upstream, {
      headers: { 'User-Agent': 'HWFilterAuto-web/0.1', Accept: 'application/json' },
    })
  } catch (error) {
    return Response.json({ error: `poe.ninja unreachable: ${error}` }, { status: 502 })
  }

  const body = await response.text()
  return new Response(body, {
    status: response.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': response.ok
        ? 'public, max-age=60, s-maxage=600, stale-while-revalidate=1800'
        : 'public, s-maxage=60',
    },
  })
}
