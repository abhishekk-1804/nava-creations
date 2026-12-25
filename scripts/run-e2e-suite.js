/**
 * NAVA CREATIONS — E2E TEST RUNNER WITH TEST DATABASE ISOLATION
 * Fails fast if port 3000 is already occupied, verifies Gate B test DB safeguards,
 * starts the production-built Next.js server with isolated test DB credentials from .env.test,
 * waits for real child-owned HTTP readiness, executes Playwright (full or single spec:line),
 * and cleanly tears down.
 */

const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');
const http = require('http');
const net = require('net');
const path = require('path');
const { loadEnvTest, verifyTestDatabaseSafeguards } = require('./test-db-guard');

function checkPortFree(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    if (host) {
      server.listen(port, host);
    } else {
      server.listen(port);
    }
  });
}

async function assertPort3000Free() {
  const freeAll = await checkPortFree(3000);
  const freeV4 = await checkPortFree(3000, '127.0.0.1');
  const freeV6 = await checkPortFree(3000, '::1').catch(() => true);
  if (!freeAll || !freeV4 || !freeV6) {
    console.error('[FAIL] Port 3000 is already in use (EADDRINUSE). Stop the listening process before running E2E tests.');
    process.exit(1);
  }
}

function stopServerTree(serverProc) {
  if (!serverProc || !serverProc.pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(serverProc.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      serverProc.kill('SIGTERM');
    }
  } catch {}
}

function parsePlaywrightArgs(rawTarget) {
  const trimmed = (rawTarget || '').trim();
  if (!trimmed) return ['e2e/orders-checkout.spec.ts'];
  const tokens = trimmed.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [trimmed];
  return tokens.map((t) => t.replace(/^["']|["']$/g, ''));
}

async function main() {
  const rawTarget = process.argv.slice(2).join(' ') || 'e2e/orders-checkout.spec.ts';
  const parsedArgs = parsePlaywrightArgs(rawTarget);
  const noSeed = parsedArgs.includes('--no-seed');
  const playwrightTargetArgs = parsedArgs.filter((arg) => arg !== '--no-seed');
  const targetSpec = playwrightTargetArgs.join(' ');

  console.log('=============================================================');
  console.log('NAVA CREATIONS — PLAYWRIGHT E2E TEST RUNNER');
  console.log(`Target Spec: ${targetSpec}${noSeed ? ' (--no-seed)' : ''}`);
  console.log('=============================================================');

  // Fail fast before seeding or spawning if port 3000 is already taken
  await assertPort3000Free();

  const guard = verifyTestDatabaseSafeguards();
  console.log(`[PASS] Guard verified: Target DB "${guard.database}" on "${guard.host}".`);

  if (noSeed) {
    console.log('\n[0/3] Skipping database seed (--no-seed requested; DB guard verified).');
  } else {
    // Ensure database fixtures are seeded and reset to known initial state
    console.log('\n[0/3] Resetting test database fixtures...');
    execFileSync('node', [path.resolve(__dirname, 'seed-test-database.js')], { stdio: 'inherit' });
    execFileSync('node', [path.resolve(__dirname, 'seed-demo-catalog.js')], { stdio: 'inherit' });
  }

  const env = loadEnvTest();

  // Ephemeral per-run secrets clearly prefixed as test-only (never reused in production)
  const testOnlyAdminSecret = `test-only-e2e-admin-${crypto.randomBytes(24).toString('hex')}`;
  const testOnlySigningSecret = `test-only-e2e-sign-${crypto.randomBytes(24).toString('hex')}`;
  const testOnlyCronSecret = `test-only-e2e-cron-${crypto.randomBytes(24).toString('hex')}`;
  const testOnlyWebhookSecret = `test-only-e2e-webhook-${crypto.randomBytes(24).toString('hex')}`;
  const testOnlyResendWebhookSecret = `whsec_${crypto.randomBytes(32).toString('base64')}`;
  const testOnlyBrevoWebhookSecret = `test-only-e2e-brevo-${crypto.randomBytes(24).toString('hex')}`;

  const sharedTestEnv = {
    DATABASE_URL: env.DATABASE_URL,
    DIRECT_URL: env.DIRECT_URL,
    ADMIN_AUTH_SECRET: testOnlyAdminSecret,
    SESSION_SIGNING_SECRET: testOnlySigningSecret,
    CRON_SECRET: testOnlyCronSecret,
    UPI_WEBHOOK_SECRET: testOnlyWebhookSecret,
    RESEND_WEBHOOK_SECRET: testOnlyResendWebhookSecret,
    BREVO_WEBHOOK_SECRET: testOnlyBrevoWebhookSecret,
    RESEND_API_KEY: '',
    BREVO_API_KEY: '',
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASS: '',
    WHATSAPP_CLOUD_ACCESS_TOKEN: '',
    WHATSAPP_CLOUD_TOKEN: '',
    SMS_API_KEY: '',
    TELEGRAM_BOT_TOKEN: '',
    TELEGRAM_CHAT_ID: '',
    MERCHANT_UPI_VPA: 'nava.creations@bharatpe',
    MERCHANT_ONBOARDING_APPROVED: 'true',
    MERCHANT_DISPLAY_NAME: 'NAVA CREATIONS',
    COD_ENABLED: 'true',
    COD_POLICY_APPROVED: 'true',
    TRUST_PROXY: 'true',
    NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3000',
    NEXT_PUBLIC_SITE_URL: 'https://navacreations.com',
  };

  const serverEnv = {
    ...process.env,
    ...sharedTestEnv,
    NODE_ENV: 'production',
    APP_ENV: 'test',
    ALLOW_TEST_MOCK_STORAGE: 'true',
    ALLOW_TEST_NOTIFICATION_CAPTURE: 'true',
    PORT: '3000',
  };

  console.log('\n[1/3] Starting Next.js server on port 3000...');
  const webAppDir = path.resolve(__dirname, '../apps/web');
  const serverProc = spawn('npx', ['next', 'start', '-p', '3000'], {
    cwd: webAppDir,
    env: serverEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: true,
  });

  let serverExited = false;
  let serverExitCode = null;
  let sawEaddrInUse = false;

  serverProc.on('exit', (code) => {
    serverExited = true;
    serverExitCode = code;
  });

  serverProc.stdout.on('data', (d) => {
    const msg = d.toString().trim();
    if (msg.includes('Ready') || msg.includes('Starting')) {
      console.log(`[SERVER] ${msg}`);
    }
  });

  serverProc.stderr.on('data', (d) => {
    const text = d.toString().trim();
    if (text.includes('EADDRINUSE')) {
      sawEaddrInUse = true;
    }
    console.error(`[SERVER ERR] ${text}`);
  });

  // Wait for server to become responsive; abort immediately if child crashes or hits EADDRINUSE
  console.log('[2/3] Waiting for server readiness at http://127.0.0.1:3000...');
  let ready = false;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (serverExited || sawEaddrInUse) {
      try { serverProc.kill('SIGKILL'); } catch {}
      console.error(`[FAIL] Server process aborted before readiness (exit=${serverExitCode}, EADDRINUSE=${sawEaddrInUse}). Invalid run.`);
      process.exit(1);
    }
    try {
      await new Promise((resolve, reject) => {
        const req = http.get('http://127.0.0.1:3000/api/cart/validate', { timeout: 2000 }, (res) => {
          resolve(res.statusCode);
        });
        req.on('error', reject);
        req.on('timeout', () => req.destroy(new Error('timeout')));
      });
      if (serverExited || sawEaddrInUse) {
        try { serverProc.kill('SIGKILL'); } catch {}
        console.error('[FAIL] Child server exited during probe (EADDRINUSE). Aborting.');
        process.exit(1);
      }
      ready = true;
      console.log(`[PASS] Server is READY after ${i + 1}s.`);
      break;
    } catch {
      if ((i + 1) % 5 === 0) {
        console.log(`       Waiting... ${i + 1}s`);
      }
    }
  }

  if (!ready) {
    try { serverProc.kill('SIGKILL'); } catch {}
    console.error('[FAIL] Server failed to become ready within 60s.');
    process.exit(1);
  }

  // Run Playwright with full test DB & test secret env injected so single-spec runs work standalone
  console.log(`\n[3/3] Executing Playwright: ${playwrightTargetArgs.join(' ')}...`);
  const testProc = spawn(
    'npx',
    ['playwright', 'test', ...playwrightTargetArgs, '--project=chromium', '--reporter=list'],
    {
      cwd: webAppDir,
      env: {
        ...process.env,
        ...sharedTestEnv,
      },
      stdio: 'inherit',
      shell: true,
    }
  );

  testProc.on('close', (code) => {
    console.log(`\n[CLEANUP] Stopping Next.js server (PID ${serverProc.pid})...`);
    stopServerTree(serverProc);

    console.log(`=============================================================`);
    if (code === 0) {
      console.log(`[PASS] Playwright spec "${targetSpec}" PASSED (Exit code: 0)`);
    } else {
      console.error(`[FAIL] Playwright spec "${targetSpec}" FAILED (Exit code: ${code})`);
    }
    console.log(`=============================================================`);
    process.exit(code || 0);
  });
}

main().catch((err) => {
  console.error('[FATAL]', err.message);
  process.exit(1);
});
