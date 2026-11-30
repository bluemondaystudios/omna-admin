// Clicks through sign-in, authenticator setup and Home against a fake Supabase, at phone and laptop sizes,
// and saves screenshots to screenshots/. Usage: npm run build (with VITE_SUPABASE_URL=https://fake.supabase.co
// and any VITE_SUPABASE_PUBLISHABLE_KEY), npx vite preview --port 4173, then: node e2e/phase0.cjs
// Playwright is pre-installed globally in the dev container; it isn't a project dependency.
const { createRequire } = require('node:module');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const req = createRequire(execSync('npm root -g').toString().trim() + '/');
const { chromium } = req('playwright');

const BASE = process.env.APP_URL || 'http://localhost:4173/';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const USER_ID = '00000000-0000-0000-0000-00000000000d';
// Inline QR placeholder (the real one comes from Supabase)
// Raw SVG, as Supabase sends it (supabase-js adds the data: prefix)
const QR = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"><rect width="29" height="29" fill="#fff"/><path d="M1 1h7v7H1zM21 1h7v7h-7zM1 21h7v7H1zM10 3h2v2h-2zM13 6h3v2h-3zM11 11h7v7h-7zM20 12h2v4h-2zM3 11h4v2H3zM23 20h3v3h-3zM12 22h4v2h-4z" fill="#0d2364"/></svg>');

function fake(page, opts) {
  let verified = false;
  opts.enrolls = 0;
  const factors = () => (verified || opts.enrolled ? [{ id: 'f1', factor_type: 'totp', status: 'verified', friendly_name: 'Omnacare Administrative', created_at: '2026-11-30T00:00:00Z', updated_at: '2026-11-30T00:00:00Z' }] : []);
  const user = () => ({ id: USER_ID, email: 'doctor@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z', factors: factors() });
  const session = (aal) => {
    // Short-lived tokens make the app refresh its login while the QR code is on screen (the old bug)
    const exp = Math.floor(Date.now() / 1000) + (opts.shortTokens ? 40 : 3600);
    const amr = aal === 'aal2' ? [{ method: 'totp', timestamp: exp - 10 }, { method: 'password', timestamp: exp - 60 }] : [{ method: 'password', timestamp: exp - 60 }];
    const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, aal, amr, exp, role: 'authenticated', session_id: 's1', aud: 'authenticated', iss: 'fake', iat: exp - 3600 })}.sig`;
    return { access_token: jwt, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r' + aal, user: user() };
  };
  return page.route('https://fake.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p === '/auth/v1/token') return json(session(url.searchParams.get('grant_type') === 'refresh_token' && verified ? 'aal2' : 'aal1'));
    if (p === '/auth/v1/user') return json(user());
    if (p === '/auth/v1/factors' && route.request().method() === 'POST') { opts.enrolls++; return json({ id: 'f1', type: 'totp', friendly_name: 'Omnacare Administrative', totp: { qr_code: QR, secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/x' } }); }
    if (/\/auth\/v1\/factors\/f1\/challenge$/.test(p)) return json({ id: 'c1', type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 });
    if (/\/auth\/v1\/factors\/f1\/verify$/.test(p)) {
      const body = JSON.parse(route.request().postData() || '{}');
      if (body.code !== '123456') return json({ code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered', error_code: 'mfa_verification_failed' }, 422);
      verified = true;
      return json(session('aal2'));
    }
    if (p === '/auth/v1/logout') return route.fulfill({ status: 204 });
    if (p === '/rest/v1/rpc/whoami') return json([{ display_name: 'Faatimah Essop', role: 'clinician', is_admin: true, mfa_ok: verified || opts.notRequired === true }]);
    if (p === '/rest/v1/practice_settings') return json({ idle_sign_out_minutes: 15 });
    return json({ message: `fake: no route for ${p}` }, 404);
  });
}

(async () => {
  fs.mkdirSync('screenshots', { recursive: true });
  const browser = await chromium.launch();
  for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1366, height: 768 }]]) {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const opts = { shortTokens: name === 'phone' };
    await fake(page, opts);
    await page.goto(BASE + '#/');
    await page.getByRole('heading', { name: 'Sign in' }).waitFor();
    await page.screenshot({ path: `screenshots/${name}-1-sign-in.png` });

    await page.getByLabel('Email').fill('doctor@example.com');
    await page.getByLabel('Password').fill('secret-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('heading', { name: 'Protect your account' }).waitFor();
    await page.getByAltText('QR code for your authenticator app').waitFor();
    await page.screenshot({ path: `screenshots/${name}-2-authenticator-setup.png`, fullPage: true });

    if (opts.shortTokens) {
      // Stay on the QR code while the login refreshes in the background (like switching to the authenticator app)
      const tokenCalls = () => page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.includes('/auth/v1/token')).length);
      const before = await tokenCalls();
      await page.waitForFunction((n) => performance.getEntriesByType('resource').filter((e) => e.name.includes('/auth/v1/token')).length > n, before, { timeout: 60_000 });
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForTimeout(1000);
      if (opts.enrolls !== 1) throw new Error(`the QR code changed while the login refreshed (${opts.enrolls} enrolments)`);
      console.log('  ok  the QR code stays the same while the login refreshes');
    }
    await page.getByLabel('6-digit code').fill('000000');
    await page.getByRole('button', { name: 'Turn on and continue' }).click();
    await page.getByText("That code didn't work").waitFor();

    await page.getByLabel('6-digit code').fill('123456');
    await page.getByRole('button', { name: 'Turn on and continue' }).click();
    await page.getByRole('heading', { name: /Good (morning|afternoon|evening), Faatimah/ }).waitFor();
    await page.screenshot({ path: `screenshots/${name}-3-today.png` });

    await page.getByRole('button', { name: 'New' }).first().click();
    await page.getByRole('dialog').waitFor();
    await page.waitForTimeout(400); // let the slide-up finish
    await page.screenshot({ path: `screenshots/${name}-4-new-sheet.png` });
    await page.keyboard.press('Escape');

    await page.getByRole('link', { name: 'More' }).first().click();
    await page.getByRole('heading', { name: 'More' }).waitFor();
    await page.screenshot({ path: `screenshots/${name}-5-more.png` });
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('heading', { name: 'Sign in' }).waitFor();

    // Returning user: password, then just the code
    const page2 = await ctx.newPage();
    await fake(page2, { enrolled: true });
    await page2.goto(BASE + '#/');
    await page2.getByLabel('Email').fill('doctor@example.com');
    await page2.getByLabel('Password').fill('secret-password');
    await page2.getByRole('button', { name: 'Sign in' }).click();
    await page2.getByRole('heading', { name: 'Enter your code' }).waitFor();
    await page2.screenshot({ path: `screenshots/${name}-6-code.png` });

    const scroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    if (scroll) errors.push('horizontal scroll');
    if (errors.length) throw new Error(`${name}: ${errors.join('; ')}`);
    console.log(`${name}: ok`);
    await ctx.close();
  }
  // With the authenticator step switched off in Settings, sign-in goes straight to Today
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await fake(page, { notRequired: true });
    await page.goto(BASE + '#/');
    await page.getByLabel('Email').fill('doctor@example.com');
    await page.getByLabel('Password').fill('secret-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('heading', { name: /Good (morning|afternoon|evening), Faatimah/ }).waitFor();
    if (await page.getByLabel('6-digit code').count()) throw new Error('asked for a code although it is switched off');
    console.log('  ok  switched off: password only, straight to Today');
    await ctx.close();
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
