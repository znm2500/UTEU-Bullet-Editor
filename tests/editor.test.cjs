const assert = require('node:assert/strict');
const { cp, mkdir, mkdtemp, readFile, rm, utimes, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const board = { x: 320, y: 320, up: 65, down: 65, left: 65, right: 65, tws: [] };
const normal = (id, extra = {}) => ({ id, kind: 'normal', x: 100, y: 100, angle: 90, rotate: 0,
  hspeed: 0, vspeed: 0, time: 0, duration: 60, length: 60, type: 0, out: false, tws: [], ...extra });
const layer = (id, extra = {}) => normal(id, { kind: 'boardAdd', x: 385, y: 320, angle: 0,
  boardShape: 0, radiusX: 45, radiusY: 45, sides: 6, corner: 10, boardDepth: -id, duration: -1, ...extra });
const emitter = (id, target, extra = {}) => ({ ...normal(id), kind: 'emitter', angle: 0,
  emitCount: 1, emitInterval: 5, emitOffset: 0, emitPhase: 0, emitOrientationVersion: 1,
  emitTarget: target, ...extra });
const project = (bones, extra = {}) => ({ editor: 'BoneEditor_Animora', version: 1, board,
  bones, presets: [], nextId: 100, total: 600, ...extra });
const preset = { id: 12, name: '骨头预设', board: { ...board, x: 0, y: 0 }, bones: [normal(13)] };
const fixture = { format: 'animora-emitter-preset', version: 2, workspaces: [preset], dependencies: [] };

function testWav(samples = 800) {
  const wav = Buffer.alloc(44 + samples, 128);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples, 40);
  return wav;
}

async function openPresetEditor(page) {
  await page.locator('#tab-presets').click();
}


const { startServer, connectLibrary } = require('./harness.cjs');

function assertBezierExport(code, bez) {
  assert.equal(code.match(/Bezier_CreateStruct\(/g)?.length, 1);
  assert.match(code, /_uteu_bezier_0 = Bezier_CreateStruct\(0, 0, 1, 1\);/);
  const calls = [...code.matchAll(/Bezier_AddPoint\(_uteu_bezier_0, ([^,]+), ([^)]+)\);/g)];
  assert.deepEqual(calls.flatMap(([, x, y]) => [+x, +y]), bez);
  assert.match(code, /ANIM_TWEEN\.BEZIER, _uteu_bezier_0,/);
  assert.doesNotMatch(code, /ANIM_TWEEN\.POINTS|undefined|NaN/);
}

test('soul mask clears exact tangencies and tests rotated shafts and anchored end caps', async () => {
  const { boneMask, touchesSoul } = await import('../src/collision.js');
  const shaft = boneMask({ x: 0, y: 0, angle: 0, length: 60 });
  assert.equal(touchesSoul(shaft, { x: 0, y: 8 }), false);
  assert.equal(touchesSoul(shaft, { x: 0, y: 7.999 }), true);
  const diagonal = boneMask({ x: 0, y: 0, angle: 45, length: 60 });
  assert.equal(touchesSoul(diagonal, { x: -8, y: 8 }), false);
  assert.equal(touchesSoul(diagonal, { x: -7, y: 7 }), true);
  const anchored = boneMask({ x: 0, y: 0, angle: -90, length: 20, anchored: true });
  assert.equal(touchesSoul(anchored, { x: 0, y: -1 }), false);
  assert.equal(touchesSoul(anchored, { x: 0, y: -2 }), true);
  assert.equal(touchesSoul(anchored, { x: 0, y: -29 }), false);
});

test('color rules use soul motion and GB damage ends before its visible beam fades', async () => {
  const { beamAt, harmful } = await import('../src/collision.js');
  assert.deepEqual([0,1,2,3,4].map(type => harmful(type, false)), [true,false,true,false,true]);
  assert.deepEqual([0,1,2,3,4].map(type => harmful(type, true)), [true,true,false,false,true]);
  const beam = t => beamAt(t, 10, 29, 1, 1);
  assert.equal(beam(9), null);
  assert.equal(beam(10).active, true);
  assert.equal(beamAt(10, 10, 29, 1, 0.25).active, false);
  assert.equal(beam(32).active, true);
  assert.equal(beam(33).active, false);
  assert.equal(beam(48), null);
});

test('periodic emitters have exclusive ends and retire overlapping shots before reusing their slots', async () => {
  const { emissionCount, periodicGml } = await import('../src/emitter.js');
  const host = emitter(1, 'normal', { time: 2, emitPhase: 3, duration: 18, emitCount: -1 });
  assert.equal(emissionCount(host, 3, 50), 3);
  assert.equal(emissionCount(host, 3, 5), 0);
  assert.equal(emissionCount({ ...host, duration: -1 }, 3, 60000), 11999);
  assert.equal(emissionCount({ ...host, duration: -1, emitCount: 2 }, 3, 60000), 2);
  for (const life of [1, 5, 8, 10, 12, 20]) {
    const plan = { start: 5, period: 5, count: 3, skip: new Set(), linear: true, emitter: host,
      key: '1_0', expire: life, make: i => ({ bone: { x: 100 + 10 * i } }) };
    const code = periodicGml(plan, (b, name, num) => 'var ' + name + ' = spawn(' + num(b.x) + ');', String, 50);
    const made = [], destroyed = [];
    // Translate the integer division of nonnegative frame counts for a Step simulation.
    const js = code.replace(/([a-z0-9_]+) div (\d+)/g, 'Math.floor($1 / $2)');
    const run = new Function('array_create', 'noone', 'spawn', 'instance_destroy', 'instance_exists',
      'let _emit_1_0_pool; for (let time = 0; time < 50; time++) {' + js + '}');
    run((n, v) => Array(n).fill(v), null, x => { made.push(x); return x; }, x => destroyed.push(x), x => x !== null);
    assert.deepEqual(made, [100,110,120]);
    assert.deepEqual(destroyed, made);
  }
});

test('Bézier curves invert X and evaluate all controls at every degree', async () => {
  const { twEaseValue, curveData } = await import('../src/curves.js');
  const normalize = bez => curveData({ type: 'CUSTOM', bez }).bez;
  assert.deepEqual(normalize([0.9, -1, 0.1, 2]), [0.9, -1, 0.1, 2]);
  assert.deepEqual(normalize([1.2, 2, -1, -2, 0.5, 0.3]), [0, -2, 0.5, 0.3, 1, 2]);
  assert.deepEqual(normalize([0.2, 0.6, 0.8]), normalize(undefined));
  for (const bez of [[], [0.5, 0], [0.9, -1, 0.1, 2], [0, 1, 0, 1.8, 0.7, 1.3],
    [0.1, -0.4, 0.3, 2, 0.3, 0.25, 0.8, -1, 1, 2]]) {
    const tw = { type: 'CUSTOM', bez: normalize(bez) };
    // Independent Bernstein polynomial reference at known parameter values.
    const n = bez.length / 2 + 1;
    for (let j = 0; j <= 100; j++) {
      const t = j / 100;
      let x = t ** n, y = x, coeff = 1;
      for (let k = 1; k < n; k++) {
        coeff *= (n - k + 1) / k;
        const weight = coeff * t ** k * (1 - t) ** (n - k);
        x += weight * bez[2 * k - 2];
        y += weight * bez[2 * k - 1];
      }
      assert.ok(Math.abs(twEaseValue(tw, x) - y) < 1e-6);
    }
    assert.equal(twEaseValue(tw, -0.5), 0);
    assert.equal(twEaseValue(tw, 1.5), 1);
  }
});

test('point curve assets preserve the preview at keys, holds, reversals and overshoots', async () => {
  const { twEaseValue, pointCurveChannel, validPoints } = await import('../src/curves.js');
  const points = [[0.13, -0.2], [0.4, 0.8], [0.5, 0.8], [0.81, 1.3]];
  assert.equal(validPoints([[0.4, 1], [0.4, 2]]), false);
  assert.equal(validPoints([[0.2, null]]), false);
  assert.equal(validPoints([[0, 0]]), false);
  for (const smooth of [true, false]) {
    for (const keys of [points, []]) {
      const tw = { type: 'POINTS', points: keys, smooth };
      const channel = pointCurveChannel(tw);
      assert.equal(channel.function, smooth ? 2 : 0);
      const path = [[0, 0], ...keys, [1, 1]];
      assert.deepEqual(channel.points.map(p => [p.x, p.y]), path);
      for (let i = 1; i < path.length; i++) {
        const [x, y] = path[i - 1], [end, to] = path[i];
        assert.equal(twEaseValue(tw, end), to);
        for (let j = 0; j <= 100; j++) {
          const t = x + (end - x) * j / 100;
          const v = twEaseValue(tw, t);
          assert.ok(v >= Math.min(y, to) - 1e-10 && v <= Math.max(y, to) + 1e-10);
          const a = channel.points[i - 1], b = channel.points[i], u = j / 100;
          const bezier = (start, c1, c2, end) => (1 - u) ** 3 * start +
            3 * (1 - u) ** 2 * u * c1 + 3 * (1 - u) * u * u * c2 + u ** 3 * end;
          if (smooth) {
            assert.ok(Math.abs(t - bezier(a.x, a.x + a.th1, b.x + b.th0, b.x)) < 1e-10);
            assert.ok(Math.abs(v - bezier(a.y, a.y + a.tv1, b.y + b.tv0, b.y)) < 1e-10);
          } else {
            assert.ok(Math.abs(v - (y + (to - y) * u)) < 1e-10);
          }
        }
      }
    }
  }
});

test('animation curve assets match the native GameMaker field order and interpolation schema', async () => {
  const { createPackage } = await import('../src/uteu.js');
  for (const smooth of [true, false]) {
    const curve = { name: 'acrv_uteu_schema_0', smooth, points: [[0.25,-0.2],[0.5,1.2]] };
    const pkg = createPackage('schema', { body: '', total: 120, board, media: [], curves: [curve] }, false);
    const asset = JSON.parse(pkg.files['animcurves/' + curve.name + '/' + curve.name + '.yy']);
    assert.deepEqual(Object.keys(asset), ['$GMAnimCurve', '%Name', 'channels', 'function', 'name',
      'parent', 'resourceType', 'resourceVersion']);
    assert.equal(asset.function, smooth ? 2 : 0);
    const channel = asset.channels[0];
    assert.deepEqual(Object.keys(channel), ['$GMAnimCurveChannel', '%Name', 'colour', 'name',
      'points', 'resourceType', 'resourceVersion', 'visible']);
    assert.equal(channel.points.length, 4);
    for (const point of channel.points) {
      assert.deepEqual(Object.keys(point), ['th0', 'th1', 'tv0', 'tv1', 'x', 'y']);
      assert.ok(Object.values(point).every(Number.isFinite));
    }
  }
});

test('layer boundaries drop interior seams and keep four soul probes out of narrow gaps', async () => {
  const { combineBoards, confineToRegion } = await import('../src/board-layers.js');
  const main = { ...board, angle: 0, shape: 'rect' };
  const add = { ...main, x: 385, left: 45, right: 45, up: 45, down: 45, time: 0, depth: -1 };
  const cut = { ...add, x: 289, left: 20, right: 20, up: 20, down: 20, cut: true, depth: -2 };
  const r = combineBoards(main, [add,cut]).region;
  assert.equal(r.edges.some(e => e.a[0] === 385 && e.b[0] === 385 && (e.a[1]+e.b[1])/2 === 320), false);
  assert.deepEqual(confineToRegion({x:385,y:320}, r), {x:385,y:320});
  assert.ok(Math.abs(confineToRegion({x:320,y:320},r).x - 322) < 0.001);
  assert.ok(Math.abs(confineToRegion({x:500,y:320},r).x - 422) < 0.001);
  for (const angle of [0, 30, 45, 89.5]) {
    const region = combineBoards(main,[{ ...add,shape:'circle' },{ ...cut,angle }]).region;
    for (const x of [250,260,289,320,460]) for (const y of [280,300,320,350,390]) {
      const p = confineToRegion({x,y},region);
      for (const [u,v] of [[-8,0],[8,0],[0,-8],[0,8]]) assert.ok(region.contains(p.x+u,p.y+v));
      assert.deepEqual(confineToRegion(p,region),p);
    }
  }
  const refill = { ...cut, cut:false };
  assert.equal(combineBoards(main,[cut,refill]).region.contains(289,320), true);
  assert.equal(combineBoards(main,[refill,cut]).region.contains(289,320), false);
  assert.equal(combineBoards(main,[{...cut, depth:1}]).region.contains(289,320), true);
  assert.equal(combineBoards(main,[{...cut,time:5},refill]).region.contains(289,320), false);
});

test('shaker preview and generated Step agree on holds, decay and the last sample', async () => {
  const { shakerOffset, shakerGml } = await import('../src/shaker.js');
  const sample = index => index % 2 ? -0.5 : 0.25;
  for (const [distance, wait, decay, random, expected] of [
    [2, 1, 1, false, [2, 2, -1, -1, 1, 1, 0, 0]],
    [2.5, 0, 1, false, [2.5, -1.5, 1.5, -0.5, 0.5, 0, 0]],
    [3, 1, 1, true, [0.75, 0.75, -1, -1, 0.25, 0, 0]],
    [3, 0, 0, false, [3, -3, 3, -3, 3, -3]],
    [4, 2, 0, true, [1, 1, 1, -2, -2, -2, 1]],
    [0, 2, 0, false, [0, 0, 0]]
  ]) {
    const mod = { shake_distance: distance, shake_speed: wait, shake_decrease: decay, shake_random: random, delay: 2 };
    const frames = [0, 0, ...expected];
    assert.deepEqual(frames.map((_, t) => shakerOffset(mod, t - 2, sample)), frames);
    const lines = shakerGml(mod, '_r', 'dt', 'value', String);
    const run = new Function('max', 'floor', 'ceil', 'random_range',
      'let _r_i=-1, _r_t=0, result=[]; for(let dt=0;dt<' + frames.length + ';dt++){let value=dt;\n' +
      lines.join('\n') + '\nresult.push(value-dt); } return result;');
    let i = 0;
    assert.deepEqual(run(Math.max, Math.floor, Math.ceil, (low, high) => high * sample(i++)), frames);
  }
});

test('translations cover the English catalog and preserve placeholders', async () => {
  const { default: en } = await import('../src/en.js');
  const placeholders = s => (s.match(/\{[A-Za-z][A-Za-z0-9_]*\}/g) || []).sort();
  for (const code of ['en', 'ja', 'ru', 'ko']) {
    const { default: catalog } = await import('../src/' + code + '.js');
    assert.deepEqual(Object.keys(catalog).sort(), Object.keys(en).sort());
    for (const [key, value] of Object.entries(catalog)) {
      assert.ok(value.trim(), code + ' ' + key);
      assert.deepEqual(placeholders(value), placeholders(key), code + ' ' + key);
    }
  }
});

test('property names and enum labels have translations in every catalog', async () => {
  const { boneDefinitions } = await import('../src/definitions.js');
  const sources = new Set();
  for (const definition of Object.values(boneDefinitions)) {
    sources.add(definition.name);
    for (const field of Object.values(definition.parameters)) {
      sources.add(field.label);
      for (const label of Object.values(field.options || {})) sources.add(label);
    }
  }
  for (const code of ['en', 'ja', 'ru', 'ko']) {
    const { default: catalog } = await import('../src/' + code + '.js');
    for (const source of sources) {
      if (!source || !/\p{Script=Han}/u.test(source)) continue;
      assert.ok(Object.hasOwn(catalog, source), code + ' ' + source);
      if (code === 'en' || code === 'ru') assert.doesNotMatch(catalog[source], /\p{Script=Han}/u);
    }
  }
});

test('editor workspace regressions and disk library', async (t) => {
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


  async function dragHandle(page, index, dx, dy) {
    const rect = await page.locator('#curve-handles [data-handle="' + index + '"]').boundingBox();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    await page.mouse.up();
  }

  await t.test('edits a shaker at the playhead and exports one native call in GML and YYMPS', async () => {
    const page = await openPage(project([normal(1, { time: 4 })]));
    try {
      await page.evaluate(() => { window.__tlDebug.seek(7); window.__tlDebug.pick([1]); });
      await page.locator('[data-inspector=mods]').click();
      await page.locator('[data-mod-add=shaker]').click();
      const form = page.locator('#mod-form');
      const mod = () => page.evaluate(() => window.__tlDebug.state.bones[0].mods[0]);
      await form.locator('[name=prop]').selectOption('y');
      await form.locator('[name=shake_distance]').fill('2');
      await form.locator('button[type=submit]').click();
      const saved = await mod();
      assert.deepEqual(saved, { id: 1, kind: 'shaker', prop: 'y', delay: 3, shake_distance: 2,
        shake_speed: 1, shake_random: false, shake_decrease: 1 });
      assert.equal(await form.locator('[name=dur]').isVisible(), false);
      assert.match(await form.locator('#shaker-info').textContent(), /每 2 帧换值.*6帧/);
      const pos = await page.evaluate(() => {
        const d = window.__tlDebug;
        return [6,7,8,9,10,11,12,13,9].map(frame => { d.seek(frame); return d.view(d.state.bones[0]).y; });
      });
      assert.deepEqual(pos, [100,102,102,99,99,101,101,100,99]);
      const check = code => {
        assert.equal(code.match(/Shake_Create\(/g)?.length, 1);
        assert.match(code, /if \(_mod_dt_b1 == 0\) with \(Shake_Create\(_bone_1, "y", 2, 1, false, 1, 3\)\) event_perform\(ev_step, ev_step_normal\);/);
        assert.doesNotMatch(code, /_bone_1\.y =|NaN|undefined/);
      };
      check(await page.evaluate(() => window.__tlDebug.export()));
      await page.locator('#quick-package').click();
      await page.locator('#package-name').fill('shake');
      await page.locator('#package-save').click();
      const { files } = await (await page.waitForFunction(() => window.lastPackage)).jsonValue();
      check(files['scripts/scr_uteu_shake/scr_uteu_shake.gml']);
      await form.locator('[name=shake_random]').selectOption('true');
      assert.equal((await mod()).shake_random, true);
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug);
      assert.deepEqual(await mod(), { ...saved, shake_random: true });
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('[data-inspector=mods]').click();
      await page.locator('[data-mod-add=formula]').click();
      assert.equal(await form.locator('[name=expr]').isEnabled(), true);
      assert.equal(await form.locator('[name=shake_distance]').isEnabled(), false);
      await page.locator('[data-mod-add=random]').click();
      assert.equal(await form.locator('[name=dist]').isVisible(), true);
      assert.equal(await form.locator('[name=expr]').isVisible(), false);
    } finally { await page.close(); }
  });

  await t.test('the shaker example supports timeline drags, live delay updates and undo', async () => {
    const page = await openPage(project([]));
    try {
      page.on('dialog', dialog => dialog.accept());
      await page.locator('#project-file').setInputFiles(resolve(__dirname, '../examples/shaker.json'));
      await page.waitForFunction(() => window.__tlDebug.state.bones.length === 4);
      await page.evaluate(() => window.__tlDebug.pick([2]));
      await page.locator('[data-inspector=mods]').click();
      await page.locator('#modq-list summary').click();
      const pos = await page.evaluate(() => {
        const d = window.__tlDebug;
        d.open('b2');
        const m = d.metrics(), row = d.rows().findIndex(r => r.kind === 'mod' && r.host.id === 2);
        return { x: d.x(38, m), y: d.ruler + (row + 0.5) * d.lane, dx: 15 * m.ppf };
      });
      const canvas = await page.locator('#tl-cv').boundingBox();
      await page.mouse.move(canvas.x + pos.x, canvas.y + pos.y);
      await page.keyboard.down('Alt');
      await page.mouse.down();
      await page.mouse.move(canvas.x + pos.x + pos.dx, canvas.y + pos.y, {steps: 5});
      await page.mouse.up();
      await page.keyboard.up('Alt');
      assert.equal(await page.locator('#mod-form [name=delay]').inputValue(), '27');
      assert.match(await page.locator('#shaker-info').textContent(), /69帧/);
      await page.keyboard.press('Control+z');
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones[1].mods[0].delay), 12);
    } finally { await page.close(); }
  });

  await t.test('shakers compose with motion, tweens, camera, board and other modifiers after import', async () => {
    const page = await openPage(project([]));
    try {
      const shake = { kind: 'shaker', prop: 'x', shake_distance: 4, shake_speed: 1, shake_decrease: 2 };
      const incoming = project([
        normal(1, { hspeed: 3, mods: [shake] }),
        normal(2, { tws: [{prop:'x',from:100,to:130,dur:10,delay:0,type:'LINEAR',ease:'IN'}], mods: [shake] }),
        normal(3, { mods: [{ ...shake, shake_random: true }] }),
        normal(4, { mods: [shake, {kind:'formula', prop:'x', expr:'t'}] }),
        normal(5, { follow: true, follow_board: true, mods: [shake] })
      ], { board: { ...board, mods:[shake] }, camera: { mods:[{...shake, prop:'angle', shake_decrease:0}] } });
      page.on('dialog', dialog => dialog.accept());
      await page.locator('#project-file').setInputFiles({ name: 'shaker.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(incoming)) });
      await page.waitForFunction(() => window.__tlDebug.state.bones.length === 5);
      const values = await page.evaluate(() => {
        const d = window.__tlDebug;
        return [0,1,2,4,6,2].map(frame => {
          d.seek(frame);
          return [d.boardView().x, ...d.state.bones.slice(0,4).map(b => d.view(b).x)];
        });
      });
      assert.deepEqual(values.map(([b,x,y,,z]) => [b,x,y,z]), [
        [324,104,104,104], [324,107,107,105], [318,104,104,100], [322,114,114,106],
        [320,118,118,106], [318,104,104,100]
      ]);
      assert.equal(values[0][3], values[1][3]);
      assert.equal(values[2][3], values[5][3]);
      assert.equal(values[3][3], 100);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /Shake_Create\(_bone_5, "_x", 4, 1, false, 2, 0\)/);
      assert.equal(code.match(/Shake_Create\(/g)?.length, 1);
      assert.match(code, /_mod_b1_x_acc \+=/);
      assert.match(code, /_mod_b2_x_value \+=/);
      assert.match(code, /_rb3_1_t = random_range\(-_rb3_1_amp, _rb3_1_amp\)/);
      assert.match(code, /camera.angle = _mod_bcamera_angle_value/);
      assert.match(code, /battle_board.x = _mod_ar_x_value/);
      assert.doesNotMatch(code, /NaN|undefined|Infinity/);
    } finally { await page.close(); }
  });

  await t.test('edits a multi-point curve, previews the exact tween, commits once and round-trips JSON', async () => {
    const original = { prop: 'x', from: 100, to: 200, delay: 4, dur: 40, type: 'SINE', ease: 'OUT' };
    const page = await openPage(project([normal(1, { tws: [original] })]));
    try {
      const tween = () => page.evaluate(() => window.__tlDebug.state.bones[0].tws[0]);
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('[data-inspector=tweens]').click();
      const edit = page.locator('#twq-list .curve-edit');
      await edit.click();
      await page.locator('#curve-convert').click();
      assert.equal(await page.locator('#curve-index option').count(), 15);
      await page.locator('#curve-reset').click();
      const graph = page.locator('#bez-preview');
      await graph.click({ position: { x: 250, y: 100 } });
      assert.equal(await page.locator('#curve-index option').count(), 3);
      await dragHandle(page, 1, 70, 25);
      assert.ok(+await page.locator('#curve-x').inputValue() > 0.5);
      await graph.press('Delete');
      assert.equal(await page.locator('#curve-index option').count(), 2);
      await page.locator('#curve-add').click();
      await page.locator('#curve-y').fill('1.2');
      await page.locator('#curve-mode').selectOption('linear');
      await page.locator('#curve-seek').fill('500');
      assert.match(await page.locator('#curve-sample').textContent(), /20.*220/);
      assert.deepEqual(await tween(), original);
      await page.locator('#curve-apply').click();
      const edited = await tween();
      assert.deepEqual(edited.points, [[0.25,0.1],[0.5,1.2],[0.75,0.9]]);
      assert.equal(edited.smooth, false);
      assert.equal(edited.type, 'POINTS');
      const values = await page.evaluate(() => {
        const d = window.__tlDebug;
        return [0,4,14,19,24,34,44,48].map(frame => { d.seek(frame); return d.view(d.state.bones[0]).x; });
      });
      assert.deepEqual(values, [100,100,110,165,220,190,200,200]);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /Anim_Create\(_bone_1, "x", ANIM_TWEEN\.CUSTOM, \[acrv_uteu_\w+_0, 0\]/);
      assert.doesNotMatch(code, /_mod_b1_x_p|ANIM_TWEEN\.POINTS|undefined|NaN/);
      await edit.click();
      await page.locator('#curve-reset').click();
      await page.keyboard.press('Escape');
      assert.deepEqual(await tween(), edited);
      await page.keyboard.press('Control+z');
      assert.deepEqual(await tween(), original);
      page.on('dialog', dialog => dialog.accept());
      await page.locator('#project-file').setInputFiles({
        name: 'curve.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(project([normal(1, { tws: [edited] })])))
      });
      await page.waitForFunction(() => window.__tlDebug.state.bones[0].tws[0].type === 'POINTS');
      assert.deepEqual(await tween(), edited);
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug);
      assert.deepEqual(await tween(), edited);
      assert.equal(await page.evaluate(() => window.__tlDebug.export()),
        code.replaceAll('acrv_uteu_bone_layout_', 'acrv_uteu_curve_'));
    } finally { await page.close(); }
  });

  await t.test('exports reusable animation curve assets for native tweens and per-frame evaluation', async () => {
    const tw = { prop: 'x', from: 100, to: 200, delay: 4, dur: 40, type: 'POINTS', ease: 'IN',
      points: [[0.13,-0.2],[0.4,0.8],[0.5,0.8],[0.81,1.3]], smooth: true };
    const page = await openPage(project([
      normal(1, { tws: [tw] }), normal(2, { time: 30, tws: [{ ...tw, ease: 'OUT' }] }),
      normal(3, { tws: [{ ...tw, smooth: false }],
        mods: [{ id: 1, kind: 'formula', prop: 'x', expr: 'sin(t)', delay: 0, dur: 60 }] }),
      layer(4, { tws: [{ ...tw, prop: 'radiusX', from: 45, to: 70 }] })
    ], { board: { ...board, tws: [{ ...tw, prop: 'right', from: 65, to: 100 }] } }));
    try {
      await page.locator('#export-name').fill('curve_assets');
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /Anim_Create\(_bone_1, "x", ANIM_TWEEN\.CUSTOM, \[acrv_uteu_curve_assets_\d+, 0\], 100, 100, 40, 4\)/);
      assert.match(code, /Anim_Create\(_bone_2, "x", ANIM_TWEEN\.CUSTOM,/);
      assert.match(code, /Anim_Create\(battle_board, "right", ANIM_TWEEN\.CUSTOM,/);
      assert.match(code, /Anim_GetValue\(ANIM_TWEEN\.CUSTOM,/);
      assert.doesNotMatch(code, /ANIM_TWEEN\.POINTS|_p <= 0\.13|undefined|NaN/);
      assert.match(code, /请先从同名 YYMPS 导入动画曲线资产/);
      await page.locator('#quick-package').click();
      await page.locator('#package-name').fill('renamed');
      assert.match(await page.locator('#package-files').textContent(), /acrv_uteu_renamed_0/);
      await page.locator('#package-save').click();
      const { files } = await (await page.waitForFunction(() => window.lastPackage)).jsonValue();
      const paths = Object.keys(files).filter(path => path.startsWith('animcurves/'));
      assert.equal(paths.length, 2);
      const resources = paths.map(path => JSON.parse(files[path]));
      assert.ok(resources.every(curve => curve.resourceType === 'GMAnimCurve' &&
        curve.channels.length === 1 && curve.channels[0].name === 'curve'));
      const smooth = resources.find(curve => curve.function === 2);
      const linear = resources.find(curve => curve.function === 0);
      assert.ok(smooth && linear);
      for (const resource of resources) {
        assert.deepEqual(resource.channels[0].points.map(point => [point.x, point.y]),
          [[0,0], ...tw.points, [1,1]]);
      }
      assert.equal(smooth.channels[0].points[2].tv1, 0);
      assert.equal(smooth.channels[0].points[3].tv0, 0);
      const script = files['scripts/scr_uteu_renamed/scr_uteu_renamed.gml'];
      const refs = [...script.matchAll(/ANIM_TWEEN\.CUSTOM, \[(acrv_\w+), 0\]/g)].map(match => match[1]);
      assert.deepEqual([...new Set(refs)].sort(), resources.map(curve => curve.name).sort());
      assert.ok(refs.filter(name => name === smooth.name).length >= 4);
      assert.doesNotMatch(script, /acrv_uteu_curve_assets/);
      const yyp = JSON.parse(files['uteu_renamed.yyp']);
      const order = JSON.parse(files['uteu_renamed.resource_order']);
      for (const path of paths) {
        assert.ok(yyp.resources.some(resource => resource.id.path === path));
        assert.ok(order.ResourceOrderSettings.some(resource => resource.path === path));
      }
      assert.ok(yyp.Folders.some(folder => folder.folderPath === smooth.parent.path));
      await page.locator('#quick-package').click();
      await page.locator('#package-name').fill('renamed');
      await page.locator('#package-script').click();
      const saved = await (await page.waitForFunction(() => window.lastExport)).jsonValue();
      assert.equal(Buffer.from(saved.base64, 'base64').toString('utf8'), script);
      assert.equal(await page.evaluate(() => window.__tlDebug.export()), code);
      await page.evaluate(() => {
        const d = window.__tlDebug;
        d.state.board.tws = [];
        d.state.bones.forEach(b => { b.tws = []; b.mods = []; });
      });
      await page.locator('#quick-package').click();
      await page.locator('#package-save').click();
      await page.waitForFunction(() => Object.keys(window.lastPackage.files).every(path => !path.startsWith('animcurves/')));
    } finally { await page.close(); }
  });

  await t.test('drags Bézier controls from the timeline and preserves overshoot on the board', async () => {
    const tw = { prop: 'right', from: 65, to: 165, delay: 0, dur: 60, type: 'CUSTOM', ease: 'IN', bez: [0,0,1,1] };
    const page = await openPage(project([], { board: { ...board, tws: [tw] } }), { viewport: { width: 1024, height: 650 } });
    try {
      const pos = await page.evaluate(() => {
        const d = window.__tlDebug;
        d.pick([], true); d.open('board');
        return { x: d.x(30, d.metrics()), y: d.ruler + (d.rows().findIndex(r => r.kind === 'tw') + 0.5) * d.lane };
      });
      await page.locator('#tl-cv').dblclick({ position: pos });
      assert.ok(await page.locator('#tw-pop').isVisible());
      assert.ok(await page.locator('#tw-pop').evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth));
      await page.locator('#bez-preset').selectOption('6');
      await dragHandle(page, 0, -240, 36);
      const control = name => page.locator('#tw-pop-bez [aria-label="' + name + '"]');
      assert.equal(await control('x1').inputValue(), '0');
      assert.ok(+await control('y1').inputValue() > 1);
      assert.equal(await page.locator('#bez-preset').inputValue(), '');
      await dragHandle(page, 1, 52, -16);
      assert.ok(+await control('x2').inputValue() > 0.64);
      for (const [key, value] of Object.entries({ x1: 0.25, y1: 1.5, x2: 0.75, y2: 1.5 })) await control(key).fill(String(value));
      await page.locator('#curve-play').click();
      await page.waitForFunction(() => document.querySelector('#curve-seek').valueAsNumber > 0);
      await page.locator('#curve-seek').fill('500');
      assert.match(await page.locator('#curve-sample').textContent(), /30.*190/);
      await page.locator('#curve-apply').click();
      const [saved, value, code] = await page.evaluate(() => {
        const d = window.__tlDebug;
        d.seek(30);
        return [d.state.board.tws[0], d.boardView().right, d.export()];
      });
      assert.deepEqual(saved.bez, [0.25,1.5,0.75,1.5]);
      assert.ok(Math.abs(value - 190) < 0.001);
      assertBezierExport(code, saved.bez);
      assert.match(code, /Anim_Create\(battle_board, "right", ANIM_TWEEN\.BEZIER,/);
      await page.locator('#twq-list .twq-bez').click();
      assert.equal(await control('y2').inputValue(), '1.5');
      await page.locator('#tw-pop-close').click();
    } finally { await page.close(); }
  });

  await t.test('adds, drags, removes and reloads Bézier controls without converting the tween', async () => {
    const tw = { type: 'CUSTOM', prop: 'x', from: 100, to: 200, dur: 40, delay: 0,
      ease: 'IN', bez: [0.25, 0, 0.75, 1] };
    const page = await openPage(project([normal(1, { tws: [tw] })]), { viewport: { width: 1024, height: 650 } });
    try {
      const state = () => page.evaluate(() => window.__tlDebug.state.bones[0].tws[0]);
      const graph = page.locator('#bez-preview'), index = page.locator('#curve-index');
      const ctrl = name => page.locator('#tw-pop-bez [aria-label="' + name + '"]');
      const edit = page.locator('#twq-list .curve-edit');
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('[data-inspector=tweens]').click();
      await edit.click();
      const click = await graph.evaluate(el => {
        const p = new DOMPoint(276, 90).matrixTransform(el.getScreenCTM());
        return [p.x, p.y];
      });
      await page.mouse.click(...click);
      assert.equal(await index.inputValue(), '1');
      assert.equal(await page.locator('#curve-handles [data-handle]').count(), 3);
      assert.match(await page.locator('#curve-line').getAttribute('d'), /L/);
      await dragHandle(page, 1, 170, -20);
      assert.equal(await ctrl('x2').inputValue(), '0.75');
      await graph.press('ArrowLeft');
      assert.equal(await ctrl('x2').inputValue(), '0.74');
      await ctrl('x2').fill('0.5');
      await ctrl('y2').fill('2');
      await page.locator('#curve-add').click();
      assert.equal(await index.locator('option').count(), 4);
      await graph.press('Delete');
      await index.selectOption('2');
      assert.ok(await ctrl('y3').evaluate(el => el.getBoundingClientRect().bottom <=
        el.closest('#tw-pop-bez').getBoundingClientRect().bottom + 1));
      assert.ok(await page.locator('#tw-pop').evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth));
      await page.locator('#curve-seek').fill('500');
      assert.match(await page.locator('#curve-sample').textContent(), /20.*206\.25/);
      assert.deepEqual(await state(), tw);
      await page.locator('#curve-apply').click();
      const saved = { ...tw, bez: [0.25,0,0.5,2,0.75,1] };
      assert.deepEqual(await state(), saved);
      assertBezierExport(await page.evaluate(() => window.__tlDebug.export()), saved.bez);
      await edit.click();
      await page.locator('#curve-remove').click();
      await page.locator('#curve-remove').click();
      assert.match(await page.locator('#curve-line').getAttribute('d'), /Q/);
      await page.locator('#curve-remove').click();
      assert.ok(await page.locator('#curve-remove').isDisabled());
      await page.locator('#curve-add').click();
      assert.equal(await ctrl('x1').inputValue(), '0.5');
      await page.locator('#bez-preset').selectOption('6');
      assert.equal(await index.locator('option').count(), 2);
      await page.keyboard.press('Escape');
      assert.deepEqual(await state(), saved);
      await page.keyboard.press('Control+z');
      assert.deepEqual(await state(), tw);
      page.on('dialog', dialog => dialog.accept());
      const data = project([normal(1, { tws: [saved] }),
        normal(2, { tws: [saved], mods: [{ prop: 'x', kind: 'formula', expr: 't', dur: 50 }] })]);
      await page.locator('#project-file').setInputFiles({
        name: 'bezier.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data))
      });
      await page.waitForFunction(() => window.__tlDebug.state.bones.length === 2);
      assert.deepEqual(await state(), saved);
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug);
      assert.deepEqual(await state(), saved);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assertBezierExport(code, saved.bez);
      assert.match(code, /Anim_GetValue\(ANIM_TWEEN\.BEZIER, _uteu_bezier_0,/);
      assert.match(code, /Anim_Create\(_bone_1, "x", ANIM_TWEEN\.BEZIER, _uteu_bezier_0,/);
    } finally { await page.close(); }
  });

  await t.test('keeps custom and Bézier curves through batch edits, reload and baking', async () => {
    const page = await openPage(project([normal(1)]));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.keyboard.press('b');
      for (const [prop, type] of [['length','POINTS'], ['y','CUSTOM']]) {
        await page.locator('#sq-tween').selectOption(prop);
        const row = page.locator('#sq-tweens .sq-tween').last();
        await row.locator('[name=type]').selectOption(type);
        assert.ok(await row.locator('[name=ease]').isDisabled());
        await row.locator('.curve-edit').click();
        if (type === 'POINTS') await page.locator('#curve-y').fill('0.7');
        else {
          await page.locator('#bez-preset').selectOption('6');
          await page.locator('#curve-add').click();
          await page.locator('#tw-pop-bez [aria-label=y3]').fill('0.75');
        }
        await page.locator('#curve-apply').click();
      }
      await page.locator('#sq-apply').click();
      const inspect = () => page.evaluate(() => {
        const d = window.__tlDebug;
        d.seek(5);
        return [d.sequenceChildren.map(b => d.view(b).length), d.sequenceChildren[0].tws[1].bez, d.export()];
      });
      const before = await inspect();
      assert.deepEqual(before[0], [74,74,74,74,74]);
      assert.deepEqual(before[1], [0.34,1.56,0.64,1,0.82,0.75]);
      assertBezierExport(before[2], before[1]);
      assert.equal(before[2].match(/ANIM_TWEEN\.BEZIER, _uteu_bezier_0,/g).length, 1);
      assert.match(before[2], /Anim_Create\(_shot, "length", ANIM_TWEEN\.CUSTOM,/);
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug?.sequenceChildren.length === 5);
      assert.deepEqual(await inspect(), before);
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.keyboard.press('b');
      await page.locator('#sq-tweens .curve-edit').first().click();
      assert.equal(await page.locator('#curve-y').inputValue(), '0.7');
      await page.keyboard.press('Escape');
      await page.locator('#sq-bake').click();
      assert.ok(await page.evaluate(() => window.__tlDebug.state.bones.every(b =>
        b.tws[0].points[0][1] === 0.7 && b.tws[1].bez[5] === 0.75)));
    } finally { await page.close(); }
  });

  await t.test('applies curve settings only across selected tweens, including custom speed integration', async () => {
    const original = { prop: 'hspeed', from: 0, to: 10, delay: 0, dur: 4, type: 'LINEAR', ease: 'IN' };
    const page = await openPage(project([normal(1, { tws: [original] }),
      normal(2, { tws: [{ ...original, to: 20, delay: 3 }] })]));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1,2]));
      await page.locator('[data-inspector=tweens]').click();
      await page.locator('#twq-list .curve-edit').click();
      assert.equal(await page.locator('#tw-pop-fields').isVisible(), false);
      await page.locator('#tw-pop-type').selectOption('POINTS');
      await page.locator('#curve-y').fill('0.3');
      await page.locator('#curve-apply').click();
      const [curves, distance, code] = await page.evaluate(() => {
        const d = window.__tlDebug;
        return [d.state.bones.map(b => b.tws[0]), d.travel(d.state.bones[0], 'hspeed', 2), d.export()];
      });
      assert.deepEqual(curves.map(t => [t.to,t.delay,t.points[0][1]]), [[10,0,0.3],[20,3,0.3]]);
      assert.equal(distance, 3);
      assert.doesNotMatch(code, /ANIM_TWEEN\.POINTS/);
      await page.keyboard.press('Control+z');
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.state.bones[0].tws[0]), original);
    } finally { await page.close(); }
  });

  await t.test('edits shot curves inside the emission dialog and exports rotated template curves', async () => {
    const move = { prop: 'x', to: 125, delay: 0, dur: 20, type: 'LINEAR', ease: 'IN' };
    const grow = { ...move, prop: 'length', type: 'POINTS', points: [[0.5, 0.8]], smooth: true };
    const page = await openPage(project([emitter(1, 'normal'), emitter(2, 'preset:12', { angle: 45 })],
      { presets: [{ ...preset, bones: [normal(13, { tws: [move, grow] })] }] }));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('#edit-emissions').click();
      await page.locator('#emission-twq-add').click();
      await page.locator('#emission-twq-list .twq-type').selectOption('CUSTOM');
      await page.locator('#emission-twq-list .curve-edit').click();
      await page.locator('#bez-preset').selectOption('3');
      await page.locator('#curve-apply').click();
      await page.locator('#emission-form [type=submit]').click();
      const [tw, code] = await page.evaluate(() => [
        window.__tlDebug.state.bones[0].emitOverrides[0].tws[0], window.__tlDebug.export()
      ]);
      assert.deepEqual(tw.bez, [0.42,0,0.58,1]);
      assert.match(code, /Anim_Create\([^,]+, "length", ANIM_TWEEN\.CUSTOM, \[acrv_uteu_\w+_0, 0\]/);
      assertBezierExport(code, tw.bez);
    } finally { await page.close(); }
  });

  await t.test('imports the curve comparison example and packages both curves in YYMPS', async () => {
    const page = await openPage(project([]));
    try {
      page.on('dialog', d => d.accept());
      await page.locator('#project-file').setInputFiles(resolve(__dirname, '../examples/curves.json'));
      await page.waitForFunction(() => window.__tlDebug.state.bones.length === 3);
      const positions = await page.evaluate(() => {
        const d = window.__tlDebug;
        return [10,34,52,70,130].map(frame => {
          d.seek(frame);
          return d.state.bones.slice(1).map(b => d.view(b).x);
        });
      });
      assert.deepEqual(positions[0], [210,210]);
      assert.equal(positions[1][0], positions[2][0]);
      assert.ok(positions[3][0] < positions[2][0] && positions[3][1] > 430);
      assert.deepEqual(positions[4], [430,430]);
      await page.locator('#quick-package').click();
      await page.locator('#package-save').click();
      const files = (await (await page.waitForFunction(() => window.lastPackage)).jsonValue()).files;
      const code = files['scripts/scr_uteu_curves/scr_uteu_curves.gml'];
      assert.match(code, /Anim_Create\(_bone_2, "x", ANIM_TWEEN\.CUSTOM, \[acrv_uteu_curves_0, 0\]/);
      const curve = JSON.parse(files['animcurves/acrv_uteu_curves_0/acrv_uteu_curves_0.yy']);
      assert.deepEqual(curve.channels[0].points.map(point => [point.x, point.y]),
        [[0,0], ...JSON.parse(await readFile(resolve(__dirname, '../examples/curves.json'), 'utf8')).bones[1].tws[0].points, [1,1]]);
      assertBezierExport(code, [0.16,-0.3,0.36,1.57,0.64,1.43,0.84,0.9]);
      assert.match(code, /Anim_Create\(_bone_3, "x", ANIM_TWEEN\.BEZIER,/);
    } finally { await page.close(); }
  });

  await t.test('batch design works with a mixed selection, preserving offsets, paths and native properties', async () => {
    const path = { prop: 'x', from: 110, to: 140, delay: 3, dur: 10, type: 'LINEAR', ease: 'IN' };
    const page = await openPage(project([normal(1, { x: 110, time: 10, tws: [path] }),
      normal(2, { kind: 'bullet', x: 190, time: 13, gmlAsset: 'spr_pellet' })]));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1,2]));
      await page.keyboard.press('b');
      assert.ok(await page.locator('#sequence').isVisible());
      for (const [key, v] of Object.entries({ start: 24, waves: 2, count: 3, interval: 48, spacingX: 12, spawnStep: 2, tweenStep: 4 })) {
        await page.locator('#sq-' + key).fill(String(v));
      }
      await page.locator('#sq-field').selectOption('hspeed');
      await page.locator('#sq-rules input').fill('base + i + 2 * j - w');
      await page.locator('#sq-tween').selectOption('y');
      await page.locator('#sq-tweens [name=to]').fill('board.y - i * 12');
      await page.locator('#sq-tweens [name=delay]').fill('w * 5');
      await page.locator('#sq-apply').click();
      const [objects, children, code] = await page.evaluate(() => {
        const d = window.__tlDebug;
        return [d.state.bones, d.sequenceChildren, d.export()];
      });
      assert.equal(objects.length, 2);
      assert.equal(children.length, 12);
      assert.deepEqual(children.map(b => b.time), [24,26,28,72,74,76,27,29,31,75,77,79]);
      assert.deepEqual(children[5].tws.map(t => [t.prop,t.from ?? null,t.to,t.delay]), [['x',134,164,11],['y',null,296,13]]);
      assert.deepEqual([children[5].hspeed, children[11].hspeed,children[11].x], [1,3,214]);
      assert.equal(code.split('Battle_MakeBone(').length - 1, 1);
      assert.equal(code.split('asset_get_index("spr_pellet")').length - 1, 1);
      assert.ok(code.includes('_params[') && !code.includes('@@'));
      await page.reload(); await page.waitForFunction(() => window.__tlDebug?.sequenceChildren.length === 12);
      assert.equal(await page.evaluate(() => window.__tlDebug.export()), code);
      await page.evaluate(() => window.__tlDebug.pick([1,2])); await page.keyboard.press('b');
      await page.locator('#sq-bake').click();
      const items = await page.evaluate(() => window.__tlDebug.state.bones);
      assert.equal(new Set(items.map(b => b.id)).size, 12);
      assert.ok(items.every(b => !b.repeatEffect));
      assert.deepEqual(items[5].tws, children[5].tws);
      await page.locator('#btn-undo').click();
      assert.equal(await page.evaluate(() => window.__tlDebug.sequenceChildren.length), 12);
    } finally { await page.close(); }
  });

  await t.test('a new batch is editable and removable without destroying its original object', async () => {
    const page = await openPage(project([]));
    try {
      await page.keyboard.press('b'); await page.locator('#sq-source').selectOption('bullet');
      await page.locator('#sq-count').fill('6');
      await page.locator('#sq-field').selectOption('scaleX');
      await page.locator('#sq-rules input').fill('1 + i / n');
      await page.locator('#sq-apply').click();
      await page.locator('#seq-edit').click();
      assert.equal(await page.locator('#sq-rules input').inputValue(), '1 + i / n');
      await page.locator('#sq-count').fill('4'); await page.locator('#sq-apply').click();
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.sequenceChildren.map(b => b.scaleX)), [1,1.25,1.5,1.75]);
      await page.locator('#seq-edit').click(); await page.locator('#sq-remove').click();
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.state.bones.map(b => [b.kind, !!b.repeatEffect])), [['bullet',false]]);
    } finally { await page.close(); }
  });

  await t.test('invalid batch formulas and conflicting animation intervals cannot mutate the scene', async () => {
    const page = await openPage(project([normal(1)]));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1])); await page.keyboard.press('b');
      await page.locator('#sq-field').selectOption('length');
      for (const source of ['1 / (i - 2)', 'missing + i', '1 +', '0 - 20', 'x = 400']) {
        await page.locator('#sq-rules input').fill(source);
        assert.ok(await page.locator('#sq-apply').isDisabled(), source);
        assert.ok(await page.locator('#sq-bake').isDisabled());
      }
      await page.locator('#sq-rules input').fill('base + 10 * i');
      await page.locator('#sq-tween').selectOption('length'); await page.locator('#sq-tween').selectOption('length');
      assert.ok(await page.locator('#sq-apply').isDisabled());
      await page.locator('#sq-tweens [name=delay]').last().fill('20');
      assert.ok(await page.locator('#sq-apply').isEnabled());
      await page.locator('#sq-cancel').click();
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones[0].repeatEffect), undefined);
    } finally { await page.close(); }
  });

  await t.test('numeric steps and comma-separated cycles vary by set or wave without formulas', async () => {
    const page = await openPage(project([normal(1, { x: 200, y: 270 })]));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1])); await page.keyboard.press('b');
      await page.locator('#sq-waves').fill('2'); await page.locator('#sq-count').fill('3');
      for (const [key, mode, value] of [['length','cycle','20，35'], ['type','waveCycle','1,2'], ['hspeed','step','2'], ['y','waveStep','15']]) {
        await page.locator('#sq-field').selectOption(key);
        const row = page.locator('#sq-rules .sq-rule').last();
        await row.locator('select').selectOption(mode); await row.locator('input').fill(value);
      }
      await page.locator('#sq-apply').click();
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.sequenceChildren.map(b => [b.length, b.type, b.hspeed, b.y])),
        [[20,1,0,270],[35,1,2,270],[20,1,4,270],[20,2,0,285],[35,2,2,285],[20,2,4,285]]);
    } finally { await page.close(); }
  });

  await t.test('grid and radial layouts reuse the same batch timing, support closed rings and include fan endpoints', async () => {
    const page = await openPage(project([]));
    try {
      await page.keyboard.press('b'); await page.locator('#sq-source').selectOption('bullet');
      await page.locator('#sq-count').fill('4'); await page.locator('#sq-layout').selectOption('grid');
      await page.locator('#sq-columns').fill('0'); assert.ok(await page.locator('#sq-apply').isDisabled());
      await page.locator('#sq-columns').fill('2'); await page.locator('#sq-spawnStep').fill('2');
      await page.locator('#sq-apply').click();
      const poses = () => page.evaluate(() => window.__tlDebug.sequenceChildren.map(b => [Math.round(b.x),Math.round(b.y),b.angle,b.time]));
      assert.deepEqual(await poses(), [[310,310,0,0],[330,310,0,2],[310,330,0,4],[330,330,0,6]]);
      await page.locator('#seq-edit').click(); await page.locator('#sq-layout').selectOption('radial');
      await page.locator('#sq-orient').check(); await page.locator('#sq-apply').click();
      assert.deepEqual(await poses(), [[360,310,0,0],[310,260,90,2],[260,310,180,4],[310,360,270,6]]);
      await page.reload(); await page.waitForFunction(() => window.__tlDebug?.sequenceChildren.length === 4);
      await page.evaluate(() => window.__tlDebug.pick([window.__tlDebug.state.bones[0].id])); await page.keyboard.press('b');
      assert.equal(await page.locator('#sq-layout').inputValue(), 'radial');
      await page.locator('#sq-sweep').fill('180'); await page.locator('#sq-count').fill('3');
      await page.locator('#sq-apply').click();
      assert.deepEqual(await poses(), [[360,310,0,0],[310,260,90,2],[260,310,180,4]]);
    } finally { await page.close(); }
  });

  await t.test('selection rules vary existing objects in pick order without multiplying them or writing formulas', async () => {
    const page = await openPage(project([normal(1), normal(2), normal(3)]));
    try {
      await page.evaluate(() => window.__tlDebug.pick([3,1,2])); await page.keyboard.press('b');
      assert.equal(await page.locator('#sq-count').inputValue(), '1');
      await page.locator('#sq-field').selectOption('type');
      for (const value of [1,2]) await page.locator('#sq-rules .sq-choices [data-value="' + value + '"]').click();
      await page.locator('#sq-field').selectOption('hspeed');
      const row = page.locator('#sq-rules .sq-rule').last();
      await row.locator('select').selectOption('sourceStep'); await row.locator('input').fill('3');
      await page.locator('#sq-apply').click();
      const current = () => page.evaluate(() => window.__tlDebug.sequenceChildren.map(b => [b.type, b.hspeed]));
      assert.deepEqual(await current(), [[2,3],[1,6],[1,0]]);
      await page.evaluate(() => window.__tlDebug.pick([1,2,3])); await page.keyboard.press('b');
      await page.locator('#sq-apply').click();
      assert.deepEqual(await current(), [[2,3],[1,6],[1,0]]);
    } finally { await page.close(); }
  });

  await t.test('sequence project exports 54 generated items as three compact batches in YYMPS', async () => {
    const page = await openPage(project([]));
    try {
      page.on('dialog', d => d.accept());
      await page.locator('#project-file').setInputFiles(resolve(__dirname, '../examples/sequence.json'));
      await page.waitForFunction(() => window.__tlDebug.sequenceChildren.length === 54);
      await page.locator('#quick-package').click(); await page.locator('#package-save').click();
      const files = (await (await page.waitForFunction(() => window.lastPackage)).jsonValue()).files;
      const script = files['scripts/scr_uteu_sequence/scr_uteu_sequence.gml'];
      assert.equal(script.split('// Batch #').length - 1, 3);
      assert.equal(script.split('Battle_MakeBone(').length - 1, 2);
      assert.equal(script.split('instance_create_depth(').length - 1, 1);
      assert.ok(!script.includes('@@') && script.includes('time >= 370'));
    } finally { await page.close(); }
  });

  await t.test('B edits one timed clip, previews two clocks and exports only the compact loop', async () => {
    const page = await openPage(project([]));
    try {
      await page.keyboard.press('b'); await page.locator('#sq-examples').click();
      const fill = (key, value) => page.locator('#wa-' + key).fill(String(value));
      await fill('from', 98); await fill('to', 573); await fill('interval', 20);
      assert.match(await page.locator('#wa-times').textContent(), /98 .*118 .*558$/);
      await page.locator('#wa-clock').selectOption('global');
      assert.match(await page.locator('#wa-times').textContent(), /100 .*120 .*560$/);
      await fill('series', '-15，15'); await fill('shiftTime', 16); await fill('reverse', 32);
      await page.locator('#wa-color').selectOption('swap');
      await page.locator('#wa-next').click();
      assert.equal(await page.locator('#wa-seek').inputValue(), '120');
      const clipCode = await page.locator('#wa-code').textContent();
      await page.locator('#wa-apply').click();
      const [n, count, upper, lower, next, gap, speed, total, code] = await page.evaluate(() => {
        const d = window.__tlDebug, bones = d.attackChildren;
        d.seek(108);
        return [d.state.bones.length, bones.length, bones[0], bones[1], bones[4],
          130 - d.view(bones[0]).length - d.view(bones[1]).length - 20,
          d.speedAt(bones[0], 'hspeed', 49), d.state.total, d.export()];
      });
      assert.deepEqual([n, count, upper.time, upper.angle, lower.angle, upper.type, next.type, gap, speed, total],
        [1, 96, 100, 270, 90, 1, 2, 46, 4, 650]);
      assert.equal(upper.hspeed, -next.hspeed);
      assert.equal(upper.tws[0].to - upper.length, 30);
      assert.equal(lower.tws[0].to - lower.length, -30);
      assert.ok(code.includes(clipCode));
      assert.equal(code.split('Battle_MakeBone(').length - 1, 2);
      assert.match(code, /time >= 98 && time <= 573 && \(time mod 20\)/);
      assert.ok(code.includes('_upper.processed = true;') && code.includes('_lower.alarm[0] = _lower.duration;'));
      await page.locator('#wave-edit').click(); await fill('interval', 40); await page.locator('#wa-apply').click();
      assert.deepEqual(await page.evaluate(() => [window.__tlDebug.state.bones.length, window.__tlDebug.attackChildren.length]), [1, 48]);
      await page.locator('#btn-undo').click();
      await page.reload(); await page.waitForFunction(() => window.__tlDebug?.attackChildren.length === 96);
      await page.locator('#quick-package').click(); await page.locator('#package-name').fill('wave');
      await page.locator('#package-save').click();
      const files = (await (await page.waitForFunction(() => window.lastPackage)).jsonValue()).files;
      const script = files['scripts/scr_uteu_wave/scr_uteu_wave.gml'];
      assert.equal(script.split('Battle_MakeBone(').length - 1, 2);
      assert.ok(script.includes('time mod 20') && script.includes('time >= 650'));
    } finally { await page.close(); }
  });

  await t.test('mirrors staggered spikes with per-bone lengths and bakes independent animation tracks', async () => {
    const page = await openPage(project([]));
    try {
      await page.evaluate(() => window.__tlDebug.seek(14)); await page.keyboard.press('i');
      await page.evaluate(() => window.__tlDebug.seek(65)); await page.keyboard.press('o');
      await page.keyboard.press('b'); await page.locator('#sq-examples').click(); await page.locator('#wa-ab').click();
      assert.equal(await page.locator('#wa-to').inputValue(), '64');
      await page.locator('[data-attack=spike]').click();
      await page.locator('#wa-interval').fill('50'); await page.locator('#wa-count').fill('3');
      await page.locator('#wa-series').fill('21,45'); await page.locator('#wa-sequence').selectOption('bone');
      await page.locator('#wa-order').selectOption('swap'); await page.locator('#wa-apply').click();
      const { bones, code } = await page.evaluate(() => ({ bones: window.__tlDebug.attackChildren, code: window.__tlDebug.export() }));
      assert.equal(bones.length, 12);
      assert.deepEqual(bones.slice(0, 3).map(b => [b.x, b.tws[0].to, b.tws[0].delay, b.tws[1].delay]),
        [[306, 21, 0, 21], [320, 45, 3, 24], [334, 21, 6, 27]]);
      assert.deepEqual([bones[3].x, bones[3].angle, bones[6].x, bones[6].time], [334, 270, 334, 64]);
      assert.ok(code.includes('(time - 14) mod 50') && code.includes('_i * 3') && code.includes('_values[_i mod'));
      assert.equal(code.split('Anim_Create(_spike').length - 1, 2);
      await page.keyboard.press('b'); await page.locator('#wa-bake').click();
      const independent = await page.evaluate(() => window.__tlDebug.state.bones);
      assert.equal(independent.length, 12);
      assert.equal(new Set(independent.map(b => b.id)).size, 12);
      assert.ok(independent.every(b => b.kind === 'normal' && Number.isSafeInteger(b.id) && b.tws.length === 2 && !b.emissionRoot && !b.attackRoot));
      await page.locator('#btn-undo').click();
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones[0].kind), 'attack');
    } finally { await page.close(); }
  });

  await t.test('aims at the moving soul on entry, keeps the target during charge and resets on stop', async () => {
    const page = await openPage(project([normal(1, { kind: 'soulRed', x: 320, y: 320, duration: -1 })]));
    try {
      await page.keyboard.press('b'); await page.locator('#sq-examples').click(); await page.locator('[data-attack=gb]').click();
      await page.locator('#wa-from').fill('22'); await page.locator('#wa-to').fill('22');
      await page.locator('#wa-side').selectOption('top'); await page.locator('#wa-apply').click();
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /Battle_MakeGB\(battle_soul.x \+ _value/);
      assert.equal(code.split('Battle_MakeGB(').length - 1, 1);
      await page.evaluate(() => window.__tlDebug.seek(0));
      await page.locator('#tl-play').click(); await page.keyboard.down('ArrowRight');
      await page.waitForFunction(() => window.__tlDebug.soulPreview?.x > 374);
      const target = await page.evaluate(() => window.__tlDebug.attackChildren[0].x);
      assert.ok(target > 320 && target < 374, String(target));
      await page.keyboard.up('ArrowRight'); await page.locator('#tl-play').click();
      assert.equal(await page.evaluate(() => window.__tlDebug.attackChildren[0].x), 320);
      await page.keyboard.press('b'); await page.locator('#wa-canvas').click({ position: { x: 250, y: 240 } });
      await page.locator('#wa-bake').click();
      const shot = await page.evaluate(() => window.__tlDebug.state.bones.find(b => b.kind === 'blaster'));
      assert.ok(shot.x < 320 && !shot.aimAxis && shot.targetY === 160);
    } finally { await page.close(); }
  });

  await t.test('rejects invalid series, oversize clips, empty timing windows and outliving tweens', async () => {
    const page = await openPage(project([]));
    try {
      await page.keyboard.press('b'); await page.locator('#sq-examples').click();
      const check = async (key, value, valid) => {
        await page.locator('#wa-' + key).fill(String(value));
        for (const id of ['apply', 'copy', 'bake']) assert.equal(await page.locator('#wa-' + id).isEnabled(), valid, key);
      };
      await check('series', '0,wrong', false); await check('series', '0,-14', true);
      await check('reverse', 80, false); await check('reverse', 22, true);
      await check('to', 59999, false); await check('to', 30, true);
      await check('from', 8, true); await page.locator('#wa-clock').selectOption('global');
      assert.ok(await page.locator('#wa-apply').isDisabled());
      await check('interval', 15, true); await check('interval', 0, false);
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones.length), 0);
    } finally { await page.close(); }
  });

  await t.test('imports the full attack example and retains both templates and GML through reload', async () => {
    const page = await openPage(project([]));
    try {
      page.on('dialog', d => d.accept());
      await page.locator('#project-file').setInputFiles(resolve(__dirname, '../examples/attacks.json'));
      await page.waitForFunction(() => window.__tlDebug.attackChildren.length === 58);
      const before = await page.evaluate(() => window.__tlDebug.export());
      await page.reload(); await page.waitForFunction(() => window.__tlDebug);
      assert.equal(await page.evaluate(() => window.__tlDebug.export()), before);
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones.length), 4);
    } finally { await page.close(); }
  });

  await t.test('stagger copies authored motion relative to each position, preserves other tracks and undoes in one step', async () => {
    const slide = { prop: 'x', from: 100, to: 125, delay: 2, dur: 12, type: 'LINEAR', ease: 'IN' };
    const rise = { ...slide, prop: 'length', from: 20, to: 55, delay: 16 };
    const spin = { ...slide, prop: 'angle', from: 90, to: 180, delay: 0 };
    const page = await openPage(project([normal(1, { tws: [slide, rise] }), normal(2, { x: 140, duration: 20, tws: [spin] }),
      normal(3, { x: 120 }), normal(4, { x: 120, y: 180 })]));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1,2,3,4]));
      await page.locator('#props-stagger').click();
      await page.locator('#stagger-source').selectOption('1');
      await page.locator('#stagger-start').fill('5'); await page.locator('#stagger-step').fill('4');
      await page.locator('#stagger-apply').click();
      const bones = await page.evaluate(() => window.__tlDebug.state.bones);
      assert.deepEqual(bones.map(b => b.tws.find(t => t.prop === 'x').delay), [5, 13, 9, 9]);
      assert.equal(bones[1].tws[0].prop, 'angle');
      assert.deepEqual(bones[1].tws.slice(1).map(t => [t.prop, t.from, t.to, t.delay]), [['x',140,165,13],['length',20,55,27]]);
      assert.equal(bones[1].duration, 40);
      await page.locator('#btn-undo').click();
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.state.bones.map(b => b.tws.length)), [2, 1, 0, 0]);
    } finally { await page.close(); }
  });

  await t.test('stagger keeps custom bullet animations and can start at the center with matching delays', async () => {
    const page = await openPage(project([1,2,3,4,5].map(id => normal(id, { kind: 'bullet', x: 10 * id,
      tws: [{ prop: 'vspeed', from: 0, to: id, delay: id, dur: 10, type: 'SINE', ease: 'OUT' }] }))));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1,2,3,4,5]));
      await page.keyboard.press('b'); await page.locator('#sq-stagger').click();
      await page.locator('#stagger-order').selectOption('center');
      await page.locator('#stagger-start').fill('0'); await page.locator('#stagger-step').fill('5');
      await page.locator('#stagger-apply').click();
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.state.bones.map(b => [b.tws[0].delay,b.tws[0].to])),
        [[10,1],[5,2],[0,3],[5,4],[10,5]]);
    } finally { await page.close(); }
  });

  await t.test('switches all seven soul types in place and preserves position tweens and translations', async () => {
    const tws = [{ prop: 'x', from: 320, to: 356, dur: 40, delay: 0, type: 'LINEAR', ease: 'IN' }];
    const page = await openPage(project([normal(1, { kind: 'soulRed', x: 320, y: 320, duration: -1, tws })]));
    try {
      await page.locator('#scene-soul').click();
      const color = page.locator('#soul-color');
      assert.equal(await color.locator('option').count(), 7);
      for (const name of ['Green', 'Purple', 'Aqua', 'Orange', 'Blue', 'Red', 'Yellow']) {
        await color.selectOption('soul' + name);
        const result = await page.evaluate(() => ({ code: window.__tlDebug.export(), bones: window.__tlDebug.state.bones }));
        assert.ok(result.code.includes('Battle_SetSoul(battle_soul_' + name.toLowerCase() + ')'));
        assert.equal(result.bones.length, 1);
        assert.deepEqual(result.bones[0].tws, tws);
      }
      await page.locator('#bone-extra [data-key=aimMode]').selectOption('1');
      await page.locator('#toolbar > .toolbar-menu > summary').click();
      await page.locator('#opt-language').selectOption('en');
      assert.equal(await color.locator('option:checked').textContent(), 'Yellow soul');
      assert.ok((await page.evaluate(() => window.__tlDebug.export())).includes('battle_soul_yellow_target'));
    } finally { await page.close(); }
  });

  await t.test('camera tracks a moving soul or a timed instance with independent zoom and rotation', async () => {
    const page = await openPage(project([normal(1, { time: 80, duration: 40, hspeed: 3 }), layer(2)]));
    try {
      await page.locator('#scene-board').click();
      await page.locator('#scene-camera').click();
      assert.equal(await page.locator('#scene-camera').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#scene-board').getAttribute('aria-pressed'), 'false');
      assert.ok(await page.locator('#camera-target-row').isVisible());
      for (const selector of ['#i-x', '#i-y', '#i-angle', '#bone-extra [data-key=scale]']) {
        assert.ok(await page.locator(selector).isEditable(), selector);
      }
      await page.locator('#scene-board').click();
      const timeline = await page.locator('#tl-cv').boundingBox();
      const y = await page.evaluate(() => {
        const d = window.__tlDebug;
        return d.ruler + (d.rows().findIndex(r => r.kind === 'camera') + 0.5) * d.lane;
      });
      await page.mouse.click(timeline.x + 40, timeline.y + y);
      const picker = page.locator('#camera-target-row .object-picker');
      const choose = async value => {
        await picker.locator('summary').first().click();
        if (typeof value === 'number') await picker.locator('.object-track > summary').first().click();
        await picker.locator('[data-value="' + value + '"]').click();
      };
      for (const [selector, value] of [['#i-angle','15'], ['#bone-extra [data-key=scale]','1.5']]) {
        await page.locator(selector).fill(value);
        await page.locator(selector).press('Tab');
      }
      const code = () => page.evaluate(() => window.__tlDebug.export());
      await choose('board');
      assert.ok((await code()).includes('camera.target = battle_board;'));
      await choose('soul');
      assert.ok((await code()).includes('camera.target = battle_soul;'));
      await page.locator('#tl-play').click();
      await page.keyboard.down('ArrowRight');
      await page.waitForFunction(() => window.__tlDebug.soulPreview?.x > 330);
      await page.keyboard.up('ArrowRight');
      const center = () => page.evaluate(() => {
        const cv = document.getElementById('cv');
        const matrix = cv.getContext('2d').getTransform();
        const p = matrix.inverse().transformPoint({ x: cv.width / 2, y: cv.height / 2 });
        const soul = window.__tlDebug.soulPreview;
        return [p.x - soul.x, p.y - soul.y];
      });
      assert.ok((await center()).every(delta => Math.abs(delta) < 1));
      await page.locator('#tl-play').click();
      assert.equal(await picker.locator('[data-value="2"]').count(), 0);
      await choose(1);
      const saved = await code();
      assert.ok(saved.includes('camera.angle = 15;') && saved.includes('camera.scale_x = 1.5;'));
      assert.ok(saved.includes('camera.target = instance_exists(_bone_1) ? _bone_1 : noone;'));
      await page.locator('#tl-play').click();
      const positions = await page.evaluate(() => {
        const cv = document.getElementById('cv');
        return [79, 90, 120].map(t => {
          window.__tlDebug.seek(t);
          const matrix = cv.getContext('2d').getTransform();
          const p = matrix.inverse().transformPoint({x: cv.width / 2, y: cv.height / 2});
          return [Math.round(p.x), Math.round(p.y)];
        });
      });
      assert.deepEqual(positions, [[320,240], [130,100], [320,240]]);
      await page.locator('#tl-play').click();
      await page.reload(); await page.waitForFunction(() => window.__tlDebug?.state.camera.target === 1);
      assert.equal(await code(), saved);
      await page.locator('#bone-list [data-id="1"] .main').click();
      await page.keyboard.press('Delete');
      assert.equal(await page.evaluate(() => window.__tlDebug.state.camera.target), '');
      await page.keyboard.press('Control+z');
      assert.equal(await code(), saved);
    } finally { await page.close(); }
  });

  await t.test('edits, reloads and removes board shape switches and restores the main board in YYMPS', async () => {
    const page = await openPage(project([]));
    try {
      await page.locator('#scene-board').click();
      await page.locator('#a-shape').selectOption('circle');
      await page.locator('#a-rx').fill('85'); await page.locator('#a-rx').press('Tab');
      await page.locator('#tl-goto').fill('75'); await page.locator('#tl-goto').press('Enter');
      await page.locator('#a-shape').selectOption('polygon');
      await page.locator('#a-sides').fill('8'); await page.locator('#a-sides').press('Tab');
      const info = await page.evaluate(() => {
        const d = window.__tlDebug;
        const circle = d.boardView(74), poly = d.boardView(75);
        const edge = d.confineSoul({ x: 516, y: 320 }, circle);
        return [circle.shape, circle.up, poly.shape, poly.vertices.length, edge.x];
      });
      assert.deepEqual(info, ['circle', 85, 'polygon', 8, 397]);
      await page.locator('#quick-package').click(); await page.locator('#package-name').fill('shape');
      await page.locator('#package-save').click();
      const files = (await (await page.waitForFunction(() => window.lastPackage)).jsonValue()).files;
      const code = files['scripts/scr_uteu_shape/scr_uteu_shape.gml'];
      assert.ok(code.includes('mainboard.destroy();') && code.includes('_main.updateDivide();'));
      assert.ok(files['objects/turn_uteu_shape/CleanUp_0.gml'].includes('_uteu_replace_board("rect")'));
      await page.reload(); await page.waitForFunction(() => window.__tlDebug?.state.board.shapeKeys?.length === 1);
      await page.locator('#scene-board').click();
      await page.locator('#shape-keys button').last().click();
      assert.equal(await page.locator('#a-shape').inputValue(), 'polygon');
      await page.locator('#a-del-shape').click();
      assert.equal(await page.locator('#a-shape').inputValue(), 'circle');
    } finally { await page.close(); }
  });

  await t.test('drags board resources onto the canvas, reverses, undoes and reloads layers at the playhead', async () => {
    const page = await openPage(project([]));
    try {
      const layers = () => page.evaluate(() => window.__tlDebug.state.bones.filter(b=>b.kind.startsWith('board')));
      const zoom = await page.evaluate(() => window.__tlDebug.zoom());
      const drop = (kind, x, y) => page.locator('#resource-tree [data-kind=' + kind + ']').dragTo(page.locator('#cv'),
        { targetPosition: { x: x * zoom, y: y * zoom } });
      await drop('boardAdd', 390, 312);
      const extra = key => page.locator('#bone-extra [data-key='+key+']');
      await extra('boardShape').selectOption('1');
      assert.equal(await extra('radiusY').isVisible(),false);
      await extra('radiusX').fill('52'); await extra('radiusX').press('Tab');
      await page.locator('#tl-goto').fill('20'); await page.locator('#tl-goto').press('Enter');
      await drop('boardCut', 288, 320);
      await extra('boardShape').selectOption('6');
      await extra('sides').fill('8'); await extra('sides').press('Tab');
      await page.locator('#i-duration').fill('50'); await page.locator('#i-duration').press('Tab');
      const saved = await layers();
      for (const [i, [x,y]] of [[390,312],[288,320]].entries()) {
        assert.ok(Math.abs(saved[i].x - x) <= 2 && Math.abs(saved[i].y - y) <= 2);
      }
      assert.deepEqual(saved.map(b=>[b.kind,b.time,b.duration,b.boardDepth,b.boardShape,b.radiusX,b.sides]),
        [['boardAdd',0,-1,-1,1,52,6],['boardCut',20,50,-2,6,20,8]]);
      await page.locator('#layer-mode [data-layer=boardAdd]').click();
      assert.equal((await layers())[1].kind,'boardAdd');
      await page.keyboard.press('Control+z');
      assert.deepEqual(await layers(),saved);
      await page.reload(); await page.waitForFunction(()=>window.__tlDebug?.state.bones.length>=2);
      assert.deepEqual(await layers(),saved);
      assert.deepEqual(await page.evaluate(()=>[19,20,69,70].map(t=>window.__tlDebug.playableBoard(t).region.contains(288,320))),
        [true,false,false,true]);
    } finally { await page.close(); }
  });

  await t.test('drags individual polygon vertices on a shape key and a rotated layer, then imports the saved contours', async () => {
    const page = await openPage(project([layer(1, { x: 460, angle: 90, boardShape: 6, sides: 4,
      tws: [{ prop: 'radiusY', from: 45, to: 90, dur: 20, delay: 20, type: 'LINEAR', ease: 'OUT' }] })],
      { board: { ...board, shape: 'polygon', sides: 4 } }));
    try {
      const cv = await page.locator('#cv').boundingBox();
      const zoom = await page.evaluate(() => window.__tlDebug.zoom());
      const drag = async (x, y, u, v) => {
        await page.mouse.move(cv.x + x * zoom, cv.y + y * zoom);
        await page.mouse.down();
        await page.mouse.move(cv.x + u * zoom, cv.y + v * zoom, { steps: 5 });
        await page.mouse.up();
      };
      await page.locator('#scene-board').click();
      await page.evaluate(() => window.__tlDebug.seek(10));
      await drag(320, 255, 333, 229);
      const vertices = () => page.evaluate(() => [9, 10].map(t => window.__tlDebug.boardView(t).vertices));
      const [regular, edited] = await vertices();
      assert.deepEqual(regular[0], [0, -65]);
      assert.deepEqual(edited[0], [13, -91]);
      assert.deepEqual(edited.slice(1), regular.slice(1));
      await drag(333, 229, 320, 400);
      assert.ok((await vertices())[1][0][1] < 0);
      await page.keyboard.press('Control+z');
      assert.deepEqual((await vertices())[1], edited);
      await page.locator('#bone-list [data-id="1"] .main').click();
      await drag(415, 320, 397, 311);
      const saved = await page.evaluate(() => {
        const d = window.__tlDebug;
        return { board: d.state.board, bones: d.state.bones, code: d.export(),
          contains: [10, 40].map(t => d.playableBoard(t).region.contains(395, 311)) };
      });
      const [px, py] = saved.bones[0].polygonPoints[0];
      assert.ok(Math.abs(px - 0.2) < 1e-8 && Math.abs(py + 1.4) < 1e-8);
      assert.deepEqual(saved.contains, [false, true]);
      assert.ok(saved.code.includes('_uteu_points = [[0.2, -1.4]') && saved.code.includes('_bone_1.radiusY) * (-1.4)'));
      await page.locator('#bone-extra [data-key=sides]').fill('5');
      await page.locator('#bone-extra [data-key=sides]').press('Tab');
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones[0].polygonPoints), undefined);
      page.on('dialog', dialog => dialog.accept());
      await page.locator('#project-file').setInputFiles({ name: 'polygons.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(project(saved.bones, { board: saved.board }))) });
      await page.waitForFunction(() => !!window.__tlDebug.state.bones[0].polygonPoints);
      assert.deepEqual((await vertices())[1], edited);
      assert.equal(await page.evaluate(() => window.__tlDebug.export()), saved.code);
    } finally { await page.close(); }
  });

  await t.test('clips only inside bullets through added, cut and reopened regions', async () => {
    const page = await openPage(project([
      layer(1,{boardShape:1}),layer(2,{kind:'boardCut',x:289,radiusX:20,radiusY:20}),
      layer(3,{x:289,radiusX:34,radiusY:22,time:10,duration:10}),
      normal(4,{x:340,y:310,angle:0,length:320,type:1}),normal(5,{x:340,y:330,angle:0,length:320,type:2,out:true})
    ]));
    try {
      await page.locator('#timeline-settings > summary').click();
      await page.locator('#tl-ghosts').uncheck(); await page.locator('#tl-board-mask').check();
      await page.evaluate(async ()=>{const img=new Image();img.src='spr_bone.png';await img.decode();});
      const sample = t => page.evaluate(t=>{
        const d=window.__tlDebug, cv=document.querySelector('#cv'), g=cv.getContext('2d');
        d.seek(t);
        const r=d.playableBoard(t).region, ctx=document.createElement('canvas').getContext('2d');
        const rgb=(x,y)=>[...g.getImageData(x*cv.width/640,y*cv.height/480,1,1).data].slice(0,3).join(',');
        return [289,370,410,450].map(x=>[r.contains(x,310),ctx.isPointInPath(r.area,x,310),
          rgb(x,310)==='20,196,255',rgb(x,330)==='248,148,29']);
      },t);
      for (const t of [0,10,19,20]) {
        const expected = [t>=10 && t<20,true,true,false];
        assert.deepEqual(await sample(t),expected.map(v=>[v,v,v,true]));
      }
    } finally { await page.close(); }
  });

  await t.test('drags a layer, resizes along its rotated axes and keeps hidden tracks intact', async () => {
    const track={prop:'radiusY',from:25,to:35,dur:20,delay:0,type:'LINEAR',ease:'OUT'};
    const page=await openPage(project([layer(1,{radiusY:25,tws:[track]})]));
    try {
      await page.evaluate(()=>window.__tlDebug.pick([1]));
      const cv=await page.locator('#cv').boundingBox();
      const zoom=await page.evaluate(()=>window.__tlDebug.zoom());
      const drag=async (x,y,u,v)=>{
        await page.mouse.move(cv.x+x*zoom,cv.y+y*zoom); await page.mouse.down();
        await page.mouse.move(cv.x+u*zoom,cv.y+v*zoom,{steps:6}); await page.mouse.up();
      };
      await drag(385,320,405,310);
      const reach=25+22/zoom;
      await drag(405,310-reach,405+reach,310);
      await drag(405+25,310,405+35,310);
      const item=()=>page.evaluate(()=>window.__tlDebug.state.bones.find(b=>b.id===1));
      const b=await item();
      assert.deepEqual([b.x,b.y,b.angle,b.radiusX,b.radiusY],[405,310,-90,45,35]);
      assert.deepEqual(b.tws,[{...track,from:35,to:45}]);
      await page.locator('#bone-extra [data-key=boardShape]').selectOption('1');
      await page.locator('[data-inspector=tweens]').click();
      assert.equal(await page.locator('#twq-list .twq-prop').inputValue(),'radiusY');
      await page.locator('[data-inspector=properties]').click();
      await page.locator('#bone-extra [data-key=boardShape]').selectOption('2');
      assert.deepEqual((await item()).tws,b.tws);
      assert.equal(await page.evaluate(()=>!!window.__tlDebug.playableBoard(600).region),false);
    } finally { await page.close(); }
  });

  await t.test('imports the layer example and reopens the moving cut only during its timed passage', async () => {
    const page=await openPage(project([]));
    try {
      page.on('dialog',dialog=>dialog.accept());
      await page.locator('#project-file').setInputFiles(resolve(__dirname,'../examples/board-layers.json'));
      await page.waitForFunction(()=>window.__tlDebug.state.total===360);
      const results=await page.evaluate(()=>{
        const d=window.__tlDebug;
        return [0,45,60,149,150,239,240,285,329,330].map(t=>{
          const r=d.playableBoard(t).region;
          return r?[r.contains(289,320),r.contains(478,307)]:null;
        });
      });
      assert.deepEqual(results,[[true,false],[true,true],[false,true],[false,true],[true,true],[true,true],
        [false,true],[true,true],[true,false],null]);
    } finally { await page.close(); }
  });

  await t.test('allows red soul to cross the seam and blue soul to land on a cut', async () => {
    const page = await openPage(project([layer(1),
      layer(2,{kind:'boardCut',x:320,y:352,radiusX:24,radiusY:10}),
      normal(3,{kind:'soulRed',duration:-1,x:320,y:320}),
      normal(4,{kind:'soulBlue',duration:-1,x:320,y:300,time:160,resetPosition:1,gravityDir:270})
    ]));
    try {
      await page.locator('#tl-play').click(); await page.keyboard.down('ArrowRight');
      await page.waitForFunction(()=>window.__tlDebug.soulPreview?.x>421.99);
      await page.keyboard.up('ArrowRight');
      await page.waitForFunction(()=>window.__tlDebug.soulPreview?.id===4 && window.__tlDebug.soulPreview.y>328.99);
      assert.ok(Math.abs(await page.evaluate(()=>window.__tlDebug.soulPreview.y)-329)<0.001);
      assert.equal(await page.evaluate(()=>window.__tlDebug.contacts.count),0);
    } finally { await page.close(); }
  });

  await t.test('exports UTEU board structs, motion, depth and cleanup in Step and YYMPS', async () => {
    const tws = [{prop:'radiusX',from:45,to:65,delay:0,dur:25,type:'SINE',ease:'IN_OUT'}];
    const page = await openPage(project([
      layer(1,{kind:'boardCut',time:10,duration:30,rotate:2,hspeed:1,tws}),layer(2,{boardShape:1}),
      layer(3,{boardShape:2,angle:25,mods:[{kind:'formula',prop:'radiusY',expr:'t*2'}]}),
      layer(4,{boardShape:3,tws}),layer(5,{boardShape:4}),layer(6,{boardShape:5}),layer(7,{boardShape:6,sides:9,tws}),
      layer(8,{duration:0})
    ]));
    try {
      const code=await page.evaluate(()=>window.__tlDebug.export());
      assert.match(code,/Battle_CreateBoardRect\(_bone_1.x, 320, 45, 45, max\(1, _bone_1.radiusX\).* -1, _bone_1.angle, 0, 1\)/);
      assert.match(code,/Battle_CreateBoardCircle\(385, 320, 45, -2, 0\)/);
      assert.match(code,/Battle_CreateBoardEllipse\(385, 320, 45, max\(1, _bone_3.radiusY\), -3, 25, 0, 0\)/);
      assert.match(code,/Battle_CreateBoardRoundrect\(/); assert.match(code,/_bone_4.board.hrect.update\(\)/);
      for (const [id,n] of [[5,4],[6,3],[7,9]]) {
        assert.ok(code.includes('_vertex_'+id+' < '+n+';') && code.includes('_bone_'+id+'.board.updateDivide();'));
      }
      assert.match(code,/if \(time == 40\)\s*\{\s*if \(is_struct\(_bone_1\).*_bone_1.board.destroy\(\)/);
      assert.match(code,/_mod_b1_angle_acc \+=/); assert.match(code,/_bone_1.board.left = max/);
      assert.match(code,/if \(time >= 600\) \{[\s\S]*_bone_2.board.destroy\(\)/);
      assert.doesNotMatch(code,/instance_(exists|destroy)\(_bone_|Anim_Create\(_bone_|_bone_8|NaN|undefined/);
      await page.locator('#quick-package').click(); await page.locator('#package-name').fill('layers');
      await page.locator('#package-save').click();
      const files=(await (await page.waitForFunction(()=>window.lastPackage)).jsonValue()).files;
      for (const key of ['scripts/scr_uteu_layers/scr_uteu_layers.gml','objects/turn_uteu_layers/CleanUp_0.gml']) {
        assert.match(files[key],/variable_instance_exists\(id, "_bone_4"\).*_bone_4.board.destroy\(\)/);
      }
    } finally { await page.close(); }
  });

  await t.test('projects the four soul probes into rotated, non-rectangular boards', async () => {
    const { shapeView, limitLocal } = await import('../src/board.js');
    const page = await openPage(project([]));
    try {
      for (const shape of ['round', 'ellipse', 'diamond', 'triangle', 'polygon', 'circle']) {
        const a = shapeView({ shape, sides: 5 }, { ...board, angle: 24, left: 95, right: 95 }, 0);
        const p = await page.evaluate(a => window.__tlDebug.confineSoul({ x: 502, y: 400 }, a), a);
        const angle = a.angle * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
        for (const [dx, dy] of [[-8,0], [8,0], [0,-8], [0,8]]) {
          const x = p.x + dx - a.x, y = p.y + dy - a.y, u = x * c - y * s, v = x * s + y * c;
          const q = limitLocal(a, u, v);
          assert.ok(!q || Math.hypot(q.x - u, q.y - v) < 0.01, shape);
        }
      }
    } finally { await page.close(); }
  });

  await t.test('blocks a guard arrow and turns a green shield on a press', async () => {
    const page = await openPage(project([
      normal(1, { kind: 'soulGreen', x: 320, y: 320, duration: -1, shieldMode: 0, shieldAngle: 90 }),
      normal(2, { kind: 'guardArrow', approach: 90, distance: 75, arrowSpeed: 2, range: 200, duration: 130 })
    ]));
    try {
      await page.locator('#tl-play').click(); await page.waitForFunction(() => window.__tlDebug.isRemoved(2));
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(() => window.__tlDebug.soulPreview?.shield === 0);
      assert.equal(await page.evaluate(() => window.__tlDebug.soulPreview.x), 320);
    } finally { await page.close(); }
  });

  await t.test('clears purple rails at the turn boundary and restores them on replay', async () => {
    const page = await openPage(project([normal(1, { kind: 'soulPurple', x: 320, y: 320, duration: -1, railMode: 2 })]));
    const hasRails = () => page.locator('#cv').evaluate(canvas => {
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === 64 && data[i + 1] === 0 && data[i + 2] === 64) return true;
      }
      return false;
    });
    try {
      const play = page.locator('#tl-play');
      await page.locator('#tl-loop').uncheck();
      await page.evaluate(() => window.__tlDebug.seek(594));
      assert.ok(await hasRails());
      await play.click();
      await page.waitForFunction(() => !window.__tlDebug.playing);
      assert.equal(await page.evaluate(() => window.__tlDebug.soulPreview), null);
      assert.equal(await hasRails(), false);
      await play.click();
      await page.waitForFunction(() => !!window.__tlDebug.soulPreview?.rails);
      assert.ok(await hasRails());
      await play.click();
      assert.ok(await hasRails());
    } finally { await page.close(); }
  });

  await t.test('switches purple lanes in ten ticks, warps on aqua release and keeps orange moving', async () => {
    const page = await openPage(project([normal(1, { kind: 'soulPurple', x: 320, y: 320, duration: -1, railGap: 32 })]));
    try {
      const play = page.locator('#tl-play');
      await play.click(); await page.waitForFunction(() => !!window.__tlDebug.soulPreview?.rails);
      await page.keyboard.press('ArrowUp'); await page.waitForFunction(() => window.__tlDebug.soulPreview?.y === 288);
      await play.click(); await page.locator('#scene-soul').click();
      await page.locator('#soul-color').selectOption('soulAqua'); await play.click();
      await page.keyboard.down('ArrowRight');
      await page.waitForFunction(() => window.__tlDebug.soulPreview?.cursor?.x > 335);
      assert.equal(await page.evaluate(() => window.__tlDebug.soulPreview.x), 320);
      await page.keyboard.up('ArrowRight'); await page.waitForFunction(() => window.__tlDebug.soulPreview.x > 335);
      await play.click(); await page.locator('#soul-color').selectOption('soulOrange'); await play.click();
      await page.waitForFunction(() => window.__tlDebug.soulPreview?.trail?.length > 2);
      assert.ok(await page.evaluate(() => window.__tlDebug.soulPreview.x > 340));
    } finally { await page.close(); }
  });

  await t.test('fires a yellow shot, breaks a type-4 bullet and stops cleanly', async () => {
    const page = await openPage(project([normal(1, { kind: 'soulYellow', x: 320, y: 320, duration: -1 }),
      normal(2, { kind: 'bullet', x: 320, y: 272, duration: 240, type: 4 })]));
    try {
      await page.locator('#tl-play').click(); await page.keyboard.press('z');
      await page.waitForFunction(() => window.__tlDebug.isRemoved(2));
      assert.equal(await page.evaluate(() => window.__tlDebug.soulShots.length), 0);
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => window.__tlDebug.soulShots[0]?.y < 305);
      await page.locator('#tl-play').click();
      assert.equal(await page.evaluate(() => window.__tlDebug.soulShots.length), 0);
    } finally { await page.close(); }
  });

  await t.test('retains tween endpoints across color changes and binds a gravity impulse to the preceding soul', async () => {
    const page = await openPage(project([
      normal(1, { kind: 'soulRed', x: 310, y: 300, duration: -1, tws: [
        { prop: 'x', from: 310, to: 350, dur: 15, delay: 0, type: 'LINEAR', ease: 'IN' }] }),
      normal(2, { kind: 'soulGreen', x: 4, y: 8, time: 20, duration: -1 }),
      normal(3, { kind: 'soulGravity', time: 35, duration: -1 }),
      normal(4, { kind: 'soulYellow', x: 303, y: 340, resetPosition: 1, time: 63, duration: -1 })
    ]));
    try {
      const xy = await page.evaluate(() => {
        const d = window.__tlDebug;
        return d.state.bones.map(b => { d.seek(b.time); const v = d.view(b); return [v.x, v.y]; });
      });
      assert.deepEqual(xy, [[310, 300], [350, 300], [350, 300], [303, 340]]);
    } finally { await page.close(); }
  });

  await t.test('targets a mouse shot without pausing, then clears the crosshair and shots on stop', async () => {
    const page = await openPage(project([normal(1, { kind: 'soulYellow', aimMode: 1, x: 320, y: 320, duration: -1 })]));
    try {
      await page.locator('#tl-play').click();
      const z = await page.evaluate(() => window.__tlDebug.zoom());
      await page.locator('#cv').click({ position: { x: 430 * z, y: 320 * z } });
      await page.waitForFunction(() => window.__tlDebug.soulShots[0]?.x > 340);
      assert.ok(await page.evaluate(() => window.__tlDebug.playing && window.__tlDebug.soulShots[0].vx > 7.9));
      await page.locator('#tl-play').click();
      assert.equal(await page.evaluate(() => window.__tlDebug.soulShots.length), 0);
    } finally { await page.close(); }
  });

  await t.test('desktop actions fit at minimum size and export the displayed GML', async () => {
    const page = await openPage(project([normal(1)]));
    try {
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(() => [...document.fonts].some(font => font.family === 'FZXS' && font.status === 'loaded')));
      assert.match(await page.locator('#btn-add').evaluate(el => getComputedStyle(el).fontFamily), /^FZXS/);
      assert.equal(await page.locator('#toolbar > :first-child').getAttribute('id'), 'btn-add');
      const colors = await page.evaluate(() => {
        const style = id => getComputedStyle(document.getElementById(id));
        return [style('btn-add').borderWidth, style('btn-add').borderColor, style('btn-add').borderRadius,
          style('tab-scene').borderColor, style('tab-scene').color, style('stage').backgroundColor];
      });
      assert.deepEqual(colors, ['5px', 'rgb(255, 255, 255)', '0px', 'rgb(255, 255, 0)', 'rgb(255, 255, 0)', 'rgb(0, 0, 0)']);
      for (const [width,height] of [[1024,650], [1280,760], [1440,936]]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(() => {
          const box = id => document.getElementById(id).getBoundingClientRect();
          const viewport = box('stage');
          const canvas = box('cv');
          return canvas.left >= viewport.left &&
            canvas.right <= viewport.right && canvas.top >= viewport.top && canvas.bottom <= viewport.bottom;
        });
        assert.ok(await page.locator('#tl-head').evaluate(e => e.clientHeight < 50));
        assert.ok(await page.locator('#toolbar').evaluate(e => e.scrollWidth <= e.clientWidth));
      }
      await page.locator('#quick-code').click();
      const source = await page.locator('#code-text').inputValue();
      assert.match(source, /Battle_MakeBone/);
      assert.match(source, /_uteu_time_accum \+= max\(0, global\.delta_time_factor\);[\s\S]+event_inherited\(\);/);
      await page.locator('#modal-close').click();
      await page.locator('#export-name').fill('新弹幕');
      await page.locator('#quick-export').click();
      const result = await (await page.waitForFunction(() => window.lastExport)).jsonValue();
      assert.equal(result.name, '新弹幕.gml');
      assert.equal(Buffer.from(result.base64, 'base64').toString('utf8'), source);
      page.once('dialog', d => d.dismiss());
      await page.locator('.export-tools summary').click();
      await page.locator('#btn-clear').click();
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones.length), 1);
    } finally { await page.close(); }
  });

  await t.test('preserves HUD colors and keeps the black and yellow controls separate', async () => {
    const page = await openPage(project([]));
    try {
      const pixel = () => page.evaluate(() => {
        const cv = document.getElementById('cv');
        return [...cv.getContext('2d').getImageData(280 * cv.width / 640, 408 * cv.height / 480, 1, 1).data];
      });
      assert.deepEqual(await pixel(), [255, 255, 0, 255]);
      const hud = await page.evaluate(() => {
        const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
        const sample = (x, y) => [...ctx.getImageData(x * cv.width / 640, y * cv.height / 480, 1, 1).data];
        // PLAYER and LV use the same 15 px letter spacing, top row and baseline.
        return { buttons: [45,211,368,546].map(x => sample(x, 433)),
          letters: [30,45,105,147,162].map(x => [sample(x,403), sample(x,417)]) };
      });
      for (const button of hud.buttons) assert.deepEqual(button, [255,127,39,255]);
      for (const letter of hud.letters) {
        for (const pixel of letter) assert.deepEqual(pixel, [255,255,255,255]);
      }
      await page.locator('#toolbar > .toolbar-menu > summary').click();
      await page.locator('#opt-hud').uncheck();
      assert.notDeepEqual(await pixel(), [255, 255, 0, 255]);
      await page.reload();
      assert.equal(await page.locator('#opt-hud').isChecked(), false);
      assert.equal(await page.locator('#btn-add').evaluate(e => getComputedStyle(e).fontSize), '17px');
    } finally { await page.close(); }
  });

  await t.test('builds UTEU scripts and turn resources without replacing engine objects', async () => {
    const page = await openPage(project([normal(1), normal(2, { time: 30 })], { total: 120 }));
    try {
      await page.locator('#export-name').fill('第一回合');
      await page.locator('#quick-package').click();
      assert.match(await page.locator('#package-name').inputValue(), /^[a-z0-9_]+$/i);
      await page.locator('#package-name').fill('../bad');
      assert.equal(await page.locator('#package-save').isEnabled(), false);
      await page.locator('#package-name').fill('wave_1');
      await page.locator('#package-save').click();
      const { name, files } = await (await page.waitForFunction(() => window.lastPackage)).jsonValue();
      assert.equal(name, 'uteu_wave_1');
      const yyp = JSON.parse(files[name + '.yyp']);
      assert.equal(yyp.MetaData.PackageID, JSON.parse(files['metadata.json']).package_id);
      assert.equal(yyp.resources.length, 2);
      for (const {id} of yyp.resources) assert.equal(JSON.parse(files[id.path]).name, id.name);
      const turn = 'objects/turn_uteu_wave_1/';
      assert.equal(JSON.parse(files[turn + 'turn_uteu_wave_1.yy']).parentObjectId, null);
      assert.match(files[turn + 'Create_0.gml'], /instance_create_depth\(0, 0, depth, battle_turn\)/);
      assert.match(files[turn + 'Step_0.gml'], /if \(!_uteu_owner.start\) exit;[\s\S]+_uteu_time_accum \+= max\(0, global\.delta_time_factor\);[\s\S]+var _uteu_steps = floor\(_uteu_time_accum\);[\s\S]+for \(var _uteu_step = 0; _uteu_step < _uteu_steps; _uteu_step\+\+\) \{[\s\S]+if \(scr_uteu_wave_1\(\)\) time\+\+/);
      assert.match(files[turn + 'Create_0.gml'], /Battle_SetTurnInfo\(BATTLE_TURN.BOARD_UP, 65\)/);
      assert.ok(!Object.keys(files).some(k => k.includes('/battle_turn/')));
      const code = files['scripts/scr_uteu_wave_1/scr_uteu_wave_1.gml'];
      assert.match(code, /_uteu_time_accum \+= max\(0, global\.delta_time_factor\);/);
      assert.match(code, /if \(scr_uteu_wave_1\(\)\) event_inherited\(\); else break;/);
      assert.match(code, /function scr_uteu_wave_1\(\) \{\s*if \(!start\) return false;/);
      assert.match(code, /if \(time >= 120\) \{\s*Battle_EndTurn\(\)/);
      assert.match(code, /if \(time == 30\)/);
      assert.equal(code.split('Battle_MakeBone(').length - 1, 2);
      await page.locator('#quick-package').click();
      await page.locator('#package-name').fill('wave_1');
      await page.locator('#package-turn').uncheck();
      await page.locator('#package-save').click();
      await page.waitForFunction(() => Object.keys(window.lastPackage.files).every(k => !k.startsWith('objects/')));
      await page.locator('#quick-package').click();
      await page.locator('#package-name').fill('wave_1');
      await page.locator('#package-script').click();
      const saved = await (await page.waitForFunction(() => window.lastExport)).jsonValue();
      assert.equal(saved.name, 'scr_uteu_wave_1.gml');
      assert.equal(Buffer.from(saved.base64, 'base64').toString('utf8'), code);
    } finally { await page.close(); }
  });

  await t.test('expires UTEU singles, pairs, walls and platforms on the timeline', async () => {
    const page = await openPage(project([
      normal(1, { kind: 'arrow', time: 60, duration: 340 }),
      normal(2, { kind: 'pairH', time: 5, duration: 20 }),
      normal(3, { kind: 'boneWall', time: 1, pause: 10, duration: 20 }),
      normal(4, { kind: 'platform', time: 5, duration: 30 }),
      normal(5, { duration: -1 }),
      normal(6, { kind: 'circle', timelineCut: 30 }),
      normal(7, { kind: 'solid', duration: 20 }),
      normal(8, { kind: 'blaster', duration: 10 })
    ]));
    try {
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.doesNotMatch(code, /\.alarm\[0\]|var _bone_[123467] =|instance_destroy\(_bone_[58]\)/);
      for (const [id, end] of [[1, 400], [4, 35], [6, 30], [7, 20]]) {
        assert.ok(code.includes('if (time == ' + end + ')\n{\n\tif (instance_exists(_bone_' + id + ')) instance_destroy(_bone_' + id + ');'));
      }
      assert.match(code, /time == 25\)\s*\{\s*if \(is_array\(_bone_2\)\) \{\s*for \(var _cut_i = 0;/);
      assert.match(code, /time == 65\)\s*\{\s*if \(is_array\(_bone_3\)\) \{\s*for \(var _cut_i = 1;/);
      assert.match(code, /b = \[\];\s*_bone_3 = Battle_MakeBoneWallBottom\(.*\);\s*b = _saved_b_3;/);
    } finally { await page.close(); }
  });

  await t.test('exports every UTEU bone constructor in engine argument order, with endpoint and follow fields', async () => {
    const kinds = ['normal', 'top', 'bottom', 'left', 'right', 'pairH', 'pairV', 'arrow'];
    const page = await openPage(project(kinds.map((kind, i) => normal(i + 1, { kind, x: 340, y: 310, length: 15,
      hspeed: 1, vspeed: 2, angle: 0, gap: 20, type: 2, out: true, point: 1, follow: 1, follow_x: 320, follow_y: 310,
      follow_angle: 90, scale: 0.6, extraAngle: 17, alpha: 0.6, angle_offset: 15 }))));
    try {
      const code = await page.evaluate(() => window.__tlDebug.export());
      const calls = [...code.matchAll(/= (Battle_MakeBone\w*)\(([^)]+)\);/g)].map(m => [m[1], m[2].split(', ')]);
      assert.deepEqual(calls.map(([, args]) => args.length), [19,16,16,16,16,17,17,20]);
      for (const [, args] of calls.slice(0, 7)) assert.deepEqual(args.slice(-8), ['1','0','noone','90','1','0','320','310']);
      assert.deepEqual(calls[7][1].slice(-9), ['0.6','17','1','0','90','1','0','320','310']);
      assert.match(code, /_bone_6\[1\]\._vspeed = 2;/);
      assert.match(code, /_bone_8\.angle_offset = 15;/);
      const [bone, top, left] = await page.evaluate(() => {
        const d = window.__tlDebug; d.seek(10); return [0,1,3].map(i => d.view(d.state.bones[i]));
      });
      assert.deepEqual([bone.x,bone.y,bone.angle,bone.anchored], [340,280,-90,true]);
      assert.deepEqual([top.x,top.y,left.x,left.y], [265,280,340,375]);
    } finally { await page.close(); }
  });

  await t.test('one follow picker replaces stacked links, supports undo and exports live soul links', async () => {
    const parentBinding = { id: 'board', at: 0, offset: 0, pose: { x: 320, y: 320, angle: 0 } };
    const page = await openPage(project([normal(1, { parentBinding, follow: 1, follow_target: -1 }), normal(2)]));
    try {
      const pick = ids => page.evaluate(ids => window.__tlDebug.pick(ids), ids);
      const bones = () => page.evaluate(() => window.__tlDebug.state.bones);
      const choose = async id => {
        const picker = page.locator('#parent-binding-panel .object-picker');
        await picker.locator(':scope > summary').click();
        await picker.locator('button[data-value="' + id + '"]').click();
      };
      await pick([1]);
      assert.equal(await page.locator('#parent-binding').inputValue(), 'stacked');
      assert.match(await page.locator('#follow-hint').innerText(), /战斗框.*灵魂/);
      await choose('');
      assert.equal((await bones())[0].follow, 0);
      assert.equal((await bones())[0].parentBinding, undefined);
      await page.keyboard.press('Control+z');
      assert.deepEqual((await bones())[0].parentBinding, parentBinding);
      assert.equal((await bones())[0].follow_target, -1);
      await pick([2]);
      await choose('soul');
      assert.equal(await page.locator('#follow-mode').inputValue(), 'native');
      assert.match(await page.evaluate(() => window.__tlDebug.export()), /_bone_2.follow_target = battle_soul;/);
      await page.locator('#follow-mode').selectOption('relative');
      assert.equal((await bones())[1].parentBinding.id, 'soul');
      assert.doesNotMatch(await page.evaluate(() => window.__tlDebug.export()), /_bone_2.follow_target =/);
      await pick([1, 2]);
      await choose('fixed');
      await page.locator('#follow-center [data-key=follow_x]').fill('123');
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug);
      for (const b of await bones()) {
        assert.equal(b.follow, 1);
        assert.equal(b.follow_x, 123);
        assert.equal(b.follow_target, 0);
        assert.equal(b.parentBinding, undefined);
      }
    } finally { await page.close(); }
  });

  await t.test('edits bullet properties, resolves later-listed targets and preserves asset names and path functions', async () => {
    const page = await openPage(project([normal(1, { x: 330, y: 310, angle: 0 }),
      normal(2, { kind: 'bullet', duration: -1, x: 320, y: 310, angle: 90, hspeed: 2, alpha: 0.65,
        type: 4, scaleX: 1.5, scaleY: 2, disposable: 1, spriteFrame: 2, spriteSpeed: 0.25 })]));
    try {
      const field = key => page.locator('#bone-extra [data-key="' + key + '"]');
      await page.evaluate(() => window.__tlDebug.pick([1]));
      assert.equal(await field('follow').count(), 0);
      const picker = page.locator('#parent-binding-panel .object-picker');
      await picker.locator(':scope > summary').click();
      await picker.locator('.object-track > summary').first().click();
      await picker.locator('button[data-value="2"]').click();
      assert.equal(await page.locator('#follow-mode').inputValue(), 'relative');
      await page.locator('#follow-mode').selectOption('native');
      await field('point').selectOption('1');
      assert.ok(await field('point_at').isDisabled());
      assert.equal(await page.locator('#follow-center').isVisible(), false);
      await page.evaluate(() => window.__tlDebug.pick([2]));
      await page.locator('#media-gml-name').fill('spr_projectile');
      await page.locator('#path-function').fill('scr_projectile_path');
      await page.locator('#path-function').blur();
      const output = () => page.evaluate(() => window.__tlDebug.export());
      const code = await output();
      assert.match(code, /_bone_2 = instance_create_depth\(320, 310, 0, battle_bullet\);/);
      assert.doesNotMatch(code, /var _bone_2 =/);
      assert.match(code, /_bone_2\.sprite_index = asset_get_index\("spr_projectile"\);/);
      assert.match(code, /_bone_2\.path_function = method\(_bone_2, scr_projectile_path\);/);
      assert.match(code, /_bone_2\.image_xscale = 1.5;/);
      assert.match(code, /_bone_2\.image_yscale = 2;/);
      assert.match(code, /_bone_2\.image_index = 2;/);
      assert.match(code, /_bone_2\.image_speed = 0.25;/);
      assert.match(code, /_bone_2\.image_alpha = 0.65;/);
      assert.match(code, /_bone_2\.disposable = true;/);
      assert.ok(code.indexOf('_bone_1.follow_target = _bone_2;') > code.indexOf('_bone_2 = instance_create_depth'));
      const view = await page.evaluate(() => { const d = window.__tlDebug; d.seek(10); return d.view(d.state.bones[0]); });
      assert.deepEqual([view.x, view.y, view.angle], [340,300,-90]);
      await page.reload(); await page.waitForFunction(() => window.__tlDebug);
      assert.equal(await output(), code);
      await page.evaluate(() => { window.__tlDebug.state.bones[1].path_function = 'bad()'; });
      await assert.rejects(output, /精灵或函数名无效/);
      await page.evaluate(() => { Object.assign(window.__tlDebug.state.bones[1], { path_function: '', follow: 1, follow_target: 1 }); });
      await assert.rejects(output, /跟随目标形成循环/);
    } finally { await page.close(); }
  });

  await t.test('converts GameMaker direction and speed to a single vector and saves it in the disk project', async () => {
    const page = await openPage(project([normal(1, { kind: 'bullet', gmlAsset: 'spr_default', path_function: 'scr_path' }),
      normal(2, { follow: 1, follow_target: 1, point: 1, angle_offset: 30 })]));
    const file = join(root, 'projects', 'velocity.json');
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('#i-direction').fill('90');
      await page.locator('#i-speed').fill('3.5');
      assert.equal(await page.locator('#i-hspeed').inputValue(), '0');
      assert.equal(await page.locator('#i-vspeed').inputValue(), '-3.5');
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /_bone_1\.vspeed = -3.5 \* global.delta_time_factor;/);
      await page.locator('#export-name').fill('velocity');
      await page.locator('#quick-save').click();
      await page.waitForFunction(() => document.querySelector('#toast').innerText.includes('velocity.json'));
      const saved = JSON.parse(await readFile(file, 'utf8'));
      assert.deepEqual(saved.bones.map(b => b.follow_target), [0, 1]);
      await page.reload(); await page.waitForFunction(() => window.__tlDebug);
      assert.equal(await page.locator('#export-name').inputValue(), 'velocity');
      assert.equal(await page.evaluate(() => window.__tlDebug.export()), code);
    } finally { await page.close(); await rm(file, { force: true }); }
  });

  await t.test('handles composite child alpha, ring phase, 3D axes, guard arrows, circular walls and local tween fields', async () => {
    const tw = { prop: 'x', type: 'ELASTIC', ease: 'IN_OUT', from: 100, to: 220, dur: 31, delay: 2 };
    const page = await openPage(project([
      normal(1, { kind: 'circle', x: 270, y: 130, count: 6, angle: 0, rotate: 2, ringRotate: 1, phase: 15,
        roting: 0, radiusX: 40, radiusY: 15, length: 15, alpha: 0.24, duration: 65 }),
      normal(2, { kind: 'solid', x: 390, y: 135, angleX: 15, angleY: 30, angleZ: 60, rotateX: 2, rotateY: -1,
        rotateZ: 3, scaleX: 25, scaleY: 30, scaleZ: 35, hspeed: 4, vspeed: 5, shape: 2, gap: 0, alpha: 0.38 }),
      normal(3, { kind: 'arrow', point: 0, alpha: 0.42, angle: 30, rotate: 3, follow: 1, follow_target: -1 }),
      normal(4, { kind: 'guardArrow', distance: 300, range: 310, arrowSpeed: 5, approach: 90, type: 1 }),
      normal(5, { kind: 'roundWall', radius: 56, pause: 25, rotate: 1, duration: 20 }),
      normal(6, { follow: 1, follow_board: 1, tws: [tw] }),
      normal(7, { kind: 'solid', mods: [{ kind: 'formula', prop: 'angleX', expr: 't*3' }] })
    ]));
    try {
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /Makebonecircle\(6, 0, 0, 270, 130, 40, 15, 15, 0, 0, 2, 0, 1\)/);
      assert.match(code, /_bone_1\.duration = 65;\s*_bone_1\.rott = 15;/);
      assert.match(code, /Battle_MakeBone3D\(390, 135, 15, 30, 60, 2, -1, 3, 25, 30, 35, 5, 4, 2, 0, 0, 60, 0\)/);
      assert.match(code, /_bone_7\.anglex = _mod_b7_angleX_value;/);
      assert.equal((code.match(/_child\.image_alpha = image_alpha/g) || []).length, 3);
      assert.match(code, /_bone_3\.follow_target = battle_soul;/);
      assert.match(code, /b\[_i\]\.point = 0;/);
      assert.match(code, /battle_bullet_arrow\);/);
      assert.match(code, /Battle_MakeBoneWallRound\(1, 56, 0, 25, 20\)/);
      assert.match(code, /if \(time == 77\)\s*\{\s*if \(instance_exists\(_bone_5\)\)/);
      assert.match(code, /Anim_Create\(_bone_6, "_x", ANIM_TWEEN.ELASTIC, ANIM_EASE.IN,/);
      assert.match(code, /ANIM_EASE.OUT, .*15.5, 17.5\);/);
      assert.doesNotMatch(code, /ELASTIC, ANIM_EASE.IN_OUT|undefined|NaN/);
    } finally { await page.close(); }
  });

  await t.test('removes disposable and outside-room bullets only during playback', async () => {
    const page = await openPage(project([normal(1, { x: 320, y: 320, disposable: 1 }),
      normal(2, { x: 700, auto_destroy: true }), normal(3, { x: 700, auto_destroy: false })]));
    try {
      const active = () => page.evaluate(() => window.__tlDebug.state.bones.map(b => window.__tlDebug.view(b).active));
      assert.deepEqual(await active(), [true,true,true]);
      await page.locator('#tl-play').click();
      await page.waitForFunction(() => !window.__tlDebug.view(window.__tlDebug.state.bones[1]).active);
      assert.deepEqual(await active(), [false,false,true]);
      await page.locator('#tl-play').click();
      assert.deepEqual(await active(), [true,true,true]);
    } finally { await page.close(); }
  });

  await t.test('switches board, tween and asset labels live without changing the project or executable GML', async () => {
    const page = await openPage(project([normal(1, { name: '战斗框' })], {
      board: { ...board, tws: [{ prop: 'right', delay: 0, dur: 60, type: 'SINE', ease: 'IN_OUT', to: 125 }] }
    }), { locale: 'zh-CN' }, null);
    try {
      const change = async code => {
        const view = page.locator('#toolbar > .toolbar-menu > summary');
        await view.click();
        await page.locator('#opt-language').selectOption(code);
        if (await page.locator('#opt-language').isVisible()) await view.click();
      };
      assert.equal(await page.locator('#opt-language').inputValue(), 'en');
      assert.equal(await page.locator('#scene-board span').textContent(), 'Board');
      await change('zh-CN');
      await page.locator('#scene-board').click();
      assert.equal(await page.locator('#a-up').locator('..').innerText(), '上边距');
      await page.locator('#a-tw').click();
      const curve = page.locator('#twq-list .twq-type option:checked');
      assert.equal(await curve.textContent(), '正弦');
      assert.equal(await page.locator('#twq-list .twq-ease option:checked').textContent(), '缓入缓出');
      const output = () => page.evaluate(() => [JSON.stringify(window.__tlDebug.state),
        window.__tlDebug.export().split('\n').filter(line => !line.trimStart().startsWith('//')).join('\n')]);
      const before = await output();
      for (const [code, boardName, boneName, sine] of [
        ['en', 'Board', 'Bone', 'Sine'], ['ja', 'バトル枠', '通常の骨', 'サイン'],
        ['ru', 'Поле', 'Обычная кость', 'Синус'], ['ko', '전투 영역', '보통 뼈', '사인']
      ]) {
        await change(code);
        assert.equal(await page.locator('html').getAttribute('lang'), code);
          const family = { en: 'FZXS', ja: 'Shinonome14', ru: 'OperatorJVE', ko: 'Galmuri14' }[code];
          const fonts = await page.locator('#scene-board').evaluate(async button => {
            const style = getComputedStyle(button);
            const loaded = await document.fonts.load(style.fontSize + ' ' + style.fontFamily, button.textContent);
            return loaded.map(face => face.family);
          });
          assert.equal(fonts[0], family, code);
        assert.equal(await page.locator('#scene-board span').textContent(), boardName);
        assert.equal(await page.locator('#resource-tree [data-kind=normal]').textContent(), boneName);
        assert.equal(await curve.textContent(), sine);
        assert.equal(await page.locator('#twq-list .twq-type').inputValue(), 'SINE');
        assert.equal((await page.locator('#bone-list .main').first().textContent()).trim(), '战斗框');
        assert.deepEqual(await output(), before);
        for (const [width,height] of [[1024,650], [1280,760], [1440,936]]) {
          await page.setViewportSize({ width, height });
          assert.ok(await page.locator('#tl-head').evaluate(e => e.clientHeight < 50), code + width);
          assert.ok(await page.locator('.inspector-tabs, #toolbar').evaluateAll(els =>
            els.every(e => e.scrollWidth <= e.clientWidth)), code + width);
        }
      }
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug);
      assert.equal(await page.locator('#scene-board span').textContent(), '전투 영역');
      await change('zh-CN');
      assert.equal(await page.locator('#scene-board span').textContent(), '战斗框');
      assert.equal(await page.locator('#resource-tree [data-kind=blaster]').textContent(), '龙骨炮');
      await page.evaluate(() => localStorage.setItem('uteu_locale', 'unknown'));
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug);
      assert.equal(await page.locator('#opt-language').inputValue(), 'en');
    } finally { await page.close(); }
  });

  await t.test('English and Russian property panels localize labels and enum choices', async () => {
    const { boneDefinitions } = await import('../src/definitions.js');
    const data = project(Object.keys(boneDefinitions).map((kind, i) => normal(i + 1, { kind })));
    const page = await openPage(data);
    try {
      const before = await page.evaluate(() => JSON.stringify(window.__tlDebug.state));
      const read = () => page.locator('#props').evaluate(panel => {
        const text = [];
        const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (node.parentElement.checkVisibility()) text.push(node.textContent);
        }
        for (const select of panel.querySelectorAll('select')) {
          if (select.checkVisibility()) text.push(...Array.from(select.options, option => option.textContent));
        }
        return text.filter(value => /\p{Script=Han}/u.test(value));
      });
      for (const [code, straight] of [['en', 'Straight'], ['ru', 'Прямая'], ['zh-CN', '直线'], ['en', 'Straight']]) {
        const menu = page.locator('#toolbar > .toolbar-menu > summary');
        await menu.click();
        await page.locator('#opt-language').selectOption(code);
        if (await page.locator('#opt-language').isVisible()) await menu.click();
        for (const bone of data.bones) {
          await page.evaluate(id => window.__tlDebug.pick([id]), bone.id);
          if (code !== 'zh-CN') assert.deepEqual(await read(), [], code + ' ' + bone.kind);
          if (bone.kind === 'guardArrow') {
            assert.equal(await page.locator('#i-type option[value="0"]').textContent(), '0 ' + straight);
            assert.equal(await page.locator('#i-type').inputValue(), '0');
          }
        }
      }
      assert.equal(await page.evaluate(() => JSON.stringify(window.__tlDebug.state)), before);
    } finally { await page.close(); }
  });

  await t.test('reads legacy board bindings and formulas and saves the new board schema', async () => {
    const { board: oldBoard, ...base } = project([]);
    const page = await openPage({ ...base, arena: oldBoard, trackNames: { arena: '独立轨道' },
      bones: [normal(1, { name: 'Arena', disposable: 1, parentBinding: {
        id: 'arena', at: 0, offset: 0, pose: { x: 320, y: 320, angle: 0 }
      } }), normal(2, { mods: [{kind: 'formula', prop: 'length', expr: 'board.right + ax - board.x'}] })]
    });
    try {
      const state = await page.evaluate(() => window.__tlDebug.state);
      assert.equal(state.bones[0].parentBinding.id, 'board');
      assert.equal(state.bones[0].name, 'Arena');
      assert.equal(state.trackNames.board, '独立轨道');
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /_bone_1\.disposable = true;/);
      assert.match(code, /_mod_b2_length/);
      assert.doesNotMatch(code, /\bArena\b|\bundefined\b/);
      await page.locator('#export-name').fill('board-migration');
      await page.locator('#quick-save').click();
      await page.waitForFunction(() => document.querySelector('#toast').innerText.includes('board-migration.json'));
      const file = join(root, 'projects', 'board-migration.json');
      const saved = JSON.parse(await readFile(file, 'utf8'));
      assert.equal(saved.board.right, 65);
      assert.ok(!Object.hasOwn(saved, 'arena'));
    } finally {
      await rm(join(root, 'projects', 'board-migration.json'), { force: true });
      await page.close();
    }
  });

  await t.test('rejects incomplete project import before replacing objects', async () => {
    const page = await openPage(project([normal(1)]));
    try {
      const messages = [];
      page.on('dialog', async (dialog) => { messages.push(dialog.message()); await dialog.accept(); });
      const rejected = page.waitForEvent('dialog', { predicate: (dialog) => dialog.type() === 'alert' });
      await page.locator('#project-file').setInputFiles({
        name: 'bad.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ board: {}, bones: [{ id: 99, kind: 'normal' }] }))
      });
      await rejected;
      assert.match(messages.at(-1), /读取失败/);
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.state.bones.map((bone) => bone.id)), [1]);
    } finally { await page.close(); }
  });

  await t.test('fires to turn end beyond 5000 shots, pages overrides and exports one periodic Step rule', async () => {
    const page = await openPage(project([emitter(1, 'normal', { x: 320, y: 320, emitInterval: 1,
      emitCount: 10, duration: 12 })], { total: 60000 }));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('#emitter-unlimited').check();
      assert.match(await page.locator('#emitter-status').textContent(), /实际发射 12 次/);
      await page.locator('#emitter-to-end').check();
      assert.match(await page.locator('#emitter-status').textContent(), /实际发射 60000 次/);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.equal(code.match(/Battle_MakeBone\(/g).length, 1);
      assert.match(code, /_emit_1_0_t % 1 == 0/);
      assert.doesNotMatch(code, /NaN|@@|Infinity|instance_create_depth/);
      assert.ok(code.length < 4000);
      await page.reload();
      await page.waitForFunction(() => !!window.__tlDebug);
      const times = await page.evaluate(() => {
        const d = window.__tlDebug;
        d.pick([1]); d.seek(59999);
        return d.activeEmissions.map(b => b.time);
      });
      assert.equal(times.length, 340);
      assert.equal(times.at(-1), 59999);
      assert.equal(await page.locator('#emitter-unlimited').isChecked(), true);
      assert.equal(await page.locator('#emitter-to-end').isChecked(), true);
      await page.locator('#edit-emissions').click();
      assert.equal(await page.locator('#emission-shot option').count(), 250);
      assert.equal(await page.locator('#emission-shot').inputValue(), '59999');
      await page.locator('#emission-fields [data-emission-key=length]').fill('85');
      await page.locator('#emission-form [type=submit]').click();
      const changed = await page.evaluate(() => window.__tlDebug.export());
      assert.match(changed, /_emit_1_0_i != 59999/);
      assert.match(changed, /if \(time == 59999\)/);
      assert.equal(await page.evaluate(() => window.__tlDebug.activeEmissions.filter(b => b.time === 59999 && b.length === 85).length), 1);
    } finally { await page.close(); }
  });

  await t.test('imports a moving GB emitter with independent phase, duration and live Step timing', async () => {
    const gun = normal(14,{ kind: 'blaster', time: 2, x: 0, y: 0, angle: 0, targetX: 60, targetY: 0,
      targetAngle: 0, moveTime: 12, pause: 6, scaleX: 1, scaleY: 1, releaseStay: 8, duration: 8 });
    const data = project([emitter(1, 'preset:12', { time: 30, x: 120, y: 250, vspeed: 1, emitCount: -1,
      emitInterval: 20, emitPhase: 4, duration: 65 })], { presets: [{ ...preset, bones: [gun] }] });
    const page = await openPage(project([]));
    try {
      page.on('dialog', dialog => dialog.accept());
      await page.locator('#project-file').setInputFiles({ name: 'periodic.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(data)) });
      await page.waitForFunction(() => window.__tlDebug.state.bones[0]?.emitCount === -1);
      const shots = await page.evaluate(() => {
        const d = window.__tlDebug;
        return [35,36,56,76,96,116].map(t => { d.seek(t); return d.activeEmissions.filter(b => b.time === t).map(b => b.y); });
      });
      assert.deepEqual(shots, [[],[254],[274],[294],[314],[]]);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.equal(code.match(/Battle_MakeGB\(/g).length, 1);
      assert.match(code, /time - 36;/);
      assert.match(code, /_emit_1_0_t < 80 && _emit_1_0_t % 20 == 0/);
      assert.match(code, /254 \+ _emit_1_0_i \* \(20\)/);
      assert.match(code, /time_stay = 8/);
    } finally { await page.close(); }
  });

  await t.test('compiles moving and grouped emitters without spawning an emitter object', async () => {
    const targets = ['normal', 'bullet', 'blaster', 'top', 'bottom', 'left', 'right', 'arrow', 'circle', 'solid',
      'pairH', 'pairV', 'platform', 'boneWall', 'roundWall'];
    const sources = targets.map((kind, i) => emitter(i + 1, kind, { x: 230, y: 285, rotate: 2,
      emitCount: -1, duration: -1, emitInterval: 10, emitPhase: 0 }));
    sources[0].tws = [{ prop: 'x', type: 'QUAD', ease: 'IN', delay: 0, dur: 40, from: 230, to: 330 }];
    const page = await openPage(project(sources));
    try {
      const { code, poses } = await page.evaluate(() => {
        const d = window.__tlDebug;
        const poses = [0,20,40].map(t => {
          d.seek(t);
          return d.activeEmissions.find(b => b.emissionRoot === 1 && b.time === t).x;
        });
        return { code: d.export(), poses };
      });
      assert.deepEqual(poses, [230,255,330]);
      assert.equal(code.match(/Step · #/g).length, targets.length);
      assert.doesNotMatch(code, /NaN|Infinity|@@|battle_emitter/);
      assert.match(code, /_emit_1_0_v0 = \[230, 236.25, 255, 286.25, 330/);
      assert.match(code, /is_array\(_emit_11_0_pool/);
      assert.match(code, /Battle_MakeBoneWall/);
      assert.match(code, /Battle_MakePlatform/);
    } finally { await page.close(); }
  });

  await t.test('rotates a moving preset through zero velocity components in the same Step rule', async () => {
    const bones = ['circle', 'pairH', 'pairV'].map((kind, i) => normal(13 + i, {
      kind, x: 0, y: 0, hspeed: 4, vspeed: 0, angle: 0, ringRotate: 0
    }));
    const page = await openPage(project([emitter(1, 'preset:12', { emitCount: -1, duration: -1,
      emitInterval: 10, rotate: 9 })], { total: 40, presets: [{ ...preset, bones }] }));
    try {
      const { code, velocity } = await page.evaluate(() => {
        const d = window.__tlDebug;
        const velocity = [0, 10, 20, 30].map(t => {
          d.seek(t);
          const b = d.activeEmissions.find(b => b.kind === 'circle' && b.time === t);
          return [Math.round(b.hspeed) || 0, Math.round(b.vspeed) || 0];
        });
        return { code: d.export(), velocity };
      });
      assert.deepEqual(velocity, [[4,0],[0,-4],[-4,0],[0,4]]);
      assert.equal(code.match(/Step · #/g)?.length, 3);
      assert.match(code, /_emit_1_0_shot\.vspeed = _emit_1_0_v/);
      assert.doesNotMatch(code, /NaN|undefined|@@/);
    } finally { await page.close(); }
  });

  await t.test('keeps copied nested emitters and overrides independent', async () => {
    const parent = emitter(1, 'emitter:2', { emitOverrides: { '0.0': {
      kind: 'normal', values: { length: 40 }, tws: [] }
    } });
    const page = await openPage(project([parent, emitter(2, 'normal', { emitTemplate: true })]));
    try {
      await page.locator('#bone-list [data-id="1"] .main').click();
      await page.locator('#bone-list [data-id="2"] .main').click({ modifiers: ['Control'] });
      await page.locator('#btn-copy').click();
      await page.locator('#btn-paste').click();
      const copied = await page.evaluate(() => {
        const [parent, , copy, child] = window.__tlDebug.state.bones;
        return { target: copy.emitTarget, child: child.id, shared: parent.emitOverrides === copy.emitOverrides };
      });
      assert.equal(copied.target, 'emitter:' + copied.child);
      assert.equal(copied.shared, false);
      assert.match(await page.evaluate(() => window.__tlDebug.export()), /Battle_MakeBone/);
    } finally { await page.close(); }
  });

  await t.test('deletes and restores presets through the manager and protects referenced presets', async () => {
    const second = { ...preset, id: 16, name: '可删除的预设', bones: [normal(17)] };
    const page = await openPage(project([emitter(1, 'preset:12')], { presets: [preset, second] }));
    try {
      let warning;
      page.on('dialog', async (dialog) => { warning = dialog.message(); await dialog.accept(); });
      await openPresetEditor(page);
      await page.locator('#preset-list [data-preset-id="16"]').click();
      await page.locator('#preset-manage').click();
      await page.locator('#preset-manager [data-del-preset="16"]').click();
      assert.equal(await page.locator('#preset-list [data-preset-id="16"]').count(), 0);
      assert.equal(await page.locator('#preset-name').inputValue(), preset.name);
      await page.locator('#preset-manager .dialog-actions button').click();
      await page.locator('#btn-undo').click();
      assert.equal(await page.locator('#preset-list [data-preset-id="16"]').count(), 1);
      await page.locator('#preset-manage').click();
      await page.locator('#preset-manager [data-del-preset="12"]').click();
      assert.match(warning, /仍被.*引用/);
      assert.equal(await page.locator('#preset-manager [data-del-preset="12"]').count(), 1);
      await page.locator('#preset-manager .dialog-actions button').click();
      await page.locator('#tab-scene').click();
      assert.match(await page.evaluate(() => window.__tlDebug.export()), /Battle_MakeBone/);
    } finally { await page.close(); }
  });

  await t.test('snapshot undo restores timeline length', async () => {
    const page = await openPage();
    try {
      page.on('dialog', (dialog) => dialog.accept());
      const total = page.locator('#tl-total');
      const setTotal = async (value) => { await total.fill(String(value)); await total.press('Enter'); };
      await setTotal(600);
      await page.locator('#btn-snap-save').evaluate((button) => button.click());
      await setTotal(1200);
      await page.locator('#btn-snap-restore').evaluate((button) => button.click());
      assert.equal(await total.inputValue(), '600');
      await page.locator('#btn-undo').click();
      assert.equal(await total.inputValue(), '1200');
    } finally { await page.close(); }
  });

  async function bulletPng(page, transparent = false) {
    const base64 = await page.evaluate(blank => {
      const canvas = document.createElement('canvas');
      canvas.width = 24; canvas.height = 12;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      if (!blank) ctx.fillRect(14, 3, 6, 4);
      return canvas.toDataURL().split(',')[1];
    }, transparent);
    return { name: '晶体.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
  }

  await t.test('custom bullet images survive reset, undo and reload and export a single editable sprite', async () => {
    const page = await openPage(project([normal(1, { kind: 'bullet', scaleX: 2 }), normal(2, { kind: 'bullet' })]));
    try {
      const bullets = () => page.evaluate(() => window.__tlDebug.state.bones.filter(b => b.kind === 'bullet'));
      await page.evaluate(() => window.__tlDebug.pick([1,2]));
      const file = await bulletPng(page);
      const chooser = page.waitForEvent('filechooser');
      await page.locator('#bullet-import').click();
      await (await chooser).setFiles(file);
      await page.waitForFunction(() => window.__tlDebug.state.bones[0].assetId);
      const [a,b] = await bullets();
      assert.equal(a.assetId, b.assetId);
      assert.equal(a.gmlAsset, b.gmlAsset);
      assert.match(a.gmlAsset, /^spr_uteu_[a-zA-Z0-9_]+$/);
      assert.equal(a.assetName, file.name);
      await page.locator('#bullet-reset').click();
      assert.ok((await bullets()).every(b => !b.assetId && !b.gmlAsset));
      await page.locator('#btn-undo').click();
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug);
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('#bullet-image-info').filter({ hasText: '24 × 12 px' }).waitFor();
      assert.equal(await page.locator('#bullet-image').inputValue(), a.assetId);
      assert.deepEqual(await bullets(), [a,b]);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.equal(code.split('asset_get_index("' + a.gmlAsset + '")').length - 1, 2);
      assert.ok(code.includes('_bone_1.image_xscale = 2;'));
      await page.locator('#quick-package').click();
      assert.ok(await page.locator('#package-images').isChecked());
      await page.locator('#package-name').fill('orb');
      await page.locator('#package-save').click();
      const { files } = await (await page.waitForFunction(() => window.lastPackage)).jsonValue();
      const dir = 'sprites/' + a.gmlAsset + '/', path = dir + a.gmlAsset + '.yy';
      const sprite = JSON.parse(files[path]);
      assert.equal(JSON.parse(files['uteu_orb.yyp']).resources.filter(r => r.id.path === path).length, 1);
      assert.equal(Object.keys(files).filter(p => p.startsWith('sprites/')).length, 3);
      assert.deepEqual([sprite.width, sprite.height, sprite.sequence.xorigin, sprite.sequence.yorigin], [24,12,12,6]);
      assert.deepEqual([sprite.bbox_left, sprite.bbox_top, sprite.bbox_right, sprite.bbox_bottom, sprite.collisionKind], [14,3,19,6,5]);
      const track = sprite.sequence.tracks[0], frame = sprite.frames[0].name;
      assert.deepEqual(Object.keys(track).slice(0,2), ['$GMSpriteFramesTrack','builtinName']);
      assert.deepEqual(track.keyframes.Keyframes[0].Channels[0].Id, { name: frame, path });
      const png = files[dir + frame + '.png'];
      assert.equal(png, files[dir + 'layers/' + frame + '/' + sprite.layers[0].name + '.png']);
      assert.deepEqual(Buffer.from(png, 'base64'), file.buffer);
      assert.ok(!Object.keys(files).some(p => p.includes('_texture')));
      await page.evaluate(() => { window.lastPackage = null; });
      await page.locator('#quick-package').click();
      await page.locator('#package-images').uncheck();
      assert.ok((await page.locator('#package-media').innerText()).includes(a.gmlAsset));
      await page.locator('#package-save').click();
      const ref = await (await page.waitForFunction(() => window.lastPackage)).jsonValue();
      assert.ok(!Object.keys(ref.files).some(p => p.startsWith('sprites/')));
      assert.ok(ref.files['scripts/scr_' + ref.name + '/scr_' + ref.name + '.gml'].includes(a.gmlAsset));
      await page.locator('#quick-package').click();
      await page.locator('#package-images').check();
      await page.locator('#package-script').click();
      const gml = await (await page.waitForFunction(() => window.lastExport)).jsonValue();
      assert.ok(gml.name.endsWith('.gml'));
      const script = Buffer.from(gml.base64, 'base64').toString();
      assert.ok(script.includes('asset_get_index("' + a.gmlAsset + '")'));
      assert.ok(!script.includes(png));
    } finally { await page.close(); }
  });

  await t.test('custom bullet images distinguish identical filenames and block conflicting GameMaker sprite names', async () => {
    const page = await openPage(project([normal(1, { kind: 'bullet' }), normal(2, { kind: 'bullet' })]));
    try {
      const file = await bulletPng(page);
      const names = [];
      for (const id of [1,2]) {
        await page.evaluate(i => window.__tlDebug.pick([i]), id);
        await page.locator('#bullet-file').setInputFiles(file);
        await page.waitForFunction(i => window.__tlDebug.state.bones[i-1].assetId, id);
        names.push(await page.locator('#media-gml-name').inputValue());
      }
      assert.notEqual(names[0], names[1]);
      const options = await page.locator('#bullet-image option').allTextContents();
      assert.equal(new Set(options).size, 3);
      await page.locator('#media-gml-name').fill(names[0]);
      await page.locator('#media-gml-name').blur();
      await page.locator('#quick-package').click();
      await page.locator('#package-save').click();
      await page.locator('#package-usage').filter({ hasText: names[0] }).waitFor();
      assert.equal(await page.evaluate(() => window.lastPackage), undefined);
      await page.locator('#package-cancel').click();
      await page.locator('#media-gml-name').fill('spr_ice');
      await page.locator('#media-gml-name').blur();
      await page.locator('#quick-package').click();
      await page.locator('#package-save').click();
      const { files } = await (await page.waitForFunction(() => window.lastPackage)).jsonValue();
      assert.ok(files['sprites/spr_ice/spr_ice.yy']);
      assert.ok(files['sprites/' + names[0] + '/' + names[0] + '.yy']);
    } finally { await page.close(); }
  });

  await t.test('custom bullet images support resource preview, Shift-drag and relinking without losing names', async () => {
    const page = await openPage(project([normal(1, { kind: 'bullet', assetId: 'file:old',
      assetName: '晶体.png', gmlAsset: 'spr_custom' }), emitter(2, 'normal')]), {}, 'en');
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      assert.equal(await page.locator('#bullet-import').textContent(), 'Import image');
      assert.ok(await page.locator('#bullet-image-info.warn').isVisible());
      await page.locator('#quick-package').click();
      await page.locator('#package-save').click();
      await page.locator('#package-usage').filter({ hasText: 'spr_custom' }).waitFor();
      await page.locator('#package-cancel').click();
      const file = await bulletPng(page);
      const transfer = await page.evaluateHandle(({ name, bytes }) => {
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(bytes)], name, { type: 'image/png' }));
        return data;
      }, { name: file.name, bytes: [...file.buffer] });
      await page.locator('#bullet-sprite').dispatchEvent('drop', { dataTransfer: transfer });
      await page.waitForFunction(() => window.__tlDebug.state.bones[0].assetId !== 'file:old');
      assert.equal(await page.locator('#media-gml-name').inputValue(), 'spr_custom');
      const assetId = await page.locator('#bullet-image').inputValue();
      await page.locator('#resource-tree [data-asset]').getByText(file.name).click();
      await page.locator('#resource-make-bullet').click();
      const created = await page.evaluate(() => window.__tlDebug.state.bones.at(-1));
      assert.deepEqual([created.kind,created.assetId,created.x,created.y], ['bullet',assetId,320,320]);
      await page.locator('#bullet-reset').click();
      await page.locator('#bullet-image').selectOption(assetId);
      await page.waitForFunction(id => window.__tlDebug.state.bones.at(-1).assetId === id, assetId);
      const drop = async (selector, id) => {
        const dataTransfer = await page.evaluateHandle(value => {
          const data = new DataTransfer(); data.setData('application/x-uteu-media', value); return data;
        }, id);
        await page.locator(selector).dispatchEvent('drop', { dataTransfer, shiftKey: true, clientX: 400, clientY: 320 });
      };
      await drop('#cv', assetId);
      await drop('#tl-scroll', assetId);
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.state.bones.slice(-2).map(b => b.kind)), ['bullet','bullet']);
      await page.evaluate(() => window.__tlDebug.pick([2]));
      await drop('#emitter-target-drop', assetId);
      await page.waitForFunction(() => window.__tlDebug.state.bones[1].emitTarget.startsWith('preset:'));
      assert.ok(await page.evaluate(id => window.__tlDebug.activeEmissions.some(b => b.assetId === id), assetId));
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.ok(code.includes('asset_get_index("spr_custom")'));
      assert.ok(code.includes('asset_get_index("' + created.gmlAsset + '")'));
    } finally { await page.close(); }
  });

  await t.test('custom bullet images trim transparent margins, mirror hitboxes and reject invalid replacements', async () => {
    const page = await openPage(project([normal(1, { kind: 'bullet', x: 320, y: 320, angle: 0, scaleX: 3 }),
      normal(2, { kind: 'bullet', x: 330, y: 320, angle: 0, scaleX: -2, scaleY: 2, time: 3 })]));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1,2]));
      await page.locator('#bullet-file').setInputFiles(await bulletPng(page));
      await page.waitForFunction(() => window.__tlDebug.state.bones[1].assetId);
      const id = await page.locator('#bullet-image').inputValue();
      await page.locator('#bullet-file').setInputFiles(await bulletPng(page, true));
      await page.locator('#toast.error').waitFor();
      assert.equal(await page.locator('#bullet-image').inputValue(), id);
      assert.equal(await page.locator('#bullet-image option').count(), 2);
      const tick = await controlPlayback(page);
      await page.locator('#tl-play').click();
      assert.equal((await tick(1000)).count, 0);
      const hit = (await tick(1100)).last;
      assert.equal(hit.frame, 3);
      assert.deepEqual([hit.box.x,hit.box.y,hit.box.halfWidth,hit.box.halfHeight], [320,318,6,4]);
    } finally { await page.close(); }
  });

  await t.test('imports audio and textures into external resources and previews after reload', async () => {
    const page = await openPage();
    try {
      await page.locator('#resource-tree [data-kind="normal"]').click();
      await page.locator('#resource-files').setInputFiles({
        name: '试听.wav', mimeType: 'application/octet-stream', buffer: testWav()
      });
      await page.locator('#resource-tree [data-asset]').getByText('试听.wav').waitFor();
      const png = await readFile(join(source, 'spr_bone.png'));
      const transfer = await page.evaluateHandle((bytes) => {
        const input = new DataTransfer();
        input.items.add(new File([new Uint8Array(bytes)], '贴图.png', { type: 'image/png' }));
        return input;
      }, [...png]);
      await page.locator('#resources').dispatchEvent('drop', { dataTransfer: transfer });
      const texture = page.locator('#resource-tree [data-asset]').getByText('贴图.png');
      await texture.click();
      const dialog = page.locator('#resource-preview');
      await page.waitForFunction(() => document.querySelector('#resource-preview img')?.naturalWidth > 0);
      assert.equal(await dialog.locator('h2').textContent(), '贴图.png');
      await dialog.getByRole('button', { name: '关闭' }).click();
      await page.reload();
      const external = page.locator('#resource-tree summary[data-folder="imports"]');
      if (!await external.evaluate((item) => item.parentElement.open)) await external.click();
      await page.locator('#resource-tree [data-asset]').getByText('试听.wav').click();
      await page.waitForFunction(() => document.querySelector('#resource-preview audio')?.duration === 0.1);
      assert.equal(await dialog.locator('audio').evaluate((audio) => audio.controls), true);
      const download = page.waitForFunction(() => window.lastExport).then(handle => handle.jsonValue());
      await dialog.getByRole('button', { name: '下载原文件' }).click();
      assert.equal((await download).name, '试听.wav');
      await dialog.getByRole('button', { name: '关闭' }).click();
      await dialog.locator('audio').waitFor({ state: 'detached' });
    } finally { await page.close(); }
  });

  await t.test('loads the bundled legacy preset once across reloads', async () => {
    const file = join(root, 'presets', '环绕箭头骨.json');
    await cp(join(source, '..', 'presets', '环绕箭头骨.json'), file);
    const page = await openPage();
    try {
      await openPresetEditor(page);
      const names = page.locator('#preset-list [data-preset-id]');
      assert.equal(await names.count(), 1);
      assert.match(await names.first().textContent(), /环绕箭头骨/);
      const checkOrbit = async () => {
        const { code, shots } = await page.evaluate(() => {
          const d = window.__tlDebug, shots = [];
          for (let t = 0; t <= 70; t++) {
            d.seek(t);
            for (const b of d.activeEmissions) {
              if (b.kind === 'arrow' && b.time === t) shots.push([t, b.x, b.y]);
            }
          }
          return { code: d.export(), shots };
        });
        assert.deepEqual(shots.map(s => s[0]), [0, 10, 20, 30, 40, 50, 60]);
        assert.equal(code.match(/Battle_MakeBoneArrow\(/g)?.length, 1);
        assert.match(code, /_t < 70 && _emit_\d+_0_t % 10 == 0/);
        for (const axis of [0, 1]) {
          const coords = code.match(new RegExp('_v' + axis + ' = (\\[[^;]+\\]);'))[1];
          assert.deepEqual(JSON.parse(coords), shots.map(s => s[axis + 1]));
        }
      };
      await checkOrbit();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('uteu_v1'))
        ?.presets?.length === 1);
      await page.reload();
      await page.waitForFunction(() => !!window.__tlDebug);
      await openPresetEditor(page);
      assert.equal(await names.count(), 1);
      await checkOrbit();
    } finally {
      await page.close();
      await rm(file, { force: true });
    }
  });

  await t.test('places media and battle presets as objects and exports GameMaker calls', async () => {
    const page = await openPage();
    try {
      const root = page.locator('#resource-tree');
      const canvas = page.locator('#cv');
      await root.locator('summary[data-folder="objects/patterns"]').click();
      await root.locator('summary[data-folder="objects/souls"]').click();
      const zoom = await page.evaluate(() => window.__tlDebug.zoom());
      for (const [kind, x, y] of [['boneWall', 320, 380], ['blaster', 240, 295], ['platform', 320, 348],
        ['soulRed', 290, 312], ['soulBlue', 350, 316]]) {
        await root.locator('[data-kind="' + kind + '"]').dragTo(canvas, { targetPosition: { x: x * zoom, y: y * zoom } });
      }
      await page.locator('#resource-files').setInputFiles(join(source, 'spr_bone.png'));
      await root.locator('[data-asset]').filter({ hasText: 'spr_bone.png' }).dragTo(canvas, {
        targetPosition: { x: 405 * zoom, y: 276 * zoom }
      });
      await page.locator('#resource-files').setInputFiles({
        name: 'snd_preview.wav', mimeType: 'audio/wav', buffer: testWav(8000)
      });
      await root.locator('[data-asset]').filter({ hasText: 'snd_preview.wav' }).dragTo(page.locator('#tl-scroll'), {
        targetPosition: { x: 180, y: 10 }
      });
      const model = await page.evaluate(() => window.__tlDebug.state.bones);
      assert.deepEqual(model.map((b) => b.kind), ['boneWall', 'blaster', 'platform', 'soulRed', 'soulBlue', 'texture', 'audio']);
      assert.equal(model.at(-1).assetName, 'snd_preview.wav');
      assert.equal(model.at(-2).gmlAsset, 'spr_bone');
      const code = await page.evaluate(() => window.__tlDebug.export());
      for (const call of ['Battle_MakeBoneWallBottom(', 'Battle_MakeGB(', 'Battle_MakePlatform(',
        'Battle_SetSoul(battle_soul_red)', 'Battle_SetSoul(battle_soul_blue)', 'instance_create_depth(', '.sprite_index = ', 'audio_play_sound(']) {
        assert.ok(code.includes(call), call);
      }
      await page.locator('#quick-package').click();
      assert.equal(await page.locator('#package-script').isDisabled(), true);
      assert.match(await page.locator('#package-media').textContent(), /spr_bone/);
      await page.locator('#package-name').fill('media');
      await page.locator('#package-save').click();
      const pkg = await (await page.waitForFunction(() => window.lastPackage)).jsonValue();
      assert.ok(pkg.files['objects/obj_uteu_media_texture/obj_uteu_media_texture.yy']);
      assert.match(pkg.files['scripts/scr_uteu_media/scr_uteu_media.gml'], /obj_uteu_media_texture/);
      await page.evaluate(() => {
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          if (this.src.startsWith('blob:')) {
            this.muted = true;
            window.testVoice = this;
          }
          return play.call(this);
        };
      });
      await page.locator('#tl-play').click();
      await page.waitForFunction(() => window.testVoice?.currentTime > 0.03 && !window.testVoice.paused);
      await page.locator('#tl-play').click();
      assert.equal(await page.evaluate(() => window.testVoice.paused), true);
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('uteu_v1'))
        ?.bones?.length === 7);
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug?.state.bones.length === 7);
      assert.match(await page.evaluate(() => window.__tlDebug.export()), /asset_get_index\("spr_bone"\)/);
      if (process.env.UTEU_OBJECT_SCREENSHOT) {
        const time = page.locator('#tl-goto');
        await time.fill('54');
        await time.press('Enter');
        await page.screenshot({ path: process.env.UTEU_OBJECT_SCREENSHOT });
      }
    } finally { await page.close(); }
  });

  await t.test('plays red movement and blue gravity and jumping in the preview', async () => {
    const page = await openPage();
    try {
      const root = page.locator('#resource-tree');
      const canvas = page.locator('#cv');
      const zoom = await page.evaluate(() => window.__tlDebug.zoom());
      await root.locator('summary[data-folder="objects/souls"]').click();
      async function centerOf(color) {
        const result = await page.waitForFunction((target) => {
          const el = document.querySelector('#cv');
          const ctx = el.getContext('2d');
          const { data } = ctx.getImageData(0, 0, el.width, el.height);
          let x = 0, y = 0, count = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] !== target[0] || data[i + 1] !== target[1] || data[i + 2] !== target[2]) continue;
            const pixel = i / 4;
            x += pixel % el.width;
            y += Math.floor(pixel / el.width);
            count++;
          }
          return count ? [x / count, y / count] : null;
        }, color);
        return result.jsonValue();
      }
      await root.locator('[data-kind="soulRed"]').dragTo(canvas, { targetPosition: { x: 320 * zoom, y: 320 * zoom } });
      const red = [255, 0, 0];
      const initial = await centerOf(red);
      assert.ok(initial);
      await page.locator('#tl-play').click();
      await page.waitForFunction(() => document.querySelector('#tl-time').textContent !== 't = 0');
      await page.keyboard.down('ArrowRight');
      await page.waitForFunction(() => Number(document.querySelector('#tl-time').textContent.split('=').at(-1)) >= 20);
      await page.keyboard.up('ArrowRight');
      assert.ok((await centerOf(red))[0] > initial[0] + 10);
      await page.locator('#tl-play').click();
      await page.locator('#tl-zero').click();
      await root.locator('summary[data-folder="objects/patterns"]').click();
      await root.locator('[data-kind="platform"]').dragTo(canvas, { targetPosition: { x: 320 * zoom, y: 350 * zoom } });
      await root.locator('[data-kind="soulBlue"]').dragTo(canvas, { targetPosition: { x: 320 * zoom, y: 320 * zoom } });
      const blue = [0, 0, 255];
      const start = await centerOf(blue);
      assert.ok(start);
      await page.locator('#tl-play').click();
      await page.waitForFunction(() => Number(document.querySelector('#tl-time').textContent.split('=').at(-1)) >= 34);
      const landed = await centerOf(blue);
      assert.ok(landed[1] > start[1] + 15);
      assert.ok(landed[1] < start[1] + 30, 'blue soul landed on the platform before reaching the board floor');
      await page.keyboard.down('ArrowUp');
      const jumped = await page.waitForFunction(({ target, floor }) => {
        const c = document.querySelector('#cv');
        const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] === target[0] && data[i + 1] === target[1] && data[i + 2] === target[2] &&
              Math.floor(i / (4 * c.width)) < floor - 15) return true;
        }
        return false;
      }, { target: blue, floor: landed[1] });
      assert.equal(await jumped.jsonValue(), true);
      await page.keyboard.up('ArrowUp');
      await page.locator('#tl-play').click();
      await page.locator('#bone-extra [data-key="gravityDir"]').selectOption('0');
      await page.locator('#tl-zero').click();
      await page.locator('#tl-play').click();
      await page.waitForFunction(() => Number(document.querySelector('#tl-time').textContent.split('=').at(-1)) >= 35);
      assert.ok((await centerOf(blue))[0] > start[0] + 30);
    } finally { await page.close(); }
  });

  // Drive playback separately from browser paints to exercise dropped render frames.
  async function controlPlayback(page) {
    await page.evaluate(() => {
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = cb => cb.name === 'playStep' ? (window.stepPreview = cb, 0) : raf(cb);
    });
    return ms => page.evaluate(time => {
      window.stepPreview(time);
      return window.__tlDebug.contacts;
    }, ms);
  }

  await t.test('pauses once per contact, catches one-frame hits at double speed and remembers hit options', async () => {
    const centered = { x: 320, y: 320 };
    const page = await openPage(project([
      normal(1, { ...centered, type: 1 }), normal(2, { ...centered, type: 3, duration: 4 }),
      normal(3, { ...centered, hidden: true }), normal(4, { ...centered, type: 2, name: '橙骨', time: 6, duration: 7 }),
      normal(5, { ...centered, name: '白骨', time: 17, duration: 1 })
    ]), { viewport: { width: 1024, height: 650 } });
    try {
      const tick = await controlPlayback(page);
      const view = page.locator('#toolbar > .toolbar-menu > summary');
      await view.click();
      assert.equal(await page.locator('#opt-hits').isChecked(), true);
      await page.locator('#opt-hit-pause').check();
      await page.locator('#opt-hitboxes').check();
      await view.click();
      await page.locator('#tl-speed').selectOption('2');
      await page.locator('#tl-play').click();
      assert.equal((await tick(1000)).count, 0);
      const first = await tick(1100);
      assert.equal(first.paused, true);
      assert.equal(first.count, 1);
      assert.equal(first.last.frame, 6);
      assert.equal(await page.locator('#tl-goto').inputValue(), '6');
      assert.match(await page.locator('#hit-status').textContent(), /受击.*1.*6帧.*橙骨/);
      await page.keyboard.press('Space');
      assert.equal((await tick(1200)).paused, false);
      const second = await tick(1300);
      assert.equal(second.paused, true);
      assert.equal(second.count, 2);
      assert.equal(second.last.frame, 17);
      assert.equal(second.last.name, '白骨');
      await page.locator('#tl-zero').click();
      assert.equal(await page.locator('#hit-status').isVisible(), false);
      await view.click();
      await page.locator('#opt-hits').uncheck();
      await page.reload();
      assert.equal(await page.locator('#opt-hits').isChecked(), false);
      assert.equal(await page.locator('#opt-hit-pause').isDisabled(), true);
      assert.equal(await page.locator('#opt-hitboxes').isChecked(), true);
    } finally { await page.close(); }
  });

  await t.test('catches the last frame in an A–B loop and keeps disposable behavior with feedback off', async () => {
    const page = await openPage(project([normal(1, { x: 320, y: 320, time: 7, duration: 1, disposable: true })]));
    try {
      const tick = await controlPlayback(page);
      await page.evaluate(() => {
        const set = (id, frame) => { window.__tlDebug.seek(frame); document.getElementById(id).click(); };
        set('tl-set-a', 3);
        set('tl-set-b', 8);
        document.getElementById('opt-hit-pause').click();
      });
      await page.locator('#tl-play').click();
      await tick(1000);
      const hit = await tick(1100);
      assert.equal(hit.paused, true);
      assert.equal(hit.last.frame, 7);
      assert.equal(await page.evaluate(() => window.__tlDebug.isRemoved(1)), true);
      await page.locator('#tl-zero').click();
      await page.locator('#opt-hits').evaluate(el => el.click());
      await page.locator('#tl-play').click();
      await tick(1200);
      const silent = await tick(1270);
      assert.equal(silent.count, 0);
      assert.equal(silent.paused, false);
      assert.equal(await page.evaluate(() => window.__tlDebug.isRemoved(1)), true);
      await tick(1300);
      assert.equal(await page.evaluate(() => window.__tlDebug.isRemoved(1)), false);
    } finally { await page.close(); }
  });

  await t.test('uses actual motion against blue bones and against orange bones when blocked at a wall', async () => {
    const page = await openPage(project([
      normal(1, { x: 320, y: 320, type: 1 }), normal(2, { x: 377, y: 320, type: 2 })
    ]));
    try {
      const tick = await controlPlayback(page);
      await page.locator('#tl-play').click();
      assert.equal((await tick(1000)).count, 0);
      await page.keyboard.down('ArrowRight');
      const first = await tick(1100);
      assert.equal(first.last.x, 322);
      assert.equal(first.last.frame, 1);
      for (const time of [1200, 1300, 1400]) await tick(time);
      const second = await tick(1500);
      assert.equal(second.count, 2);
      assert.equal(second.last.x, 377);
      assert.equal(second.last.frame, 30);
      await page.keyboard.up('ArrowRight');
    } finally { await page.close(); }
  });

  await t.test('checks composite and sequenced child masks and only the live GB beam', async () => {
    const { sequenceDefaults } = await import('../src/sequence.js');
    const repeatEffect = { loopCount: 2, sequence: { ...sequenceDefaults, index: 0, count: 2, spacingX: 40 } };
    const page = await openPage(project([
      normal(1, { kind: 'circle', x: 280, y: 320, angle: 0, length: 10, radiusX: 40, radiusY: 40,
        count: 4, phase: 0, extraAngle: 0, duration: 1 }),
      normal(2, { x: 280, y: 320, time: 4, duration: 1, repeatEffect }),
      normal(3, { kind: 'blaster', x: 285, y: 320, angle: 0, targetAngle: 0, targetX: 0, targetY: 0,
        scaleX: 1, scaleY: 1, moveTime: 1, pause: 1, releaseStay: 20, duration: 10 })
    ]));
    try {
      const tick = await controlPlayback(page);
      await page.locator('#tl-play').click();
      const ring = await tick(1000);
      assert.equal(ring.last.frame, 0);
      assert.equal(ring.last.box.x, 320);
      const batch = await tick(1100);
      assert.equal(batch.last.frame, 4);
      assert.equal(batch.count, 2);
      const gb = await tick(1200);
      assert.equal(gb.last.frame, 10);
      assert.equal(gb.count, 3);
    } finally { await page.close(); }
  });

  await t.test('keeps one-pixel platform borders and resizes from the visible ends', async () => {
    const platform = { kind: 'platform', x: 320, angle: 0, bounce: 0 };
    const page = await openPage(project([
      normal(1, { ...platform, y: 296, length: 48, sticky: 1 }),
      normal(2, { ...platform, y: 344, length: 80, sticky: 0 })
    ]));
    try {
      await page.locator('#opt-zoom').evaluate(el => {
        el.value = '1';
        el.dispatchEvent(new Event('input'));
      });
      const canvas = page.locator('#cv');
      await page.waitForFunction(() => {
        const g = document.querySelector('#cv').getContext('2d');
        return g.getImageData(296, 295, 1, 1).data[1] === 255 && g.getImageData(280, 343, 1, 1).data[2] === 255;
      });
      const stripes = await canvas.evaluate(cv => [[296, 295, 48], [280, 343, 80]].map(([x, y, width]) => {
        const { data } = cv.getContext('2d').getImageData(x, y, width, 1);
        return Array.from({ length: width }, (_, i) => Array.from(data.slice(i * 4, i * 4 + 3)));
      }));
      for (const [i, edge] of [[0, [0, 255, 0]], [1, [255, 0, 255]]]) {
        assert.deepEqual(stripes[i][0], edge);
        assert.deepEqual(stripes[i].at(-1), edge);
        assert.ok(stripes[i].slice(1, -1).every(rgb => rgb.every(c => c === 255)));
      }
      await canvas.click({ position: { x: 320, y: 296 } });
      const resize = async (from, to) => {
        const box = await canvas.boundingBox();
        await page.mouse.move(box.x + from, box.y + 296);
        await page.mouse.down();
        await page.mouse.move(box.x + to, box.y + 296);
        await page.mouse.up();
        return page.evaluate(() => {
          const { x, length } = window.__tlDebug.state.bones[0];
          return [x, length];
        });
      };
      assert.deepEqual(await resize(344, 352), [320, 64]);
      await page.locator('#opt-twopoint').evaluate(el => el.click());
      assert.deepEqual(await resize(352, 368), [328, 80]);
    } finally { await page.close(); }
  });

  await t.test('uses GameMaker sprites and schedules the original battle effects and gravity command', async () => {
    const wall = normal(1, { kind: 'boneWall', time: 0, pause: 6, side: 0, followBoard: 0, duration: 20, length: 30 });
    const blaster = normal(2, { kind: 'blaster', x: 228, y: 296, angle: 0, targetAngle: 0,
      targetX: 0, targetY: 0, scaleX: 1, scaleY: 1, pause: 4, moveTime: 3, duration: 20 });
    const red = normal(3, { kind: 'soulRed', x: 320, y: 371, duration: -1 });
    const platform = normal(4, { kind: 'platform', x: 345, y: 346, duration: 120, sticky: 1, bounce: 0, angle: 0 });
    const page = await openPage(project([wall, blaster, red, platform]));
    try {
      const root = page.locator('#resource-tree');
      await root.locator('summary[data-folder="objects/souls"]').click();
      const track = page.locator('#tl-scroll');
      const x = await page.evaluate(() => window.__tlDebug.x(2, window.__tlDebug.metrics()));
      await root.locator('[data-kind="soulGravity"]').dragTo(track, { targetPosition: { x, y: 10 } });
      const direction = page.locator('#bone-extra [data-key="gravityDir"]');
      const impact = page.locator('#bone-extra [data-key="impactSpeed"]');
      assert.equal(await direction.inputValue(), '270');
      assert.equal(await impact.inputValue(), '10');
      assert.match(await page.evaluate(() => window.__tlDebug.export()), /BlueSoulControl\(DIR\.DOWN, 10\);/);
      const trackKinds = await page.evaluate(() => window.__tlDebug.rows().find((row) => row.key === 'soul')
        .items.map((item) => item.b.kind));
      assert.deepEqual(trackKinds, ['soulRed', 'soulGravity']);
      await page.evaluate(() => {
        window.testEffects = [];
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          this.muted = true;
          window.testEffects.push(this.src.split('/').pop());
          return play.call(this);
        };
      });
      await page.locator('#tl-zero').click();
      await page.locator('#tl-play').click();
      await page.waitForFunction(() => window.testEffects.includes('snd_gb_release.wav'));
      const effects = await page.evaluate(() => window.testEffects);
      // A contact fires on the simulated tick, while wall and GB cues are batched per paint.
      assert.equal(effects.filter(file => file === 'snd_hurt.wav').length, 1);
      assert.deepEqual(effects.filter(file => file !== 'snd_hurt.wav'),
        ['snd_exclamation.wav', 'snd_gb_charge.wav', 'snd_dong.ogg', 'snd_bone_out.wav', 'snd_gb_release.wav']);
      const images = await page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name));
      assert.ok(images.some((url) => url.endsWith('spr_battle_platform_green-0.png')), images.join('\n'));
      assert.ok(images.some((url) => url.endsWith('spr_battle_soul-0.png')), images.join('\n'));
      await page.locator('#tl-play').click();
      assert.equal((await page.request.get(new URL('/assets/gm/snd_gb_release.wav', page.url()).href))
        .headers()['content-type'], 'audio/wav');
      if (process.env.UTEU_GM_SCREENSHOT) await page.screenshot({ path: process.env.UTEU_GM_SCREENSHOT });
    } finally { await page.close(); }
  });

  await t.test('draws standalone and sequenced GB heads and beams above bones and the soul', async () => {
    const { sequenceDefaults } = await import('../src/sequence.js');
    const gb = normal(1, { kind: 'blaster', x: 285, y: 320, angle: 0, targetAngle: 0, targetX: 0, targetY: 0,
      scaleX: 1, scaleY: 1, moveTime: 1, pause: 1, releaseStay: 20, duration: 10 });
    const repeatEffect = { loopCount: 2, sequence: { ...sequenceDefaults, index: 0, count: 2, spacingX: 0, spacingY: 50 } };
    const page = await openPage(project([
      gb, { ...gb, id: 2, time: 100, repeatEffect },
      normal(3, { x: 256, y: 320, type: 1, duration: 200 }),
      normal(4, { x: 360, y: 320, type: 1, duration: 200, repeatEffect })
    ]));
    try {
      const sample = frame => page.evaluate(t => {
        window.__tlDebug.seek(t);
        const cv = document.querySelector('#cv'), ctx = cv.getContext('2d');
        return [256, 320, 360].map(x => [...ctx.getImageData(x * cv.width / 640, 320 * cv.height / 480, 1, 1).data]);
      }, frame);
      await sample(18);
      await page.waitForFunction(() => {
        const cv = document.querySelector('#cv');
        return cv.getContext('2d').getImageData(335 * cv.width / 640, 320 * cv.height / 480, 1, 1).data[0] === 255;
      });
      const white = [255,255,255,255], red = [255,0,0,255], blue = [20,196,255,255];
      assert.deepEqual(await sample(9), [white, red, blue]);
      assert.deepEqual(await sample(18), [white, white, white]);
      assert.deepEqual(await sample(109), [white, red, blue]);
      assert.deepEqual(await sample(118), [white, white, white]);
      await page.evaluate(() => window.__tlDebug.pick([2]));
      await page.keyboard.press('b');
      await page.locator('#sq-zoom').check();
      await page.locator('#sq-seek').fill('118');
      const center = await page.locator('#sq-canvas').evaluate(cv =>
        [...cv.getContext('2d').getImageData(cv.width / 2, cv.height / 2, 1, 1).data]);
      assert.deepEqual(center, white);
    } finally { await page.close(); }
  });

  await t.test('matches GameMaker GB alarm frames, beam fade and off-room removal', async () => {
    const gb = normal(1, { kind: 'blaster', time: 0, x: 430, y: 240, angle: 90, targetAngle: 0,
      targetX: 50, targetY: 0, scaleX: 1, scaleY: 1, type: 2, pause: 3, moveTime: 4, duration: 9, releaseStay: 4 });
    const page = await openPage(project([gb]));
    try {
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /Battle_MakeGB\(430, 240, 480, 240, 90, 0, 1, 1, 2, 3, 9, 4\);\s+\w+\.time_stay = 4;/);
      const frames = [0, 1, 14, 15, 18, 19, 20, 32, 33, 52, 64, 65];
      const samples = await page.evaluate(async (frames) => {
        const debug = window.__tlDebug;
        const canvas = document.querySelector('#cv');
        const ctx = canvas.getContext('2d');
        const inspect = async (frame) => {
          for (let retry = 0; retry < 60; retry++) {
            const sprites = [];
            const original = ctx.drawImage;
            ctx.drawImage = function (image, ...args) {
              const beam = image.width === 16 && args.length === 8;
              if (image.width === 60 || beam) {
                const transform = ctx.getTransform();
                sprites.push({ kind: beam ? (args[0] === 0 ? 'beamCap' : 'beam') : 'head',
                  w: args.at(-2), h: args.at(-1), alpha: ctx.globalAlpha,
                  x: transform.e, rotation: Math.atan2(transform.b, transform.a), zoom: Math.hypot(transform.a, transform.b),
                  tinted: image instanceof HTMLCanvasElement });
              }
              original.apply(this, arguments);
            };
            try { debug.seek(frame); } finally { ctx.drawImage = original; }
            const active = debug.view(debug.state.bones[0]).active;
            const head = sprites.find((s) => s.kind === 'head');
            const beam = sprites.find((s) => s.kind === 'beam');
            const beamCap = sprites.find((s) => s.kind === 'beamCap');
            if (head && (frame < 15 || frame >= 52 || beam && beamCap)) return { active, head, beam, beamCap };
            await new Promise(requestAnimationFrame);
          }
          throw new Error('GB sprite unavailable at frame ' + frame);
        };
        const result = {};
        for (const frame of frames) result[frame] = await inspect(frame);
        return result;
      }, frames);
      const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.001, actual + ' vs ' + expected);
      // These ages and poses were sampled from the UTEU Runner, time 0 = spawn.
      near(samples[0].head.rotation, -Math.PI / 2);
      near(samples[1].head.rotation, 22 * Math.PI / 180);
      near(samples[1].head.x - samples[0].head.x, 62 * samples[1].head.zoom);
      assert.equal(samples[14].beam, undefined);
      near(samples[15].beam.h, 16 * 0.2 * (1 + Math.sin(1 / Math.PI) / 4));
      near(samples[15].beamCap.w, 6);
      near(samples[15].beamCap.h, samples[15].beam.h);
      assert.ok(samples[15].head.tinted && samples[15].beam.tinted);
      near(samples[19].head.x, samples[18].head.x - 0.5 * samples[19].head.zoom);
      near(samples[20].head.x, samples[18].head.x - 1.5 * samples[20].head.zoom);
      near(samples[32].beam.alpha, 1);
      near(samples[33].beam.alpha, 0.95);
      near(samples[33].beam.h, 16 * 1.8 * Math.sqrt(0.8) * (1 + Math.sin(19 / Math.PI) / 4));
      assert.equal(samples[52].beam, undefined);
      assert.equal(samples[64].active, true);
      assert.equal(samples[65].active, false);
      if (process.env.UTEU_GB_SCREENSHOT) {
        await page.evaluate(() => window.__tlDebug.seek(21));
        await page.screenshot({ path: process.env.UTEU_GB_SCREENSHOT });
      }
    } finally { await page.close(); }
  });

  await t.test('edits GB target-relative entry and drags each timeline phase', async () => {
    const gb = normal(1, { kind: 'blaster', time: 30, x: 201, y: 421, angle: 15,
      targetX: 0, targetY: -100, targetAngle: 60, moveTime: 30, pause: 30, releaseStay: 20, duration: 50 });
    const page = await openPage(project([gb], { total: 320 }));
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      await page.locator('#bone-list .row[data-id="1"] .main').click();
      assert.equal(await page.locator('#i-y').inputValue(), '321');
      assert.equal(await page.locator('#i-angle').inputValue(), '60');
      assert.equal(await page.locator('#bone-extra [data-key="targetY"]').inputValue(), '100');
      assert.equal(await page.locator('#bone-extra [data-key="targetAngle"]').inputValue(), '-45');
      await page.locator('#i-x').fill('250');
      await page.locator('#i-y').fill('300');
      await page.locator('#i-angle').fill('90');
      await page.locator('#bone-extra [data-key="targetX"]').fill('-80');
      await page.locator('#bone-extra [data-key="targetY"]').fill('40');
      await page.locator('#bone-extra [data-key="targetAngle"]').fill('-30');
      assert.match(await page.evaluate(() => window.__tlDebug.export()),
        /Battle_MakeGB\(170, 340, 250, 300, 60, 90,/);

      const timeline = page.locator('#tl-cv');
      const box = await timeline.boundingBox();
      const dragPhase = async (frame, label, expected) => {
        const point = await page.evaluate((frame) => {
          const debug = window.__tlDebug;
          const m = debug.metrics();
          const lane = debug.rows().findIndex((row) => row.items?.some((item) => item.b.id === 1));
          const edge = frame % 2 === 0 ? 3 : debug.lane - 3;
          return { x: debug.x(frame, m), y: debug.ruler + lane * debug.lane + edge, dx: m.ppf * 5 };
        }, frame);
        await page.mouse.move(box.x + point.x, box.y + point.y);
        assert.match(await page.locator('#tl-tip').textContent(), label);
        await page.keyboard.down('Alt');
        try {
          await page.mouse.down();
          await page.mouse.move(box.x + point.x + point.dx, box.y + point.y, { steps: 3 });
          await page.mouse.up();
        } finally { await page.keyboard.up('Alt'); }
        const actual = await page.evaluate(() => {
          const { time, moveTime, pause, releaseStay, duration } = window.__tlDebug.state.bones[0];
          return [time, moveTime, pause, releaseStay, duration];
        });
        assert.deepEqual(actual, expected);
      };
      await dragPhase(30, /生成帧/, [35, 30, 30, 20, 50]);
      await dragPhase(65, /移动帧数/, [35, 35, 30, 20, 50]);
      await dragPhase(100, /移动完成后的等待帧数/, [35, 35, 35, 20, 50]);
      await dragPhase(133, /开火后停留帧数/, [35, 35, 35, 25, 50]);
      await dragPhase(172, /光束维持帧数/, [35, 35, 35, 25, 55]);
      const [body, fadeStart, fadeEnd] = await page.evaluate(() => {
        const debug = window.__tlDebug;
        const m = debug.metrics();
        const row = debug.rows().findIndex((r) => r.items?.some((item) => item.b.id === 1));
        const canvas = document.querySelector('#tl-cv');
        const ctx = canvas.getContext('2d');
        const dpr = canvas.width / m.w;
        const y = debug.ruler + (row + 0.2) * debug.lane;
        return [164, 185, 198].map((frame) => ctx.getImageData(Math.floor(debug.x(frame, m) * dpr),
          Math.floor(y * dpr), 1, 1).data[2]);
      });
      assert.ok(body > fadeStart && fadeStart > fadeEnd, [body, fadeStart, fadeEnd].join(', '));
      assert.deepEqual(errors, []);
      if (process.env.UTEU_GB_TIMELINE_SCREENSHOT) {
        await page.evaluate(() => window.__tlDebug.seek(128));
        await page.mouse.move(0, 0);
        await page.screenshot({ path: process.env.UTEU_GB_TIMELINE_SCREENSHOT });
      }
    } finally { await page.close(); }
  });

  await t.test('jumps to offscreen timeline markers and follows the current time unit', async () => {
    const page = await openPage(project([], {
      markers: [{ frame: 60, label: '近处' }, { frame: 540, label: '远处' }, { frame: 900, label: '超出范围' }]
    }), { viewport: { width: 1024, height: 650 } });
    try {
      const jump = page.locator('#tl-marker-jump > summary');
      const buttons = page.locator('#tl-marker-list button');
      await page.locator('#tl-unit').selectOption('seconds');
      await page.locator('#tl-zoom').fill('500');
      const before = await page.evaluate(() => window.__tlDebug.metrics());
      assert.ok(before.off + before.viewSpan < 540);
      await page.locator('#tl-play').click();
      await jump.click();
      await buttons.nth(1).waitFor();
      assert.deepEqual(await buttons.allTextContents(), ['1秒  近处', '9秒  远处']);
      await buttons.nth(1).click();
      assert.equal(await page.locator('#tl-goto').inputValue(), '9');
      assert.equal(await page.locator('#tl-play').getAttribute('aria-pressed'), 'false');
      assert.ok(await page.evaluate(() => {
        const m = window.__tlDebug.metrics();
        return m.off <= 540 && m.off + m.viewSpan >= 540;
      }));
      await jump.click();
      await page.locator('#tl-add-marker').click();
      await page.locator('#timeline-marker-form [name="label"]').fill('更新');
      await page.locator('#timeline-marker-form button[type="submit"]').click();
      await jump.click();
      // The details toggle event rebuilds the list after the click handler returns.
      await buttons.nth(1).filter({ hasText: '更新' }).waitFor();
      assert.deepEqual(await buttons.allTextContents(), ['1秒  近处', '9秒  更新']);
      await jump.click();
      page.on('dialog', dialog => dialog.accept());
      await page.locator('#project-file').setInputFiles({ name: 'empty.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(project([]))) });
      await page.waitForFunction(() => window.__tlDebug.state.markers.length === 0);
      await jump.click();
      await page.getByText('当前时间轴没有可跳转的标签').waitFor();
    } finally { await page.close(); }
  });

  await t.test('hides inactive canvas ghosts and remembers the view preference', async () => {
    const page = await openPage(project([
      normal(1, { x: 200, y: 200, angle: 0, type: 1 }),
      normal(2, { x: 320, y: 200, angle: 0, type: 2, time: 100 })
    ]));
    try {
      const colors = () => page.evaluate(() => {
        const canvas = document.querySelector('#cv');
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        let blue = 0, orange = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 2] >= 240 && data[i + 1] > 150 && data[i] < 30) blue++;
          if (data[i] > 20 && data[i] > data[i + 1] * 1.35 && data[i + 1] >= 16 && data[i + 2] < 15) orange++;
        }
        return { blue, orange };
      });
      await page.locator('#timeline-settings > summary').click();
      const ghosts = page.locator('#tl-ghosts');
      assert.equal(await ghosts.isChecked(), true);
      const before = await colors();
      assert.ok(before.blue > 0 && before.orange > 0);
      await ghosts.uncheck();
      assert.deepEqual(await colors(), { blue: before.blue, orange: 0 });
      await page.reload();
      await page.waitForFunction(() => !!window.__tlDebug);
      await page.locator('#timeline-settings > summary').click();
      assert.equal(await ghosts.isChecked(), false);
    } finally { await page.close(); }
  });

  await t.test('clips inside-only objects to the rotated battle box in preview', async () => {
    const page = await openPage(project([
      normal(1, { x: 320, y: 310, angle: 0, length: 260, type: 1, out: false }),
      normal(2, { x: 320, y: 350, angle: 0, length: 260, type: 2, out: true })
    ], { board: { ...board, angle: 45 } }));
    try {
      await page.locator('#timeline-settings > summary').click();
      const mask = page.getByRole('checkbox', { name: '战斗框遮罩' });
      const count = () => page.evaluate(() => {
        const canvas = document.querySelector('#cv');
        const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        let blue = 0, orange = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] === 20 && data[i + 1] === 196 && data[i + 2] === 255) blue++;
          if (data[i] === 248 && data[i + 1] === 148 && data[i + 2] === 29) orange++;
        }
        return { blue, orange };
      });
      assert.equal(await mask.isChecked(), false);
      await page.waitForFunction(async () => {
        const image = new Image();
        image.src = 'spr_bone.png';
        await image.decode();
        return true;
      });
      const open = await count();
      assert.ok(open.blue > 0 && open.orange > 0);
      await mask.check();
      const clipped = await count();
      assert.ok(clipped.blue > open.blue * 0.58 && clipped.blue < open.blue * 0.75, JSON.stringify({ open, clipped }));
      assert.equal(clipped.orange, open.orange);
      await mask.uncheck();
      assert.deepEqual(await count(), open);
    } finally { await page.close(); }
  });

  await t.test('fades only the outside portions of out=0 bullets as the board changes', async () => {
    const page = await openPage(project([
      normal(1, { x: 320, y: 310, angle: 0, length: 280, type: 1, out: 0 }),
      normal(2, { x: 320, y: 350, angle: 0, length: 280, type: 2, out: 1 }),
      normal(3, { kind: 'bullet', x: 430, y: 290, alpha: 0.5 }),
      layer(4, { kind: 'boardCut', time: 10, x: 290, y: 310, radiusX: 10, radiusY: 10 }),
      layer(5, { time: 10, x: 430, y: 310, radiusX: 20, radiusY: 12 })
    ], { board: { ...board, angle: 45 } }));
    try {
      await page.evaluate(() => document.querySelector('#opt-grid').click());
      await page.locator('#timeline-settings > summary').click();
      await page.locator('#tl-ghosts').uncheck();
      const mask = page.locator('#tl-board-mask');
      const fade = page.getByRole('checkbox', { name: '框外半透明' });
      const pixels = frame => page.evaluate(frame => {
        window.__tlDebug.seek(frame);
        const cv = document.querySelector('#cv'), g = cv.getContext('2d');
        const rgb = (x, y) => [...g.getImageData(x * cv.width / 640, y * cv.height / 480, 1, 1).data].slice(0, 3);
        return [rgb(290, 310), rgb(390, 310), rgb(430, 310), rgb(430, 350), rgb(430, 290)];
      }, frame);
      const code = await page.evaluate(() => window.__tlDebug.export());
      const full = await pixels(0);
      assert.equal(await fade.isChecked(), false);
      await mask.check();
      await fade.check();
      assert.equal(await mask.isChecked(), false);
      const blue = [20, 196, 255], half = [10, 98, 128], orange = [248, 148, 29];
      assert.deepEqual(await pixels(0), [blue, blue, half, orange, [64, 64, 64]]);
      assert.deepEqual(await pixels(10), [half, blue, blue, orange, [64, 64, 64]]);
      assert.equal(await page.evaluate(() => window.__tlDebug.export()), code);
      await page.reload();
      await page.waitForFunction(() => !!window.__tlDebug);
      await page.evaluate(() => document.querySelector('#opt-grid').click());
      await page.locator('#timeline-settings > summary').click();
      assert.equal(await fade.isChecked(), true);
      await mask.check();
      assert.equal(await fade.isChecked(), false);
      assert.deepEqual((await pixels(0))[2], [0, 0, 0]);
      await mask.uncheck();
      assert.deepEqual(await pixels(0), full);
    } finally { await page.close(); }
  });

  await t.test('keeps the permanent soul track separate from numbered lanes', async () => {
    const red = normal(1, { kind: 'soulRed', duration: -1, track: 8 });
    const blue = normal(2, { kind: 'soulBlue', duration: -1, time: 40, x: 210, track: 10, gravityDir: 0 });
    const page = await openPage(project([red, blue, normal(3)]));
    try {
      const tracks = () => page.evaluate(() => window.__tlDebug.rows().map((row) =>
        ({ key: row.key, items: row.items?.map(({ b, t, end }) => [b.id, t, Number.isFinite(end) ? end : null]) })));
      assert.deepEqual((await tracks()).find((row) => row.key === 'soul').items, [[1, 0, 40], [2, 40, null]]);
      assert.deepEqual((await tracks()).find((row) => row.key === 'lane0').items, [[3, 0, 60]]);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /Battle_SetSoul\(battle_soul_blue\).*dir = 0;/);
      assert.doesNotMatch(code, /with \(battle_soul_blue\) \{ x = 210/);
      assert.equal(await page.locator('#bone-list [data-id="1"], #bone-list [data-id="2"]').count(), 0);
      const soulLane = await page.evaluate(() => {
        const d = window.__tlDebug;
        return { x: d.x(50, d.metrics()), y: d.ruler + (d.rows().findIndex(row => row.soul) + 0.5) * d.lane };
      });
      await page.locator('#tl-cv').click({ position: soulLane });
      assert.equal(await page.locator('#btn-del').isEnabled(), true);
      await page.keyboard.press('Delete');
      assert.deepEqual((await tracks()).find((row) => row.key === 'soul').items, [[1, 0, null]]);
      await page.keyboard.press('Control+z');
      await page.locator('#bone-list [data-id="3"] .main').click();
      await page.locator('#tl-only-sel').check();
      assert.deepEqual((await tracks()).find((row) => row.key === 'soul').items, [[1, 0, 40], [2, 40, null]]);
      await openPresetEditor(page);
      assert.deepEqual((await tracks()).find((row) => row.key === 'soul').items, [[-1, 0, null]]);
    } finally { await page.close(); }
  });

  await t.test('fills the soul track with red before the first switch and mutes the hidden soul', async () => {
    const blue = normal(1, { kind: 'soulBlue', time: 20, x: 320, y: 371, resetPosition: 1, gravityDir: 270,
      impactSpeed: 10, duration: -1 });
    const page = await openPage(project([blue]));
    try {
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.rows().find((r) => r.soul).items
        .map(({ b, t, end }) => [b.kind, t, Number.isFinite(end) ? end : null])), [['soulRed', 0, 20], ['soulBlue', 20, null]]);
      await page.evaluate(() => {
        window.soulSounds = [];
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          if (this.src.endsWith('snd_dong.ogg')) window.soulSounds.push(this.src);
          this.muted = true;
          return play.call(this);
        };
      });
      const toggle = page.locator('#scene-soul-vis');
      const play = page.locator('#tl-play');
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
      await play.click();
      await page.waitForFunction(() => Number(document.querySelector('#tl-goto').value) >= 32);
      assert.equal(await page.evaluate(() => window.soulSounds.length), 0);
      await play.click();
      await page.locator('#tl-zero').click();
      await toggle.click();
      await play.click();
      await page.waitForFunction(() => window.soulSounds.length === 1);
    } finally { await page.close(); }
  });

  await t.test('keeps the timeline time display the same width across values and units', async () => {
    const page = await openPage(project([], { total: 60000, tempos: [{ frame: 0, bpm: 600 }] }));
    try {
      const time = page.locator('#tl-time');
      const width = (await time.boundingBox()).width;
      for (const [unit, end] of [['frames', '59999'], ['seconds', '999.98'], ['beats', '9999.83']]) {
        await page.locator('#tl-unit').selectOption(unit);
        const goto = page.locator('#tl-goto');
        for (const value of ['0', end]) {
          await goto.fill(value);
          await goto.press('Tab');
          assert.equal(await time.textContent(), 't = ' + value + ({ frames: '', seconds: '秒', beats: '拍' })[unit]);
          assert.equal((await time.boundingBox()).width, width);
          assert.equal(await time.evaluate(el => el.scrollWidth <= el.clientWidth), true);
        }
      }
      if (process.env.UTEU_TIME_WIDTH_SCREENSHOT) {
        await page.locator('#tl-head').screenshot({ path: process.env.UTEU_TIME_WIDTH_SCREENSHOT });
      }
    } finally { await page.close(); }
  });

  await t.test('drags selected timeline clips together without overlaps and collapses selection on click', async () => {
    const page = await openPage(project([
      normal(1, { time: 40, duration: 60, track: 0 }),
      normal(2, { time: 60, duration: 60, track: 1 }),
      normal(3, { time: 160, duration: 60, track: 1 }),
      normal(4, { time: 155, duration: 62, track: 0 })
    ]));
    try {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.location().url + ' ' + message.text()); });
      await page.locator('#tl-snap').uncheck();
      const canvas = page.locator('#tl-cv');
      const box = await canvas.boundingBox();
      const { first, second, dx } = await page.evaluate(() => {
        const d = window.__tlDebug;
        const m = d.metrics();
        const point = (track, frame) => ({
          x: d.x(frame, m),
          y: d.ruler + (d.rows().findIndex(row => row.kind === 'lane' && row.lane === track) + 0.5) * d.lane
        });
        return { first: point(0, 70), second: point(1, 90), dx: 65 * m.ppf };
      });
      const selection = async () => (await page.locator('.row.selected[data-id]').evaluateAll(rows =>
        rows.map(row => Number(row.dataset.id)))).sort((a, b) => a - b);
      const screenshot = async name => {
        if (process.env.UTEU_MULTI_DRAG_SCREENSHOTS) {
          await page.screenshot({ path: join(process.env.UTEU_MULTI_DRAG_SCREENSHOTS, name + '.png') });
        }
      };
      await canvas.click({ position: first });
      await canvas.click({ position: second, modifiers: ['Control'] });
      assert.deepEqual(await selection(), [1, 2]);
      await screenshot('selection');

      await page.mouse.move(box.x + first.x, box.y + first.y);
      await page.mouse.down();
      await page.mouse.move(box.x + first.x + dx, box.y + first.y, { steps: 5 });
      await screenshot('drag-preview');
      await page.mouse.up();
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.state.bones.map(b => [b.id, b.time, b.track])),
        [[1, 80, 0], [2, 100, 1], [3, 160, 1], [4, 155, 0]]);
      assert.deepEqual(await selection(), [1, 2]);
      await screenshot('drop');

      await canvas.click({ position: { ...first, x: first.x + dx * 40 / 65 } });
      assert.deepEqual(await selection(), [1]);
      await screenshot('single-selection');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  await t.test('resizes adjacent soul segments without moving the red start or a later switch', async () => {
    const page = await openPage(project([
      normal(1, { kind: 'soulRed', time: 0, duration: -1 }),
      normal(2, { kind: 'soulGravity', time: 90, duration: -1 }),
      normal(3, { kind: 'soulRed', time: 220, duration: -1 })
    ]));
    try {
      const box = await page.locator('#tl-cv').boundingBox();
      const point = await page.evaluate(() => {
        const d = window.__tlDebug;
        const m = d.metrics();
        const lane = d.rows().findIndex((row) => row.soul);
        return { x: d.x(45, m), y: d.ruler + (lane + 0.5) * d.lane, dx: 30 * m.ppf };
      });
      const times = () => page.evaluate(() => window.__tlDebug.rows().find((r) => r.soul).items
        .map(({ t, end }) => [t, Number.isFinite(end) ? end : null]));
      await page.mouse.move(box.x + point.x, box.y + point.y);
      await page.mouse.down();
      await page.mouse.move(box.x + point.x + point.dx, box.y + point.y, { steps: 4 });
      await page.mouse.up();
      assert.deepEqual(await times(), [[0, 120], [120, 220], [220, null]]);
      await page.keyboard.press('Control+z');
      assert.deepEqual(await times(), [[0, 90], [90, 220], [220, null]]);
    } finally { await page.close(); }
  });

  await t.test('zooms down to a single frame and autoscrolls all four edges while dragging', async () => {
    const page = await openPage(project(Array.from({ length: 18 }, (_, track) =>
      normal(track + 1, { time: 275, duration: 90, track }))));
    try {
      const setZoom = (value) => page.locator('#tl-zoom').evaluate((element, value) => {
        element.value = value;
        element.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);
      await setZoom(1000);
      assert.equal(await page.evaluate(() => window.__tlDebug.metrics().viewSpan), 1);
      await setZoom(400);
      const scroller = page.locator('#tl-scroll');
      const viewport = await scroller.boundingBox();
      const metrics = await page.evaluate(() => {
        const d = window.__tlDebug;
        const m = d.metrics();
        return { ...m, objectX: d.x(320, m), y: d.ruler + (d.rows().findIndex(row => row.lane === 0) + 0.5) * d.lane };
      });
      await page.mouse.move(viewport.x + metrics.objectX, viewport.y + metrics.y);
      await page.mouse.down();
      await page.mouse.move(viewport.x + metrics.x1 - 3, viewport.y + viewport.height - 4, { steps: 4 });
      await page.waitForFunction((off) => window.__tlDebug.metrics().off > off + 5 &&
        document.querySelector('#tl-scroll').scrollTop > 12, metrics.off);
      const advanced = await page.evaluate(() => [window.__tlDebug.metrics().off, document.querySelector('#tl-scroll').scrollTop]);
      await page.mouse.move(viewport.x + metrics.x0 + 3, viewport.y + 4, { steps: 4 });
      await page.waitForFunction(([off, top]) => window.__tlDebug.metrics().off < off - 5 &&
        document.querySelector('#tl-scroll').scrollTop < top, advanced);
      await page.mouse.up();
    } finally { await page.close(); }
  });

  await t.test('trims external music from its real endpoint without changing timeline zoom', async () => {
    const page = await openPage();
    try {
      await page.locator('#resource-files').setInputFiles({
        name: 'trim.wav', mimeType: 'audio/wav', buffer: testWav(8000)
      });
      await page.locator('#resource-tree [data-asset]').filter({ hasText: 'trim.wav' })
        .dragTo(page.locator('#tl-scroll'), { targetPosition: { x: 270, y: 10 } });
      await page.waitForFunction(() => window.__tlDebug.rows().some((r) =>
        r.items?.some((i) => i.b.kind === 'audio' && i.end - i.t === 60)));
      const canvas = await page.locator('#tl-cv').boundingBox();
      const trim = async (from, to) => {
        const point = await page.evaluate(({ from, to }) => {
          const d = window.__tlDebug;
          const m = d.metrics();
          const b = d.state.bones.find((b) => b.kind === 'audio');
          const lane = d.rows().findIndex((r) => r.items?.some((i) => i.b === b));
          return { x: d.x(b.time + from, m) - 1, dx: (to - from) * m.ppf, y: d.ruler + (lane + 0.5) * d.lane };
        }, { from, to });
        await page.mouse.move(canvas.x + point.x, canvas.y + point.y);
        await page.mouse.down();
        await page.keyboard.down('Alt');
        await page.mouse.move(canvas.x + point.x + point.dx, canvas.y + point.y, { steps: 4 });
        await page.mouse.up();
        await page.keyboard.up('Alt');
      };
      const original = await page.evaluate(() => window.__tlDebug.metrics().viewSpan);
      await trim(60, 40);
      assert.equal(await page.locator('#i-duration').inputValue(), '40');
      await trim(40, 85);
      assert.equal(await page.locator('#i-duration').inputValue(), '-1');
      assert.equal(await page.evaluate(() => window.__tlDebug.metrics().viewSpan), original);
      await page.locator('#i-time').fill('10');
      await page.locator('#tl-total').fill('45');
      await page.locator('#tl-total').press('Enter');
      assert.equal(await page.evaluate(() => window.__tlDebug.rows().flatMap((r) => r.items || [])
        .find((i) => i.b.kind === 'audio').end), 45);
      assert.match(await page.evaluate(() => window.__tlDebug.export()),
        /if \(time == 45\)\s*\{\s*if [^\n]+audio_stop_sound/);
      await page.evaluate(() => {
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          if (this.src.startsWith('blob:')) window.testTrimmedVoice = this;
          this.muted = true;
          return play.call(this);
        };
      });
      await page.locator('#tl-loop').uncheck();
      await page.locator('#tl-zero').click();
      await page.locator('#tl-play').click();
      await page.waitForFunction(() => window.testTrimmedVoice && !window.testTrimmedVoice.paused);
      await page.waitForFunction(() => document.querySelector('#tl-time').textContent === 't = 45' &&
        document.querySelector('#tl-play').textContent.includes('播放'));
      assert.equal(await page.evaluate(() => window.testTrimmedVoice.paused), true);
    } finally { await page.close(); }
  });

  await t.test('rotates Board by handle and by tween, and exports and reloads the angle', async () => {
    const page = await openPage(project([]));
    try {
      await page.locator('#scene-board').click();
      const canvas = await page.locator('#cv').boundingBox();
      const zoom = await page.evaluate(() => window.__tlDebug.zoom());
      const cx = canvas.x + 320 * zoom, cy = canvas.y + 320 * zoom;
      const reach = 65 * zoom + 22;
      await page.mouse.move(cx, cy - reach);
      await page.mouse.down();
      await page.mouse.move(cx + reach, cy, { steps: 8 });
      await page.mouse.up();
      const angle = () => page.evaluate(() => window.__tlDebug.boardView().angle);
      assert.ok(Math.abs((await angle()) + 90) <= 1, 'Board follows the rotational handle');
      await page.locator('#a-angle').fill('30');
      await page.locator('#a-tw').click();
      await page.locator('#btn-twq-add').click();
      const row = page.locator('#twq-list .twq-row').last();
      await row.locator('.twq-prop').selectOption('angle');
      await row.locator('.twq-type').selectOption('LINEAR');
      await row.locator('.twq-dur').fill('30');
      await row.locator('.twq-dur').press('Tab');
      await row.locator('.twq-to').fill('90');
      await row.locator('.twq-to').press('Tab');
      const time = page.locator('#tl-goto');
      await time.fill('15');
      await time.press('Enter');
      assert.equal(await angle(), 60);
      const matrix = await page.evaluate(() => {
        const ctx = document.querySelector('#cv').getContext('2d');
        const stroke = ctx.strokeRect;
        let result;
        ctx.strokeRect = function (...args) {
          if (ctx.lineWidth === 5) {
            const t = ctx.getTransform();
            result = Math.round(Math.atan2(t.b, t.a) * 180 / Math.PI);
          }
          return stroke.apply(ctx, args);
        };
        window.__tlDebug.seek(15);
        ctx.strokeRect = stroke;
        return result;
      });
      assert.equal(matrix, -60);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /battle_board\.angle = 30;/);
      assert.match(code, /Anim_Create\(battle_board, "angle", ANIM_TWEEN\.LINEAR/);
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('uteu_v1'))
        ?.board?.tws?.some((t) => t.prop === 'angle' && t.to === 90));
      await page.reload();
      await page.locator('#scene-board').click();
      assert.equal(await page.locator('#a-angle').inputValue(), '30');
      if (process.env.UTEU_BOARD_SCREENSHOT) await page.screenshot({ path: process.env.UTEU_BOARD_SCREENSHOT });
    } finally { await page.close(); }
  });

  await t.test('loads latest valid project and saves and imports JSON in both folders', async () => {
    const oldest = join(root, 'projects', 'older.json');
    const latest = join(root, 'projects', 'latest.json');
    const invalid = join(root, 'projects', 'broken.json');
    await Promise.all([
      writeFile(oldest, JSON.stringify(project([normal(2)]))),
      writeFile(latest, JSON.stringify(project([normal(3)], { total: 900 }))),
      writeFile(invalid, '{'),
      writeFile(join(root, 'presets', '骨头预设.json'), JSON.stringify(fixture))
    ]);
    await Promise.all([oldest, latest, invalid].map((file, index) => utimes(file, 1700000000 + index, 1700000000 + index)));
    const page = await openPage();
    try {
      assert.deepEqual(await page.evaluate(() => window.__tlDebug.state.bones.map((bone) => bone.id)), [3]);
      assert.equal(await page.locator('#tl-total').inputValue(), '900');
      assert.match(await page.locator('#project-status').textContent(), /broken\.json/);
      await openPresetEditor(page);
      assert.match(await page.locator('#preset-list').textContent(), /骨头预设/);
      await page.locator('#preset-name').fill('写入的预设');
      assert.equal(await page.locator('#preset-save, #preset-delete').count(), 0);
      assert.equal(await page.locator('#quick-save').getAttribute('title'), '保存预设 · Ctrl+S');
      await page.locator('#quick-save').click();
      await page.waitForFunction(() => document.querySelector('#preset-message').textContent.includes('presets/'));
      if (process.env.UTEU_TEST_SCREENSHOT) await page.screenshot({ path: process.env.UTEU_TEST_SCREENSHOT });
      const savedPreset = join(root, 'presets', '写入的预设.json');
      assert.equal(JSON.parse(await readFile(savedPreset, 'utf8')).workspaces[0].bones.length, 1);
      await page.locator('#preset-file').setInputFiles(savedPreset);
      await page.waitForFunction(() => document.querySelector('#preset-message').textContent === '已载入预设。');
      await page.locator('#preset-add').click();
      assert.equal(await page.locator('#tab-presets').getAttribute('aria-pressed'), 'true');
      await page.locator('#preset-name').fill('新建的预设');
      await page.keyboard.press('Control+s');
      await page.waitForFunction(() => document.querySelector('#preset-message').textContent.includes('presets/新建的预设.json'));
      const createdPreset = JSON.parse(await readFile(join(root, 'presets', '新建的预设.json'), 'utf8'));
      assert.equal(createdPreset.workspaces[0].name, '新建的预设');
      assert.equal(createdPreset.workspaces[0].bones.length, 0);
      await page.locator('#tab-scene').click();
      assert.equal(await page.locator('#quick-save').getAttribute('title'), '保存项目 JSON · Ctrl+S');
      await page.locator('#export-name').evaluate((field) => { field.value = '写入的工程'; });
      await page.locator('#quick-save').click();
      await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('projects/'));
      const savedProject = join(root, 'projects', '写入的工程.json');
      const saved = JSON.parse(await readFile(savedProject, 'utf8'));
      assert.equal(saved.total, 900);
      assert.ok(saved.presets.some(preset => preset.name === '新建的预设'));
      page.on('dialog', (dialog) => dialog.accept());
      await page.locator('#project-file').setInputFiles(oldest);
      await page.waitForFunction(() => window.__tlDebug.state.bones[0]?.id === 2);
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug?.state.bones[0]?.id === 3);
    } finally {
      await page.close();
      await Promise.all([oldest, latest, invalid, join(root, 'projects', '写入的工程.json')].map((file) => rm(file, { force: true })));
    }
  });

  await t.test('keeps presets docked in the scene and drops presets and configured objects into the emitter grid', async () => {
    const second = { ...preset, id: 16, name: '另一预设', bones: [normal(17)] };
    const page = await openPage(project([normal(1, { length: 91 }), emitter(2, 'normal')], { presets: [preset, second] }));
    try {
      const panel = page.locator('#preset-panel');
      assert.equal(await panel.locator('#preset-title .dock-grip').count(), 1);
      assert.equal(await panel.isVisible(), true);
      assert.equal(await page.locator('#tab-presets').isVisible(), true);
      await panel.locator('[data-preset-id="12"]').click();
      assert.equal(await page.locator('#tab-scene').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#preset-context-menu').isVisible(), false);
      await panel.locator('[data-preset-id="16"]').click({ button: 'right' });
      await page.locator('#preset-context-edit').click();
      assert.equal(await page.locator('#tab-presets').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#preset-name').inputValue(), '另一预设');
      await page.locator('#tab-scene').click();
      await openPresetEditor(page);
      assert.equal(await page.locator('#tab-presets').getAttribute('aria-pressed'), 'true');
      await page.locator('#tab-scene').click();
      await page.locator('#bone-list [data-id="2"] .main').click();
      const target = page.locator('#emitter-target-button');
      await target.click();
      const grid = page.locator('#emitter-target-grid');
      assert.equal(await grid.evaluate((el) => getComputedStyle(el).display), 'grid');
      await grid.locator('[data-target="arrow"]').click();
      assert.match(await target.textContent(), /箭头/);
      await panel.locator('[data-preset-id="12"]').dragTo(target);
      const applied = () => page.evaluate(() => window.__tlDebug.state.bones.find((b) => b.id === 2).emitTarget);
      assert.equal(await applied(), 'preset:12');
      await page.locator('#bone-list [data-id="1"]').dragTo(target);
      assert.notEqual(await applied(), 'preset:12');
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.match(code, /Battle_MakeBone\([^\n]+, 91,/);
      if (process.env.UTEU_EMITTER_GRID_SCREENSHOT) {
        await target.click();
        await page.screenshot({ path: process.env.UTEU_EMITTER_GRID_SCREENSHOT });
      }
    } finally { await page.close(); }
  });

  await t.test('places presets as one scene object and round-trips the reference and transform', async () => {
    const pattern = { ...preset, bones: [
      normal(13, { x: 20, y: 0, angle: 0, time: 6 }),
      emitter(14, 'normal', { x: 0, y: 0, time: 12, emitCount: 2 })
    ] };
    const data = project([], { presets: [pattern] });
    const page = await openPage(data);
    try {
      await page.locator('#preset-list [data-preset-id="12"]').dragTo(page.locator('#cv'), { targetPosition: { x: 180, y: 150 } });
      const instances = () => page.evaluate(() => window.__tlDebug.state.bones);
      assert.equal((await instances()).length, 1);
      assert.match((await instances())[0].kind, /^presetInstance$/);
      assert.equal((await instances())[0].presetId, pattern.id);
      assert.equal((await instances())[0].angle, 0);
      await page.locator('#i-x').fill('300');
      await page.locator('#i-y').fill('310');
      await page.locator('#i-angle').fill('90');
      await page.locator('#i-time').fill('20');
      const code = () => page.evaluate(() => window.__tlDebug.export());
      assert.match(await code(), /if \(time == 26\)[\s\S]*?Battle_MakeBone\(300, 290,/);
      assert.match(await code(), /if \(time == 32\)[\s\S]*?Battle_MakeBone\(300, 310,/);
      assert.match(await code(), /if \(time == 37\)[\s\S]*?Battle_MakeBone\(300, 310,/);
      await page.locator('#export-name').evaluate((field) => { field.value = 'preset-instance-roundtrip'; });
      await page.keyboard.press('Control+s');
      await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('preset-instance-roundtrip.json'));
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug?.state.bones[0]?.kind === 'presetInstance');
      assert.equal((await instances())[0].presetId, pattern.id);
      assert.match(await code(), /Battle_MakeBone\(300, 290,/);
      const canvas = page.locator('#cv');
      await page.locator('#preset-list [data-preset-id="12"]').dragTo(canvas, { targetPosition: { x: 150, y: 150 } });
      assert.equal((await instances()).length, 2);
      assert.ok((await instances()).every((b) => b.kind === 'presetInstance' && b.presetId === 12));
      assert.deepEqual((await instances()).map((b) => b.angle), [90, 0]);
    } finally {
      await page.close();
      await rm(join(root, 'projects', 'preset-instance-roundtrip.json'), { force: true });
    }
  });

  await t.test('names and groups tracks, binds to Board and Soul, and edits precise numbers in a floating panel', async () => {
    const page = await openPage(project([
      normal(1, { x: 100.123456, track: 0 }),
      normal(2, { time: 80, track: 1 }),
      normal(3, { kind: 'soulRed', x: 300, y: 320, duration: -1, resetPosition: true }),
      normal(4, { kind: 'soulRed', x: 360, y: 320, time: 30, duration: -1, resetPosition: true })
    ], { board: { ...board, tws: [{ prop: 'x', type: 'LINEAR', from: 320, to: 380, delay: 0, dur: 60 }] } }));
    try {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      const screenshot = async name => {
        if (process.env.UTEU_TRACK_EDIT_SCREENSHOTS) {
          await page.screenshot({ path: join(process.env.UTEU_TRACK_EDIT_SCREENSHOTS, name + '.png') });
        }
      };
      const track = page.locator('#bone-list [data-lane="0"]');
      const row = track.locator('[data-id="1"]');
      await track.locator('summary').click({ position: { x: 6, y: 8 } });
      assert.equal(await row.isVisible(), false);
      await track.locator('summary').click({ position: { x: 6, y: 8 } });
      assert.equal(await row.isVisible(), true);
      page.once('dialog', dialog => dialog.accept('移动轨'));
      await track.getByRole('button', { name: '重命名轨道' }).click();
      page.once('dialog', dialog => dialog.accept('跟随物体'));
      await row.getByRole('button', { name: '重命名对象' }).click();
      assert.match(await row.locator('.main').textContent(), /跟随物体/);
      await row.locator('.main').click();
      const picker = page.locator('#parent-binding-panel .object-picker');
      await picker.locator(':scope > summary').click();
      const otherTrack = picker.locator('.object-track').filter({ hasText: '轨道 2' });
      assert.equal(await otherTrack.getByRole('button', { hidden: true }).isVisible(), false);
      await otherTrack.locator('summary').click();
      assert.equal(await otherTrack.getByRole('button').isVisible(), true);
      await screenshot('track-groups');
      await picker.getByRole('button', { name: '战斗框', exact: true }).click();
      const pose = frame => page.evaluate(frame => {
        const debug = window.__tlDebug;
        debug.seek(frame);
        const bone = debug.state.bones[0];
        return { id: bone.parentBinding?.id, x: debug.view(bone).x, localX: bone.x };
      }, frame);
      const boardStart = await pose(0);
      const boardMove = await pose(30);
      assert.equal(boardMove.id, 'board');
      assert.ok(Math.abs(boardMove.x - boardStart.x - 30) < 0.000001);

      await picker.locator(':scope > summary').click();
      await picker.getByRole('button', { name: '灵魂', exact: true }).click();
      assert.equal(await page.locator('#follow-mode').inputValue(), 'relative');
      const soulMove = await pose(30);
      const soulStart = await pose(0);
      assert.equal(soulMove.id, 'soul');
      assert.ok(Math.abs(soulMove.x - soulStart.x - 60) < 0.000001);
      assert.ok(Math.abs(soulMove.x - boardMove.x) < 0.000001);

      const field = page.locator('#i-x');
      const floating = page.getByRole('textbox', { name: '编辑数值' });
      const display = () => field.evaluate(input =>
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').get.call(input));
      assert.equal(await display(), '70.12');
      const width = (await field.boundingBox()).width;
      await field.dblclick();
      assert.equal(await floating.inputValue(), '70.1235');
      assert.equal((await field.boundingBox()).width, width);
      await screenshot('floating-number');
      await floating.press('Escape');
      assert.ok(Math.abs((await pose(0)).localX - 70.123456) < 0.000001);
      await field.dblclick();
      await floating.fill('123.45678');
      await floating.press('Enter');
      assert.equal((await pose(0)).localX, 123.4568);
      assert.equal(await display(), '123.46');
      assert.equal((await field.boundingBox()).width, width);
      assert.match(await page.evaluate(() => window.__tlDebug.export()), /Battle_MakeBone\(123\.4568,/);

      await page.waitForFunction(() => JSON.parse(localStorage.getItem('uteu_v1')).bones[0].x === 123.4568);
      const saved = await page.evaluate(() => localStorage.getItem('uteu_v1'));
      await page.reload();
      await page.waitForFunction(() => !!window.__tlDebug);
      assert.match(await track.locator('summary').textContent(), /移动轨/);
      assert.match(await row.locator('.main').textContent(), /跟随物体/);
      assert.equal((await pose(30)).id, 'soul');
      assert.equal((await pose(30)).localX, 123.4568);
      const imported = JSON.parse(saved);
      imported.trackNames[0] = '导入轨道';
      page.once('dialog', dialog => dialog.accept());
      await page.locator('#project-file').setInputFiles({
        name: 'bound-track.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(imported))
      });
      await track.locator('summary').filter({ hasText: '导入轨道' }).waitFor();
      assert.equal((await pose(30)).id, 'soul');
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  });

  await t.test('scrubs number fields, evaluates expressions, snaps with Ctrl and plays the project-save effect', async () => {
    const page = await openPage(project([normal(1, { angle: 0 })]));
    try {
      await page.locator('#bone-list [data-id="1"] .main').click();
      const field = page.locator('#i-x');
      assert.equal(await field.evaluate((el) => getComputedStyle(el).cursor), 'ns-resize');
      const model = () => page.evaluate(() => window.__tlDebug.state.bones[0]);
      const dragValue = async (pixels, modifier) => {
        const box = await field.boundingBox();
        const x = box.x + 10, y = box.y + box.height / 2;
        if (modifier) await page.keyboard.down(modifier);
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y - pixels, { steps: 4 });
        await page.mouse.up();
        if (modifier) await page.keyboard.up(modifier);
      };
      await dragValue(24);
      assert.equal((await model()).x, 104);
      await dragValue(60, 'Shift');
      assert.equal((await model()).x, 105);
      await dragValue(12, 'Control');
      assert.equal((await model()).x, 125);
      await field.dblclick();
      const floating = page.getByRole('textbox', { name: '编辑数值' });
      assert.equal(await floating.evaluate((el) => el.selectionEnd - el.selectionStart), 3);
      await floating.press('Tab');
      await dragValue(24);
      assert.equal((await model()).x, 129);
      await field.fill('(8 + 2) * 7 / 2 - 5');
      await field.press('Enter');
      assert.equal((await model()).x, 30);
      await field.fill('10 / 0');
      await field.press('Tab');
      assert.equal(await field.inputValue(), '30');
      await field.fill('100');
      await field.press('Tab');
      const canvas = await page.locator('#cv').boundingBox();
      const zoom = await page.evaluate(() => window.__tlDebug.zoom());
      await page.keyboard.down('Control');
      await page.mouse.move(canvas.x + 100 * zoom, canvas.y + 100 * zoom);
      await page.mouse.down();
      await page.mouse.move(canvas.x + 113 * zoom, canvas.y + 112 * zoom, { steps: 4 });
      await page.mouse.up();
      await page.keyboard.up('Control');
      assert.deepEqual([(await model()).x, (await model()).y], [115, 115]);
      assert.equal(await page.locator('#opt-snap').isChecked(), false);
      await page.evaluate(() => {
        document.querySelector('#export-name').value = 'shortcut-save';
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          if (this.src.endsWith('/snd_save.wav')) window.saveSoundCount = (window.saveSoundCount || 0) + 1;
          this.muted = true;
          return play.call(this);
        };
      });
      await field.fill('100 + (20 / 2)');
      await field.press('Control+s');
      await page.waitForFunction(() => window.saveSoundCount === 1 && document.querySelector('#stage').classList.contains('save-flash'));
      assert.equal(JSON.parse(await readFile(join(root, 'projects', 'shortcut-save.json'), 'utf8')).bones[0].x, 110);
    } finally { await page.close(); }
  });
});
