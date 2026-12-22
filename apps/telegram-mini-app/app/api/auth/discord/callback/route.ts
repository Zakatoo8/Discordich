import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const apiBase = process.env.API_BASE_URL ?? 'http://api:3001';
  const upstream = new URL('/auth/discord/callback', apiBase);
  upstream.search = request.nextUrl.search;
  try {
    const response = await fetch(upstream, { redirect: 'manual', cache: 'no-store' });
    const location = response.headers.get('location');
    if (location) return NextResponse.redirect(location, 302);
    const text = await response.text();
    return NextResponse.redirect(new URL(`/?discord=error&reason=${encodeURIComponent(text.slice(0,200))}`, request.url), 302);
  } catch {
    return NextResponse.redirect(new URL('/?discord=error&reason=api_unavailable', request.url), 302);
  }
}
