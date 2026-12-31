// Capture the real preset UI without changing example projects or guide text.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { startServer, connectLibrary } = require('../tests/harness.cjs');

const names = {
  '参数骨列': ['Parameter row', 'Ряд костей'],
  '教程': ['Tutorial', 'Учебник'],
  '间距': ['Spacing', 'Шаг'],
  '骨头长度': ['Bone length', 'Длина кости'],
  '摆动幅度': ['Sway amplitude', 'Амплитуда качания'],
  'A 原方向': ['A · Original', 'A · Исходный вид'],
  'B 水平镜像': ['B · Horizontal mirror', 'B · Отражение по горизонтали'],
  'C 旋转 37°': ['C · Rotation 37°', 'C · Поворот 37°'],
  '振幅带动空隙': ['Animated gap', 'Анимация зазора'],
  '振幅': ['Amplitude', 'Амплитуда'],
  '波浪骨': ['Wave bones', 'Волна костей'],
  '空隙中心偏移': ['Gap center offset', 'Смещение центра зазора'],
  '空隙宽度': ['Gap width', 'Ширина зазора']
};
function localize(data, language) {
  if (language === 'zh-CN') return structuredClone(data);
  const index = language === 'en' ? 0 : 1;
  const copy = structuredClone(data);
  function walk(value) {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (['name', 'label', 'group'].includes(key) && typeof item === 'string' && /\p{Script=Han}/u.test(item)) {
        if (names[item]) value[key] = names[item][index];
        else {
          const match = /^(骨列|上排|下排) (\d+)$/.exec(item);
          assert.ok(match, 'Untranslated example label ' + item);
          value[key] = ({ '骨列': ['Bone', 'Кость'], '上排': ['Upper row', 'Верхний ряд'],
            '下排': ['Lower row', 'Нижний ряд'] })[match[1]][index] + ' ' + match[2];
        }
      } else walk(item);
    }
  }
  walk(copy);
  return copy;
}

async function main() {
  const root = path.resolve(__dirname, '..');
  const library = await fs.mkdtemp(path.join(tmpdir(), 'uteu-guide-locales-'));
  const output = path.join(root, 'tmp', 'tutorial-locales');
  await fs.mkdir(output, { recursive: true });
  await Promise.all(['projects', 'presets'].map(name => fs.mkdir(path.join(library, name))));
  const guidePath = path.join(root, 'docs/tutorial.html');
  const original = await fs.readFile(guidePath, 'utf8');
  const pattern = /(<script[^>]*id="images"[^>]*>)([\s\S]*?)(<\/script>)/;
  const images = JSON.parse(original.match(pattern)[2]);
  const server = await startServer(path.join(root, 'src'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  const captures = [], errors = [];
  try {
    const languages = process.argv.includes('--include-chinese') ? ['zh-CN', 'en', 'ru'] : ['en', 'ru'];
    const requestedLanguage = process.argv.find(arg => arg.startsWith('--language='))?.split('=')[1];
    for (const language of languages.filter(code => !requestedLanguage || code === requestedLanguage)) {
      const suffix = language === 'zh-CN' ? '' : '-' + language;
      const page = await browser.newPage({ viewport: { width: 1560, height: 1200 } });
      page.on('pageerror', error => errors.push(error.message));
      page.on('dialog', dialog => dialog.accept());
      await page.addInitScript(code => localStorage.setItem('uteu_locale', code), language);
      await connectLibrary(page, library);
      await page.goto('http://127.0.0.1:' + server.address().port + '/');
      await page.waitForFunction(() => window.__tlDebug);
      await page.evaluate(() => document.fonts.ready);
      async function load(name) {
        const source = JSON.parse(await fs.readFile(path.join(root, 'examples', name + '.json'), 'utf8'));
        await page.locator('#project-file').setInputFiles({ name: name + '.json', mimeType: 'application/json',
          buffer: Buffer.from(JSON.stringify(localize(source, language))) });
        await page.waitForFunction(name => document.querySelector('#export-name').value === name, name);
      }
      async function audit(selector) {
        if (language === 'zh-CN') return;
        const untranslated = await page.locator(selector).evaluate(element => {
          const strings = [];
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const node = walker.currentNode;
            if (node.parentElement.checkVisibility()) strings.push(node.textContent);
          }
          for (const control of element.querySelectorAll('input,textarea,select')) {
            if (!control.checkVisibility()) continue;
            strings.push(control.value);
            if (control.options) strings.push(...Array.from(control.options, option => option.textContent));
          }
          return strings.filter(value => /\p{Script=Han}/u.test(value));
        });
        assert.deepEqual(untranslated, [], language + ' ' + selector);
      }
      async function capture(key, filename, selector, endSelector) {
        await audit(selector || 'body');
        await page.mouse.move(0, 0);
        const png = path.join(output, filename + suffix + '.png');
        await (selector ? page.locator(selector) : page).screenshot({ path: png });
        if (endSelector) {
          const height = await page.evaluate(({ selector, endSelector }) => Math.ceil(
            document.querySelector(endSelector).getBoundingClientRect().bottom -
            document.querySelector(selector).getBoundingClientRect().top + 12), { selector, endSelector });
          execFileSync('python', ['-c',
            'from PIL import Image; import sys; im=Image.open(sys.argv[1]); im.crop((0,0,im.width,min(im.height,int(sys.argv[2])))).save(sys.argv[1])', png, String(height)]);
        }
        if (!key) return;
        const webp = path.join(root, 'docs/tutorial', filename + suffix + '.webp');
        const size = JSON.parse(execFileSync('python', ['-c',
          'from PIL import Image; import sys,json; im=Image.open(sys.argv[1]).convert("RGB"); im.save(sys.argv[2],lossless=True,method=6); print(json.dumps(im.size))', png, webp], { encoding: 'utf8' }));
        images[key + suffix] = [...size, (await fs.readFile(webp)).toString('base64')];
        captures.push({ key, language, file: path.relative(root, webp), selector: selector || 'viewport' });
      }
      const properties = () => page.locator('[data-inspector=properties]').click();
      const top = () => page.locator('.inspector-body').evaluate(element => { element.scrollTop = 0; });
      async function seek(frame, ids) {
        await page.evaluate(ids => window.__tlDebug.pick(ids), ids);
        await page.locator('#tl-goto').fill(String(frame));
        await page.locator('#tl-goto').press('Enter');
        await page.locator('#tl-goto').blur();
      }
      await load('preset-placement');
      await seek(90, [3]);
      await properties();
      await top();
      await page.locator('.preset-placement').evaluate(element => { element.open = false; });
      await capture('presetWorkspace', 'preset-workspace');
      await page.setViewportSize({ width: 1560, height: 1450 });
      await page.locator('.preset-placement').evaluate(element => { element.open = true; });
      await capture('presetSidebar', 'preset-sidebar', '#preset-panel');
      if (process.argv.includes('--panel-only')) {
        await page.close();
        continue;
      }
      await page.locator('#preset-manage').click();
      await capture('presetManager', 'preset-manager', '#preset-manager');
      await page.locator('#preset-manager').press('Escape');
      await top();
      await capture(null, 'preset-instance-values', '#panel');
      await page.locator('#i-angle').scrollIntoViewIfNeeded();
      await capture(null, 'preset-instance-transform', '#panel');
      const parts = ['preset-instance-values', 'preset-instance-transform'].map(name =>
        path.join(output, name + suffix + '.png'));
      const combined = path.join(root, 'docs/tutorial', 'preset-instance' + suffix + '.webp');
      const size = JSON.parse(execFileSync('python', ['-c',
        'from PIL import Image; import sys,json; ims=[Image.open(p).convert("RGB") for p in sys.argv[2:]]; out=Image.new("RGB",(sum(i.width for i in ims)+12,max(i.height for i in ims)),"black"); out.paste(ims[0],(0,0)); out.paste(ims[1],(ims[0].width+12,0)); out.save(sys.argv[1],lossless=True,method=6); print(json.dumps(out.size))', combined, ...parts], { encoding: 'utf8' }));
      images['presetInstance' + suffix] = [...size, (await fs.readFile(combined)).toString('base64')];
      captures.push({ key: 'presetInstance', language, file: path.relative(root, combined), selector: '#panel, two scroll positions' });
      await page.setViewportSize({ width: 1560, height: 2200 });
      await page.locator('#tab-presets').click();
      await page.locator('#preset-bindings').evaluate(element => { element.open = true; });
      await page.locator('.preset-parameter-row details').first().evaluate(element => { element.open = true; });
      await top();
      await capture('presetDefinitions', 'preset-author-definitions', '#panel', '#preset-parameter-add');
      await page.locator('#preset-bindings').evaluate(element => element.scrollIntoView({ block: 'start' }));
      await capture('presetBindings', 'preset-author-bindings', '#panel', '#preset-binding-add');
      await page.locator('#tab-scene').click();
      await load('preset-parameters-animation');
      await seek(75, [101]);
      await page.locator('[data-inspector=mods]').click();
      await page.locator('#modq-list [data-mod-id="2"] summary').click();
      await page.setViewportSize({ width: 1560, height: 3000 });
      await capture('presetMod', 'preset-mod', '#panel', '#mod-form');
      await page.close();
    }
    assert.deepEqual(errors, []);
    const current = await fs.readFile(guidePath, 'utf8');
    assert.equal(current, original, 'The guide changed during capture. Rerun against the updated file.');
    await fs.writeFile(guidePath, original.replace(pattern, (_, open, old, close) =>
      open + '\n' + JSON.stringify(images, null, 1) + '\n' + close));
    await fs.writeFile(path.join(output, 'captures.json'), JSON.stringify(captures, null, 2));
      console.log('Updated preset screenshots. Captured translated UI text and example labels passed the language audit.');
  } finally {
    await browser.close();
    server.close();
    assert.equal(path.dirname(library), tmpdir());
    await fs.rm(library, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
