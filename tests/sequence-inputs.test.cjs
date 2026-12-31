const assert = require('node:assert/strict');
const { mkdir, mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { startServer, connectLibrary } = require('./harness.cjs');

const project = { editor: 'BoneEditor_Animora', version: 1,
  board: { x: 320, y: 320, up: 65, down: 65, left: 65, right: 65, tws: [] },
  bones: [{ id: 1, kind: 'normal', x: 100, y: 300, angle: 90, rotate: 0,
    hspeed: 0, vspeed: 0, time: 0, duration: 60, length: 40, type: 0, out: false, tws: [] }],
  presets: [], nextId: 2, total: 240 };

// Use real mouse events, including pointer capture after leaving the input.
async function drag(page, field, pixels, { modifier, needle } = {}) {
  await field.scrollIntoViewIfNeeded();
  const point = await field.evaluate((input, needle) => {
    const rect = input.getBoundingClientRect(), style = getComputedStyle(input);
    let x = rect.left + rect.width / 2;
    if (needle !== undefined) {
      const start = input.value.indexOf(needle);
      if (start < 0) throw Error('Missing drag target: ' + needle);
      // DOM text measurement is independent of the editor's canvas hit testing.
      const span = document.createElement('span');
      span.style.cssText = 'position:fixed;white-space:pre;visibility:hidden';
      for (const key of ['fontFamily','fontSize','fontStyle','fontWeight','fontVariantNumeric']) span.style[key] = style[key];
      span.style.letterSpacing = style.letterSpacing;
      document.body.append(span);
      span.textContent = input.value.slice(0, start);
      const left = span.getBoundingClientRect().width;
      span.textContent += needle;
      const middle = (left + span.getBoundingClientRect().width) / 2;
      span.remove();
      const padding = parseFloat(style.paddingLeft);
      input.scrollLeft = Math.max(0, middle - (input.clientWidth - padding * 2) / 2);
      x = rect.left + parseFloat(style.borderLeftWidth) + padding + middle - input.scrollLeft;
    }
    return { x, y: rect.top + rect.height / 2 };
  }, needle);
  if (modifier) await page.keyboard.down(modifier);
  try {
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x, point.y - pixels, { steps: 4 });
    await page.mouse.up();
  } finally {
    if (modifier) await page.keyboard.up(modifier);
  }
  assert.equal(await page.locator('body').evaluate(e => e.classList.contains('number-dragging')), false);
}

test('sequence number and formula inputs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'uteu-sequence-inputs-'));
  await Promise.all(['projects', 'presets'].map(folder => mkdir(join(root, folder))));
  const server = await startServer(resolve(__dirname, '../src'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    assert.equal(resolve(root, '..'), resolve(tmpdir()));
    await rm(root, { recursive: true, force: true });
  });
  async function open(t, locale = 'zh-CN') {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
    await connectLibrary(page, root);
    await page.addInitScript(({ data, locale }) => {
      localStorage.setItem('uteu_locale', locale);
      if (!localStorage.getItem('uteu_v1')) localStorage.setItem('uteu_v1', JSON.stringify(data));
    }, { data: project, locale });
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.waitForFunction(() => window.__tlDebug);
    await page.evaluate(() => { window.__tlDebug.pick([1]); return document.fonts.ready; });
    return page;
  }
  async function batch(page) {
    await page.locator('#btn-batch').click();
    await page.locator('#sq-count').fill('3');
    await page.locator('#sq-spacingX').fill('0');
  }
  async function addRule(page) {
    await page.locator('#sq-field').selectOption('length');
    const field = page.locator('#sq-rules .sq-rule > input');
    await page.locator('#sq-rules input.number-control').waitFor();
    return field;
  }
  const tweenField = (page, name) => page.locator('#sq-tweens [name=' + name + ']');
  const saved = page => page.evaluate(() => window.__tlDebug.state.bones[0].repeatEffect.sequence);
  async function reloadSequence(page) {
    await page.reload();
    await page.waitForFunction(() => window.__tlDebug?.sequenceChildren.length === 3);
    await page.evaluate(() => window.__tlDebug.pick([1]));
    await page.locator('#seq-edit').click();
  }

  await t.test('default zero rule hints drag in both directions and persist as explicit values', async t => {
    const page = await open(t);
    await batch(page);
    await page.locator('#sq-field').selectOption('hspeed');
    const field = page.locator('#sq-rules .sq-rule > input');
    const mode = page.locator('#sq-rules .sq-rule > select');
    await page.locator('#sq-rules input.number-control').waitFor();
    for (const value of ['set', 'step', 'waveStep', 'sourceStep']) {
      await mode.selectOption('formula');
      await field.fill('base');
      await mode.selectOption(value);
      assert.equal(await field.inputValue(), '');
      assert.equal(await field.getAttribute('placeholder'), '0');
      await field.click();
      await field.press('Tab');
      assert.equal(await field.inputValue(), '', 'A click must not commit the hint');
      await drag(page, field, 12);
      assert.equal(await field.inputValue(), '2', value + ' increases from the displayed zero');
      await drag(page, field, -24);
      assert.equal(await field.inputValue(), '-2', value + ' decreases through zero');
    }
    await mode.selectOption('step');
    await page.locator('#sq-apply').click();
    assert.deepEqual((await saved(page)).rules, [{ key: 'hspeed', mode: 'step', expr: '-2' }]);
    assert.deepEqual(await page.evaluate(() => window.__tlDebug.sequenceChildren.map(b => b.hspeed)), [0,-2,-4]);
    await reloadSequence(page);
    assert.equal(await field.inputValue(), '-2');
  });

  await t.test('explicit zero values in rules, tween delay and increments drag without typing first', async t => {
    const page = await open(t);
    await batch(page);
    await page.locator('#sq-field').selectOption('hspeed');
    const field = page.locator('#sq-rules .sq-rule > input');
    await field.fill('0');
    await drag(page, field, -6);
    assert.equal(await field.inputValue(), '-1');
    await drag(page, field, 12);
    assert.equal(await field.inputValue(), '1');
    await page.locator('#sq-tween').selectOption('x');
    const delay = tweenField(page, 'delay');
    assert.equal(await delay.inputValue(), '0');
    await drag(page, delay, 6);
    assert.equal(await delay.inputValue(), '1');
    await drag(page, delay, -6);
    assert.equal(await delay.inputValue(), '0');
    await page.locator('[data-tween-mode=to]').selectOption('step');
    const amount = page.locator('[data-tween-increment=to]');
    assert.equal(await amount.inputValue(), '0');
    await drag(page, amount, -6);
    assert.equal(await amount.inputValue(), '-1');
    await drag(page, amount, 12);
    assert.equal(await amount.inputValue(), '1');
    await page.locator('#sq-apply').click();
    const sequence = await saved(page);
    assert.equal(sequence.rules[0].expr, '1');
    assert.equal(sequence.tweens[0].delay, '0');
    assert.deepEqual(sequence.tweens[0].increments.to, { mode: 'step', value: 1 });
  });

  await t.test('numeric rules drag both directions with modifiers and persist full precision', async t => {
    const page = await open(t);
    await batch(page);
    const field = await addRule(page);
    await field.fill('10.126789');
    await drag(page, field, 24);
    assert.equal(await field.inputValue(), '14.126789');
    await drag(page, field, -12);
    assert.equal(await field.inputValue(), '12.126789');
    await drag(page, field, 12, { modifier: 'Shift' });
    assert.equal(await field.inputValue(), '12.326789');
    await drag(page, field, 6, { modifier: 'Control' });
    assert.equal(await field.inputValue(), '22.326789');
    assert.equal(await field.evaluate(e => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').get.call(e)), '22.326789');
    await page.locator('#sq-apply').click();
    assert.deepEqual((await saved(page)).rules, [{ key: 'length', mode: 'formula', expr: '22.326789' }]);
    assert.deepEqual(await page.evaluate(() => window.__tlDebug.sequenceChildren.map(b => b.length)), [22.326789,22.326789,22.326789]);
    await reloadSequence(page);
    assert.equal(await field.inputValue(), '22.326789');
  });

  await t.test('tween endpoints, duration, delay and increments drag and store numeric results', async t => {
    const page = await open(t);
    await batch(page);
    await page.locator('#sq-tween').selectOption('x');
    for (const [name, initial, pixels, expected] of [
      ['from','5',6,'6'], ['to','40',-12,'38'], ['dur','20',12,'22'], ['delay','4',-6,'3']
    ]) {
      const field = tweenField(page, name);
      await field.fill(initial);
      await drag(page, field, pixels);
      assert.equal(await field.inputValue(), expected, name);
    }
    await page.locator('[data-tween-mode=to]').selectOption('step');
    const amount = page.locator('[data-tween-increment=to]');
    await amount.fill('1.25');
    await drag(page, amount, 6, { modifier: 'Shift' });
    await drag(page, amount, 6, { modifier: 'Control' });
    assert.equal(await amount.inputValue(), '11.35');
    await page.locator('#sq-apply').click();
    const track = (await saved(page)).tweens[0];
    assert.deepEqual([track.from,track.to,track.dur,track.delay,track.increments.to],
      ['6','38','22','3',{ mode: 'step', value: 11.35 }]);
    assert.deepEqual(await page.evaluate(() => window.__tlDebug.sequenceChildren.map(b => {
      const tw = b.tws[0]; return [tw.from,Number(tw.to.toFixed(9)),tw.dur,tw.delay];
    })), [[6,38,22,3],[6,49.35,22,3],[6,60.7,22,3]]);
    await reloadSequence(page);
    assert.equal(await tweenField(page, 'to').inputValue(), '38');
    assert.equal(await amount.inputValue(), '11.35');
  });

  await t.test('drags pointed literals in single and multiple number formulas, keeping blank base', async t => {
    const page = await open(t);
    await batch(page);
    const rule = await addRule(page);
    await rule.fill('base + i * 5');
    await drag(page, rule, 12, { needle: '5' });
    assert.equal(await rule.inputValue(), 'base + i * 7');
    await page.locator('#sq-tween').selectOption('x');
    const to = tweenField(page, 'to'), from = tweenField(page, 'from');
    await drag(page, from, 24);
    assert.equal(await from.inputValue(), '');
    await to.fill('base + 20');
    await drag(page, to, 24, { needle: '20' });
    await drag(page, to, -6, { needle: '24' });
    assert.equal(await to.inputValue(), 'base + 23');
    await to.fill('base + 20 + i * 5');
    await drag(page, to, 12, { needle: '20' });
    assert.equal(await to.inputValue(), 'base + 22 + i * 5');
    await drag(page, to, -12, { needle: '5' });
    assert.equal(await to.inputValue(), 'base + 22 + i * 3');
    await drag(page, to, 24, { needle: 'base' });
    assert.equal(await to.inputValue(), 'base + 22 + i * 3');
    await tweenField(page, 'delay').fill('i * 2');
    await drag(page, tweenField(page, 'delay'), 6, { needle: '2' });
    await tweenField(page, 'dur').fill('20 + w * 5');
    await drag(page, tweenField(page, 'dur'), -6, { needle: '5' });
    await page.locator('#sq-apply').click();
    const sequence = await saved(page);
    assert.equal(sequence.rules[0].expr, 'base + i * 7');
    assert.deepEqual(['from','to','dur','delay'].map(key => sequence.tweens[0][key]),
      ['', 'base + 22 + i * 3', '20 + w * 4', 'i * 3']);
    assert.deepEqual(await page.evaluate(() => window.__tlDebug.sequenceChildren.map(b =>
      [b.length,b.tws[0].to,b.tws[0].delay,b.tws[0].dur,Object.hasOwn(b.tws[0], 'from')])),
    [[40,122,0,20,false],[47,125,3,20,false],[54,128,6,20,false]]);
    await reloadSequence(page);
    assert.equal(await to.inputValue(), 'base + 22 + i * 3');
    assert.equal(await from.inputValue(), '');
  });

  await t.test('cycle lists, bare variables and incomplete formulas survive attempted drags and blur', async t => {
    const page = await open(t);
    await batch(page);
    const rule = await addRule(page), mode = page.locator('#sq-rules .sq-rule > select');
    for (const value of ['cycle','waveCycle','sourceCycle']) {
      await mode.selectOption(value);
      for (const text of ['10, 20, 30', '10']) {
        await rule.fill(text);
        await drag(page, rule, 24, { needle: '10' });
        await drag(page, rule, -12, { needle: '10' });
        await rule.press('Tab');
        assert.equal(await rule.inputValue(), text, value);
      }
    }
    await mode.selectOption('formula');
    for (const text of ['base','base + board.x','base + 20 +','10, 20, 30']) {
      await rule.fill(text);
      await drag(page, rule, 24);
      await rule.press('Tab');
      assert.equal(await rule.inputValue(), text);
    }
    assert.ok(await page.locator('#sq-apply').isDisabled());
    await rule.fill('base + 20');
    assert.ok(await page.locator('#sq-apply').isEnabled());
    assert.equal(await rule.getAttribute('aria-invalid'), null);
    await page.locator('#sq-cancel').click();
    assert.equal(await page.evaluate(() => window.__tlDebug.state.bones[0].repeatEffect), undefined);
  });

  await t.test('formula editing preserves expressions in the floating editor, Enter and storage', async t => {
    const page = await open(t);
    await batch(page);
    await page.locator('#sq-tween').selectOption('x');
    const field = tweenField(page, 'to'), floating = page.locator('#number-editor input');
    await field.fill('base + i * 5.123456789');
    await field.dblclick();
    assert.equal(await floating.inputValue(), 'base + i * 5.123456789');
    await floating.fill('base + i * 7.123456789');
    await floating.press('Enter');
    assert.equal(await field.inputValue(), 'base + i * 7.123456789');
    await field.dblclick();
    await floating.fill('base + i * 8');
    await floating.press('Escape');
    assert.equal(await field.inputValue(), 'base + i * 7.123456789');
    await field.dblclick();
    await floating.fill('base + 20');
    await floating.press('Tab');
    assert.equal(await field.inputValue(), 'base + 20');
    await field.fill('base + i * -2.5e1');
    await drag(page, field, 6, { needle: '-2.5e1' });
    assert.equal(await field.inputValue(), 'base + i * (-24)');
    await field.fill('base + 1');
    await drag(page, field, -12, { needle: '1' });
    assert.equal(await field.inputValue(), 'base + (-1)');
    await field.fill('base - 20');
    await drag(page, field, 6, { needle: '20' });
    assert.equal(await field.inputValue(), 'base - 21');
    await field.fill('base + -2^2');
    await drag(page, field, 6, { needle: '2' });
    assert.equal(await field.inputValue(), 'base + -3^2');
    await field.fill('10 + 20');
    await field.press('Enter');
    await page.locator('#sequence').waitFor({ state: 'hidden' });
    assert.equal((await saved(page)).tweens[0].to, '10 + 20');
    assert.deepEqual(await page.evaluate(() => window.__tlDebug.sequenceChildren.map(b => b.tws[0].to)), [30,30,30]);
  });

  await t.test('sequence fields use each locale pixel font at the existing UI size', async t => {
    for (const [locale,family,size] of [['zh-CN','FZXS',17],['en','FZXS',17],
      ['ru','OperatorJVE',17],['ja','Shinonome14',15],['ko','Galmuri14',16]]) {
      const page = await open(t, locale);
      const baseline = await page.locator('#i-x').evaluate(e => {
        const style = getComputedStyle(e); return [style.fontFamily,style.fontSize];
      });
      await batch(page);
      await addRule(page);
      await page.locator('#sq-tween').selectOption('x');
      await page.locator('[data-tween-mode=to]').selectOption('step');
      const selectors = ['#sq-count','#sq-rules input', '#sq-tweens [name=from]',
        '#sq-tweens [name=to]','#sq-tweens [name=dur]','#sq-tweens [name=delay]',
        '#sq-tweens [data-tween-increment=to]'];
      await page.evaluate(() => document.fonts.ready);
      for (const selector of selectors) {
        const actual = await page.locator(selector).evaluate(e => {
          const style = getComputedStyle(e);
          return { family: style.fontFamily.split(',')[0].replaceAll('"',''), size: parseFloat(style.fontSize) };
        });
        assert.deepEqual(actual, { family, size }, locale + ' ' + selector);
      }
      assert.ok(await page.evaluate(family => [...document.fonts].some(face => face.family === family && face.status === 'loaded'), family));
      assert.equal(await page.locator('body').evaluate(e => parseFloat(getComputedStyle(e).fontSize)), size);
      const to = tweenField(page, 'to');
      await to.fill('base + 20');
      await drag(page, to, 6, { needle: '20' });
      assert.equal(await to.inputValue(), 'base + 21', locale + ' literal hit testing');
      await page.locator('#sq-cancel').click();
      assert.deepEqual(await page.locator('#i-x').evaluate(e => {
        const style = getComputedStyle(e); return [style.fontFamily,style.fontSize];
      }), baseline);
      await page.close();
    }
  });

  await t.test('ordinary number controls still evaluate arithmetic and keep integer drag limits', async t => {
    const page = await open(t), field = page.locator('#i-x');
    await field.fill('10 + 20');
    await field.press('Tab');
    assert.equal(await page.evaluate(() => window.__tlDebug.state.bones[0].x), 30);
    await field.fill('base + 20');
    await field.press('Tab');
    assert.equal(await field.inputValue(), '30');
    assert.equal(await page.locator('#export-name').evaluate(e => e.classList.contains('number-control')), false);
    await batch(page);
    const count = page.locator('#sq-count');
    await count.fill('1');
    await drag(page, count, -12);
    assert.equal(await count.inputValue(), '1');
    await drag(page, count, 60, { modifier: 'Shift' });
    assert.equal(await count.inputValue(), '2');
    await drag(page, count, 6, { modifier: 'Control' });
    assert.equal(await count.inputValue(), '12');
  });
});
