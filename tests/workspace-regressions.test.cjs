const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtemp, mkdir, writeFile, readFile, utimes, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { resolve, join, dirname } = require('node:path');
const { chromium } = require('playwright');
const { startServer, connectLibrary } = require('./harness.cjs');
const curves = require('../examples/curves.json');
const bone = (id, props = {}) => ({ ...curves.bones[1], id, name: '', x: 100, y: 210, tws: [], ...props });
const project = (...bones) => ({ ...curves, bones, total: 4100, nextId: bones.length + 1 });
const A = project(bone(1)), B = project(bone(1, { x: 250 }));
const ready = page => page.waitForFunction(() => !!window.__tlDebug);
const pick = (page, id = 1) => page.evaluate(id => window.__tlDebug.pick([id]), id);
const current = page => page.evaluate(() => {
  const { x, y } = window.__tlDebug.state.bones[0];
  return [document.querySelector('#export-name').value, x, y];
});
const localY = (page, y) => page.waitForFunction(y =>
  JSON.parse(localStorage.getItem('uteu_v1'))?.bones[0].y === y, y);

test('speed integration reuses sequential samples, bounds backward work and invalidates on reset', async () => {
  const { presetAnimationTools } = await import('../src/preset-animation.js');
  let count = 0;
  const value = (host, prop, f, mods) => (f % 17 - 8) * host[prop] + (mods ? 0.25 : 0);
  const api = presetAnimationTools({ speed(...args) { count++; return value(...args); } });
  const object = { hspeed: 0.31, rotate: -1.2 };
  const check = (start, end, prop = 'hspeed', mods = true) => {
    let expected = 0;
    for (let i = start; i < end; i++) expected += value(object, prop, i, mods) * Math.min(1, end - i);
    assert.equal(api.integral(object, prop, start, end, mods), expected);
  };
  check(0, 3600);
  count = 0;
  check(0, 3601); check(0, 3601.25); check(0, 3602);
  assert.ok(count <= 4, 'only additional frames should be sampled');
  count = 0;
  check(0, 1894.5);
  assert.ok(count <= 64);
  check(0, 3592.6);
  check(0, 1894, 'rotate'); check(0, 1894, 'hspeed', false);
  count = 0;
  check(4333, 4334.25);
  assert.equal(count, 2, 'a preceding position tween owns all earlier frames');
  object.hspeed = -0.7; api.reset(); check(4333, 4372.5);
});

test('shared deterministic velocities reuse work while live presets and edits stay independent', async () => {
  const { presetAnimationTools } = await import('../src/preset-animation.js');
  let count = 0;
  const api = presetAnimationTools({
    speedKey: host => String(host.speed),
    speed(host) { count++; return host.speed; }
  });
  const a = { speed: 1 }, b = { speed: 1 }, c = { speed: 2 };
  const total = host => api.integral(host, 'hspeed', 0, 900, true);
  assert.equal(total(a), 900);
  assert.equal(total(b), 900);
  assert.equal(count, 900);
  assert.equal(total(c), 1800);
  const live = api.register({ speed: 1 }, time => ({ speed: time }));
  assert.equal(api.integral(live, 'hspeed', 100, 900, true), 800);
  assert.equal(count, 2700);
  api.reset();
  assert.equal(total(b), 900);
  assert.equal(count, 3600);
});

test('workspace history, recovery, motion and timeline', async t => {
  const server = await startServer(resolve(__dirname, '../src'));
  t.after(() => server.close());
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  t.after(() => browser.close());
  async function workspace(t, data = A, { scale = 1, legacy, disableDatabase = false } = {}) {
    const root = await mkdtemp(join(tmpdir(), 'uteu-workspace-'));
    const path = name => join(root, 'projects', name + '.json');
    const disk = async name => JSON.parse(await readFile(path(name), 'utf8'));
    const page = await browser.newPage({ viewport: { width: 1440, height: 936 }, deviceScaleFactor: scale });
    const errors = [];
    t.after(async () => {
      await page.close();
      assert.equal(dirname(root), tmpdir());
      await rm(root, { recursive: true, force: true });
      assert.deepEqual(errors, []);
    });
    await mkdir(join(root, 'projects'));
    await mkdir(join(root, 'presets'));
    await writeFile(path('B'), JSON.stringify(B));
    await utimes(path('B'), 1700000000, 1700000000);
    await writeFile(path('A'), JSON.stringify(data));
    await connectLibrary(page, root);
    if (disableDatabase) await page.addInitScript(() => {
      IDBFactory.prototype.open = () => { throw new DOMException('Database unavailable', 'UnknownError'); };
    });
    if (legacy) await page.addInitScript(value => {
      if (!localStorage.getItem('uteu_v1')) localStorage.setItem('uteu_v1', JSON.stringify(value));
    }, legacy);
    await page.addInitScript(() => {
      const invoke = window.__TAURI__.core.invoke;
      window.projectReads = [];
      window.__TAURI__.core.invoke = (cmd, args) => {
        if (cmd === 'read_project') window.projectReads.push(args.name);
        return invoke(cmd, args);
      };
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', async dialog => {
      if (dialog.type() !== 'confirm') errors.push(dialog.message());
      await dialog.accept();
    });
    page.setDefaultTimeout(7000);
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await ready(page);
    const open = async name => {
      await page.locator('#project-file').setInputFiles(path(name));
      await page.waitForFunction(name => document.querySelector('#export-name').value === name, name);
    };
    return { page, disk, open, path };
  }

  await t.test('startup reads only through the first valid project and tolerates damaged files', async t => {
    const { page, path } = await workspace(t);
    assert.deepEqual(await page.evaluate(() => window.projectReads), ['A.json']);
    await writeFile(path('broken'), '{');
    await writeFile(path('invalid'), JSON.stringify({ bones: [] }));
    await utimes(path('broken'), 2000000001, 2000000001);
    await utimes(path('invalid'), 2000000000, 2000000000);
    await page.reload(); await ready(page);
    assert.deepEqual(await page.evaluate(() => window.projectReads), ['broken.json', 'invalid.json', 'A.json']);
    assert.match(await page.locator('#project-status').textContent(), /broken\.json.*invalid\.json/);
    assert.deepEqual(await current(page), ['A', 100, 210]);
  });

  await t.test('an older unnamed local scene is archived before loading a different library project', async t => {
    const { page, disk } = await workspace(t, A, { legacy: project(bone(1, { x: 345 })) });
    assert.deepEqual(await current(page), ['A', 100, 210]);
    await page.locator('#snap-list option[value^="draft:recovered_"]').waitFor({ state: 'attached' });
    await page.locator('#btn-snap-restore').evaluate(button => button.click());
    await page.waitForFunction(() => window.__tlDebug.state.bones[0].x === 345);
    assert.match((await current(page))[0], /^recovered_\d+$/);
    assert.deepEqual(await disk('A'), A);
  });

  await t.test('Save As survives undo and UI language changes with its own clean state', async t => {
    const { page, disk } = await workspace(t);
    await pick(page); await page.keyboard.press('ArrowUp');
    const field = page.locator('#export-name');
    await field.fill('新版本'); await field.blur();
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('projects/新版本.json'));
    await page.locator('#opt-language').evaluate(select => {
      select.value = 'zh-CN'; select.dispatchEvent(new Event('change'));
    });
    assert.match(await page.locator('#project-status').textContent(), /已保存到 .*新版本[.]json/);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await current(page), ['新版本', 100, 210]);
    assert.equal(await page.locator('#file-label[data-dirty]').count(), 1);
    await page.keyboard.press('Control+y');
    assert.equal(await page.locator('#file-label[data-dirty]').count(), 0);
    assert.equal((await disk('新版本')).bones[0].y, 209);
    assert.deepEqual(await disk('A'), A);
    await field.fill('仅修改文件名');
    await page.locator('#file-label[data-dirty]').waitFor();
    await page.reload(); await ready(page);
    assert.deepEqual(await current(page), ['仅修改文件名', 100, 209]);
  });

  await t.test('undo of Open restores the Ctrl+S destination, redo follows the scene', async t => {
    const { page, open, disk } = await workspace(t);
    await pick(page);
    await page.keyboard.press('ArrowUp');
    await open('B');
    assert.deepEqual(await current(page), ['B', 250, 210]);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await current(page), ['A', 100, 209]);
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('projects/A.json'));
    assert.equal((await disk('A')).bones[0].y, 209);
    assert.deepEqual(await disk('B'), B);
    assert.equal(Object.hasOwn(await disk('A'), '_workspace'), false);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await current(page), ['B', 250, 210]);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+Shift+z');
    assert.deepEqual(await current(page), ['B', 250, 210]);
    await page.keyboard.press('Control+z');
    await pick(page);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Control+y');
    assert.deepEqual(await current(page), ['A', 100, 208]);
  });

  await t.test('undoing a new edit after undo cannot bring back the abandoned redo branch', async t => {
    const { page } = await workspace(t);
    await pick(page);
    for (const key of ['ArrowUp', 'Control+z', 'ArrowDown', 'Control+z', 'Control+y', 'Control+y']) {
      await page.keyboard.press(key);
    }
    assert.deepEqual(await current(page), ['A', 100, 211]);
  });

  await t.test('recovery offers the disk copy through undo and preserves the draft through redo', async t => {
    const { page } = await workspace(t);
    await pick(page);
    await page.keyboard.press('ArrowUp'); await localY(page, 209);
    await page.reload(); await ready(page);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await current(page), ['A', 100, 210]);
    await localY(page, 210);
    assert.equal(await page.locator('#file-label[data-dirty]').count(), 0);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await current(page), ['A', 100, 209]);
    await localY(page, 209);
    assert.equal(await page.locator('#file-label[data-dirty]').count(), 1);
  });

  await t.test('a late Ctrl+S completion only marks the submitted version clean', async t => {
    const { page, disk } = await workspace(t);
    await page.evaluate(() => {
      const original = window.testCommand;
      window.testCommand = async (cmd, args) => {
        if (cmd === 'save_json') await new Promise(resolve => { window.releaseWrite = resolve; });
        return original(cmd, args);
      };
    });
    await pick(page); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Control+s');
    await page.waitForFunction(() => !!window.releaseWrite);
    await page.keyboard.press('ArrowUp');
    await page.evaluate(() => window.releaseWrite());
    await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('projects/A.json'));
    assert.equal((await disk('A')).bones[0].y, 209);
    await page.reload(); await ready(page);
    assert.deepEqual(await current(page), ['A', 100, 208]);
  });

  await t.test('dirty scene survives repeated reloads, save clears recovery and a clean start uses newest disk file', async t => {
    const { page, disk, path } = await workspace(t);
    await pick(page);
    await page.keyboard.press('ArrowUp');
    await localY(page, 209);
    for (let i = 0; i < 2; i++) {
      await page.reload(); await ready(page);
      assert.deepEqual(await current(page), ['A', 100, 209]);
      await localY(page, 209);
      assert.equal((await disk('A')).bones[0].y, 210);
    }
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('projects/A.json'));
    assert.equal((await disk('A')).bones[0].y, 209);
    await utimes(path('B'), 2000000000, 2000000000);
    await page.reload(); await ready(page);
    assert.deepEqual(await current(page), ['B', 250, 210]);
  });

  await t.test('a failed disk save keeps dirty data and a full recovery slot leaves a named fallback', async t => {
    const { page, disk } = await workspace(t);
    await page.evaluate(() => {
      const originalSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'uteu_v1') throw new DOMException('No space', 'QuotaExceededError');
        return originalSet.call(this, key, value);
      };
      const invoke = window.testCommand;
      window.testCommand = (cmd, args) => cmd === 'save_json' ? Promise.reject(Error('write failed')) : invoke(cmd, args);
    });
    await pick(page); await page.keyboard.press('ArrowUp');
    await page.locator('#snap-list option[value="draft:A"]').waitFor({ state: 'attached' });
    assert.match(await page.locator('#toast').textContent(), /Ctrl\+S/);
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('write failed'));
    assert.equal(await page.locator('#file-label[data-dirty]').count(), 1);
    assert.deepEqual(await disk('A'), A);
    await page.reload(); await ready(page);
    await page.locator('#snap-list option[value="draft:A"]').waitFor({ state: 'attached' });
    await page.locator('#btn-snap-restore').evaluate(button => button.click());
    await page.waitForFunction(() => window.__tlDebug.state.bones[0].y === 209);
  });

  await t.test('a large draft replaces the stale recovery slot with a small pointer and reopens automatically', async t => {
    const { page, disk } = await workspace(t);
    await pick(page); await page.keyboard.press('ArrowUp'); await localY(page, 209);
    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'uteu_v1' && value.length > 128) throw new DOMException('Quota', 'QuotaExceededError');
        return write.call(this, key, value);
      };
    });
    await page.keyboard.press('ArrowUp');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('uteu_v1'))?._workspace?.draft);
    await page.reload(); await ready(page);
    assert.deepEqual(await current(page), ['A', 100, 208]);
    assert.deepEqual(await disk('A'), A);
    await pick(page); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('projects/A.json'));
    await page.locator('#snap-list option[value="draft:A"]').waitFor({ state: 'detached' });
    await page.reload(); await ready(page);
    assert.deepEqual(await current(page), ['A', 100, 207]);
    assert.equal(await page.locator('#file-label[data-dirty]').count(), 0);
  });

  await t.test('leaving a dirty project archives its draft separately and restores its own save target', async t => {
    const { page, disk, open } = await workspace(t);
    await open('B'); await pick(page); await page.keyboard.press('ArrowUp');
    await open('A');
    const draft = page.locator('#snap-list option[value="draft:B"]');
    await draft.waitFor({ state: 'attached' });
    await page.reload(); await ready(page);
    assert.deepEqual(await current(page), ['A', 100, 210]);
    await draft.waitFor({ state: 'attached' });
    await page.locator('#snap-list').evaluate(el => { el.value = 'draft:B'; });
    await page.locator('#btn-snap-restore').evaluate(button => button.click());
    await page.waitForFunction(() => document.querySelector('#export-name').value === 'B');
    assert.deepEqual(await current(page), ['B', 250, 209]);
    assert.equal(await page.locator('#file-label[data-dirty]').count(), 1);
    assert.equal((await disk('B')).bones[0].y, 210);
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('projects/B.json'));
    assert.equal((await disk('B')).bones[0].y, 209);
    assert.deepEqual(await disk('A'), A);
    await draft.waitFor({ state: 'detached' });
  });

  await t.test('a failed IndexedDB open still allows archiving, reopening and clearing a named draft', async t => {
    const { page, disk, open } = await workspace(t, A, { disableDatabase: true });
    await pick(page); await page.keyboard.press('ArrowDown'); await open('B');
    const draft = page.locator('#snap-list option[value="draft:A"]');
    await draft.waitFor({ state: 'attached' });
    await page.reload(); await ready(page);
    await draft.waitFor({ state: 'attached' });
    await page.locator('#btn-snap-restore').evaluate(button => button.click());
    await page.waitForFunction(() => window.__tlDebug.state.bones[0].y === 211);
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('projects/A.json'));
    await draft.waitFor({ state: 'detached' });
    assert.equal((await disk('A')).bones[0].y, 211);
    assert.deepEqual(await disk('B'), B);
  });

  await t.test('pagehide flushes a just edited project under its own name even if another project is newer', async t => {
    const { page, open, disk } = await workspace(t);
    await open('B'); await pick(page);
    await page.keyboard.press('ArrowDown');
    await page.reload(); await ready(page);
    assert.deepEqual(await current(page), ['B', 250, 211]);
    assert.deepEqual(await page.evaluate(() => window.projectReads), ['B.json']);
    assert.equal((await disk('B')).bones[0].y, 210);
  });

  await t.test('a manual snapshot remembers its project across open, restore, undo, redo and save', async t => {
    const { page, open, disk } = await workspace(t);
    await pick(page); await page.keyboard.press('ArrowUp');
    await page.locator('#btn-snap-save').evaluate(button => button.click());
    await open('B');
    await page.locator('#btn-snap-restore').evaluate(button => button.click());
    assert.deepEqual(await current(page), ['A', 100, 209]);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await current(page), ['B', 250, 210]);
    await page.locator('.export-tools .toolbar-menu summary').click();
    await page.locator('#btn-redo').click();
    assert.deepEqual(await current(page), ['A', 100, 209]);
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('#project-status').textContent.includes('projects/A.json'));
    assert.equal((await disk('A')).bones[0].y, 209);
    assert.deepEqual(await disk('B'), B);
  });

  await t.test('nudging at frame 70 in curves preserves the other axis and explicit tween starts', async t => {
    const { page } = await workspace(t, curves);
    await page.evaluate(() => window.__tlDebug.seek(70));
    await pick(page, 2);
    const pose = () => page.evaluate(() => {
      const d = window.__tlDebug, b = d.state.bones[1];
      return [0, 10, 70, 130].map(t => { d.seek(t); const { x, y } = d.view(b); return [x, y]; });
    });
    await page.keyboard.press('ArrowUp');
    assert.deepEqual(await pose(), [[210, 253], [210, 253], [280.4, 253], [430, 253]]);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await pose(), [[210, 254], [210, 254], [280.4, 254], [430, 254]]);
  });

  await t.test('nudge translates every segment, keeping implicit starts and subpixel motion', async t => {
    const tw = { prop: 'y', type: 'LINEAR', ease: 'IN', delay: 10, dur: 10, from: 210, to: 240 };
    const { page } = await workspace(t, project(bone(1, { x: 100.75, hspeed: 0.2,
      tws: [tw, { ...tw, delay: 30, from: undefined, to: 200 }] })));
    await page.evaluate(() => window.__tlDebug.seek(13));
    await pick(page);
    await page.keyboard.press('Shift+ArrowDown');
    const b = await page.evaluate(() => window.__tlDebug.state.bones[0]);
    assert.deepEqual([b.x, b.y], [100.75, 220]);
    assert.deepEqual(b.tws.map(tw => [tw.from, tw.to]), [[220, 250], [undefined, 210]]);
  });

  await t.test('Alt+arrow translates the selected path without placing an extra object on Alt release', async t => {
    const { page } = await workspace(t, curves);
    await pick(page, 2);
    await page.locator('#cv').hover();
    await page.keyboard.press('Alt+Shift+ArrowRight');
    assert.deepEqual(await page.evaluate(() => {
      const { bones } = window.__tlDebug.state, b = bones[1];
      return [bones.length, b.x, b.y, b.tws[0].from, b.tws[0].to];
    }), [3, 220, 254, 220, 440]);
    await page.keyboard.press('Alt');
    assert.equal(await page.evaluate(() => window.__tlDebug.state.bones.length), 4);
  });

  await t.test('horizontal canvas drag at a fractional position moves the whole path and can return to the start', async t => {
    const { page } = await workspace(t, curves);
    const zoom = await page.evaluate(() => { window.__tlDebug.seek(70); return window.__tlDebug.zoom(); });
    const cv = await page.locator('#cv').boundingBox();
    const point = x => page.mouse.move(cv.x + zoom * x, cv.y + zoom * 254, { steps: 4 });
    const pose = () => page.evaluate(() => {
      const d = window.__tlDebug, b = d.state.bones[1];
      return [b.x, b.y, b.tws[0].from, b.tws[0].to, d.view(b).x];
    });
    const initial = await pose();
    await point(280); await page.mouse.down();
    await point(300);
    const [x, y, from, to, at70] = await pose();
    assert.ok(Math.abs(at70 - 300) < 1);
    assert.equal(y, 254);
    assert.equal(x, from);
    assert.equal(to - from, 220);
    await point(280); await page.mouse.up();
    assert.deepEqual(await pose(), initial);
  });

  await t.test('moving the animated board over many pointer events offsets all endpoints only once', async t => {
    const tw = { prop: 'x', type: 'LINEAR', ease: 'IN', delay: 0, dur: 60, from: 320, to: 360 };
    const data = { ...A, board: { ...A.board, tws: [tw, { ...tw, delay: 80, from: undefined, to: 270 }] } };
    const { page } = await workspace(t, data);
    const zoom = await page.evaluate(() => { window.__tlDebug.seek(30); return window.__tlDebug.zoom(); });
    const cv = await page.locator('#cv').boundingBox();
    await page.mouse.move(cv.x + zoom * 340, cv.y + zoom * 300);
    await page.mouse.down();
    await page.mouse.move(cv.x + zoom * 364, cv.y + zoom * 300, { steps: 12 });
    await page.mouse.up();
    const inspect = () => page.evaluate(() => {
      const d = window.__tlDebug, { x, tws } = d.state.board;
      return [x, d.boardView(30).x, tws[0].from, tws[0].to, tws[1].to];
    });
    assert.deepEqual(await inspect(), [344, 364, 344, 384, 294]);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await inspect(), [320, 340, 320, 360, 270]);
  });

  await t.test('unchanged list rows keep their identity and collapsed state across selection and motion', async t => {
    const { page } = await workspace(t, project(bone(1), bone(2), bone(3)));
    await page.locator('#bone-list .object-track > summary').first().click();
    const first = page.locator('#bone-list .object-track').first();
    await first.evaluate(node => { window.firstGroup = node; });
    await pick(page, 2); await page.keyboard.press('ArrowUp');
    assert.equal(await first.evaluate(node => node === window.firstGroup && !node.open), true);
    await page.keyboard.press('Control+z');
    assert.equal(await first.evaluate(node => node === window.firstGroup && !node.open), true);
    await page.locator('#bone-list .row[data-id="2"] [data-act=vis]').click();
    assert.equal(await page.locator('#bone-list .row.is-hidden').getAttribute('data-id'), '2');
  });

  await t.test('the timeline keeps a viewport-sized canvas, sticky ruler and correct scrolled hit targets at high DPI', async t => {
    const data = project(...Array.from({ length: 180 }, (_, i) => bone(i + 1, { duration: 3800, track: i })));
    data.markers = [{ frame: 600, label: 'half' }];
    const { page } = await workspace(t, data, { scale: 2 });
    const scroller = page.locator('#tl-scroll');
    const initial = await scroller.evaluate(el => {
      const d = window.__tlDebug, canvas = document.querySelector('#tl-cv');
      return { height: el.clientHeight, logical: d.metrics().h, surface: canvas.height, scroll: el.scrollHeight,
        ruler: document.querySelector('#tl-ruler').getBoundingClientRect().top };
    });
    assert.ok(initial.logical > initial.height * 20);
    assert.equal(initial.scroll, initial.logical);
    assert.equal(initial.surface, initial.height * 2);
    const point = await scroller.evaluate(async el => {
      const d = window.__tlDebug, m = d.metrics(), rows = d.rows();
      const index = rows.findIndex(row => row.lane === 150);
      const y = d.ruler + (index + .5) * d.lane;
      el.scrollTop = y - 97;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const canvas = document.querySelector('#tl-cv');
      return { x: d.x(300, m), y: y - el.scrollTop, viewport: el.getBoundingClientRect().top,
        top: canvas.getBoundingClientRect().top, ruler: document.querySelector('#tl-ruler').getBoundingClientRect().top };
    });
    assert.equal(point.ruler, initial.ruler);
    assert.equal(point.top, point.viewport);
    await page.locator('#tl-cv').click({ position: { x: point.x, y: point.y } });
    assert.equal(await page.locator('#bone-list .row.selected').getAttribute('data-id'), '151');
    await page.locator('#tl-ruler').click({ position: { x: point.x, y: 8 } });
    assert.ok(Math.abs(Number(await page.locator('#tl-goto').inputValue()) - 300) < 5);
    await scroller.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.waitForFunction(() => document.querySelector('#tl-scroll').scrollTop > 6000);
    await page.locator('#tl-cv').click({ position: { x: point.x, y: initial.height - 23 } });
    assert.equal(await page.locator('#bone-list .row.selected').getAttribute('data-id'), '180');
    await page.locator('#tl-only-sel').check();
    assert.equal(await scroller.evaluate(el => el.scrollTop), 0);
  });

  await t.test('editing a warmed velocity curve via the inspector and undoing invalidates cached distances', async t => {
    const velocity = { ...curves.bones[2].tws[0], prop: 'hspeed', from: 0, to: 0.04, dur: 3900 };
    const { page } = await workspace(t, project(bone(1, { duration: 4100, tws: [velocity] })));
    await pick(page);
    const inspect = () => page.evaluate(() => {
      const d = window.__tlDebug, b = d.state.bones[0];
      d.seek(3600);
      let sum = 0;
      for (let i = 0; i < 3600; i++) sum += d.speedAt(b, 'hspeed', i);
      return [b.tws[0].to, d.view(b).x, b.x + sum];
    });
    const initial = await inspect();
    assert.equal(initial[1], initial[2]);
    await page.locator('[data-inspector=tweens]').click();
    const end = page.locator('#twq-list .twq-to');
    await end.fill('-0.02'); await end.blur();
    const edited = await inspect();
    assert.equal(edited[0], -0.02);
    assert.notEqual(edited[1], initial[1]);
    assert.equal(edited[1], edited[2]);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await inspect(), initial);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await inspect(), edited);
  });

  await t.test('similar curves keep their own base speeds, start frames, endpoints and modulation', async t => {
    const velocity = { ...curves.bones[2].tws[0], prop: 'hspeed', from: undefined, to: 0.04, dur: 3900 };
    const position = { prop: 'x', delay: 5, dur: 21, from: 100, to: 103, type: 'LINEAR', ease: 'IN' };
    const active = { duration: 4000, tws: [velocity] };
    const { page } = await workspace(t, project(
      bone(1, active), bone(2, { ...active, time: 65 }), bone(3, { ...active, hspeed: 0.01 }),
      bone(4, { ...active, tws: [{ ...velocity, to: -0.01 }] }),
      bone(5, { ...active, tws: [velocity, position] }),
      bone(6, { ...active, mods: [{ kind: 'formula', prop: 'hspeed', expr: '0.01', dur: 3700 }] })
    ));
    const results = await page.evaluate(() => {
      const d = window.__tlDebug;
      return [3600, 3601, 504.25, 3599].map(frame => {
        d.seek(frame);
        return d.state.bones.map(b => {
          const time = frame - b.time;
          let sum = 0;
          for (let i = b.id === 5 ? 26 : 0; i < time; i++) sum += d.speedAt(b, 'hspeed', i) * Math.min(1, time - i);
          return d.view(b).x - ((b.id === 5 ? 103 : 100) + sum);
        });
      });
    });
    assert.deepEqual(results.flat(), Array(24).fill(0));
  });

  await t.test('custom velocity seeks match explicit sums through position overrides, reload and export', async t => {
    const velocity = { ...curves.bones[2].tws[0], prop: 'hspeed', from: -0.01, to: 0.04, dur: 3900 };
    const position = { prop: 'x', type: 'LINEAR', ease: 'IN', delay: 45, dur: 45, from: 210, to: 260 };
    const { page } = await workspace(t, project(bone(1, { duration: 4100, tws: [velocity, position] })));
    const check = () => page.evaluate(() => {
      const d = window.__tlDebug, b = d.state.bones[0];
      const frames = [0, 35, 90, 3500, 3500.25, 3501, 1800, 1800.5, 96, 96, 4000];
      return frames.map(frame => {
        d.seek(frame);
        let sum = 0;
        for (let i = frame >= 90 ? 90 : 0; i < frame; i++) sum += d.speedAt(b, 'hspeed', i) * Math.min(1, frame - i);
        return d.view(b).x - ((frame >= 90 ? 260 : 100) + sum);
      });
    });
    assert.deepEqual(await check(), Array(11).fill(0));
    const code = await page.evaluate(() => window.__tlDebug.export());
    assert.deepEqual(await check(), Array(11).fill(0));
    await page.reload(); await ready(page);
    assert.equal(await page.evaluate(() => window.__tlDebug.export()), code);
    assert.deepEqual(await check(), Array(11).fill(0));
  });
});
