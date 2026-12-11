#!/usr/bin/env node
// Small post-deploy check for the auth pages. Catches the failure where the
// page ships unstyled because the stylesheet/script hand-off is broken.
const base = process.argv[2] || process.env.BASE_URL || 'https://cosmoryth.freebuff.site';
const checks = [
  { path: '/auth/signin', status: 200, type: /text\/html/ },
  { path: '/auth/accounts.css', status: 200, type: /text\/css/ },
  { path: '/auth/lamp.js', status: 200, type: /text\/javascript/ },
  { path: '/auth/code-timer.js', status: 200, type: /text\/javascript/ },
];

let failed = 0;
for (const c of checks) {
  const url = base.replace(/\/$/, '') + c.path;
  try {
    const res = await fetch(url);
    const type = res.headers.get('content-type') || '';
    const ok = res.status === c.status && c.type.test(type);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${c.path} -> ${res.status} ${type}`);
    if (!ok) failed += 1;
    if (c.path === '/auth/signin' && res.ok) {
      const html = await res.text();
      const linked = /<link[^>]+href=["']\/auth\/accounts\.css["']/.test(html);
      console.log(`${linked ? 'PASS' : 'FAIL'} ${c.path} links /auth/accounts.css`);
      if (!linked) failed += 1;
    }
  } catch (err) {
    console.log(`FAIL ${c.path} -> ${err.message}`);
    failed += 1;
  }
}

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log('all auth page checks passed');