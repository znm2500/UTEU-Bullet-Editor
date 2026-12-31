const assert = require('node:assert/strict');
const { mkdir, mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { dirname, join, resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { startServer, connectLibrary } = require('./harness.cjs');

const languages = ['en', 'ru', 'ja', 'ko', 'zh-CN'];
const board = { x: 320, y: 320, angle: 0, up: 65, down: 65, left: 65, right: 65, tws: [] };
const bone = (id, extra = {}) => ({ id, kind: 'normal', x: 100, y: 100, angle: 90, rotate: 0,
  hspeed: 0, vspeed: 0, time: 0, duration: 60, length: 60, type: 0, out: false, tws: [], ...extra });
const project = bones => ({ editor: 'BoneEditor_Animora', version: 1, board, bones, presets: [], nextId: 100, total: 120 });
const executable = code => code.split('\n').filter(line => !line.trimStart().startsWith('//')).join('\n');
const translated = (catalog, text, values = {}) => (catalog[text] || text).replace(
  /\{([A-Za-z][A-Za-z0-9_]*)\}/g, (match, key) => Object.hasOwn(values, key) ? String(values[key]) : match);

test('message interpolation preserves literal values and unknown placeholders', async () => {
  const { msg } = await import('../src/i18n.js');
  const name = '中文_$&_$1_{id}_{name}.json';
  assert.equal(msg('无效的文件名 {name}', { name }), '无效的文件名 ' + name);
  assert.equal(msg('{x}/{x}/{missing}', { x: 0 }), '0/0/{missing}');
  assert.equal(msg('{name}', Object.create({ name: 'inherited' })), '{name}');
  assert.equal(msg('  无效的文件名 {name}  ', { name }), '  无效的文件名 ' + name + '  ');
});

test('native error templates have translations and CSS contains no fixed Chinese content', async () => {
  const templates = new Set();
  for (const name of ['library.rs', 'package.rs', 'main.rs']) {
    const source = (await readFile(resolve(__dirname, '../src-tauri/src', name), 'utf8')).split('#[cfg(test)]')[0];
    for (const match of source.matchAll(/(?:Err\(|ok_or\(|format!\()\s*"([^"\n]*\p{Script=Han}[^"\n]*)"/gu)) templates.add(match[1]);
  }
  assert.ok(templates.has('无效的文件名 {name}'));
  assert.ok(templates.has('无效的弹幕贴图'));
  for (const lang of languages.filter(lang => lang !== 'zh-CN')) {
    const { default: catalog } = await import('../src/' + lang + '.js');
    for (const text of templates) assert.ok(Object.hasOwn(catalog, text), lang + ' ' + text);
  }
  for (const name of ['base.css', 'pixel.css', 'wave.css', 'curves.css']) {
    const css = await readFile(resolve(__dirname, '../src', name), 'utf8');
    assert.doesNotMatch(css, /content\s*:\s*['"][^'"\r\n]*\p{Script=Han}/u, name);
  }
});

test('editor i18n covers empty states, preset bindings, errors and generated comments', async t => {
  const library = await mkdtemp(join(tmpdir(), 'uteu-i18n-test-'));
  for (const folder of ['projects', 'presets']) await mkdir(join(library, folder));
  const server = await startServer(resolve(__dirname, '../src'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  const catalogs = { 'zh-CN': {} }, errors = [];
  for (const lang of languages.filter(lang => lang !== 'zh-CN')) catalogs[lang] = (await import('../src/' + lang + '.js')).default;
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    assert.equal(dirname(library), tmpdir());
    await rm(library, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  });
  async function open(data, lang = 'en') {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
    page.setDefaultTimeout(6000);
    page.on('pageerror', error => errors.push(error.message));
    await connectLibrary(page, library);
    await page.addInitScript(({ data, lang }) => {
      localStorage.setItem('uteu_locale', lang);
      if (data) localStorage.setItem('uteu_v1', JSON.stringify(data));
      const invoke = window.__TAURI__.core.invoke;
      window.__TAURI__.core.invoke = (command, args) => {
        const failure = window.__nativeFailure;
        return failure ? Promise.reject(failure.asError ? new Error(failure.text) : failure.text) : invoke(command, args);
      };
    }, { data, lang });
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.waitForFunction(() => window.__tlDebug);
    return page;
  }
  async function change(page, lang) {
    const menu = page.locator('#toolbar > .toolbar-menu > summary');
    await menu.click();
    await page.locator('#opt-language').selectOption(lang);
    if (await page.locator('#opt-language').isVisible()) await menu.click();
  }

  await t.test('static HTML labels and translatable attributes have catalog entries', async () => {
    const page = await browser.newPage();
    try {
      const html = await readFile(resolve(__dirname, '../src/index.html'), 'utf8');
      const sources = await page.evaluate(html => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const text = [], walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          if (!walker.currentNode.parentElement.closest('script,style,textarea,[translate=no],#opt-language')) text.push(walker.currentNode.data);
        }
        for (const element of doc.querySelectorAll('[title],[aria-label],[placeholder],[alt],[data-empty]')) {
          for (const attr of ['title', 'aria-label', 'placeholder', 'alt', 'data-empty']) text.push(element.getAttribute(attr) || '');
        }
        return [...new Set(text.map(value => value.trim()).filter(value => /\p{Script=Han}/u.test(value)))];
      }, html);
      assert.ok(sources.includes('暂无额外缓动'));
      for (const lang of languages.filter(lang => lang !== 'zh-CN')) {
        for (const text of sources) assert.ok(Object.hasOwn(catalogs[lang], text), lang + ' ' + text);
      }
    } finally { await page.close(); }
  });

  await t.test('empty tween text translates on startup, live switches and reload', async () => {
    const page = await open(project([bone(1, { name: '编排' })]));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('[data-inspector=tweens]').click();
      for (const lang of [...languages, 'en']) {
        await change(page, lang);
        const empty = page.locator('#twq-list');
        assert.equal(await empty.getAttribute('data-empty'), translated(catalogs[lang], '暂无额外缓动'));
        assert.equal(await empty.evaluate(el => JSON.parse(getComputedStyle(el, '::after').content)), translated(catalogs[lang], '暂无额外缓动'));
        assert.equal(await page.evaluate(() => window.__tlDebug.state.bones[0].name), '编排');
      }
      await page.locator('#btn-twq-add').click();
      assert.notEqual(await page.locator('#twq-list').evaluate(el => getComputedStyle(el, '::after').content), JSON.stringify(catalogs.en['暂无额外缓动']));
      await page.locator('#twq-list .twq-row .twq-del').click();
      assert.equal(await page.locator('#twq-list').evaluate(el => JSON.parse(getComputedStyle(el, '::after').content)), catalogs.en['暂无额外缓动']);
      // A new page uses the saved preference without the initialization override.
      await change(page, 'ru');
      const freshContext = await browser.newContext({ storageState: await page.context().storageState() });
      const fresh = await freshContext.newPage();
      await fresh.goto(page.url());
      await fresh.waitForFunction(() => window.__tlDebug);
      assert.equal(await fresh.locator('#twq-list').getAttribute('data-empty'), catalogs.ru['暂无额外缓动']);
      await fresh.reload();
      await fresh.waitForFunction(() => window.__tlDebug);
      assert.equal(await fresh.locator('#twq-list').getAttribute('data-empty'), catalogs.ru['暂无额外缓动']);
      await freshContext.close();
    } finally { await page.close(); }
  });

  await t.test('preset sequence fields translate and user-defined labels remain unchanged', async () => {
    const data = JSON.parse(await readFile(resolve(__dirname, '../examples/preset-placement.json'), 'utf8'));
    const sequence = JSON.parse(await readFile(resolve(__dirname, '../examples/sequence.json'), 'utf8'));
    data.presets[0].bones[0].repeatEffect = sequence.bones[1].repeatEffect;
    const page = await open(data);
    try {
      await page.locator('#tab-presets').click();
      await page.locator('#preset-bindings').evaluate(el => { el.open = true; });
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('uteu_v1') || '{}').camera);
      const before = await page.evaluate(() => [JSON.stringify(window.__tlDebug.state), localStorage.getItem('uteu_v1')]);
      for (const lang of [...languages, 'en']) {
        await change(page, lang);
        const option = page.locator('#preset-parameter-bindings select[data-field=path]').first().locator('option[value="repeatEffect.sequence.count"]');
        assert.equal(await option.textContent(), translated(catalogs[lang], '编排') + ' · count [repeatEffect.sequence.count]');
        assert.equal(await page.locator('#preset-parameters-name').textContent(), data.presets[0].name);
        assert.equal(await page.locator('#preset-parameter-definitions [data-field=label]').first().inputValue(), data.presets[0].customParameters[0].label);
        assert.deepEqual(await page.evaluate(() => [JSON.stringify(window.__tlDebug.state), localStorage.getItem('uteu_v1')]), before);
      }
    } finally { await page.close(); }
  });

  await t.test('native and emitter errors translate while names and identifiers retain literal text', async () => {
    const page = await open(project([]));
    try {
      for (const lang of languages) {
        await change(page, lang);
        for (const asError of [false, true]) {
          for (const text of ['无法使用此项目库目录', '未找到目标目录', '无效的弹幕贴图', '文件超过 32 MiB', 'Unknown OS error 5']) {
            const actual = await page.evaluate(async failure => {
              window.__nativeFailure = failure;
              try { await (await import('./desktop.js')).desktop.openLibrary(); }
              catch (error) { return error.message; }
              finally { window.__nativeFailure = null; }
            }, { text, asError });
            assert.equal(actual, translated(catalogs[lang], text), lang + ' ' + text);
          }
          const name = '中文_$&_$1_{id}_{name}?.json';
          const actual = await page.evaluate(async failure => {
            window.__nativeFailure = failure;
            try { await (await import('./desktop.js')).desktop.openLibrary(); }
            catch (error) { return error.message; }
            finally { window.__nativeFailure = null; }
          }, { text: '无效的文件名 ' + name, asError });
          assert.equal(actual, translated(catalogs[lang], '无效的文件名 {name}', { name }));
        }
        const emitterError = await page.evaluate(async () => {
          const { periodicGml } = await import('./emitter.js');
          const plan = { count: 2, skip: new Set(), linear: true, emitter: { id: 42 }, make: i => ({ bone: { i } }) };
          try { periodicGml(plan, b => b.i ? 'second' : 'first', String, 120); }
          catch (error) { return error.message; }
        });
        assert.equal(emitterError, translated(catalogs[lang], '发射参数结构发生变化 #{id}', { id: 42 }));
      }
    } finally { await page.close(); }
  });

  await t.test('GML and package comments translate without changing executable code or project data', async () => {
    const page = await open(project([
      bone(1, { mods: [{ kind: 'formula', prop: 'length', expr: 'sin(t * 0.1) * 10' }] }),
      bone(2, { kind: 'texture', gmlAsset: 'spr_i18n_texture', scaleX: 1, scaleY: 1 }),
      bone(3, { kind: 'bullet', assetName: 'spr_i18n_bullet.png', gmlAsset: 'spr_i18n_bullet', scaleX: 1, scaleY: 1 })
    ]));
    try {
      const before = await page.evaluate(() => JSON.stringify(window.__tlDebug.state));
      let baselineCode, baselinePackage;
      for (const lang of [...languages, 'en']) {
        await change(page, lang);
        const code = await page.evaluate(() => window.__tlDebug.export());
        assert.ok(code.includes(translated(catalogs[lang], 'UTEU-Bullet Editor · 640×480 · Step 片段')));
        assert.ok(code.includes(translated(catalogs[lang], '战斗框初始化')));
        assert.ok(code.includes(translated(catalogs[lang], '中心 ({x}, {y})，半宽 {left}/{right}，半高 {up}/{down}', board)));
        assert.ok(code.includes(translated(catalogs[lang], '随机调制与随机函数在预览和实机中各自采样。')));
        assert.ok(code.includes(translated(catalogs[lang], '请先导入同名精灵 {names}（中心原点），或使用 YYMPS。', { names: 'spr_i18n_bullet' })));
        assert.ok(code.includes(translated(catalogs[lang], '贴图需要先从 .yymps 导入 {name}。', { name: 'obj_uteu_bone_layout_texture' })));
        assert.doesNotMatch(code, /\{(?:name|names|total|x|y|left|right|up|down)\}/);
        if (lang === 'en' || lang === 'ru') assert.doesNotMatch(code, /\p{Script=Han}/u);
        baselineCode ??= executable(code);
        assert.equal(executable(code), baselineCode);
        const source = await page.evaluate(async ({ board }) => {
          return (await import('./uteu.js')).createPackage('i18n', { board, body: 'if (time == 0) battle_board.x = 320;',
            total: 120, media: [] }, true).source;
        }, { board });
        assert.ok(source.includes(translated(catalogs[lang], 'Undertale Engine Ultra · {total} 帧', { total: 120 })));
        assert.ok(source.includes(translated(catalogs[lang], '在 battle_turn 子对象的 Step 中使用以下逻辑帧循环，替换原有的 event_inherited()。')));
        if (lang === 'en' || lang === 'ru') assert.doesNotMatch(source, /\p{Script=Han}/u);
        baselinePackage ??= executable(source);
        assert.equal(executable(source), baselinePackage);
        assert.equal(await page.evaluate(() => JSON.stringify(window.__tlDebug.state)), before);
      }
    } finally { await page.close(); }
  });
});
