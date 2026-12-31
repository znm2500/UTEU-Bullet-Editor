// Measure synchronous seek + preview + timeline drawing in an isolated Chrome page.
// Timings are diagnostic, never pass/fail thresholds or estimates of desktop FPS.
const { resolve } = require('node:path');
const { chromium } = require('playwright');
const { startServer } = require('../tests/harness.cjs');
const sample = require('../examples/curves.json');

const bone = (i, props) => ({ ...sample.bones[1], id: i + 1, name: '', tws: [], ...props });
const velocity = { ...sample.bones[2].tws[0], prop: 'hspeed', from: 0, to: 0.03, dur: 4000, delay: 0 };
const moving = distinct => Array.from({ length: 24 }, (_, i) => bone(i, {
  x: 190 + i % 6 * 32, y: 220 + Math.floor(i / 6) * 42, duration: 4000,
  tws: [{ ...velocity, to: velocity.to + (distinct ? i * 0.0001 : 0) }]
}));
const scenarios = [
  { name: 'sameVelocity', target: 3600, bones: moving(false) },
  { name: 'distinctVelocity', target: 3600, bones: moving(true) },
  { name: 'tracks', target: 1, bones: Array.from({ length: 1000 }, (_, i) => bone(i, {
    x: 180 + i % 28 * 10, y: 190 + 8 * Math.floor(i / 28), length: 6, duration: 100
  })) }
];

async function benchmark(browser, url, { name, target, bones }) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 936 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', dialog => {
    if (dialog.type() !== 'confirm') errors.push(dialog.message());
    return dialog.accept();
  });
  try {
    await page.goto(url);
    await page.waitForFunction(() => !!window.__tlDebug);
    const data = { ...sample, bones, total: 4100, nextId: bones.length + 1 };
    await page.locator('#project-file').setInputFiles({ name: name + '.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)) });
    await page.waitForFunction(name => document.querySelector('#export-name').value === name, name);
    const result = await page.evaluate(async ({ name, target }) => {
      await document.fonts.ready;
      const d = window.__tlDebug, cv = document.querySelector('#tl-cv');
      if (name === 'tracks') d.pick([1]);
      d.onlySel(false);
      const measure = fn => {
        const start = performance.now();
        fn();
        return performance.now() - start;
      };
      const median = (count, fn) => {
        const times = Array.from({ length: count }, (_, i) => measure(() => fn(i))).sort((a, b) => a - b);
        return +times[Math.floor(count / 2)].toFixed(2);
      };
      d.seek(0);
      const report = { firstSeekMs: +measure(() => d.seek(target)).toFixed(2),
        medianNextMs: median(11, i => d.seek(target + i + 1)),
        canvas: cv.width + 'x' + cv.height, viewportHeight: document.querySelector('#tl-scroll').clientHeight,
        lastObjectX: d.view(d.state.bones.at(-1)).x };
      if (name === 'tracks') {
        const first = d.state.bones[0], y = first.y;
        report.medianNudgeMs = median(7, i => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: i % 2 ? 'ArrowUp' : 'ArrowDown' }));
          cv.getBoundingClientRect();
        });
        if (first.y !== y + 1) throw Error('The nudge did not reach the selected object');
        report.medianSelectMs = median(7, i => { d.pick([i + 2]); cv.getBoundingClientRect(); });
      }
      return report;
    }, { name, target });
    if (errors.length) throw Error(errors.join('\n'));
    return { name, objects: bones.length, target, ...result };
  } finally { await page.close(); }
}

async function main() {
  const source = process.argv[2] ? resolve(process.argv[2]) : resolve(__dirname, '../src');
  const server = await startServer(source);
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    const results = [];
    for (const scenario of scenarios) results.push(await benchmark(browser, url, scenario));
    console.log(JSON.stringify({ chrome: browser.version(), results }, null, 2));
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
