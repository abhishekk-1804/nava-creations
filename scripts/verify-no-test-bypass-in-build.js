/**
 * Verifies that compiled production build artifacts in `apps/web/.next/`
 * contain zero hardcoded OTP shortcuts, prototype login helpers, or sandbox bypasses.
 */
const fs = require('node:fs');
const path = require('node:path');

const nextServerDir = path.resolve(__dirname, '..', 'apps', 'web', '.next', 'server');
if (!fs.existsSync(nextServerDir)) {
  console.error('[FAIL] Production build directory not found:', nextServerDir);
  process.exit(1);
}

const TARGET_FILES = [
  'app/api/auth/login/route.js',
  'app/api/auth/register/route.js',
  'app/api/auth/verify-registration/route.js',
  'app/api/admin/auth/route.js',
  'app/api/orders/[orderNumber]/otp/route.js',
  'app/api/orders/[orderNumber]/confirm-upi/route.js',
  'app/api/webhooks/upi-credit/route.js',
  'app/admin/login/page.js',
];

const FORBIDDEN_PATTERNS = [
  { label: 'Hardcoded master OTP 123456', pattern: /['"`]123456['"`]/ },
  { label: 'Test OTP response key', pattern: /testOtp|isTestMode|isDefaultMasterOtp|testOtpStore/ },
  { label: 'Prototype Admin Helper', pattern: /Use Seed Admin|fillSeedAdmin/ },
  { label: 'Client sandbox webhook button', pattern: /simulate-bank-webhook-btn|handleSimulateBankWebhook/ },
  { label: 'Fake SIMULATED_DELIVERED status', pattern: /SIMULATED_DELIVERED/ },
  { label: 'Hardcoded webhook secret fallback', pattern: /nava-webhook-secret-2026/ },
];

let failures = 0;

for (const rel of TARGET_FILES) {
  const fullPath = path.join(nextServerDir, rel);
  if (!fs.existsSync(fullPath)) {
    console.error(`[FAIL] Expected compiled file missing: ${rel}`);
    failures++;
    continue;
  }
  const content = fs.readFileSync(fullPath, 'utf8');
  for (const check of FORBIDDEN_PATTERNS) {
    if (check.pattern.test(content)) {
      console.error(`[FAIL] Forbidden pattern (${check.label}) detected in production bundle: ${rel}`);
      failures++;
    }
  }
}

const adminAuthRouteFile = path.join(nextServerDir, 'app/api/admin/auth/route.js');
if (fs.existsSync(adminAuthRouteFile)) {
  const adminAuthBundle = fs.readFileSync(adminAuthRouteFile, 'utf8');
  if (
    !adminAuthBundle.includes('test-only-e2e-admin-') ||
    !adminAuthBundle.includes('ADMIN_BOOTSTRAP_TOKEN') ||
    !adminAuthBundle.includes('APP_ENV')
  ) {
    console.error('[FAIL] Admin auth route is missing the isolated E2E test-token / bootstrap hardening guards.');
    failures++;
  }
}

const mediaUploadRouteFile = path.join(nextServerDir, 'app/api/admin/media/upload/route.js');
if (fs.existsSync(mediaUploadRouteFile)) {
  const mediaBundle = fs.readFileSync(mediaUploadRouteFile, 'utf8');
  const chunkDir = path.join(nextServerDir, 'chunks');
  const chunkMatch = mediaBundle.match(/\.X\([^,]+,\s*\[([^\]]+)\]/);
  const directChunkIds = chunkMatch
    ? chunkMatch[1].split(',').map((id) => id.trim()).filter(Boolean)
    : [];
  const chunkTexts = directChunkIds
    .map((id) => path.join(chunkDir, `${id}.js`))
    .filter((p) => fs.existsSync(p))
    .map((p) => fs.readFileSync(p, 'utf8'));
  // Transitive helper chunks (e.g. env-validator chunk imported by image-storage chunk)
  const allServerChunks = fs.existsSync(chunkDir)
    ? fs
        .readdirSync(chunkDir)
        .filter((f) => f.endsWith('.js'))
        .map((f) => fs.readFileSync(path.join(chunkDir, f), 'utf8'))
    : [];
  const combinedMediaCode = [mediaBundle, ...chunkTexts].join('\n');
  const combinedAllChunks = [mediaBundle, ...allServerChunks].join('\n');

  if (
    !combinedMediaCode.includes('ALLOW_TEST_MOCK_STORAGE') ||
    !combinedAllChunks.includes('nava_gateb_test') ||
    !combinedAllChunks.includes('test-only-e2e-') ||
    !combinedAllChunks.includes('APP_ENV')
  ) {
    console.error('[FAIL] Media upload route is missing the 3-part isolated test-gate guard for mock image storage.');
    failures++;
  }
  if (
    !combinedAllChunks.includes('ALLOW_TEST_NOTIFICATION_CAPTURE') ||
    !combinedAllChunks.includes('ALLOW_TEST_NOTIFICATION_CAPTURE=true is strictly forbidden in production')
  ) {
    console.error('[FAIL] Production bundle is missing the 3-part isolated test-gate guard for notification capture transport.');
    failures++;
  }
}

const sessionStatusRouteFile = path.join(nextServerDir, 'app/api/admin/session-status/route.js');
if (!fs.existsSync(sessionStatusRouteFile)) {
  console.error('[FAIL] Expected compiled session-status route missing: app/api/admin/session-status/route.js');
  failures++;
} else {
  const sessionStatusBundle = fs.readFileSync(sessionStatusRouteFile, 'utf8');
  if (/untrusted-direct-client["']\s*===|===\s*["']untrusted-direct-client/.test(sessionStatusBundle)) {
    console.error('[FAIL] session-status route still compares against untrusted-direct-client.');
    failures++;
  }
  if (
    !sessionStatusBundle.includes('nava_gateb_test') ||
    !sessionStatusBundle.includes('test-only-e2e-') ||
    !sessionStatusBundle.includes('APP_ENV')
  ) {
    console.error('[FAIL] session-status route is missing the 3-part isolated test-gate guard.');
    failures++;
  }
}

const compiledMiddlewareFile = path.join(nextServerDir, 'middleware.js');
if (!fs.existsSync(compiledMiddlewareFile)) {
  console.error('[FAIL] Expected compiled middleware.js missing.');
  failures++;
} else {
  const mwBundle = fs.readFileSync(compiledMiddlewareFile, 'utf8');
  if (
    !mwBundle.includes('nava_gateb_test') ||
    !mwBundle.includes('test-only-e2e-') ||
    !mwBundle.includes('APP_ENV=test is forbidden in production')
  ) {
    console.error('[FAIL] middleware.js is missing the 3-part isolated test-gate / APP_ENV startup guard.');
    failures++;
  }
}

function walkJsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkJsFiles(full, out);
    } else if (entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

const nextRootDir = path.resolve(__dirname, '..', 'apps', 'web', '.next');
const CREDENTIAL_PATTERNS = [
  { label: 'Seeded test password Admin@Nava2026!', pattern: /Admin@Nava2026!/ },
  { label: 'Seeded customer password Password123!', pattern: /Password123!/ },
  { label: 'Internal test user domain @nava-creations.internal', pattern: /@nava-creations\.internal/ },
  { label: 'Hardcoded demo VPA nava.creations@bharatpe', pattern: /nava\.creations@bharatpe/ },
  { label: 'Literal Telegram bot token', pattern: /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/ },
];

for (const jsFile of [
  ...walkJsFiles(path.join(nextRootDir, 'server')),
  ...walkJsFiles(path.join(nextRootDir, 'static')),
]) {
  const bundleText = fs.readFileSync(jsFile, 'utf8');
  for (const check of CREDENTIAL_PATTERNS) {
    if (check.pattern.test(bundleText)) {
      console.error(`[FAIL] Test credential/user (${check.label}) detected in compiled production bundle: ${path.relative(nextRootDir, jsFile)}`);
      failures++;
    }
  }
}

if (failures > 0) {
  console.error(`\n[FATAL] Production bundle security check failed with ${failures} violation(s).`);
  process.exit(1);
}

console.log('[PASS] Verified zero test OTP/auth/webhook bypasses or test credentials in production .next server & static bundles.');
