#!/usr/bin/env node
/**
 * Fail the test run when a real-looking credential is tracked, or when a
 * tracked `.env*` file other than `.env.example` is committed.
 *
 * It reads only tracked files, prints paths and rule names (never the match),
 * and treats a file containing a NUL byte as binary. Keep real values in
 * `.env.local`, which is untracked and mode 0600.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const RULES = [
  { name: 'Paystack secret key', re: /\bsk_(?:live|test)_[0-9a-f]{40}\b/ },
  { name: 'Resend API key', re: /\bre_[A-Za-z0-9]{20,}\b/ },
  { name: 'Svix webhook secret', re: /\bwhsec_[A-Za-z0-9+/=]{20,}\b/ },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/ },
  { name: 'AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'OpenAI key', re: /\bsk-[A-Za-z0-9]{32,}\b/ },
  { name: 'private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

let tracked;
try {
  tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
} catch {
  console.log('check-secrets: not a git checkout, skipping the tracked-file scan.');
  process.exit(0);
}

const problems = [];
for (const file of tracked) {
  if (/^\.env($|\.)/.test(file) && file !== '.env.example') {
    problems.push(`${file}: tracked environment file (keep it untracked)`);
    continue;
  }
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  if (text.includes('\0')) continue;
  for (const rule of RULES) {
    if (rule.re.test(text)) problems.push(`${file}: possible ${rule.name}`);
  }
}

if (problems.length) {
  console.error('check-secrets: possible secrets in tracked files:');
  for (const problem of problems) console.error(`  ${problem}`);
  console.error('Move the value to .env.local (untracked, mode 0600) and rotate it if it was committed.');
  process.exit(1);
}

console.log(`check-secrets: ${tracked.length} tracked files, no secret patterns found.`);
