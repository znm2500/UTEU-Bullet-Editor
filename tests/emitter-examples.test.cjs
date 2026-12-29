const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { startServer, connectLibrary } = require('./harness.cjs');

const names = ['rain', 'pinwheel', 'gates', 'burst', 'animation'];
const order = (a, b) => a[0] - b[0] || a[3] - b[3] || a[2] - b[2];
function expected(name, frame) {
  const rows = [];
  if (name === 'rain') for (let i = 0; i < 6; i++) {
    const time = 8 + 16 * i, age = frame - time;
    if (age >= 0 && age < 84) rows.push([time, 260 + 24 * i, 230 + 2.2 * age, -90,
      age < 6 ? 18 * (1 - (1 - age / 6) ** 2) : 18]);
  }
  if (name === 'pinwheel') for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
    const time = 18 * i, age = frame - time, angle = 22.5 * i + 90 * j;
    const radians = angle * Math.PI / 180;
    if (age >= 0 && age < 44) rows.push([time, 320 + (26 + 2 * age) * Math.cos(radians),
      320 - (26 + 2 * age) * Math.sin(radians), -angle, 16]);
  }
  if (name === 'gates') for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
    const time = 48 * i, age = frame - time;
    if (age >= 0 && age < 90) rows.push([time, 420 - 2.4 * age, 300 + 20 * i + (j ? 60 : -60), -90, 40]);
  }
  if (name === 'burst') for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const time = 72 * i + 10 * j, age = frame - time;
    if (age >= 0 && age < 66) rows.push([time, 420 - 3 * age, 320, -90,
      age < 5 ? 24 * (1 - (1 - age / 5) ** 2) : 24]);
  }
  if (name === 'animation') for (let i = 0; i < 3; i++) {
    const time = 36 + 60 * i, age = frame - time;
    let length = 0;
    if (age >= 4 && age < 20) length = 140 * (1 - (1 - (age - 4) / 16) ** 2);
    else if (age >= 20 && age < 38) length = 140;
    else if (age >= 38) length = 140 * (1 - ((age - 38) / 16) ** 2);
    if (age >= 0 && age < 54) rows.push([time, 320, 320, -15 * i, length]);
  }
  return rows.sort(order);
}

async function checkPulseGeometry(page) {
  await page.locator('#opt-zoom').evaluate(e => {
    e.value = '2';
    e.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('#timeline-settings summary').click();
  await page.locator('#tl-ghosts').uncheck();
  await page.locator('#timeline-settings summary').click();
  const cases = [];
  for (let i = 0; i < 3; i++) for (let age = 8; age < 50; age++) {
    const length = expected('animation', 36 + 60 * i + age)[0][4];
    const radius = 100 - length / 2 + 12;
    const phase = 11.25 + 11.25 * (1 - Math.cos(Math.PI * (age - 4) / 48));
    const points = [];
    for (let j = 0; j < 8; j++) {
      const angle = -(j * 45 + phase + i * 15) * Math.PI / 180;
      const x = 320 + radius * Math.cos(angle), y = 320 + radius * Math.sin(angle);
      if (x > 240 && x < 400 && y > 240 && y < 400) points.push([x, y]);
    }
    cases.push({ frame: 36 + 60 * i + age, points });
  }
  const result = await page.evaluate(cases => {
    const debug = window.__tlDebug, canvas = document.querySelector('#cv');
    debug.pick([]);
    const context = canvas.getContext('2d'), missing = [];
    let checked = 0;
    for (const item of cases) {
      debug.seek(item.frame);
      for (const [x, y] of item.points) {
        const pixels = context.getImageData(Math.round(x * 2) - 3, Math.round(y * 2) - 3, 7, 7).data;
        let white = false;
        for (let k = 0; k < pixels.length; k += 4) {
          if (pixels[k] > 230 && pixels[k + 1] > 230 && pixels[k + 2] > 230) white = true;
        }
        checked++;
        if (!white) missing.push([item.frame, x, y]);
      }
    }
    return { checked, missing, width: canvas.width, height: canvas.height };
  }, cases);
  assert.equal(result.width, 1280);
  assert.equal(result.height, 960);
  assert.ok(result.checked > 700, 'Check the eight rendered spokes across all three pulses');
  assert.deepEqual(result.missing, [], 'Rendered bone shafts follow the fixed radius, length and phase tweens');
}

test('tutorial emitter examples retain their firing rules after saving and reimporting', { timeout: 90000 }, async t => {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'uteu-emitter-examples-'));
  await Promise.all(['projects', 'presets'].map(name => fs.mkdir(path.join(root, name))));
  const server = await startServer(path.resolve('src'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.accept());
    await connectLibrary(page, root);
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.waitForFunction(() => !!window.__tlDebug);
    for (const name of names) await t.test(name, async () => {
      const id = 'emitter-' + name;
      const input = path.resolve('examples', id + '.json');
      const source = JSON.parse(await fs.readFile(input, 'utf8'));
      async function load(file) {
        await page.locator('#project-file').setInputFiles(file);
        await page.waitForFunction(id => document.querySelector('#export-name').value === id, id);
      }
      async function checkFrames() {
        const frames = await page.evaluate(total => {
          const frames = [];
          for (let frame = 0; frame <= total; frame++) {
            window.__tlDebug.seek(frame);
            frames.push(window.__tlDebug.activeEmissions.map(bone => {
              const view = window.__tlDebug.view(bone);
              return [bone.time, view.x, view.y, view.angle, view.length];
            }));
          }
          return frames;
        }, source.total);
        for (let frame = 0; frame < frames.length; frame++) {
          const actual = frames[frame].sort(order), wanted = expected(name, frame);
          assert.equal(actual.length, wanted.length, id + ' count at frame ' + frame);
          actual.forEach((row, i) => row.forEach((value, k) => {
            assert.ok(Math.abs(value - wanted[i][k]) < 1e-6,
              id + ' frame ' + frame + ', object ' + i + ', field ' + k);
          }));
        }
      }
      await load(input);
      await checkFrames();
      if (name === 'animation') await checkPulseGeometry(page);
      const code = await page.evaluate(() => window.__tlDebug.export());
      assert.doesNotMatch(code, /NaN|undefined|Infinity|@@|battle_emitter/);
      assert.equal((code.match(/Battle_MakeBone\(/g) || []).length,
        { rain: 1, pinwheel: 4, gates: 2, burst: 9, animation: 0 }[name]);
      if (name === 'rain') {
        assert.match(code, /time - 8/);
        assert.match(code, /% 16 == 0/);
        assert.match(code, /260 \+ _emit_1_0_i \* \(24\)/);
        assert.match(code, /ANIM_TWEEN\.QUAD, ANIM_EASE\.OUT, 0, 18, 6, 0/);
      }
      if (name === 'pinwheel') {
        assert.match(code, /% 18 == 0/);
        assert.match(code, /\[0, 22\.5, 45, 67\.5, 90, 112\.5\]/);
      }
      if (name === 'gates') {
        assert.match(code, /% 48 == 0/);
        assert.match(code, /\[240, 260, 280\]/);
        assert.match(code, /\[360, 380, 400\]/);
      }
      if (name === 'burst') {
        const times = [...code.matchAll(/if \(time == (\d+)\)\s*\{\s*_bone_[^=]+ = Battle_MakeBone/g)].map(match => +match[1]);
        assert.deepEqual(times, [0, 10, 20, 72, 82, 92, 144, 154, 164]);
      }
      if (name === 'animation') {
        assert.equal((code.match(/Makebonecircle\(/g) || []).length, 1);
        assert.match(code, /time - 36/);
        assert.match(code, /% 60 == 0/);
        assert.match(code, /\[0, 15, 30\]/);
        assert.match(code, /Makebonecircle\(8,/);
        assert.match(code, /\.duration = 54/);
        assert.match(code, /"length", ANIM_TWEEN\.QUAD, ANIM_EASE\.OUT, 0, 140, 16, 4/);
        assert.match(code, /"rott", ANIM_TWEEN\.SINE, ANIM_EASE\.IN_OUT, 11\.25, 22\.5, 48, 4/);
        assert.equal(source.presets[0].bones[0].tws.length, 3);
        assert.equal(source.presets[0].bones[0].radiusX, 100);
        assert.equal(source.presets[0].bones[0].radiusY, 100);
        assert.deepEqual(source.presets[0].bones[0].tws.map(track => track.prop), ['length', 'length', 'phase']);
      }
      await page.locator('#quick-save').click();
      const saved = path.join(root, 'projects', id + '.json');
      let data;
      for (let attempt = 0; attempt < 100; attempt++) {
        try { data = JSON.parse(await fs.readFile(saved, 'utf8')); break; }
        catch { await page.waitForTimeout(20); }
      }
      assert.ok(data, 'Project was saved');
      assert.equal(data.presets.length, source.presets.length);
      assert.equal(data.bones.length, 1);
      await page.locator('#export-name').fill('awaiting-reimport');
      await load(saved);
      await checkFrames();
      if (name === 'animation') await checkPulseGeometry(page);
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
    assert.equal(path.dirname(path.resolve(root)), path.resolve(tmpdir()));
    assert.ok(path.basename(root).startsWith('uteu-emitter-examples-'));
    await fs.rm(root, { recursive: true, force: true });
  }
});
