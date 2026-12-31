const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');
const { chromium } = require('playwright');

const uiImages = ['guardArrow', 'platform', 'allprops', 'gbp', 'boardall', 'soulall', 'layerall',
  'presetWorkspace', 'presetSidebar', 'presetManager', 'presetDefinitions', 'presetBindings',
  'presetInstance', 'presetMod', 'propertyFormulas', 'sequenceTweenSteps', 'sequenceLayoutRules'];

test('tutorial UI illustrations include English and Russian images', async () => {
  const html = await readFile(resolve(__dirname, '../docs/tutorial.html'), 'utf8');
  const images = JSON.parse(html.match(/<script[^>]*id="images"[^>]*>([\s\S]*?)<\/script>/)[1]);
  for (const key of uiImages) {
    const chinese = images[key + '-zh'] || images[key];
    assert.ok(chinese, key);
    for (const language of ['en', 'ru']) {
      const image = images[key + '-' + language];
      assert.ok(image, key + ' needs a ' + language + ' screenshot');
      assert.notEqual(image[2], chinese[2], key + ' must use its localized screenshot');
    }
  }
  for (const key of ['presetWorkspace', 'presetSidebar', 'presetManager', 'presetDefinitions',
    'presetBindings', 'presetInstance', 'presetMod', 'sequenceTweenSteps', 'sequenceLayoutRules']) {
    const file = { presetWorkspace: 'preset-workspace', presetSidebar: 'preset-sidebar',
      presetManager: 'preset-manager', presetDefinitions: 'preset-author-definitions',
      presetBindings: 'preset-author-bindings', presetInstance: 'preset-instance', presetMod: 'preset-mod',
      sequenceTweenSteps: 'sequence-tweens', sequenceLayoutRules: 'sequence-rules' }[key];
    for (const language of ['en', 'ru']) {
      const source = await readFile(resolve(__dirname, '../docs/tutorial', file + '-' + language + '.webp'));
      assert.equal(images[key + '-' + language][2], source.toString('base64'), key + ' ' + language);
    }
  }
});

test('offline tutorial switches UI images and enlarged views with its language', async t => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, offline: true });
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  await page.goto(pathToFileURL(resolve(__dirname, '../docs/tutorial.html')).href + '#presets');
  for (const language of ['en', 'ru', 'zh', 'ru', 'en']) {
    await page.locator('#langs').selectOption(language);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => [...document.querySelectorAll('article img')].every(image => image.complete && image.naturalWidth));
    assert.equal(await page.locator('article').count(), 24);
    assert.equal(await page.locator('article img').count(), 208);
    assert.equal(await page.locator('#page-presets img').count(), 19);
    const keys = await page.locator('article .photo').evaluateAll(elements => elements.map(element => element.dataset.pic));
    for (const key of uiImages) {
      assert.ok(keys.includes(key + '-' + language) || (language === 'zh' && keys.includes(key)), key + ' ' + language);
      if (language !== 'zh') assert.ok(!keys.includes(key), 'No Chinese fallback for ' + key);
    }
    for (const key of ['presetDefinitions', 'presetBindings', 'presetInstance', 'presetMod']) {
      const picture = page.locator('#page-presets [data-pic="' + key + (language === 'zh' ? '' : '-' + language) + '"]');
      await picture.click();
      await page.locator('#lightbox[open]').waitFor();
      const image = await picture.locator('img').getAttribute('src');
      assert.equal(await page.locator('#large').getAttribute('src'), image);
      await page.locator('#close').click();
    }
    for (const width of [1440, 720, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await page.evaluate(() => { location.hash = '#examples'; });
  await page.locator('#page-examples:visible').waitFor();
  assert.equal(await page.locator('#page-examples [data-file]').count(), 27);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});
