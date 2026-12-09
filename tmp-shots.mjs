import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:3100';
const out = '/tmp/refshots';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
await page.goto(BASE + '/login');
await page.fill('input[name="email"]', 'admin@hk.pwc.com');
await page.fill('input[name="password"]', 'admin');
await Promise.all([page.waitForURL(/\/(admin|employee)/), page.click('button[type="submit"]')]);
await page.waitForTimeout(800);
const shot = async (name) => { await page.waitForTimeout(500); await page.screenshot({ path: `${out}/${name}.png`, fullPage: true }); console.log('shot', name); };

async function config(key, tabName, name) {
  await page.goto(BASE + `/admin/questions/${key}/config`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  if (tabName) { await page.getByRole('tab', { name: tabName, exact: false }).click(); await page.waitForTimeout(600); }
  await shot(name);
}

await config('it-json-incident-extraction', 'Question', 'mcq-config-question-tab');
await config('it-json-incident-extraction', null, 'mcq-config-scoring');
await config('finance-vendor-invoice-audit', 'Question', 'oe-config-question');
await config('finance-vendor-invoice-audit', 'Scoring', 'oe-config-scoring');
await config('finance-vendor-invoice-audit', 'Agent', 'oe-config-agent');
await config('finance-vendor-invoice-audit', 'Validation', 'oe-config-validation');
await config('operations-fix-prioritisation-evidence', 'Scoring', 'conv-config-scoring');
await config('operations-fix-prioritisation-evidence', 'Agent', 'conv-config-agent');
await config('operations-fix-prioritisation-evidence', 'Question', 'conv-config-question');

// expand first rubric field editor on conversation scoring
await page.goto(BASE + '/admin/questions/operations-fix-prioritisation-evidence/config', { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
await page.getByRole('tab', { name: 'Scoring' }).click();
await page.waitForTimeout(700);
const pens = page.locator('.pen-btn');
console.log('pens', await pens.count());
if (await pens.count()) { await pens.first().click(); await page.waitForTimeout(500); await shot('conv-config-scoring-editor'); }

// browse defaults dialog
await page.getByRole('button', { name: /Browse defaults/ }).click();
await page.waitForTimeout(600);
await shot('browse-defaults');
await page.keyboard.press('Escape');

// examinee screens
for (const [key, name] of [['it-json-incident-extraction','mcq-examinee'],['finance-vendor-invoice-audit','oe-examinee'],['operations-fix-prioritisation-evidence','conv-examinee']]) {
  await page.goto(BASE + `/admin/questions/${key}/examinee`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await shot(name);
}
// admin/configuration + platform + dashboard
for (const [p, name] of [['/admin/configuration','configuration'],['/admin/platform','platform'],['/admin/dashboard','dashboard'],['/admin/questions','questions'],['/admin/people','people']]) {
  await page.goto(BASE + p, { waitUntil: 'networkidle' }); await page.waitForTimeout(400); await shot(name);
}
// session report
const links = await page.locator('a[href^="/sessions/"]').all();
console.log('session links', links.length);
await browser.close();
