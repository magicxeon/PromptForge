// Run against Web Next. API calls are intercepted before they leave the browser.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({headless:true});
try {
  const page = await browser.newPage();
  const jobId = 'e66feac0-b73b-4464-96e5-21123388c757';
  let confirmations = 0;
  let status = 'awaiting_confirmation';
  const snapshot = () => ({id:jobId, method:'omni', status, stage:status, progress:5,
    estimatedCredits:12, estimatedOutputUsd:0.208512, billableSeconds:3, segmentCount:1});
  await page.addInitScript(() => localStorage.setItem('mpf.next.language','en'));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    const json = value => route.fulfill({json:value});
    if (path === '/api/auth/config') return json({contractVersion:1,authMode:'development_bypass',
      methods:{password:false,emailOtp:false,google:false,facebook:false},csrfToken:'fixture',
      policy:{otpDigits:6,otpExpiresSeconds:300,resendSeconds:30,passwordMinLength:8,passwordMaxLength:128},
      legal:{termsVersion:null,privacyVersion:null}});
    if (path === '/api/me') return json({userId:'fixture',username:'fixture',displayName:'Fixture',role:'admin',authMode:'development_bypass',accountStatus:'active'});
    if (path === '/api/web-next/config') return json({creditsEnabled:false});
    if (path.endsWith('/confirm')) {
      assert.deepEqual(request.postDataJSON(),{estimatedCredits:12,confirmed:true});
      confirmations++;
      status='running';
      return json(snapshot());
    }
    if (path.endsWith('/subtitle-cleanup/jobs')) {
      const plan = JSON.parse(new URL(request.url()).searchParams.get('plan'));
      assert.equal(plan.method,'omni');
      assert.equal(plan.segments.length,1);
      return json(snapshot());
    }
    if (path.endsWith(jobId)) return json(snapshot());
    return route.fulfill({status:404,json:{}});
  });
  await page.goto(new URL('/utilities',process.env.WEB_NEXT_TEST_URL || 'http://127.0.0.1:6502').href);
  assert.ok(await page.getByRole('radio',{name:'On this device'}).isChecked());
  await page.getByRole('radio',{name:/AI Removal/}).check();
  for (const width of [390,820,1440]) {
    await page.setViewportSize({width,height:900});
    assert.ok(await page.locator('.cleanup').evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  await page.locator('input[type=file]').setInputFiles({name:'fixture.mp4',mimeType:'video/mp4',buffer:Buffer.from('fixture')});
  await page.locator('.cleanup-frame video').evaluate(video => {
    Object.defineProperty(video,'duration',{value:2}); video.dispatchEvent(new Event('loadedmetadata'));
  });
  await page.getByRole('button',{name:'Estimate AI removal'}).click();
  await page.getByText(/12 Credits/).waitFor();
  await page.getByText(/0\.209/).waitFor();
  assert.equal(confirmations,0);
  await page.reload();
  await page.getByText(/12 Credits/).waitFor();
  assert.equal(confirmations,0);
  await page.getByRole('button',{name:'Send to Gemini and remove subtitles'}).click();
  await page.getByRole('progressbar').waitFor();
  assert.equal(confirmations,1);
  console.log('PASS default local, responsive method selector, private estimate, restored quote, one confirmed dispatch');
} finally {
  await browser.close();
}
