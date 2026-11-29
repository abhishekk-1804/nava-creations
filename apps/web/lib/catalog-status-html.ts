import { NextResponse } from 'next/server';

function buildStatusPageHtml(statusCode: 404 | 410): string {
  const isGone = statusCode === 410;
  const heading = isGone
    ? 'This piece has been retired from our collection'
    : 'This piece could not be found';
  const summary = isGone
    ? 'The catalogue piece you opened has been archived and is no longer offered — this item could not be found for purchase.'
    : 'The product or collection page you requested could not be found, is unpublished, or its preview link has expired.';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${heading} | NAVA CREATIONS Bengaluru</title>
  <style>
    :root { color-scheme: light; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #FDFBF7;
      color: #1C1917;
      display: flex;
      flex-direction: column;
    }
    header {
      background: #FAF6ED;
      border-bottom: 1px solid #EAE4D7;
      padding: 16px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .brand {
      font-family: Georgia, serif;
      font-size: 20px;
      letter-spacing: 0.16em;
      color: #5C1D38;
      text-decoration: none;
      font-weight: 600;
    }
    .nav-links {
      display: flex;
      gap: 16px;
      flex-wrap: wrap;
    }
    .nav-links a {
      font-size: 14px;
      color: #44403C;
      text-decoration: none;
      min-height: 44px;
      display: inline-flex;
      align-items: center;
      padding: 0 6px;
    }
    main {
      flex: 1;
      max-width: 680px;
      margin: 0 auto;
      padding: 64px 20px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
    }
    .eyebrow {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: #7A5813;
      margin: 0 0 12px;
    }
    h1 {
      font-family: Georgia, serif;
      font-size: clamp(26px, 4vw, 38px);
      line-height: 1.2;
      color: #5C1D38;
      margin: 0 0 16px;
      font-weight: 400;
    }
    p.copy {
      font-size: 15px;
      line-height: 1.6;
      color: #44403C;
      margin: 0 0 28px;
      max-width: 520px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      justify-content: center;
    }
    .btn-primary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      padding: 10px 24px;
      border-radius: 8px;
      background: #5C1D38;
      color: #FFFFFF;
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
    }
    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      padding: 10px 24px;
      border-radius: 8px;
      background: #FFFFFF;
      border: 1px solid #D6CFC2;
      color: #1C1917;
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
    }
  </style>
</head>
<body>
  <header>
    <a class="brand" href="/">NAVA CREATIONS</a>
    <nav class="nav-links" aria-label="Primary">
      <a href="/shop">Shop All</a>
      <a href="/track">Track Order</a>
      <a href="/contact">Contact &amp; Studio</a>
    </nav>
  </header>
  <main>
    <p class="eyebrow">Atelier Catalogue Notice &bull; HTTP ${statusCode}</p>
    <h1>${heading}</h1>
    <p class="copy">${summary}</p>
    <div class="actions">
      <a class="btn-primary" href="/shop">Explore Available Jewellery</a>
      <a class="btn-secondary" href="/">Return to Home</a>
    </div>
  </main>
</body>
</html>`;
}

export function buildCatalogStatusResponse(statusCode: 404 | 410): NextResponse {
  return new NextResponse(buildStatusPageHtml(statusCode), {
    status: statusCode,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, must-revalidate',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

function buildTransientCatalogResponse(params: {
  status: 429 | 503;
  title: string;
  heading: string;
  body: string;
  retryAfterSeconds: number;
}): NextResponse {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${params.title}</title>
  <style>
    body { margin: 0; min-height: 100vh; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #FDFBF7; color: #1C1917; display: flex; align-items: center; justify-content: center; padding: 24px; }
    .card { max-width: 520px; text-align: center; background: #FFFFFF; border: 1px solid #EAE4D7; border-radius: 16px; padding: 40px 28px; }
    h1 { font-family: Georgia, serif; font-size: 28px; font-weight: 400; color: #5C1D38; margin: 0 0 12px; }
    p { font-size: 15px; line-height: 1.6; color: #44403C; margin: 0 0 24px; }
    a { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 10px 24px; border-radius: 8px; background: #5C1D38; color: #FFFFFF; font-size: 14px; font-weight: 600; text-decoration: none; }
  </style>
</head>
<body>
  <main class="card">
    <h1>${params.heading}</h1>
    <p>${params.body}</p>
    <a href="/shop">Explore Shop</a>
  </main>
</body>
</html>`;
  return new NextResponse(html, {
    status: params.status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, must-revalidate',
      'Retry-After': String(Math.max(1, Math.round(params.retryAfterSeconds))),
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

export function buildCatalogUnavailableResponse(retryAfterSeconds = 30): NextResponse {
  return buildTransientCatalogResponse({
    status: 503,
    title: 'Temporarily Unavailable | NAVA CREATIONS Bengaluru',
    heading: 'Briefly refreshing our catalogue',
    body: 'We are having trouble checking this item right now. Please refresh in a few moments or explore our full atelier catalogue.',
    retryAfterSeconds,
  });
}

export function buildCatalogRateLimitedResponse(retryAfterSeconds = 60): NextResponse {
  return buildTransientCatalogResponse({
    status: 429,
    title: 'Please slow down | NAVA CREATIONS Bengaluru',
    heading: 'Too many requests in a short time',
    body: 'Please wait a few moments before browsing another piece, or return to the main collection.',
    retryAfterSeconds,
  });
}
