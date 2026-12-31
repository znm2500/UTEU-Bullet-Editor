const assert = require('node:assert/strict');
const { mkdir, mkdtemp, rm } = require('node:fs/promises');
const { dirname, join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { pathToFileURL } = require('node:url');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { startServer, connectLibrary } = require('./harness.cjs');

test('larger editor text preserves locale fonts, narrow layouts and project data', async t => {
  const root = await mkdtemp(join(tmpdir(), 'uteu-typography-'));
  for (const folder of ['projects', 'presets']) await mkdir(join(root, folder));
  const server = await startServer(resolve(__dirname, '../src'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    assert.equal(dirname(root), tmpdir());
    await rm(root, { recursive: true, force: true });
  });
  const data = { editor: 'BoneEditor_Animora', version: 1,
    board: { x: 320, y: 320, up: 65, down: 65, left: 65, right: 65, tws: [] },
    bones: [{ id: 1, kind: 'normal', name: 'Typography bone', x: 100, y: 100, angle: 90, rotate: 0,
      hspeed: 0, vspeed: 0, time: 0, duration: 120, length: 60, type: 0, out: false,
      tws: [{ prop: 'length', delay: 0, dur: 60, type: 'SINE', ease: 'IN_OUT', to: 90 }] }],
    markers: [{ frame: 20, label: 'First long marker' }, { frame: 22, label: 'Second long marker' },
      { frame: 80, label: 'Visible marker' }], presets: [], nextId: 2, total: 240 };
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await connectLibrary(page, root);
  await page.addInitScript(data => {
    localStorage.setItem('uteu_locale', 'en');
    localStorage.setItem('uteu_v1', JSON.stringify(data));
    window.typeDraws = [];
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, x, y, ...args) {
      if (this.canvas.id === 'tl-cv') {
        window.typeDraws.push({ text: String(text), x, y, font: this.font });
        if (window.typeDraws.length > 2000) window.typeDraws.splice(0, 1000);
      }
      return fillText.call(this, text, x, y, ...args);
    };
  }, data);
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.waitForFunction(() => window.__tlDebug);
  const before = await page.evaluate(() => JSON.stringify(window.__tlDebug.state));
  const size = selector => page.locator(selector).first().evaluate(e => parseFloat(getComputedStyle(e).fontSize));
  const change = async locale => {
    const menu = page.locator('#toolbar > .toolbar-menu > summary');
    await menu.click();
    await page.locator('#opt-language').selectOption(locale);
    if (await page.locator('#opt-language').isVisible()) await menu.click();
    await page.evaluate(() => document.fonts.ready);
  };
  for (const [locale, pixels, family] of [
    ['zh-CN', 17, 'FZXS'], ['en', 17, 'FZXS'], ['ru', 17, 'OperatorJVE'],
    ['ja', 15, 'Shinonome14'], ['ko', 16, 'Galmuri14']
  ]) {
    await change(locale);
    await page.evaluate(() => window.__tlDebug.pick([1]));
    for (const selector of ['body', '#btn-add', '#i-x', '#i-length', '#tl-time']) {
      assert.equal(await size(selector), pixels, locale + ' ' + selector);
    }
    assert.ok(await page.locator('body').evaluate((e, family) => getComputedStyle(e).fontFamily.startsWith(family), family));
    for (const width of [1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: width === 1024 ? 650 : 1000 });
      assert.ok(await page.locator('#tl-head').evaluate(e => e.clientHeight < 50), locale + ' ' + width);
      for (const selector of ['#toolbar', '#tl-head', '.inspector-tabs']) {
        assert.ok(await page.locator(selector).evaluate(e => e.scrollWidth <= e.clientWidth), locale + ' ' + selector + ' ' + width);
      }
    }
    const marker = await page.evaluate(() => window.typeDraws.findLast(item => item.text === 'Visible marker'));
    assert.ok(marker, locale + ' marker is drawn');
    assert.equal(parseFloat(marker.font), Math.max(14, Math.round(pixels * .83)));
    assert.ok((await page.evaluate(() => window.__tlDebug.ruler)) >= 52);
    await page.setViewportSize({ width: 1024, height: 650 });
    await page.locator('#btn-batch').click();
    await page.locator('#sequence[open]').waitFor();
    assert.equal(await size('#sq-form label'), pixels);
    assert.ok(await page.locator('#sq-waves').evaluate(e => e.clientHeight >= parseFloat(getComputedStyle(e).fontSize) * 1.3));
    assert.ok(await page.locator('#sequence').evaluate(e => e.scrollWidth <= e.clientWidth));
    await page.locator('#sq-cancel').click();
    await page.locator('[data-inspector="tweens"]').click();
    await page.locator('#twq-list .curve-edit').first().click();
    await page.locator('#tw-pop[open]').waitFor();
    assert.equal(await size('#curve-help'), pixels);
    assert.equal(await size('#curve-form label'), pixels);
    await page.locator('#tw-pop-close').click();
    await page.locator('[data-inspector="properties"]').click();
    assert.equal(await page.evaluate(() => JSON.stringify(window.__tlDebug.state)), before);
  }
  const ruler = await page.locator('#tl-ruler').boundingBox();
  const markerX = await page.evaluate(() => window.__tlDebug.x(22, window.__tlDebug.metrics()));
  await page.mouse.move(ruler.x + markerX, ruler.y + 44);
  await page.locator('#tl-tip').waitFor({ state: 'visible' });
  assert.ok((await page.locator('#tl-tip').textContent()).startsWith('Second long marker'));
  await page.mouse.click(ruler.x + markerX, ruler.y + 44);
  assert.equal(await page.locator('#tl-goto').inputValue(), '22');
  assert.deepEqual(errors, []);
});

test('timeline text fits the pinned bitmap, dense marker rows and edge hover targets at desktop scales', async t => {
  const server = await startServer(resolve(__dirname, '../src'));
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  });
  const markers = [[0, '开场'], [15, '镜像骨阵'], [90, '横移'], [96, '旋合'], [190, '蓝橙对穿'],
    [265, '下砸'], [320, '橙横扫击'], [350, '回旋'], [365, '折返'], [430, '三色交替'],
    [465, '上升'], [540, '最后一段']].map(([frame, label]) => ({ frame, label }));
  const data = { ...require('../examples/curves.json'), total: 540, bones: [], markers };
  for (const deviceScaleFactor of [1, 1.25, 1.5, 2]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 936 }, deviceScaleFactor });
    await page.addInitScript(project => {
      localStorage.setItem('uteu_locale', 'zh-CN');
      localStorage.setItem('uteu_v1', JSON.stringify(project));
      const original = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function(text, x, y, ...args) {
        if (window.rulerText && this.canvas.id === 'tl-cv' && y < window.__tlDebug.ruler) {
          const metrics = this.measureText(text);
          window.rulerText.push({ text: String(text), x, y, right: x + metrics.width,
            top: y - metrics.actualBoundingBoxAscent, bottom: y + metrics.actualBoundingBoxDescent });
        }
        return original.call(this, text, x, y, ...args);
      };
    }, data);
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.__tlDebug);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const ruler = page.locator('#tl-ruler');
    const capture = () => page.evaluate(() => {
      window.rulerText = [];
      window.__tlDebug.seek(15);
      const text = window.rulerText;
      delete window.rulerText;
      return text;
    });
    for (const [width, height] of [[1200, 936], [1024, 650], [1440, 936]]) {
      await page.setViewportSize({ width, height });
      await capture();
      const bounds = await ruler.boundingBox();
      const frames = await page.evaluate(() => {
        const d = window.__tlDebug;
        return [347, 539].map(f => d.x(f, d.metrics()));
      });
      await page.mouse.move(bounds.x + frames[0], bounds.y + 12);
      const text = await capture();
      assert.ok(await ruler.evaluate(e => e.width === Math.round(e.clientWidth * devicePixelRatio) &&
        e.height === Math.round(e.clientHeight * devicePixelRatio) && getComputedStyle(e).imageRendering === 'pixelated'));
      const track = text.find(box => box.text === '轨道');
      assert.ok(track.top >= 0 && track.bottom <= 28);
      assert.ok(text.some(box => box.text === '347'));
      for (const box of text) {
        assert.ok(box.x >= 0 && box.right <= bounds.width && box.bottom <= bounds.height, box.text);
        assert.ok(!text.some(other => other !== box && other.top < box.bottom && other.bottom > box.top &&
          other.x < box.right && other.right > box.x), 'overlap at ' + box.text);
      }
      for (const { label } of markers) assert.ok(text.some(box => box.text === label), label);
      for (const frame of [0, 540]) {
        const marker = markers.find(m => m.frame === frame);
        const box = text.find(b => b.text === marker.label);
        if (!frame) assert.ok(box.y > 52);
        const position = { x: (box.x + box.right) / 2, y: box.y };
        await ruler.hover({ position });
        assert.ok((await page.locator('#tl-tip').textContent()).startsWith(marker.label));
        await ruler.click({ position });
        assert.equal(await page.locator('#tl-goto').inputValue(), String(frame));
      }
      await page.mouse.move(bounds.x + frames[1], bounds.y + 12);
      assert.ok((await capture()).some(box => box.text === '539' && box.right <= bounds.width));
    }
    await page.close();
  }

  // With the panel at its minimum height even two adjacent frames can share a hit area.
  const page = await browser.newPage({ viewport: { width: 1024, height: 650 }, deviceScaleFactor: 1.25 });
  const dense = [{ frame: 0, label: '镜像骨阵'.repeat(16) }, { frame: 1, label: '旋合' }];
  await page.addInitScript(project => {
    localStorage.setItem('uteu_locale', 'zh-CN');
    localStorage.setItem('uteu_v1', JSON.stringify(project));
    localStorage.setItem('uteu_tlh', '44');
  }, { ...data, markers: dense });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.waitForFunction(() => window.__tlDebug);
  const tip = page.locator('#tl-tip');
  for (const { frame, label } of dense) {
    const x = await page.evaluate(frame => window.__tlDebug.x(frame, window.__tlDebug.metrics()), frame);
    await page.locator('#tl-ruler').hover({ position: { x: Math.round(x), y: 40 } });
    assert.ok((await tip.textContent()).startsWith(label));
    assert.ok(await tip.evaluate(e => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= innerWidth));
  }
});

test('larger offline tutorial text fits every chapter and preserves print sizes', async t => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, offline: true });
  await page.goto(pathToFileURL(resolve(__dirname, '../docs/tutorial.html')).href + '#presets');
  const size = selector => page.locator(selector).first().evaluate(e => parseFloat(getComputedStyle(e).fontSize));
  for (const locale of ['zh', 'en', 'ru']) {
    await page.locator('#langs').selectOption(locale);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1440, 1024, 720, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(await size('article'), locale === 'ru' ? 20 : 19);
      for (const selector of ['#nav a', 'figcaption', '.download', '.timing-result']) {
        assert.equal(await size(selector), locale === 'ru' ? 18 : 17, selector);
      }
      const overflow = await page.evaluate(async () => {
        const failures = [];
        for (const article of document.querySelectorAll('article')) {
          location.hash = '#' + article.id.replace(/^page-/, '');
          await new Promise(requestAnimationFrame);
          if (document.documentElement.scrollWidth > innerWidth || article.scrollWidth > article.clientWidth) failures.push(article.id);
        }
        return failures;
      });
      assert.deepEqual(overflow, [], locale + ' ' + width);
    }
    await page.emulateMedia({ media: 'print' });
    assert.equal(await size('article'), 16);
    assert.equal(await size('figcaption'), 14);
    await page.emulateMedia({ media: 'screen' });
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
});
