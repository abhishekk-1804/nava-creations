/**
 * Runs 3 mobile Lighthouse passes against the real production Next.js server
 * on port 3000 (isolated test DB) and reports per-run & median scores.
 */
const { execFileSync, spawn, execSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const crypto = require('node:crypto');
const { loadEnvTest, verifyTestDatabaseSafeguards } = require('./test-db-guard');

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

async function waitForServer(url, maxSeconds = 45) {
  for (let i = 0; i < maxSeconds; i++) {
    try {
      await new Promise((resolve, reject) => {
        const req = http.get(url, { timeout: 2000 }, (res) => {
          res.resume();
          resolve(res.statusCode);
        });
        req.on('error', reject);
        req.on('timeout', () => req.destroy(new Error('timeout')));
      });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error('Server did not become ready within timeout.');
}

async function main() {
  const guard = verifyTestDatabaseSafeguards();
  console.log(`[PASS] Environment Guard Verified: "${guard.database}" on "${guard.host}".`);

  const env = loadEnvTest();
  const webDir = path.resolve(__dirname, '..', 'apps', 'web');
  const nextBin = path.resolve(webDir, 'node_modules', 'next', 'dist', 'bin', 'next');
  const { chromium } = require(path.resolve(webDir, 'node_modules', '@playwright', 'test'));
  const systemChrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const chromeBinary = fs.existsSync(systemChrome) ? systemChrome : chromium.executablePath();
  let lhCli = path.resolve(__dirname, '..', 'node_modules', 'lighthouse', 'cli', 'index.js');
  if (!fs.existsSync(lhCli)) {
    const npxCache = path.join(process.env.LOCALAPPDATA || '', 'npm-cache', '_npx');
    if (fs.existsSync(npxCache)) {
      for (const dir of fs.readdirSync(npxCache)) {
        const candidate = path.join(npxCache, dir, 'node_modules', 'lighthouse', 'cli', 'index.js');
        if (fs.existsSync(candidate)) { lhCli = candidate; break; }
      }
    }
  }

  const noTestEnv = process.argv.includes('--no-test-env');
  const secretPrefix = noTestEnv ? 'prod-lh-' : 'test-only-e2e-lh-';
  const serverEnv = {
    ...process.env,
    DATABASE_URL: env.DATABASE_URL,
    DIRECT_URL: env.DIRECT_URL,
    NODE_ENV: 'production',
    ...(noTestEnv
      ? {}
      : {
          APP_ENV: 'test',
          ALLOW_TEST_MOCK_STORAGE: 'true',
        }),
    ADMIN_AUTH_SECRET: `${secretPrefix}admin-${crypto.randomBytes(16).toString('hex')}`,
    SESSION_SIGNING_SECRET: `${secretPrefix}sign-${crypto.randomBytes(16).toString('hex')}`,
    CRON_SECRET: `${secretPrefix}cron-${crypto.randomBytes(16).toString('hex')}`,
    UPI_WEBHOOK_SECRET: `${secretPrefix}hook-${crypto.randomBytes(16).toString('hex')}`,
    MERCHANT_UPI_VPA: 'nava.creations@bharatpe',
    MERCHANT_ONBOARDING_APPROVED: 'true',
    MERCHANT_DISPLAY_NAME: 'NAVA CREATIONS',
    NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3000',
    NEXT_PUBLIC_SITE_URL: 'https://navacreations.com',
    PORT: '3000',
  };
  if (noTestEnv) {
    delete serverEnv.APP_ENV;
    delete serverEnv.ALLOW_TEST_MOCK_STORAGE;
  }

  const serverProc = spawn(process.execPath, [nextBin, 'start', '-p', '3000'], {
    cwd: webDir,
    env: serverEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer('http://127.0.0.1:3000/api/settings');
    // Warm ISR caches before measuring steady-state mobile delivery
    await waitForServer('http://127.0.0.1:3000/');
    await waitForServer('http://127.0.0.1:3000/products/ruby-jadau-bridal-chuda');

    const targets = [
      { key: 'home', url: 'http://127.0.0.1:3000/' },
      { key: 'product', url: 'http://127.0.0.1:3000/products/ruby-jadau-bridal-chuda' },
    ];

    const summary = {};
    const outDir = path.resolve(__dirname, '..', 'docs', 'screenshots', 'v5-finish', 'step7');
    fs.mkdirSync(outDir, { recursive: true });

    for (const target of targets) {
      const runs = [];
      for (let r = 1; r <= 3; r++) {
        console.log(`[Lighthouse] Running mobile audit ${r}/3 for ${target.url}...`);
        const raw = execFileSync(
          process.execPath,
          [
            lhCli,
            target.url,
            '--output=json',
            '--output-path=stdout',
            '--quiet',
            '--only-categories=performance,accessibility,best-practices,seo',
            '--chrome-flags=--headless=new --no-sandbox --disable-gpu',
          ],
          {
            cwd: path.resolve(__dirname, '..'),
            env: { ...process.env, CHROME_PATH: chromeBinary },
            maxBuffer: 20 * 1024 * 1024,
            timeout: 90000,
            encoding: 'utf8',
          }
        );
        const json = JSON.parse(raw.slice(raw.indexOf('{')));
        const cats = json.categories || {};
        const audits = json.audits || {};
        const runMetric = {
          run: r,
          performance: Math.round((cats.performance?.score || 0) * 100),
          accessibility: Math.round((cats.accessibility?.score || 0) * 100),
          bestPractices: Math.round((cats['best-practices']?.score || 0) * 100),
          seo: Math.round((cats.seo?.score || 0) * 100),
          fcpMs: Math.round(audits['first-contentful-paint']?.numericValue || 0),
          lcpMs: Math.round(audits['largest-contentful-paint']?.numericValue || 0),
          tbtMs: Math.round(audits['total-blocking-time']?.numericValue || 0),
          cls: Number((audits['cumulative-layout-shift']?.numericValue || 0).toFixed(3)),
        };
        runs.push(runMetric);
        console.log(`   -> Run ${r}:`, JSON.stringify(runMetric));
      }

      summary[target.key] = {
        url: target.url,
        runs,
        median: {
          performance: median(runs.map((x) => x.performance)),
          accessibility: median(runs.map((x) => x.accessibility)),
          bestPractices: median(runs.map((x) => x.bestPractices)),
          seo: median(runs.map((x) => x.seo)),
          fcpMs: median(runs.map((x) => x.fcpMs)),
          lcpMs: median(runs.map((x) => x.lcpMs)),
          tbtMs: median(runs.map((x) => x.tbtMs)),
          cls: Number(median(runs.map((x) => x.cls * 1000)) / 1000),
        },
      };
    }

    const reportPath = path.join(
      outDir,
      noTestEnv ? 'lighthouse-mobile-no-test-env.json' : 'lighthouse-mobile.json'
    );
    fs.writeFileSync(reportPath, JSON.stringify({ envMode: noTestEnv ? 'no-test-env' : 'APP_ENV=test', ...summary }, null, 2));
    console.log('\n=== MOBILE LIGHTHOUSE MEDIAN SUMMARY ===');
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    if (process.platform === 'win32' && serverProc.pid) {
      try {
        execSync(`taskkill /PID ${serverProc.pid} /T /F`, { stdio: 'ignore' });
      } catch {}
    } else {
      serverProc.kill('SIGKILL');
    }
  }
}

main().catch((err) => {
  console.error('[LIGHTHOUSE FAILED]', err);
  process.exit(1);
});
