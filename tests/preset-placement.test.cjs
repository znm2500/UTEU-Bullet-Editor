const assert = require('node:assert/strict');
const { mkdir, mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const board = { x: 320, y: 320, up: 65, down: 65, left: 65, right: 65, tws: [] };
const normal = (id, extra = {}) => ({ id, kind: 'normal', x: 100, y: 100, angle: 90, rotate: 0,
  hspeed: 0, vspeed: 0, time: 0, duration: 60, length: 60, type: 0, out: false, tws: [], ...extra });
const emitter = (id, target, extra = {}) => ({ ...normal(id), kind: 'emitter', angle: 0,
  emitCount: 1, emitInterval: 5, emitOffset: 0, emitPhase: 0, emitOrientationVersion: 1,
  emitTarget: target, ...extra });
const project = (bones, extra = {}) => ({ editor: 'BoneEditor_Animora', version: 1, board,
  bones, presets: [], nextId: 100, total: 600, ...extra });
const preset = { id: 12, name: '骨头预设', board: { ...board, x: 0, y: 0 }, bones: [normal(13)] };
const { startServer, connectLibrary } = require('./harness.cjs');

test('preset placement transforms', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'uteu-test-'));
  const source = resolve(__dirname, '../src');
  const server = await startServer(source);
  let browser;
  t.after(async () => {
    await browser?.close();
    server.close();
    await rm(root, { recursive: true, force: true });
  });
  const address = 'http://127.0.0.1:' + server.address().port + '/';
  await Promise.all(['projects', 'presets'].map((folder) => mkdir(join(root, folder))));
  browser = await chromium.launch({ channel: 'chrome' });

  async function openPage(initial, options = {}, language = 'zh-CN') {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, ...options });

    page.setDefaultTimeout(5500);
    await connectLibrary(page, root);
    // Existing workspace tests use Chinese control names. Respect changes on reload.
    if (language) await page.addInitScript(code => {
      if (!localStorage.getItem('uteu_locale')) localStorage.setItem('uteu_locale', code);
    }, language);
    page.on('pageerror', error => console.error(error));
    if (initial) {
      await page.addInitScript((data) => {
        const key = 'uteu_v1';
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data));
      }, initial);
    }
    await page.goto(address);
    await page.waitForFunction(() => !!window.__tlDebug);
    return page;
  }

  async function dragPreset(page) {
    await page.locator('#preset-list [aria-pressed=true]').dragTo(page.locator('#cv'), { targetPosition: { x: 200, y: 180 } });
    await page.locator('#i-x').fill('320');
    await page.locator('#i-y').fill('320');
  }

  await t.test('exports the selected preset with dependencies, parameters and animation through Save As', async () => {
    const formula = { id: 1, kind: 'formula', prop: 'y', expr: 'param.size * sin(t * 0.1)', delay: 0, dur: 0, weight: 1 };
    const pattern = { ...preset, name: '导出/预设.json', group: '测试分组',
      customParameters: [{ key: 'size', label: '尺寸', default: 24, min: 10, max: 60 }],
      parameterBindings: [{ objectId: 15, path: 'length', expr: 'size' }], bones: [
        emitter(13, 'preset:16'), emitter(14, 'emitter:2'),
        normal(15, { x: 10, y: 0, mods: [formula],
          tws: [{ prop: 'angle', from: 0, to: 90, delay: 0, dur: 30, type: 'LINEAR', ease: 'IN' }] })] };
    const child = { ...preset, id: 16, name: '依赖预设', bones: [normal(17)] };
    const unused = { ...preset, id: 20, name: '无关预设', bones: [normal(21)] };
    const page = await openPage(project([emitter(2, 'normal', { emitTemplate: true }), normal(90)],
      { presets: [pattern, child, unused] }));
    let imported;
    try {
      assert.deepEqual(await page.locator('#preset-panel .tween-heading button').evaluateAll(buttons => buttons.map(b => b.id)),
        ['preset-add', 'preset-open', 'preset-export', 'preset-manage']);
      assert.equal(await page.locator('#preset-panel #preset-delete, #preset-panel #preset-save').count(), 0);
      await page.locator('#preset-list [data-preset-id="12"]').click();
      // Let startup persistence finish normalizing the legacy fixture before checking export side effects.
      await page.waitForFunction(() => Object.hasOwn(JSON.parse(localStorage.getItem('uteu_v1')), 'camera'));
      const before = await page.evaluate(() => localStorage.getItem('uteu_v1'));
      await page.locator('#preset-export').click();
      await page.waitForFunction(() => window.lastExport);
      const file = await page.evaluate(() => window.lastExport);
      assert.equal(file.name, '导出预设.json');
      const data = JSON.parse(Buffer.from(file.base64, 'base64').toString('utf8'));
      assert.equal(data.format, 'animora-emitter-preset');
      assert.equal(data.version, 2);
      assert.deepEqual(data.workspaces.map(p => p.id), [12, 16]);
      assert.deepEqual(data.dependencies.map(b => b.id), [2]);
      assert.deepEqual(data.workspaces[0].customParameters, pattern.customParameters);
      assert.deepEqual(data.workspaces[0].parameterBindings, pattern.parameterBindings);
      assert.equal(data.workspaces[0].group, '测试分组');
      assert.deepEqual(data.workspaces[0].bones[2].tws, pattern.bones[2].tws);
      assert.equal(data.workspaces[0].bones[2].mods[0].expr, formula.expr);
      assert.equal(await page.evaluate(() => localStorage.getItem('uteu_v1')), before);
      assert.equal(await page.locator('#tab-scene').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#preset-message').textContent(), '已导出 导出预设.json');
      await assert.rejects(readFile(join(root, 'presets', file.name)), { code: 'ENOENT' });

      imported = await openPage(project([]));
      await imported.locator('#preset-file').setInputFiles({ name: file.name, mimeType: 'application/json',
        buffer: Buffer.from(file.base64, 'base64') });
      await imported.waitForFunction(() => document.querySelector('#preset-message').textContent === '已载入预设。');
      await imported.locator('#tab-presets').click();
      const reopened = await imported.evaluate(() => window.__tlDebug.state);
      assert.equal(reopened.name, pattern.name);
      assert.equal(reopened.customParameters[0].key, 'size');
      assert.equal(reopened.bones.length, 4);
      assert.equal(reopened.parameterBindings[0].objectId, reopened.bones[2].id);
      assert.equal(reopened.bones[1].emitTarget, 'emitter:' + reopened.bones[3].id);
      assert.doesNotMatch(await imported.evaluate(() => window.__tlDebug.export()), /NaN|undefined/);

      await page.locator('#tab-presets').click();
      await page.locator('#preset-name').fill('编辑中的预设');
      await page.evaluate(() => { window.lastExport = null; });
      await page.locator('#preset-export').click();
      await page.waitForFunction(() => window.lastExport);
      assert.equal(await page.evaluate(() => window.lastExport.name), '编辑中的预设.json');
      assert.equal(await page.locator('#preset-panel #preset-delete, #preset-panel #preset-save').count(), 0);
    } finally { await imported?.close(); await page.close(); }
  });

  await t.test('preset export handles cancellation, write errors and browser downloads', async () => {
    const page = await openPage(project([], { presets: [preset] }));
    try {
      await page.evaluate(async () => {
        const { desktop } = await import('./desktop.js');
        window.exportResult = 'cancel';
        desktop.exportFile = () => {
          if (window.exportResult === 'cancel') return Promise.resolve(false);
          return Promise.reject(new Error('Disk full'));
        };
      });
      await page.locator('#preset-export').click();
      assert.equal(await page.locator('#preset-message').textContent(), '');
      assert.equal(await page.locator('#toast').isVisible(), false);
      await page.evaluate(() => { window.exportResult = 'error'; });
      await page.locator('#preset-export').click();
      await page.waitForFunction(() => document.querySelector('#preset-message').textContent.includes('Disk full'));
      assert.equal(await page.locator('#preset-message').textContent(), '导出失败 · Disk full');
      assert.equal(await page.locator('#toast').getAttribute('class'), 'error');
    } finally { await page.close(); }

    const browserPage = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    try {
      await browserPage.addInitScript(data => {
        localStorage.setItem('uteu_locale', 'zh-CN');
        localStorage.setItem('uteu_v1', JSON.stringify(data));
      }, project([], { presets: [preset] }));
      await browserPage.goto(address);
      await browserPage.waitForFunction(() => window.__tlDebug);
      const downloading = browserPage.waitForEvent('download');
      await browserPage.locator('#preset-export').click();
      const download = await downloading;
      assert.equal(download.suggestedFilename(), preset.name + '.json');
      const data = JSON.parse(await readFile(await download.path(), 'utf8'));
      assert.equal(data.format, 'animora-emitter-preset');
      assert.equal(data.workspaces[0].name, preset.name);
      assert.equal(data.workspaces[0].bones[0].length, 60);
    } finally { await browserPage.close(); }
  });

  await t.test('animates custom properties, links formulas, mirrors instances and preserves animated exports', async () => {
    const formula = (id, prop, expr) => ({ id, kind: 'formula', prop, expr, delay: 0, dur: 0,
      weight: 1, fadein: 0, fadeout: 0, min: null, max: null });
    const pattern = { ...preset, customParameters: [
      { key: 'spacing', label: '间距', default: 10, min: 0, max: 100 },
      { key: 'amplitude', label: '振幅', default: 2, min: 0, max: 40 }
    ], bones: [normal(13, { x: 10, y: 0, angle: 0, length: 20,
      mods: [formula(1, 'length', 'param.amplitude * cos(t * 0.2)')] })], parameterBindings: [
      { objectId: 13, path: 'x', expr: 'spacing' }
    ] };
    const instance = (id, extra) => normal(id, { kind: 'presetInstance', presetId: 12,
      x: 200, y: 200, angle: 90, time: 10, duration: -1, mirrorX: 1, ...extra });
    const page = await openPage(project([instance(1, {
      tws: [{ prop: 'param.spacing', from: 10, to: 30, delay: 0, dur: 20, type: 'LINEAR', ease: 'IN' }],
      mods: [formula(1, 'param.amplitude', 'param.spacing * 0.5 - 2'), formula(2, 'y', 'param.spacing')]
    }), instance(2, { x: 400, angle: 0, mirrorX: 0, time: 20, presetValues: { spacing: 5, amplitude: 1 } })],
    { presets: [pattern], total: 100 }));
    const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} vs ${b}`);
    const check = async frame => {
      const result = await page.evaluate(frame => {
        const d = window.__tlDebug; d.seek(frame);
        return d.activeEmissions.map(b => ({ root: b.emissionRoot, view: d.view(b) }));
      }, frame);
      const a = result.find(b => b.root === 1)?.view;
      assert.ok(a);
      const spacing = 10 + Math.min(20, frame - 10);
      close(a.x, 200); close(a.y, 200 + 2 * spacing);
      close(a.length, 20 + spacing * 0.5 * Math.cos((frame - 10) * 0.2));
      if (frame >= 20) {
        const b = result.find(b => b.root === 2).view;
        close(b.x, 405); close(b.y, 200);
        close(b.length, 20 + Math.cos((frame - 20) * 0.2));
      }
    };
    try {
      for (const frame of [10, 20, 30, 40, 15, 25]) await check(frame);
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('[data-inspector=tweens]').click();
      assert.equal(await page.locator('#twq-list').isVisible(), true);
      assert.equal(await page.locator('#twq-list .twq-prop').inputValue(), 'param.spacing');
      assert.deepEqual(await page.locator('#twq-list .twq-prop option').allTextContents(), ['间距','振幅']);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /__preset_anim_em_1_p_0_0_0 =/);
      assert.match(code, /__preset_pose_1 =/);
      assert.doesNotMatch(code, /param.|NaN|undefined/);
      const line = code.split(String.fromCharCode(10)).find(line => line.includes('__preset_anim_em_1_p_0_0_0 ='));
      const samples = JSON.parse(line.slice(line.indexOf('=') + 1).trim().slice(0, -1));
      close(samples[10][0], 200); close(samples[10][1], 240);
      close(samples[10][3], 20 + 10 * Math.cos(2));
      await page.locator('#export-name').evaluate(input => { input.value = 'animated-properties'; });
      await page.keyboard.press('Control+s');
      await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('animated-properties.json'));
      const saved = JSON.parse(await readFile(join(root, 'projects', 'animated-properties.json'), 'utf8'));
      assert.equal(saved.bones.find(b => b.id === 1).tws[0].prop, 'param.spacing');
      await page.reload(); await page.waitForFunction(() => !!window.__tlDebug);
      await check(20); await check(35);
      assert.equal(await page.evaluate(() => window.__tlDebug.export()), code);
      await page.locator('#quick-package').click();
      await page.locator('#package-name').fill('animated_properties');
      await page.locator('#package-save').click();
      const { files } = await (await page.waitForFunction(() => window.lastPackage)).jsonValue();
      assert.match(files['scripts/scr_uteu_animated_properties/scr_uteu_animated_properties.gml'], /__preset_anim_em_1_p_0_0_0 =/);
    } finally {
      await page.close();
      await rm(join(root, 'projects', 'animated-properties.json'), { force: true });
    }
  });

  await t.test('animates the wave with point curves, parameter limits and arbitrary mirrored rotation', async () => {
    const data = JSON.parse(await readFile(resolve(__dirname, '../presets/波浪骨.json'), 'utf8'));
    const pattern = data.workspaces[0];
    const page = await openPage(project([normal(101, { kind: 'presetInstance', presetId: pattern.id,
      x: 320, y: 320, time: 15, angle: 37, mirrorY: 1, duration: -1,
      tws: [{ prop: 'param.amplitude', from: 0, to: 12, dur: 20, delay: 0, type: 'POINTS',
        ease: 'IN', points: [[0.5, 0.25]], smooth: false }],
      mods: [ { id: 1, kind: 'formula', prop: 'param.gapCenter', expr: 'param.amplitude * 2', delay: 0, dur: 0, weight: 1 },
        { id: 2, kind: 'formula', prop: 'param.spacing', expr: '100', delay: 0, dur: 0, weight: 1 } ]
    })], { presets: [pattern], nextId: 200, total: 220 }));
    try {
      for (const [age, amplitude] of [[0,0],[10,3],[20,12],[5,1.5]]) {
        const view = await page.evaluate(frame => {
          const d = window.__tlDebug; d.seek(frame);
          return { count: d.activeEmissions.length, view: d.view(d.activeEmissions[0]) };
        }, 15 + age);
        assert.equal(view.count, 10);
        const rad = 37 * Math.PI / 180;
        const expected = [320 - 68 * Math.cos(rad) + 55 * Math.sin(rad),
          320 + 68 * Math.sin(rad) + 55 * Math.cos(rad),
          32 + Math.min(12, amplitude * 2) + Math.sin(-1.6 - age * 0.13) * amplitude];
        for (const [i, key] of ['x','y','length'].entries()) assert.ok(Math.abs(view.view[key] - expected[i]) < 1e-7, `${key}: ${view.view[key]} vs ${expected[i]}`);
      }
      await page.evaluate(() => { window.__tlDebug.pick([101]); window.__tlDebug.seek(25); });
      assert.match(await page.locator('[data-current-parameter=amplitude]').textContent(), /3$/);
      assert.match(await page.locator('[data-current-parameter=spacing]').textContent(), /34$/);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.doesNotMatch(code, /NaN|undefined|param[.]/);
      const imported = await openPage(project([]));
      imported.on('dialog', dialog => dialog.accept());
      try {
        const saved = await page.evaluate(() => localStorage.getItem('uteu_v1'));
        await imported.locator('#project-file').setInputFiles({ name: 'animated-wave.json',
          mimeType: 'application/json', buffer: Buffer.from(saved) });
        await imported.waitForFunction(() => window.__tlDebug.state.bones.some(b => b.id === 101));
        assert.equal(await imported.evaluate(() => window.__tlDebug.state.bones.find(b => b.id === 101).tws[0].type), 'POINTS');
        assert.deepEqual(await imported.evaluate(() => window.__tlDebug.state.bones.find(b => b.id === 101).tws[0].points), [[0.5, 0.25]]);
      } finally { await imported.close(); }
      await page.reload(); await page.waitForFunction(() => !!window.__tlDebug);
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones.find(b => b.id === 101).tws[0].type), 'POINTS');
    } finally { await page.close(); }
  });

  await t.test('integrates animated speed and animates pair gaps with integer limits', async () => {
    const pattern = { ...preset, bones: [normal(13, { x: 0, y: 0, hspeed: 1,
      tws: [{ prop: 'y', from: 0, to: 0, delay: 0, dur: 1, type: 'LINEAR', ease: 'IN' }] }),
      normal(14, { kind: 'pairV', x: 0, y: 0, angle: 0, gap: 20, gapLocked: true })], customParameters: [
        { key: 'velocity', label: '速度', default: 1, min: 0, max: 5 },
        { key: 'shift', label: '空隙位置', default: 0, min: 0, max: 2, integer: true }
      ], parameterBindings: [{ objectId: 13, path: 'hspeed', expr: 'velocity' },
        { objectId: 14, path: 'gapCenterOffset', expr: 'shift' }] };
    const tw = (key, from, to) => ({ prop: 'param.' + key, from, to, dur: 4, delay: 0, type: 'LINEAR', ease: 'IN' });
    const page = await openPage(project([normal(1, { kind: 'presetInstance', presetId: 12,
      x: 320, y: 320, angle: 0, duration: -1, tws: [tw('velocity',1,3),tw('shift',0,4)] }),
      normal(2, { kind: 'presetInstance', presetId: 12, x: 320, y: 320, angle: 90, mirrorX: 1,
        time: 10, duration: -1, tws: [tw('velocity',1,3),tw('shift',0,4)] })],
      { presets: [pattern], total: 70 }));
    try {
      for (const [frame, x] of [[2,322.5],[4,327],[1,321],[6,333]]) {
        const result = await page.evaluate(frame => {
          const d = window.__tlDebug; d.seek(frame);
          const bones = d.activeEmissions;
          return { x: d.view(bones.find(b => b.kind === 'normal')).x,
            lengths: d.parts(bones.find(b => b.kind === 'pairV')).map(p => p.length) };
        }, frame);
        assert.equal(result.x, x);
        assert.deepEqual(result.lengths, frame < 2 ? [46,44] : [47,43]);
      }
      for (const [frame, y] of [[12,322.5],[14,327],[11,321],[16,333]]) {
        const value = await page.evaluate(frame => {
          const d = window.__tlDebug; d.seek(frame);
          return d.view(d.activeEmissions.find(b => b.kind === 'normal' && b.emissionRoot === 2));
        }, frame);
        assert.ok(Math.abs(value.x - 320) < 1e-7);
        assert.ok(Math.abs(value.y - y) < 1e-7, value.y + ' vs ' + y);
      }
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.doesNotMatch(code, /NaN|undefined|param[.]/);
      assert.match(code, /__preset_anim_em_1_p_0_1_1 =/);
    } finally { await page.close(); }
  });

  await t.test('preserves missing parameter tracks for repair across reload', async () => {
    const page = await openPage(project([normal(1, { kind: 'presetInstance', presetId: 12,
      tws: [{ prop: 'param.removed', from: 0, to: 10, delay: 0, dur: 20, type: 'LINEAR', ease: 'IN' }],
      mods: [{ prop: 'param.removed', id: 1, kind: 'formula', expr: '1', dur: 20 }] })], { presets: [preset] }));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones.find(b => b.id === 1).tws[0].prop), 'param.removed');
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones.find(b => b.id === 1).mods[0].prop), 'param.removed');
      const error = await page.evaluate(() => { try { window.__tlDebug.export(); } catch (e) { return e.message; } });
      assert.match(error, /属性已不存在/);
      await page.reload(); await page.waitForFunction(() => !!window.__tlDebug);
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones.find(b => b.id === 1).tws[0].prop), 'param.removed');
    } finally { await page.close(); }
  });

  await t.test('reports cyclic custom property modulation without crashing the editor', async () => {
    const pattern = { ...preset, customParameters: [
      { key: 'a', label: 'A', default: 1 }, { key: 'b', label: 'B', default: 2 }
    ], parameterBindings: [{ objectId: 13, path: 'length', expr: 'a + b' }] };
    const mods = ['a','b'].map((key, i) => ({ id: i + 1, prop: 'param.' + key,
      kind: 'formula', expr: 'param.' + (i ? 'a' : 'b'), delay: 20, dur: 10, weight: 1 }));
    const page = await openPage(project([normal(1, { kind: 'presetInstance', presetId: 12, mods })], { presets: [pattern] }));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      assert.match(await page.locator('#preset-instance-status').textContent(), /循环引用/);
      const error = await page.evaluate(() => { try { window.__tlDebug.export(); } catch (e) { return e.message; } });
      assert.match(error, /循环引用/);
    } finally { await page.close(); }
  });

  await t.test('creates custom properties inline while editing a new preset and undoes removal', async () => {
    const page = await openPage(project([]));
    try {
      await page.locator('#preset-add').click();
      assert.equal(await page.locator('#tab-presets').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#preset-author-properties').isVisible(), true);
      assert.equal(await page.locator('#props').isVisible(), false);
      await page.locator('#preset-parameter-add').click();
      const row = page.locator('.preset-parameter-row');
      await row.locator('[data-field=label]').fill('振幅');
      await row.locator('[data-field=key]').fill('amplitude');
      await row.locator('[data-field=default]').fill('12');
      await row.locator('[data-field=min]').fill('0');
      await row.locator('[data-field=max]').fill('50');
      const values = () => page.evaluate(() => window.__tlDebug.state.customParameters);
      assert.deepEqual(await values(), [{ key: 'amplitude', label: '振幅', default: 12, min: 0, max: 50, integer: false }]);
      await row.locator('[data-field=default]').fill('-1');
      assert.notEqual(await page.locator('#preset-parameter-error').textContent(), '');
      assert.equal((await values())[0].default, 12);
      await row.locator('[data-field=default]').fill('15');
      assert.equal(await page.locator('#preset-parameter-error').textContent(), '');
      await row.getByRole('button', { name: '删除', exact: true }).click();
      assert.deepEqual(await values(), []);
      await page.locator('#preset-parameters-name').click();
      await page.keyboard.press('Control+z');
      assert.equal((await values())[0].default, 15);
      assert.equal(await page.locator('.preset-parameter-row [data-field=default]').inputValue(), '15');
      await page.reload();
      await page.waitForFunction(() => !!window.__tlDebug);
      await page.locator('#tab-presets').click();
      assert.equal(await page.locator('.preset-parameter-row [data-field=default]').inputValue(), '15');
    } finally { await page.close(); }
  });

  await t.test('selects a dragged preset by its visible bone and edits parameters in the object inspector', async () => {
    const pattern = { ...preset, bones: [normal(13, { x: 45, y: -15, angle: 0, length: 30 })],
      customParameters: [{ key: 'size', label: '骨头长度', default: 30, min: 0, max: 100 }],
      parameterBindings: [{ objectId: 13, path: 'length', expr: 'size' }] };
    const page = await openPage(project([], { presets: [pattern] }));
    try {
      await dragPreset(page);
      await page.evaluate(() => window.__tlDebug.pick([]));
      assert.equal(await page.locator('#props').isVisible(), false);
      const point = await page.locator('#cv').evaluate(cv => {
        const p = cv.getContext('2d').getTransform().transformPoint({ x: 365, y: 305 });
        const r = cv.getBoundingClientRect();
        return { x: r.left + p.x * r.width / cv.width, y: r.top + p.y * r.height / cv.height };
      });
      await page.mouse.click(point.x, point.y);
      const parameter = page.locator('#preset-instance-values [data-parameter=size]');
      assert.equal(await parameter.inputValue(), '30');
      await parameter.fill('45');
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.state.bones[0].presetValues), { size: 45 });
      assert.equal(await page.evaluate(() => window.__tlDebug.activeEmissions[0].length), 45);
      await page.locator('#i-angle').fill('37');
      await page.locator('#bone-extra [data-key=mirrorX]').selectOption('1');
      assert.deepEqual(await page.evaluate(() => {
        const b = window.__tlDebug.state.bones[0]; return [b.angle,b.mirrorX];
      }), [37,1]);
      assert.equal(await page.locator('#preset-author-properties').isVisible(), false);
      if (process.env.UTEU_PRESET_INSPECTOR_SCREENSHOTS) {
        await page.locator('.inspector-body').evaluate(el => { el.scrollTop = 0; });
        await page.screenshot({ path: join(process.env.UTEU_PRESET_INSPECTOR_SCREENSHOTS, 'preset-instance.png') });
      }
    } finally { await page.close(); }
  });


  await t.test('places mirrored presets with an angle and preserves edits in project and package exports', async () => {
    const pattern = { ...preset, bones: [normal(13, { x: 20, y: 10, angle: 30, hspeed: 2, vspeed: 1,
      rotate: 3, tws: [{ prop: 'x', from: 20, to: 60, delay: 0, dur: 10, type: 'LINEAR', ease: 'IN' }] })] };
    const page = await openPage(project([], { presets: [pattern] }));
    try {
      await page.locator('.preset-placement summary').click();
      await page.locator('#preset-place-angle').fill('90');
      await page.locator('#preset-place-mirror-x').check();
      await dragPreset(page);
      assert.equal(await page.locator('#i-angle').inputValue(), '90');
      assert.equal(await page.locator('#bone-extra [data-key=mirrorX]').inputValue(), '1');
      const pose = await page.evaluate(() => {
        const d = window.__tlDebug; d.seek(0);
        const b = d.activeEmissions[0], v = d.view(b);
        return [v.x, v.y, b.hspeed, b.vspeed, b.rotate];
      });
      assert.deepEqual(pose.map(n => Math.round(n * 1e6) / 1e6), [330,340,1,2,-3]);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /Battle_MakeBone\(330, 340,/);
      assert.match(code, /_motion_.*_path =/);
      assert.doesNotMatch(code, /NaN|undefined/);
      await page.locator('#bone-extra [data-key=mirrorY]').focus();
      await page.locator('#bone-extra [data-key=mirrorY]').selectOption('1');
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones.find(b => b.kind === 'presetInstance').mirrorY), 1);
      await page.locator('#i-angle').blur();
      await page.locator('#cv').click({ position: { x: 15, y: 15 } });
      await page.keyboard.press('Control+z');
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones.find(b => b.kind === 'presetInstance').mirrorY), 0);
      await page.locator('#preset-list [data-preset-id="12"]').dragTo(page.locator('#cv'), { targetPosition: { x: 180, y: 140 } });
      const transforms = await page.evaluate(() => window.__tlDebug.state.bones.filter(b => b.kind === 'presetInstance')
        .map(b => [b.angle, b.mirrorX, b.mirrorY]));
      assert.deepEqual(transforms, [[90,1,0],[90,1,0]]);
      await page.locator('#export-name').evaluate(input => { input.value = 'mirrored-presets'; });
      await page.keyboard.press('Control+s');
      await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('mirrored-presets.json'));
      const saved = JSON.parse(await readFile(join(root, 'projects', 'mirrored-presets.json'), 'utf8'));
      assert.deepEqual(saved.bones.filter(b => b.kind === 'presetInstance').map(b => [b.angle,b.mirrorX,b.mirrorY]), transforms);
      assert.deepEqual(saved.presets[0].bones[0].tws, pattern.bones[0].tws);
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug?.state.bones.some(b => b.kind === 'presetInstance'));
      assert.match(await page.evaluate(() => window.__tlDebug.export()), /Battle_MakeBone\(330, 340,/);
      await page.locator('#quick-package').click();
      await page.locator('#package-name').fill('mirrored');
      await page.locator('#package-save').click();
      const { files } = await (await page.waitForFunction(() => window.lastPackage)).jsonValue();
      assert.match(files['scripts/scr_uteu_mirrored/scr_uteu_mirrored.gml'], /Battle_MakeBone\(330, 340,/);
    } finally {
      await page.close();
      await rm(join(root, 'projects', 'mirrored-presets.json'), { force: true });
    }
  });

  await t.test('mirrors nested preset motion and radial copies before applying arbitrary placement angles', async () => {
    const { sequenceDefaults } = await import('../src/sequence.js');
    const patterns = [{ ...preset, bones: [
      normal(13, { x: 30, y: 20, angle: 25, rotate: 2, hspeed: 1, vspeed: -0.5,
        tws: [{ prop: 'x', from: 30, to: 70, delay: 0, dur: 15, type: 'QUAD', ease: 'OUT' },
          { prop: 'angle', from: 25, to: 85, delay: 0, dur: 18, type: 'LINEAR', ease: 'IN' }] }),
      emitter(14, 'preset:20', { x: -25, y: 15, time: 2, angle: 35, rotate: 4, hspeed: 0.5,
        emitCount: 3, emitInterval: 8, duration: 24 }),
      normal(15, { x: 10, y: -20, angle: 10, repeatEffect: { loopCount: 3,
        loopPattern: { mode: 'radial', radius: 30, start: 25, sweep: 120, angle: 15, orient: true } } }),
      normal(16, { x: 5, y: 15, angle: 20, repeatEffect: { sequence: { ...sequenceDefaults,
        count: 3, layout: 'radial', radius: 25, startAngle: 15, sweep: 180, orient: true, index: 0,
        rules: [{ key: 'hspeed', mode: 'step', expr: '0.4' }],
        tweens: [{ prop: 'y', from: 'base', to: 'base + 30', delay: '0', dur: '12', type: 'LINEAR', ease: 'IN' }] } } }),
      normal(17, { kind: 'parent', x: 10, y: 10, angle: 20, rotate: 2, hspeed: 1 }),
      normal(18, { x: 35, y: 5, angle: 40, hspeed: 0.5, parentBinding: { id: 17, at: 0, parentStart: 0,
        pose: { x: 10, y: 10, angle: -20 } } }),
      normal(19, { x: -20, y: -30, angle: 15, hspeed: 0.5, mods: [
        { id: 1, kind: 'formula', prop: 'x', delay: 0, dur: 60, weight: 1, fadein: 0, fadeout: 0, expr: 'sin(t * 0.2) * 5', min: null, max: null },
        { id: 2, kind: 'shaker', prop: 'y', delay: 0, shake_distance: 5, shake_speed: 1, shake_random: false, shake_decrease: 1 }
      ] })
    ] }, { ...preset, id: 20, name: 'nested', bones: [normal(21, { x: 10, y: 5, angle: 40, rotate: 3, hspeed: 2, vspeed: 1 })] }];
    const configs = [[0,0,0],[1,0,0],[0,1,90],[1,1,37],[1,0,73],[0,0,37]];
    const roots = configs.map(([mirrorX,mirrorY,angle], i) => normal(i + 1, { kind: 'presetInstance',
      presetId: 12, x: i ? 300 : 0, y: i ? 310 : 0, angle, mirrorX, mirrorY, duration: -1 }));
    const page = await openPage(project(roots, { presets: patterns }));
    try {
      for (const frame of [0,5,12,20,35]) {
        const samples = await page.evaluate(frame => {
          const d = window.__tlDebug; d.seek(frame);
          return d.activeEmissions.map(b => ({ root: b.emissionRoot, path: b.emissionPath, ...d.view(b), src: undefined }));
        }, frame);
        const baseline = samples.filter(v => v.root === 1);
        for (let i = 1; i < configs.length; i++) {
          const [mx,my,angle] = configs[i], rad = -angle * Math.PI / 180;
          const actual = samples.filter(v => v.root === i + 1);
          assert.equal(actual.length, baseline.length);
          for (const source of baseline) {
            const found = actual.find(v => v.path === source.path);
            assert.ok(found, 'same emitted path ' + source.path);
            const x = source.x * (mx ? -1 : 1), y = source.y * (my ? -1 : 1);
            const label = 'frame=' + frame + ', mirror=' + mx + my + ', path=' + source.path;
            assert.ok(Math.abs(found.x - (300 + x * Math.cos(rad) - y * Math.sin(rad))) < 1e-6, 'x ' + label + ' got ' + found.x);
            assert.ok(Math.abs(found.y - (310 + x * Math.sin(rad) + y * Math.cos(rad))) < 1e-6, 'y ' + label + ' got ' + found.y);
            const expectedAngle = source.angle * (mx === my ? 1 : -1) - (mx ? 180 : 0) - angle;
            const difference = ((found.angle - expectedAngle) % 360 + 540) % 360 - 180;
            assert.ok(Math.abs(difference) < 1e-6, 'angle ' + label);
          }
        }
      }
      assert.doesNotMatch(await page.evaluate(() => window.__tlDebug.export()), /NaN|undefined/);
    } finally { await page.close(); }
  });

  await t.test('reflects composite geometry, sprite scales and blaster targets with the preset', async () => {
    const { boneDefinitions } = await import('../src/definitions.js');
    const special = (id, kind, extra) => normal(id, {
      ...Object.fromEntries(Object.entries(boneDefinitions[kind].parameters).filter(([, f]) => f.default !== undefined)
        .map(([key, f]) => [key, f.default])), kind, x: 15, y: 10, duration: 60, ...extra });
    const pattern = { ...preset, bones: [
      special(13, 'arrow', { angle: 25, extraAngle: 45, rotate: 3, point: 0 }),
      special(14, 'circle', { x: -40, y: 15, angle: 10, ringRotate: 2, phase: 20, rotate: 3,
        radiusX: 35, radiusY: 20, count: 5, extraAngle: 12 }),
      special(15, 'solid', { x: 45, y: -30, angleX: 25, angleY: 40, angleZ: 15, rotateX: 2, rotateY: 3, rotateZ: 1, shape: 1 }),
      special(16, 'blaster', { x: 20, y: -40, angle: 15, targetX: 40, targetY: 20, targetAngle: 50, moveTime: 12, pause: 15,
        scaleX: 2, scaleY: 2, releaseStay: 10 }),
      special(17, 'bullet', { x: 35, y: -15, angle: 30, scaleX: 2, scaleY: 3, gmlAsset: 'spr_default' })
    ] };
    const configs = [[0,0,0],[1,0,53],[0,1,97],[1,1,182]];
    const roots = configs.map(([mirrorX,mirrorY,angle], i) => normal(i + 1, { kind: 'presetInstance',
      presetId: 12, x: i ? 320 : 0, y: i ? 320 : 0, angle, mirrorX, mirrorY, duration: -1 }));
    const page = await openPage(project(roots, { presets: [pattern] }));
    try {
      for (const frame of [0,5,12,25]) {
        const data = await page.evaluate(frame => {
          const d = window.__tlDebug; d.seek(frame);
          return d.activeEmissions.map(b => ({ root: b.emissionRoot, path: b.emissionPath, kind: b.kind,
            scaleY: b.scaleY, parts: d.parts(b) }));
        }, frame);
        for (const source of data.filter(b => b.root === 1)) {
          for (let i = 1; i < configs.length; i++) {
            const [mx,my,angle] = configs[i], rad = -angle * Math.PI / 180;
            const found = data.find(b => b.root === i + 1 && b.path === source.path);
            assert.equal(found.parts.length, source.parts.length);
            for (const part of source.parts) {
              const x = part.x * (mx ? -1 : 1), y = part.y * (my ? -1 : 1);
              const expected = { x: 320 + x * Math.cos(rad) - y * Math.sin(rad),
                y: 320 + x * Math.sin(rad) + y * Math.cos(rad) };
              const expectedAngle = part.angle * (mx === my ? 1 : -1) - (mx ? 180 : 0) - angle;
              assert.ok(found.parts.some(p => Math.hypot(p.x - expected.x, p.y - expected.y) < 1e-5 &&
                Math.abs(p.length - part.length) < 1e-5 && Math.abs(((p.angle - expectedAngle) % 180 + 270) % 180 - 90) < 1e-5),
                source.kind + ' geometry frame=' + frame + ' mirror=' + mx + my);
            }
            if (source.kind === 'bullet') assert.equal(found.scaleY, source.scaleY * (mx === my ? 1 : -1));
          }
        }
      }
      assert.doesNotMatch(await page.evaluate(() => window.__tlDebug.export()), /NaN|undefined/);
    } finally { await page.close(); }
  });

  await t.test('imports the wave, applies per-instance parameters before transforms, and round trips the export', async () => {
    const page = await openPage(project([]));
    try {
      const file = resolve(__dirname, '../presets/波浪骨.json');
      const name = 'custom-wave';
      await page.locator('#preset-file').setInputFiles(file);
      await page.waitForFunction(() => document.querySelector('#preset-message').textContent === '已载入预设。');
      const prop = key => page.locator('#preset-instance-values [data-parameter=' + key + ']');
      assert.equal(await page.locator('#preset-place').count(), 0);
      assert.equal(await page.locator('#preset-parameters').count(), 0);
      assert.equal(await page.locator('#preset-author-properties').isVisible(), false);
      await dragPreset(page);
      assert.equal(await prop('spacing').inputValue(), '23');
      await prop('spacing').fill('31');
      await prop('gapCenter').fill('5');
      await prop('gapWidth').fill('38');
      await prop('amplitude').fill('7');
      await page.locator('.preset-placement summary').click();
      await page.locator('#preset-place-angle').fill('90');
      await page.locator('#preset-place-mirror-x').check();
      const tile = page.locator('#preset-list [aria-pressed=true]');
      await tile.dragTo(page.locator('#cv'), { targetPosition: { x: 230, y: 180 } });
      await prop('spacing').fill('29');
      const state = () => page.evaluate(() => window.__tlDebug.state.bones.filter(b => b.kind === 'presetInstance'));
      const [a,b] = await state();
      assert.deepEqual(a.presetValues, { spacing: 31, gapCenter: 5, gapWidth: 38, amplitude: 7 });
      assert.deepEqual(b.presetValues, { spacing: 29 });
      assert.deepEqual([b.mirrorX, b.angle], [1,90]);

      const checkPose = async (frame, secondAmplitude) => {
        const parts = await page.evaluate(frame => {
          const d = window.__tlDebug; d.seek(frame);
          return d.activeEmissions.map(b => ({ root: b.emissionRoot, anchored: d.view(b).anchored, ...d.parts(b)[0] }));
        }, frame);
        const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, actual + ' vs ' + expected);
        for (const [instance, spacing, center, width, amplitude] of [[a,31,5,38,7],[b,29,0,26,secondAmplitude]]) {
          const emitted = parts.filter(p => p.root === instance.id);
          assert.equal(emitted.length, 10);
          for (const [i, part] of emitted.entries()) {
            const direction = i < 5 ? 1 : -1, k = i % 5 - 2;
            const anchor = -direction * 55;
            const tip = center + Math.sin(k * 0.8 - frame * 0.13) * amplitude - direction * width / 2;
            const check = (x, y, row) => {
              close(x, instance.x + (instance.mirrorX ? row : k * spacing));
              close(y, instance.y + (instance.mirrorX ? k * spacing : row));
            };
            assert.ok(part.anchored);
            check(part.x, part.y, anchor);
            const angle = part.angle * Math.PI / 180;
            check(part.x + Math.cos(angle) * (part.length + 10), part.y + Math.sin(angle) * (part.length + 10), tip);
          }
        }
      };
      await checkPose(0, 9);
      await checkPose(11, 9);

      await page.locator('#tab-presets').click();
      assert.equal(await page.locator('#preset-author-properties').isVisible(), true);
      await page.locator('.preset-parameter-row').nth(3).locator('[data-field=default]').fill('11');
      await page.locator('#tab-scene').click();
      assert.deepEqual((await state())[1].presetValues, { spacing: 29 });
      await checkPose(11, 11);

      await page.locator('#export-name').evaluate((input, value) => { input.value = value; }, name);
      await page.keyboard.press('Control+s');
      await page.waitForFunction(name => document.querySelector('#project-status').textContent.includes(name + '.json'), name);
      const saved = JSON.parse(await readFile(join(root, 'projects', name + '.json'), 'utf8'));
      const wave = saved.presets.find(p => p.name === '波浪骨');
      assert.ok(wave.bones[0].id >= 100);
      assert.equal(wave.parameterBindings[2].objectId, wave.bones[0].id);
      assert.equal(wave.bones[0].length, 32);
      assert.deepEqual(saved.bones.map(b => b.presetValues), [a.presetValues, b.presetValues]);
      await page.reload();
      await page.waitForFunction(name => document.querySelector('#project-status').textContent.includes(name + '.json'), name);
      await checkPose(11, 11);

      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /Battle_MakeBone\(258, 265, 26,/);
      assert.match(code, /sin\(/);
      assert.doesNotMatch(code, /\b(?:spacing|amplitude|gapCenter|NaN|undefined)\b/);
      await page.locator('#quick-package').click();
      await page.locator('#package-name').fill('custom_wave');
      await page.locator('#package-save').click();
      const { files } = await (await page.waitForFunction(() => window.lastPackage)).jsonValue();
      assert.match(files['scripts/scr_uteu_custom_wave/scr_uteu_custom_wave.gml'], /Battle_MakeBone\(258, 265, 26,/);
      await page.evaluate(id => window.__tlDebug.pick([id]), a.id);
      await page.locator('#preset-instance-reset').click();
      assert.equal(await prop('amplitude').inputValue(), '11');
      assert.equal((await state())[0].presetValues, undefined);
    } finally {
      await page.close();
      await rm(join(root, 'projects', 'custom-wave.json'), { force: true });
    }
  });

  await t.test('authors gap and tween bindings, preserves valid values, and reopens a stale track binding', async () => {
    const bone = normal(13, { kind: 'pairV', x: 0, y: 0, angle: 0, gap: 20, gapLocked: true,
      tws: [{ prop: 'gapPosition', from: 0, to: 10, delay: 0, dur: 10, type: 'LINEAR', ease: 'IN' }] });
    const page = await openPage(project([], { presets: [{ ...preset, bones: [bone] }] }));
    try {
      await page.locator('#tab-presets').click();
      const panel = page.locator('#preset-author-properties');
      assert.equal(await panel.isVisible(), true);
      await page.locator('#preset-parameter-add').click();
      const parameter = panel.locator('.preset-parameter-row');
      await parameter.locator('[data-field=key]').fill('gapShift');
      await parameter.locator('[data-field=label]').fill('空隙中心');
      await parameter.locator('[data-field=default]').fill('5');
      await page.locator('#preset-bindings summary').click();
      for (const [i, [path, expr]] of [['gapCenterOffset','gapShift'], ['tws.0.to','gapShift * 2'], ['gap','30 / gapShift']].entries()) {
        await page.locator('#preset-binding-add').click();
        const row = panel.locator('.preset-binding-row').nth(i);
        await row.locator('[data-field=objectId]').selectOption('13');
        await row.locator('[data-field=path]').selectOption(path);
        await row.locator('[data-field=expr]').fill(expr);
      }
      assert.equal(await page.locator('#preset-parameter-error').textContent(), '');
      assert.equal(await page.evaluate(() => window.__tlDebug.state.customParameters[0].key), 'gapShift');
      if (process.env.UTEU_PRESET_INSPECTOR_SCREENSHOTS) {
        await page.locator('.inspector-body').evaluate(el => { el.scrollTop = 0; });
        await page.screenshot({ path: join(process.env.UTEU_PRESET_INSPECTOR_SCREENSHOTS, 'preset-author.png') });
      }
      await page.locator('#tab-scene').click();
      await dragPreset(page);
      const input = page.locator('#preset-instance-values [data-parameter=gapShift]');
      await input.fill('0');
      assert.notEqual(await page.locator('#preset-instance-error').textContent(), '');
      await page.locator('#preset-instance-error').click();
      assert.equal(await input.inputValue(), '5');
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones[0].presetValues), undefined);
      await input.fill('10');
      assert.equal(await page.locator('#preset-instance-error').textContent(), '');
      const geometry = await page.evaluate(() => {
        const d = window.__tlDebug; d.seek(5);
        const bone = d.activeEmissions[0];
        return d.parts(bone).map(p => [p.y, p.length]);
      });
      assert.deepEqual(geometry, [[301,82],[359,42]]);
      assert.match(await page.evaluate(() => window.__tlDebug.export()), /Battle_MakeBoneTwoV\(320, 330, 0, 0, 0, 0, 3,/);

      await page.locator('#tab-presets').click();
      await page.evaluate(() => {
        const d = window.__tlDebug;
        d.pick([13]); d.select('b13', 0);
      });
      await page.keyboard.press('Delete');
      assert.match(await page.locator('#preset-parameter-error').textContent(), /已不存在/);
      await page.locator('#tab-scene').click();
      await page.locator('#export-name').evaluate(input => { input.value = 'stale-binding'; });
      await page.keyboard.press('Control+s');
      await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('stale-binding.json'));
      await page.reload();
      await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('已打开 stale-binding.json'));
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones.length), 1);
      await page.locator('#tab-presets').click();
      assert.match(await page.locator('#preset-parameter-error').textContent(), /已不存在/);
    } finally {
      await page.close();
      await rm(join(root, 'projects', 'stale-binding.json'), { force: true });
    }
  });
});
