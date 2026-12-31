const assert = require('node:assert/strict');
const { mkdir, mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { startServer, connectLibrary } = require('./harness.cjs');

const bone = (id, x = 100) => ({ id, kind: 'normal', x, y: 300, angle: 90, rotate: 0,
  hspeed: 0, vspeed: 0, time: 0, duration: 60, length: 40, type: 0, out: false, tws: [] });
const project = bones => ({ editor: 'BoneEditor_Animora', version: 1,
  board: { x: 320, y: 320, up: 65, down: 65, left: 65, right: 65, tws: [] },
  bones, presets: [], nextId: 100, total: 240 });

test('sequence tween numeric increments', async t => {
  const root = await mkdtemp(join(tmpdir(), 'uteu-sequence-tweens-'));
  await Promise.all(['projects', 'presets'].map(folder => mkdir(join(root, folder))));
  const server = await startServer(resolve(__dirname, '../src'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  t.after(async () => {
    await browser.close(); server.close();
    await rm(root, { recursive: true, force: true });
  });
  async function open(bones, extra = {}) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(6000);
    await connectLibrary(page, root);
    await page.addInitScript(data => {
      localStorage.setItem('uteu_locale', 'zh-CN');
      if (!localStorage.getItem('uteu_v1')) localStorage.setItem('uteu_v1', JSON.stringify(data));
    }, { ...project(bones), ...extra });
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.waitForFunction(() => window.__tlDebug);
    return page;
  }
  const field = (page, key) => page.locator('#sq-tweens [name=' + key + ']');
  async function step(page, key, mode, value) {
    await page.locator('#sq-tweens [data-tween-mode=' + key + ']').selectOption(mode);
    if (mode) await page.locator('#sq-tweens [data-tween-increment=' + key + ']').fill(String(value));
  }

  await t.test('copy and wave increments change delays, distances and duration, persist and bake', async () => {
    const page = await open([bone(1)]);
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('#btn-batch').click();
      for (const [key, value] of Object.entries({ waves: 2, count: 3, interval: 60, spacingX: 10, tweenStep: 2 }))
        await page.locator('#sq-' + key).fill(String(value));
      await page.locator('#sq-tween').selectOption('x');
      await field(page, 'to').fill('base + 20');
      await field(page, 'delay').fill('2');
      await field(page, 'dur').fill('10');
      await step(page, 'to', 'step', 10);
      await step(page, 'delay', 'step', 3);
      await step(page, 'dur', 'waveStep', 5);
      await page.locator('#sq-apply').click();
      const data = await page.evaluate(() => ({ children: window.__tlDebug.sequenceChildren,
        state: window.__tlDebug.state, code: window.__tlDebug.export() }));
      assert.deepEqual(data.children.map(b => [b.time, b.x, b.tws[0].to, b.tws[0].delay, b.tws[0].dur]),
        [[0,100,120,2,10], [0,110,140,7,10], [0,120,160,12,10],
          [60,100,120,2,15], [60,110,140,7,15], [60,120,160,12,15]]);
      assert.ok(data.children.every(b => !Object.hasOwn(b.tws[0], 'from')));
      assert.deepEqual(data.state.bones[0].repeatEffect.sequence.tweens[0].increments, {
        to: { mode: 'step', value: 10 }, dur: { mode: 'waveStep', value: 5 }, delay: { mode: 'step', value: 3 }
      });
      assert.doesNotMatch(data.code, /NaN|undefined|increments|@@/);
      const endpoints = await page.evaluate(() => {
        const d = window.__tlDebug;
        return d.sequenceChildren.map(b => {
          d.seek(b.time + b.tws[0].delay + b.tws[0].dur);
          return d.view(b).x;
        });
      });
      assert.deepEqual(endpoints, [120,140,160,120,140,160]);
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug?.sequenceChildren.length === 6);
      assert.equal(await page.evaluate(() => window.__tlDebug.export()), data.code);
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('#seq-edit').click();
      assert.equal(await page.locator('[data-tween-mode=delay]').inputValue(), 'step');
      assert.equal(await page.locator('[data-tween-increment=delay]').inputValue(), '3');
      assert.equal(await page.locator('[data-tween-mode=dur]').inputValue(), 'waveStep');
      await page.locator('#sq-bake').click();
      const baked = await page.evaluate(() => window.__tlDebug.state.bones);
      assert.equal(baked.length, 6);
      assert.deepEqual(baked.map(b => b.tws), data.children.map(b => b.tws));
    } finally { await page.close(); }
  });

  await t.test('selection increments include implicit starting values and keep original pick order', async () => {
    const page = await open([bone(1,100), bone(2,200), bone(3,300)]);
    try {
      await page.evaluate(() => window.__tlDebug.pick([3,1,2]));
      await page.locator('#btn-batch').click();
      await page.locator('#sq-tween').selectOption('x');
      await field(page, 'to').fill('base + 20');
      await field(page, 'delay').fill('1');
      await field(page, 'dur').fill('20');
      await step(page, 'from', 'sourceStep', 2);
      await step(page, 'to', 'sourceStep', 7);
      await step(page, 'delay', 'sourceStep', 4);
      await step(page, 'dur', 'sourceStep', -3);
      await page.locator('#sq-apply').click();
      const values = () => page.evaluate(() => window.__tlDebug.sequenceChildren
        .map(b => [b.x, b.tws[0].from, b.tws[0].to, b.tws[0].delay, b.tws[0].dur]).sort((a,b) => a[0] - b[0]));
      assert.deepEqual(await values(), [[100,102,127,5,17], [200,204,234,9,14], [300,300,320,1,20]]);
      const before = await values();
      await page.evaluate(() => window.__tlDebug.pick([1,2,3]));
      await page.locator('#btn-batch').click();
      await page.locator('#sq-apply').click();
      assert.deepEqual(await values(), before);
    } finally { await page.close(); }
  });

  await t.test('layout spacing animates live with object motion and exports the same sampled positions', async () => {
    const page = await open([bone(1)]);
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('#btn-batch').click();
      await page.locator('#sq-count').fill('3');
      await page.locator('#sq-tween').selectOption('sequence.spacingX');
      await field(page, 'from').fill('20');
      await field(page, 'to').fill('40');
      await field(page, 'type').selectOption('LINEAR');
      await field(page, 'ease').selectOption('IN');
      await page.locator('#sq-tween').selectOption('x');
      const movement = page.locator('#sq-tweens .sq-tween').last();
      await movement.locator('[name=to]').fill('base + 10');
      await movement.locator('[name=type]').selectOption('LINEAR');
      await movement.locator('[name=ease]').selectOption('IN');
      assert.ok(await page.locator('#sq-bake').isDisabled());
      await page.locator('#sq-apply').click();
      const positions = frame => page.evaluate(frame => {
        const d = window.__tlDebug; d.seek(frame);
        return d.sequenceChildren.map(b => Math.round(d.view(b).x * 1000) / 1000);
      }, frame);
      assert.deepEqual(await positions(0), [100,120,140]);
      assert.deepEqual(await positions(10), [105,135,165]);
      assert.deepEqual(await positions(20), [110,150,190]);
      assert.deepEqual(await positions(5), [102.5,127.5,152.5]);
      const code = await page.evaluate(() => window.__tlDebug.export());
      const line = code.split(String.fromCharCode(10)).find(line => line.includes('__preset_anim_sq_1_2_0 ='));
      assert.ok(line);
      const samples = JSON.parse(line.slice(line.indexOf('=') + 1).trim().slice(0, -1));
      assert.equal(samples[10][0], 165);
      assert.equal(samples[20][0], 190);
      assert.doesNotMatch(code, /NaN|undefined|sequence[.]|@@/);
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug?.sequenceChildren.length === 3);
      assert.deepEqual(await positions(10), [105,135,165]);
      assert.equal(await page.evaluate(() => window.__tlDebug.export()), code);
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('#seq-edit').click();
      assert.equal(await page.locator('.sq-tween[data-key="sequence.spacingX"] [name=to]').inputValue(), '40');
      await page.locator('#sq-remove').click();
      assert.equal(await page.evaluate(() => window.__tlDebug.sequenceChildren.length), 0);
    } finally { await page.close(); }
  });

  await t.test('radial radius, angles and sweep animate from the sequence start without respawning copies', async () => {
    const page = await open([bone(1)]);
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('#btn-batch').click();
      await page.locator('#sq-count').fill('3');
      await page.locator('#sq-layout').selectOption('radial');
      await page.locator('#sq-radius').fill('20');
      await page.locator('#sq-orient').check();
      for (const [prop, from, to] of [['radius',20,60], ['startAngle',0,90], ['sweep',360,180], ['angle',0,20]]) {
        await page.locator('#sq-tween').selectOption('sequence.' + prop);
        const row = page.locator('#sq-tweens .sq-tween').last();
        await row.locator('[name=from]').fill(String(from));
        await row.locator('[name=to]').fill(String(to));
        await row.locator('[name=type]').selectOption('LINEAR');
      }
      await page.locator('#sq-apply').click();
      const beginning = await page.evaluate(() => {
        const d = window.__tlDebug;
        return [0,1].map(frame => {
          d.seek(frame);
          return d.sequenceChildren.map(b => { const v = d.view(b); return [v.x, v.y]; });
        });
      });
      for (let index = 0; index < 3; index++) {
        const angle = index * 120 * Math.PI / 180;
        assert.ok(Math.abs(beginning[0][index][0] - (100 + 20 * Math.cos(angle))) < 1e-6);
        assert.ok(Math.abs(beginning[0][index][1] - (300 - 20 * Math.sin(angle))) < 1e-6);
        assert.ok(Math.hypot(...beginning[1][index].map((value, axis) => value - beginning[0][index][axis])) < 4,
          'The full ring must animate into a fan without jumping at the first frame');
      }
      const positions = await page.evaluate(() => {
        const d = window.__tlDebug; d.seek(20);
        return d.sequenceChildren.map(b => { const v = d.view(b); return [Math.round(v.x), Math.round(v.y), b.time]; });
      });
      assert.deepEqual(positions, [[100,240,0], [40,300,0], [100,360,0]]);
      assert.doesNotMatch(await page.evaluate(() => window.__tlDebug.export()), /NaN|undefined|sequence[.]/);
    } finally { await page.close(); }
  });

  await t.test('grid column animation reflows existing copies with integer columns', async () => {
    const page = await open([bone(1)]);
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('#btn-batch').click();
      await page.locator('#sq-layout').selectOption('grid');
      await page.locator('#sq-columns').fill('2');
      await page.locator('#sq-tween').selectOption('sequence.columns');
      await field(page, 'from').fill('2');
      await field(page, 'to').fill('3');
      await field(page, 'type').selectOption('LINEAR');
      await page.locator('#sq-apply').click();
      const at = frame => page.evaluate(frame => {
        const d = window.__tlDebug; d.seek(frame); const b = d.sequenceChildren[4], v = d.view(b);
        return [v.x, v.y, d.sequenceChildren.length, b.time];
      }, frame);
      assert.deepEqual(await at(0), [100,340,5,0]);
      assert.deepEqual(await at(20), [120,320,5,0]);
    } finally { await page.close(); }
  });

  await t.test('preset mirrors and arbitrary rotation preserve live layout and endpoint increments', async () => {
    const { sequenceDefaults } = await import('../src/sequence.js');
    const tw = (prop, to) => ({ prop, from: '', to, delay: '0', dur: '20', type: 'LINEAR', ease: 'IN' });
    const sequence = { ...sequenceDefaults, index: 0, count: 3, spacingX: 20, tweens: [
      tw('sequence.spacingX', '40'), { ...tw('x', 'base + 10'), increments: { to: { mode: 'step', value: 5 } } }
    ] };
    const page = await open([{ ...bone(1), kind: 'presetInstance', presetId: 12,
      x: 300, y: 300, angle: 37, mirrorX: 1, duration: -1 }], { presets: [{ id: 12, name: 'Mirror animation',
      board: { x: 0, y: 0, up: 65, down: 65, left: 65, right: 65, tws: [] },
      bones: [{ ...bone(13, 10), y: 0, repeatEffect: { sequence, loopCount: 3 } }] }] });
    try {
      for (const [frame, distances] of [[0,[10,30,50]], [10,[15,47.5,80]], [20,[20,65,110]]]) {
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
    } finally { await page.close(); }
  });

  await t.test('invalid increments disable applying without changing the source', async () => {
    const page = await open([bone(1)]);
    try {
      const before = await page.evaluate(() => JSON.stringify(window.__tlDebug.state));
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('#btn-batch').click();
      await page.locator('#sq-tween').selectOption('x');
      await step(page, 'delay', 'step', -3);
      assert.ok(await page.locator('#sq-apply').isDisabled());
      assert.match(await page.locator('#sq-status').textContent(), /缓动延迟不能为负/);
      await step(page, 'delay', 'step', '');
      assert.ok(await page.locator('#sq-apply').isDisabled());
      assert.match(await page.locator('#sq-status').textContent(), /有效的缓动增量/);
      await step(page, 'delay', '', 0);
      assert.ok(await page.locator('#sq-apply').isEnabled());
      await step(page, 'dur', 'step', -20);
      assert.ok(await page.locator('#sq-apply').isDisabled());
      await page.locator('#sq-cancel').click();
      assert.equal(await page.evaluate(() => JSON.stringify(window.__tlDebug.state)), before);
    } finally { await page.close(); }
  });
});
