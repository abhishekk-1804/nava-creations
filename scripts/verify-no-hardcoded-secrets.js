/**
 * Scans all git-tracked text files (excluding binaries and lockfiles) for
 * hard-coded credentials, database URL passwords, Telegram bot tokens,
 * Resend API keys, AWS access keys, and private key blocks.
 *
 * SECURITY RULE: Output prints ONLY `<file>:<line> [<rule-name>]` — never the matched value.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.svg', '.avif',
  '.pdf', '.ttf', '.otf', '.woff', '.woff2', '.eot',
  '.zip', '.gz', '.tar', '.dump', '.bin', '.node', '.dll', '.exe',
]);

const SKIP_FILES = new Set([
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
]);

const ALLOWED_DOCS_RESEND_DUMMY = new Set([
  'docs/gate-2/ENVIRONMENT_AND_SECRETS.md',
]);

const PLACEHOLDER_PASSWORDS = new Set([
  'user',
  'password',
  'pass',
  'secret',
  'postgres',
  'placeholder',
  'changeme',
  'change-me',
  'pwd',
  'demo',
  'example',
  '***',
  'xxxx',
  'test',
]);

function isPlaceholderPassword(pw) {
  const clean = pw.trim();
  const lower = clean.toLowerCase();
  if (!clean) return true;
  if (PLACEHOLDER_PASSWORDS.has(lower)) return true;
  if (lower.startsWith('ci_test_')) return true;
  if (clean.startsWith('<') && clean.endsWith('>')) return true;
  if (clean.startsWith('[') && clean.endsWith(']')) return true;
  if (clean.startsWith('$') || clean.includes('${')) return true;
  if (clean.includes('...') || clean.includes('****')) return true;
  if (/^(?:replace|your|dummy|fake|mock|sample|example)[-_a-z0-9]*$/i.test(clean)) return true;
  return false;
}

const URL_CRED_RE = /[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/\s:@"'`]+:([^/\s@"'`]+)@/g;
const TELEGRAM_TOKEN_RE = /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/;
const RESEND_KEY_RE = /\bre_[A-Za-z0-9]{20,}\b/g;
const AWS_KEY_RE = /\bAKIA[0-9A-Z]{16}\b/;
const PRIVATE_KEY_RE = /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/;

function scanFile(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  if (!fs.existsSync(fullPath)) return [];
  const stat = fs.statSync(fullPath);
  if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return [];

  let content;
  try {
    content = fs.readFileSync(fullPath, 'utf8');
  } catch {
    return [];
  }
  if (content.includes('\u0000')) return [];

  const normalizedRel = relPath.replace(/\\/g, '/');
  const findings = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    URL_CRED_RE.lastIndex = 0;
    let m;
    while ((m = URL_CRED_RE.exec(line)) !== null) {
      const pw = m[1] || '';
      if (isPlaceholderPassword(pw)) continue;
      if (pw.length >= 24 || /^[0-9a-fA-F]{32,}$/.test(pw)) {
        findings.push({ file: normalizedRel, line: lineNo, rule: 'hardcoded-url-credential' });
      }
    }

    if (TELEGRAM_TOKEN_RE.test(line)) {
      findings.push({ file: normalizedRel, line: lineNo, rule: 'telegram-bot-token' });
    }

    RESEND_KEY_RE.lastIndex = 0;
    let rm;
    while ((rm = RESEND_KEY_RE.exec(line)) !== null) {
      const key = rm[0];
      if (ALLOWED_DOCS_RESEND_DUMMY.has(normalizedRel) && key === 're_' + '1234567890abcdef12345678') {
        continue;
      }
      findings.push({ file: normalizedRel, line: lineNo, rule: 'resend-api-key' });
    }

    if (AWS_KEY_RE.test(line)) {
      findings.push({ file: normalizedRel, line: lineNo, rule: 'aws-access-key' });
    }

    if (PRIVATE_KEY_RE.test(line)) {
      findings.push({ file: normalizedRel, line: lineNo, rule: 'private-key-block' });
    }
  }

  return findings;
}

function main() {
  const raw = execFileSync('git', ['ls-files'], { cwd: REPO_ROOT, encoding: 'utf8' });
  const files = raw
    .split(/\r?\n/)
    .map((f) => f.trim())
    .filter(Boolean)
    .filter((f) => {
      const base = path.basename(f);
      if (SKIP_FILES.has(base)) return false;
      const ext = path.extname(f).toLowerCase();
      if (BINARY_EXTS.has(ext)) return false;
      return true;
    });

  const allFindings = [];
  for (const rel of files) {
    allFindings.push(...scanFile(rel));
  }

  if (allFindings.length > 0) {
    console.error(`[FAIL] Hardcoded secret scan detected ${allFindings.length} finding(s):`);
    for (const f of allFindings) {
      console.error(`  ${f.file}:${f.line} [${f.rule}]`);
    }
    process.exit(1);
  }

  console.log(`[PASS] Hardcoded secret scan clean across ${files.length} tracked files.`);
}

main();
