// Run with npm test from landing/. Only the local Astro build is served.
// Requests for installers are intercepted before they can leave this browser.
import assert from 'node:assert/strict';
import { preview } from 'astro';
import axe from 'axe-core';
import { chromium } from 'playwright-core';
import { GUIDES, RELEASE } from '../src/data/release.ts';

const server = await preview({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
let browser;
const baseURL = 'http://127.0.0.1:' + server.port;
const errors = [];

async function openPage(options = {}, init) {
  const page = await browser.newPage({ baseURL, ...options });
  page.setDefaultTimeout(7000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://**', route => route.abort());
  if (init) await init(page);
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  return page;
}

async function checkAccessibility(page) {
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () => (await window.axe.run()).violations
    .map(issue => [issue.id, issue.nodes.map(node => node.target)]));
  assert.deepEqual(violations, [], 'axe on ' + page.url() + ': ' + JSON.stringify(violations));
}

async function checkLayout(page) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Page overflow');
  assert.ok(await page.locator('[role=tab]:visible').evaluateAll(tabs => tabs.every(tab => {
    const rect = tab.getBoundingClientRect();
    return rect.left >= -1 && rect.right <= innerWidth + 1 && rect.height >= 44;
  })), 'Tabs must fit with a usable touch target');
}

async function checkTabs(page) {
  for (const group of await page.locator('[role=tablist]').all()) {
    const tabs = group.getByRole('tab');
    for (const tab of await tabs.all()) {
      await tab.click();
      const panel = page.locator('#' + await tab.getAttribute('aria-controls'));
      assert.equal(await tab.getAttribute('aria-selected'), 'true');
      assert.ok(await panel.isVisible());
      await panel.locator('img').evaluate(image => image.decode());
    }
    await tabs.last().press('ArrowRight');
    assert.ok(await tabs.first().evaluate(el => el.matches(':focus-visible')));
    await tabs.first().press('End');
    assert.equal(await tabs.last().getAttribute('aria-selected'), 'true');
    await tabs.last().press('Home');
    assert.equal(await tabs.first().getAttribute('aria-selected'), 'true');
  }
}

async function checkInstallers(page) {
  await page.locator('.nav-download').click();
  assert.equal(new URL(page.url()).hash, '#download');
  assert.ok(await page.locator('#installer-note').isVisible());
  await page.locator('#verify summary').click();
  assert.equal(await page.locator('.resource-links a').last().getAttribute('href'), RELEASE.checksumsUrl);
  for (const file of RELEASE.installers) {
    const link = page.locator('[data-installer=' + file.id + ']');
    assert.equal(await link.getAttribute('href'), file.url);
    const entry = link.locator('xpath=ancestor::article');
    assert.equal(await entry.locator('code').innerText(), file.sha256);
    assert.match(file.sha256, /^[a-f0-9]{64}$/);
    assert.ok((await page.locator('#verify').innerText()).includes(file.filename));
    await entry.locator('.copy').click();
    await entry.getByText('Checksum copied.').waitFor();
    assert.equal(await page.evaluate(() => window.copiedText), file.sha256);
    await page.route(file.url, route => route.fulfill({
      headers: { 'Content-Disposition': 'attachment; filename="' + file.filename + '"' },
      contentType: 'application/octet-stream', body: 'Test response only',
    }));
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
    assert.equal(download.suggestedFilename(), file.filename);
    assert.equal(download.url(), file.url);
    await download.delete();
  }
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await page.locator('.copy').first().click();
  await page.getByText(/Copy the selected checksum manually/).waitFor();
  assert.equal(await page.evaluate(() => getSelection().toString()), RELEASE.installers[0].sha256);
}

async function checkSize(width, height) {
  const mobile = width < 980;
  const page = await openPage({ viewport: { width, height }, hasTouch: mobile, reducedMotion: 'reduce' },
    page => page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async text => { window.copiedText = text; } },
    })));
  await page.keyboard.press('Tab');
  assert.ok(await page.locator('.skip').evaluate(el => el.matches(':focus-visible')));
  await page.keyboard.press('Enter');
  assert.equal(new URL(page.url()).hash, '#content');
  await checkLayout(page);
  const menu = page.locator('.mobile-nav summary');
  if (mobile) {
    await menu.click();
    await page.keyboard.press('Escape');
    assert.ok(await menu.evaluate(el => !el.parentElement.open && el === document.activeElement));
    await menu.click();
  }
  await page.locator(mobile ? '.mobile-nav a[href="/#lyrics"]' : '.main-nav a[href="/#lyrics"]').click();
  assert.equal(new URL(page.url()).hash, '#lyrics');
  assert.ok(await page.locator('#lyrics').evaluate(el => el.getBoundingClientRect().top >= document.querySelector('header').offsetHeight - 1));
  if (mobile) assert.equal(await page.locator('.mobile-nav').getAttribute('open'), null);
  await page.locator('.craft-list summary').click();
  await checkTabs(page);
  await checkLayout(page);
  assert.equal(await page.locator('video[src]').count(), 0, 'No automatic video loads with reduced motion');
  await page.locator('.deck[data-webgl=true]').waitFor();
  assert.equal(await page.locator('.deck').getAttribute('data-running'), 'false');
  for (const preset of await page.locator('.finishes button').all()) {
    await preset.click();
    assert.equal(await preset.getAttribute('aria-pressed'), 'true');
  }
  await page.locator('.platter').press('Enter');
  await page.locator('.deck[data-running=true]').waitFor();
  await page.locator('.deck-tools > button').click();
  await page.locator('.deck[data-running=false]').waitFor();
  await page.locator('.deck-tools button').last().click();
  await page.locator('html[data-shell=glass]').waitFor();
  await checkInstallers(page);
  for (const question of await page.locator('#faq summary').all()) await question.click();
  await checkAccessibility(page);
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('data-shell'), 'glass');
  await page.locator('.theme').click();
  await page.locator('html[data-shell=noir]').waitFor();
  await page.close();
  console.log('Passed navigation, keyboard, tabs, pressings, downloads, motion preference and axe at', width, height);
}

async function checkPlayback() {
  const page = await openPage({ reducedMotion: 'no-preference' });
  const hero = page.locator('.hero-preview');
  const record = hero.locator('[data-asset=record] video');
  const transport = hero.locator('.transport:visible');
  await hero.locator('.has-frame').waitFor();
  assert.equal(await page.locator('video[src]').count(), 1);
  await transport.click();
  assert.ok(await record.evaluate(el => el.paused));
  const atPause = await record.evaluate(el => el.currentTime);
  await page.waitForTimeout(150);
  assert.equal(await record.evaluate(el => el.currentTime), atPause);
  await transport.click();
  await hero.locator('[data-playing=true]').waitFor();
  await hero.evaluate(el => {
    const tabs = el.querySelectorAll('[role=tab]');
    for (const i of [2,1,2,0,1,0,2]) tabs[i].click();
  });
  await hero.locator('[data-asset=desktop].has-frame').waitFor();
  assert.equal(await page.locator('video').evaluateAll(list => list.filter(el => !el.paused).length), 1);
  await page.locator('.tour-link').click();
  await page.waitForFunction(() => document.querySelector('dialog video').currentTime > 0);
  assert.equal(await page.locator('dialog video').evaluate(el => el.duration), 24);
  assert.ok(await page.locator('.preview video').evaluateAll(list => list.every(el => el.paused)));
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('.tour-link').evaluate(el => el === document.activeElement));
  assert.ok(await page.locator('dialog video').evaluate(el => el.paused));
  await hero.getByRole('tab').first().click();
  await page.locator('.theme').click();
  await page.waitForFunction(() => {
    const video = document.querySelector('#hero-panel-0 video');
    return video.currentSrc.endsWith('record-glass.mp4') && !video.paused && video.currentTime > 0;
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => Array.from(document.querySelectorAll('video')).every(v => v.paused));
  await page.close();
  console.log('Passed video playback, pause, rapid tab changes, theme switch, tour and live motion changes');
}

async function checkFallbacks() {
  const page = await openPage({}, async page => {
    await page.route('**/*.mp4', r => r.abort());
    await page.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        return type === 'webgl2' ? null : getContext.call(this, type, ...args);
      };
    });
  });
  await page.locator('#hero-panel-0 .transport[hidden]').waitFor({ state: 'attached' });
  await page.locator('#hero-panel-0 img').evaluate(el => el.decode());
  await page.locator('.tour-link').click();
  await page.locator('dialog [role=status]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.platter').scrollIntoViewIfNeeded();
  await page.locator('.finishes button').last().click();
  await page.locator('.deck[data-material=splatter][data-webgl=false] .fallback-disc').waitFor();
  await page.close();
  console.log('Passed blocked videos and WebGL fallback');
}

try {
  browser = await chromium.launch({
    ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : { channel: process.env.BROWSER_CHANNEL || 'chrome' }),
    args: ['--enable-unsafe-swiftshader'],
  });
  for (const size of [[1440,900],[440,956],[320,750]]) await checkSize(...size);
  await checkPlayback();
  await checkFallbacks();
  const page = await openPage({ reducedMotion: 'reduce', viewport: { width: 320, height: 750 } });
  await checkAccessibility(page);
  for (const guide of GUIDES) {
    const response = await page.goto('/' + guide.slug + '/');
    assert.equal(response.status(), 200);
    await checkLayout(page);
    await checkAccessibility(page);
    assert.equal(await page.locator('[data-installer]').count(), RELEASE.installers.length);
  }
  assert.deepEqual(errors, []);
  console.log('Passed all guides. No uncaught page errors.');
} finally {
  await browser?.close();
  await server.stop();
}
