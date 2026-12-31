// Capture the editor itself and embed the same example and images in the offline guide.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const { startServer, connectLibrary } = require('../tests/harness.cjs');
(async () => {
  const root = path.resolve(__dirname, '..');
  const library = await fs.mkdtemp(path.join(tmpdir(), 'uteu-sequence-guide-'));
  await Promise.all(['projects', 'presets'].map(folder => fs.mkdir(path.join(library, folder))));
  const server = await startServer(path.join(root, 'src'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  const guidePath = path.join(root, 'docs/tutorial.html');
  const original = await fs.readFile(guidePath, 'utf8');
  const imagePattern = /(<script[^>]*id="images"[^>]*>)([\s\S]*?)(<\/script>)/;
  const filePattern = /(<script[^>]*id="examples-data"[^>]*>)([\s\S]*?)(<\/script>)/;
  const images = JSON.parse(original.match(imagePattern)[2]);
  const files = JSON.parse(original.match(filePattern)[2]);
  const jobs = [
    { key: 'sequenceTweenSteps', slug: 'sequence-tweens', example: 'sequence-tween-increments.json', count: 5, controls: '#sq-tweens .sq-tween' },
    { key: 'sequenceLayoutRules', slug: 'sequence-rules', example: 'sequence-layout-rules.json', count: 10, controls: '#sq-rules, #sq-tweens .sq-tween' }
  ];
  const errors = [];
  try {
    for (const job of jobs) {
      const example = JSON.parse(await fs.readFile(path.join(root, 'examples', job.example), 'utf8'));
      for (const language of ['zh-CN', 'en', 'ru']) {
        const suffix = language === 'zh-CN' ? '' : '-' + language;
        const page = await browser.newPage({ viewport: { width: 1600, height: 2100 } });
        page.on('pageerror', error => errors.push(error.message));
        await connectLibrary(page, library);
        await page.addInitScript(({ language, example }) => {
          localStorage.setItem('uteu_locale', language);
          localStorage.setItem('uteu_v1', JSON.stringify(example));
        }, { language, example });
        await page.goto('http://127.0.0.1:' + server.address().port + '/');
        await page.waitForFunction(count => window.__tlDebug?.sequenceChildren.length === count, job.count);
        await page.evaluate(() => window.__tlDebug.pick([1]));
        await page.locator('#btn-batch').click();
        await page.evaluate(() => document.fonts.ready);
        await page.locator('#sq-seek').fill('30');
        const cards = page.locator(job.controls);
        const captures = [];
        for (let index = 0; index < await cards.count(); index++) {
          const card = cards.nth(index);
          await card.scrollIntoViewIfNeeded();
          const capture = path.join(root, 'tmp/' + job.slug + '-card' + suffix + '-' + index + '.png');
          await card.screenshot({ path: capture });
          captures.push(capture);
        }
        const png = path.join(root, 'tmp/' + job.slug + suffix + '.png');
        const webp = path.join(root, 'docs/tutorial/' + job.slug + suffix + '.webp');
        const size = JSON.parse(execFileSync('python', ['-c',
          'from PIL import Image; import sys,json; cards=[Image.open(p).convert("RGB") for p in sys.argv[3:]]; im=Image.new("RGB",(max(c.width for c in cards),sum(c.height for c in cards)+8*(len(cards)-1))); y=0\nfor c in cards: im.paste(c,(0,y)); y+=c.height+8\nim.save(sys.argv[1]); im.save(sys.argv[2],lossless=True,method=6); print(json.dumps(im.size))',
          png, webp, ...captures], { encoding: 'utf8' }));
        images[job.key + suffix] = [...size, (await fs.readFile(webp)).toString('base64')];
        await page.close();
      }
      files[job.key] = { name: job.example, chapter: 'batch-animation', json: example };
    }
    assert.deepEqual(errors, []);
    assert.equal(await fs.readFile(guidePath, 'utf8'), original, 'Guide changed during capture. Rerun.');
    const update = (pattern, value, content) => content.replace(pattern, (_, open, old, close) =>
      open + String.fromCharCode(10) + JSON.stringify(value, null, 1) + String.fromCharCode(10) + close);
    await fs.writeFile(guidePath, update(filePattern, files, update(imagePattern, images, original)));
    console.log('Captured real Chinese, English and Russian rule/tween controls and embedded both runnable examples.');
  } finally {
    await browser.close(); server.close();
    assert.equal(path.dirname(library), tmpdir());
    await fs.rm(library, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
