const assert = require('node:assert/strict');
const { mkdir, mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { startServer, connectLibrary } = require('./harness.cjs');

const bone = (id, x = 100) => ({ id, kind: 'normal', x, y: 300, angle: 90, rotate: 0,
  hspeed: 0, vspeed: 0, time: 0, duration: 90, length: 40, type: 0, out: false, tws: [] });
const project = (bones, extra = {}) => ({ editor: 'BoneEditor_Animora', version: 1,
  board: { x: 320, y: 320, up: 65, down: 65, left: 65, right: 65, tws: [] },
  bones, presets: [], nextId: 100, total: 240, ...extra });
const sortPoints = points => points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

test('sequence layout property rules', async t => {
  const root = await mkdtemp(join(tmpdir(), 'uteu-sequence-rules-'));
  await Promise.all(['projects', 'presets'].map(folder => mkdir(join(root, folder))));
  const server = await startServer(resolve(__dirname, '../src'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  t.after(async () => {
    await browser.close(); server.close();
    assert.equal(resolve(root, '..'), resolve(tmpdir()));
    await rm(root, { recursive: true, force: true });
  });
  async function open(t, data = project([bone(1)])) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
    await connectLibrary(page, root);
    await page.addInitScript(data => {
      localStorage.setItem('uteu_locale', 'zh-CN');
      if (!localStorage.getItem('uteu_v1')) localStorage.setItem('uteu_v1', JSON.stringify(data));
    }, data);
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.waitForFunction(() => window.__tlDebug);
    return page;
  }
  async function edit(page, ids = [1]) {
    await page.evaluate(ids => window.__tlDebug.pick(ids), ids);
    await page.locator('#btn-batch').click();
  }
  async function rule(page, key, mode, expr) {
    await page.locator('#sq-field').selectOption(key);
    const row = page.locator('#sq-rules .sq-rule[data-key="' + key + '"]');
    await row.locator('select').selectOption(mode);
    await row.locator('input').fill(expr);
    return row;
  }
  const children = page => page.evaluate(() => window.__tlDebug.sequenceChildren);

  await t.test('spacing rules support every mode across copies, waves and the original selection order', async t => {
    const page = await open(t, project([bone(1), bone(2, 200)]));
    const cases = [
      ['set', '7', () => 7],
      ['step', '5', i => 20 + i * 5],
      ['waveStep', '5', (i, w) => 20 + w * 5],
      ['sourceStep', '5', (i, w, j) => 20 + j * 5],
      ['cycle', '10, 30', i => [10, 30][i % 2]],
      ['waveCycle', '10, 30', (i, w) => [10, 30][w % 2]],
      ['sourceCycle', '10, 30', (i, w, j) => [10, 30][j % 2]],
      ['formula', 'base + i * 2 + w * 5 + j * 7', (i, w, j) => 20 + i * 2 + w * 5 + j * 7]
    ];
    for (const [mode, expr, spacing] of cases) {
      await edit(page, [2, 1]);
      for (const [key, value] of Object.entries({ count: 3, waves: 2, interval: 30, spacingX: 20, spacingY: 0 }))
        await page.locator('#sq-' + key).fill(String(value));
      await rule(page, 'sequence.spacingX', mode, expr);
      await page.locator('#sq-apply').click();
      const result = await children(page), expected = [];
      for (const [j, origin] of [[0, 200], [1, 100]])
        for (let w = 0; w < 2; w++) for (let i = 0; i < 3; i++)
          expected.push([w * 30, origin + i * spacing(i, w, j)]);
      assert.deepEqual(sortPoints(result.map(b => [b.time, b.x])), sortPoints(expected), mode);
      assert.ok(result.every(b => Object.keys(b).every(key => !key.startsWith('sequence.'))));
    }
    const before = (await children(page)).map(b => [b.time, b.x, b.y]);
    const code = await page.evaluate(() => window.__tlDebug.export());
    assert.doesNotMatch(code, /NaN|undefined|sequence[.]|@@/);
    await page.reload();
    await page.waitForFunction(() => window.__tlDebug?.sequenceChildren.length === 12);
    assert.deepEqual((await children(page)).map(b => [b.time, b.x, b.y]), before);
    assert.equal(await page.evaluate(() => window.__tlDebug.export()), code);
    await edit(page, [1, 2]);
    const row = page.locator('#sq-rules [data-key="sequence.spacingX"]');
    assert.equal(await row.locator('input').inputValue(), cases.at(-1)[1]);
    await page.locator('#sq-bake').click();
    const baked = await page.evaluate(() => window.__tlDebug.state.bones);
    assert.equal(baked.length, 12);
    assert.deepEqual(sortPoints(baked.map(b => [b.time, b.x])), sortPoints(before.map(([time, x]) => [time, x])));
    assert.ok(baked.every(b => !b.repeatEffect));
  });

  await t.test('grid rules change column count and both spacings, rounding and checking limits', async t => {
    const page = await open(t);
    await edit(page);
    await page.locator('#sq-layout').selectOption('grid');
    await page.locator('#sq-count').fill('5');
    await rule(page, 'sequence.columns', 'set', '2.4');
    await rule(page, 'sequence.spacingX', 'set', '10');
    await rule(page, 'sequence.spacingY', 'formula', 'base + 10');
    const columns = page.locator('#sq-rules [data-key="sequence.columns"] input');
    for (const value of ['0', '5001']) {
      await columns.fill(value);
      assert.ok(await page.locator('#sq-apply').isDisabled());
      assert.match(await page.locator('#sq-status').textContent(), /列数.*超出范围/);
    }
    await columns.fill('2.4');
    await page.locator('#sq-apply').click();
    assert.deepEqual((await children(page)).map(b => [b.x, b.y]),
      [[100,300], [110,300], [100,330], [110,330], [100,360]]);
  });

  await t.test('radial rules set radius, start, sweep and angle while preserving object rule order', async t => {
    const page = await open(t);
    await edit(page);
    await page.locator('#sq-layout').selectOption('radial');
    await page.locator('#sq-count').fill('3');
    await page.locator('#sq-waves').fill('2');
    await page.locator('#sq-radius').fill('20');
    await rule(page, 'sequence.radius', 'waveStep', '10');
    await rule(page, 'sequence.startAngle', 'set', '0');
    await rule(page, 'sequence.sweep', 'set', '180');
    await rule(page, 'sequence.angle', 'step', '5');
    await rule(page, 'x', 'formula', 'base + 7');
    await page.locator('#sq-apply').click();
    assert.deepEqual((await children(page)).map(b => [Math.round(b.x), Math.round(b.y), b.angle]),
      [[127,300,90], [107,280,95], [87,300,110], [137,300,90], [107,270,95], [77,300,110]]);
  });

  await t.test('layout tweens resolve base after rules, with matching preview, export and reload', async t => {
    const page = await open(t);
    await edit(page);
    await page.locator('#sq-count').fill('3');
    await rule(page, 'sequence.spacingX', 'step', '5');
    await page.locator('#sq-tween').selectOption('sequence.spacingX');
    const track = page.locator('#sq-tweens .sq-tween');
    for (const [key, value] of Object.entries({ to: 'base + 20', dur: '20', delay: '0' }))
      await track.locator('[name=' + key + ']').fill(value);
    await track.locator('[name=type]').selectOption('LINEAR');
    await page.locator('#sq-apply').click();
    const positions = frame => page.evaluate(frame => {
      const d = window.__tlDebug; d.seek(frame);
      return d.sequenceChildren.map(b => d.view(b).x);
    }, frame);
    assert.deepEqual(await positions(0), [100,125,160]);
    assert.deepEqual(await positions(10), [100,135,180]);
    assert.deepEqual(await positions(20), [100,145,200]);
    const code = await page.evaluate(() => window.__tlDebug.export());
    const line = code.split(String.fromCharCode(10)).find(line => line.includes('__preset_anim_sq_1_2_0 ='));
    assert.ok(line);
    const samples = JSON.parse(line.slice(line.indexOf('=') + 1).trim().slice(0, -1));
    assert.equal(samples[10][0], 180);
    assert.equal(samples[20][0], 200);
    await page.reload();
    await page.waitForFunction(() => window.__tlDebug?.sequenceChildren.length === 3);
    assert.deepEqual(await positions(10), [100,135,180]);
    assert.equal(await page.evaluate(() => window.__tlDebug.export()), code);
  });

  await t.test('negative radius rules reject the draft without changing the scene', async t => {
    const page = await open(t);
    const before = await page.evaluate(() => JSON.stringify(window.__tlDebug.state.bones));
    await edit(page);
    await page.locator('#sq-layout').selectOption('radial');
    await rule(page, 'sequence.radius', 'set', '-1');
    assert.ok(await page.locator('#sq-apply').isDisabled());
    assert.match(await page.locator('#sq-status').textContent(), /半径.*超出范围/);
    await page.locator('#sq-cancel').click();
    assert.equal(await page.evaluate(() => JSON.stringify(window.__tlDebug.state.bones)), before);
  });

  await t.test('the tutorial example keeps both wave radii and their common animation clock', async t => {
    const example = require('../examples/sequence-layout-rules.json');
    const page = await open(t, example);
    for (const [frame, radii] of [[30, [50,70]], [60, [60,80]]]) {
      const result = await page.evaluate(frame => {
        const d = window.__tlDebug; d.seek(frame);
        return d.sequenceChildren.map(b => { const v = d.view(b); return Math.hypot(v.x - 320, v.y - 300); });
      }, frame);
      assert.equal(result.length, 10);
      for (const [index, value] of result.entries()) assert.ok(Math.abs(value - radii[Math.floor(index / 5)]) < 1e-6);
    }
  });

  await t.test('preset mirrors and rotation preserve rule driven spacing and its animation', async t => {
    const { sequenceDefaults } = await import('../src/sequence.js');
    const sequence = { ...sequenceDefaults, index: 0, count: 3, spacingX: 20,
      rules: [{ key: 'sequence.spacingX', mode: 'step', expr: '5' }],
      tweens: [{ prop: 'sequence.spacingX', from: '', to: 'base + 20', delay: '0', dur: '20', type: 'LINEAR', ease: 'IN' }] };
    const page = await open(t, project([{ ...bone(1), kind: 'presetInstance', presetId: 12,
      x: 300, y: 300, angle: 37, mirrorX: 1, duration: -1 }], { presets: [{ id: 12, name: 'Rule mirror',
      board: { x: 0, y: 0, up: 65, down: 65, left: 65, right: 65, tws: [] },
      bones: [{ ...bone(13, 10), y: 0, repeatEffect: { sequence, loopCount: 3 } }] }] }));
    for (const [frame, distances] of [[0,[10,35,70]], [10,[10,45,90]], [20,[10,55,110]]]) {
      const points = await page.evaluate(frame => {
        const d = window.__tlDebug; d.seek(frame);
        return d.sequenceChildren.map(b => { const v = d.view(b); return [v.x,v.y]; });
      }, frame);
      assert.equal(points.length, 3);
      for (const [index, distance] of distances.entries()) {
        assert.ok(Math.abs(points[index][0] - (300 - distance * Math.cos(37 * Math.PI / 180))) < 1e-6);
        assert.ok(Math.abs(points[index][1] - (300 + distance * Math.sin(37 * Math.PI / 180))) < 1e-6);
      }
    }
    assert.doesNotMatch(await page.evaluate(() => window.__tlDebug.export()), /NaN|undefined|sequence[.]/);
  });
});
