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

if (failures > 0) {
  console.error(`\n[FATAL] Production bundle security check failed with ${failures} violation(s).`);
  process.exit(1);
}

console.log('[PASS] Verified zero test OTP/auth/webhook bypasses in production .next server bundles.');
