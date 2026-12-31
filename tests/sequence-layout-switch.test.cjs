const assert = require('node:assert/strict');
const { mkdir, mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { startServer, connectLibrary } = require('./harness.cjs');

const layoutProps = {
  linear: ['spacingX', 'spacingY', 'angle'],
  grid: ['spacingX', 'spacingY', 'columns', 'angle'],
  radial: ['radius', 'startAngle', 'sweep', 'angle']
};
const labels = { spacingX: '水平间距', spacingY: '垂直间距', columns: '列数',
  radius: '半径', startAngle: '起始角', sweep: '张角', angle: '角度增量' };
const tween = (prop, to = 'base + 10') => ({ prop, from: '', to, delay: '2', dur: '24', type: 'LINEAR', ease: 'IN',
  increments: { to: { mode: 'step', value: 3 } } });
const rows = page => page.locator('#sq-tweens .sq-tween');
const row = (page, prop) => page.locator('#sq-tweens .sq-tween[data-key="' + prop + '"]');
const rowKeys = page => rows(page).evaluateAll(items => items.map(item => item.dataset.key));
const ruleRow = (page, key) => page.locator('#sq-rules .sq-rule[data-key="' + key + '"]');
const ruleKeys = page => page.locator('#sq-rules > .sq-rule').evaluateAll(items => items.map(item => item.dataset.key));
const layoutOptions = (page, menu) => page.locator('#sq-' + menu + ' optgroup').last().locator('option')
  .evaluateAll(items => items.map(item => ({ value: item.value, label: item.label })));
const snapshot = page => page.evaluate(() => ({
  state: structuredClone(window.__tlDebug.state),
  saved: localStorage.getItem('uteu_v1')
}));
const formSnapshot = page => page.locator('#sq-form').evaluate(form => ({
  markup: form.innerHTML,
  fields: [...form.querySelectorAll('input,select,button')].map(field => ({
    id: field.id, name: field.name, value: field.value, checked: field.checked,
    disabled: field.disabled, hidden: field.hidden
  }))
}));

test('sequence layout switching confirms deletion in the editor draft', async t => {
  const { sequenceDefaults } = await import('../src/sequence.js');
  const root = await mkdtemp(join(tmpdir(), 'uteu-sequence-layout-switch-'));
  await Promise.all(['projects', 'presets'].map(folder => mkdir(join(root, folder))));
  const server = await startServer(resolve(__dirname, '../src'));
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  t.after(async () => {
    await browser.close(); server.close();
    await rm(root, { recursive: true, force: true });
  });

  async function open(layout, accept = true, props = layoutProps[layout], { ruleProps = [], locale = 'zh-CN' } = {}) {
    const sequence = { ...sequenceDefaults, layout, index: 0, count: 3, columns: 2, spacingX: 25,
      spacingY: layout === 'linear' ? 0 : 14, angle: 5, radius: 70, startAngle: 15, sweep: 270,
      orient: layout === 'radial', rules: [{ key: 'length', mode: 'step', expr: '7' },
        ...ruleProps.map(prop => ({ key: 'sequence.' + prop, mode: 'formula', expr: 'base + i' }))],
      tweens: [tween('x'), ...props.map(prop => tween('sequence.' + prop)), tween('y', 'base + 15')] };
    const bone = { id: 1, kind: 'normal', x: 100, y: 300, angle: 90, rotate: 0,
      hspeed: 0, vspeed: 0, time: 0, duration: 60, length: 40, type: 0, out: false,
      tws: [{ prop: 'x', from: 100, to: 120, delay: 0, dur: 20, type: 'SINE', ease: 'OUT' },
        { prop: 'y', from: 300, to: 310, delay: 0, dur: 20, type: 'LINEAR', ease: 'IN' }],
      repeatEffect: { sequence, loopCount: 3 } };
    const project = { editor: 'BoneEditor_Animora', version: 1,
      board: { x: 320, y: 320, up: 65, down: 65, left: 65, right: 65, tws: [] },
      bones: [bone], presets: [], nextId: 100, total: 240, timeUnit: 'frames' };
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(6000);
    const dialogs = [];
    page.on('dialog', dialog => {
      dialogs.push({ type: dialog.type(), message: dialog.message() });
      return accept ? dialog.accept() : dialog.dismiss();
    });
    await connectLibrary(page, root);
    await page.addInitScript(({ data, locale }) => {
      localStorage.setItem('uteu_locale', locale);
      if (!localStorage.getItem('uteu_v1')) localStorage.setItem('uteu_v1', JSON.stringify(data));
    }, { data: project, locale });
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.waitForFunction(() => window.__tlDebug);
    // Let the editor finish its initial migration save before checking draft isolation.
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('uteu_v1')).camera?.kind === 'camera');
    await page.evaluate(() => window.__tlDebug.pick([1]));
    await page.locator('#seq-edit').click();
    assert.ok(await page.locator('#sq-apply').isEnabled());
    return { page, dialogs };
  }

  function assertPrompt(dialogs, props) {
    assert.deepEqual(dialogs, [{ type: 'confirm', message:
      '切换排列将删除以下编排属性缓动：\n' + props.map(prop => labels[prop]).join('\n') + '\n\n是否继续？' }]);
    assert.doesNotMatch(dialogs[0].message, /sequence[.]/);
  }

  function assertSettingsPrompt(dialogs, rules, tweens = []) {
    const items = '属性规则:\n' + rules.map(prop => labels[prop]).join('\n') +
      (tweens.length ? '\n\n缓动:\n' + tweens.map(prop => labels[prop]).join('\n') : '');
    assert.deepEqual(dialogs, [{ type: 'confirm', message: '切换排列将删除以下编排设置：\n' + items + '\n\n是否继续？' }]);
    assert.doesNotMatch(dialogs[0].message, /sequence[.]/);
  }

  async function reloadEditor(page) {
    await page.reload();
    await page.waitForFunction(() => window.__tlDebug);
    await page.evaluate(() => window.__tlDebug.pick([1]));
    await page.locator('#seq-edit').click();
    assert.ok(await page.locator('#sq-apply').isEnabled());
  }

  for (const from of Object.keys(layoutProps)) {
    for (const to of Object.keys(layoutProps).filter(layout => layout !== from)) {
      await t.test('accept ' + from + ' -> ' + to + ': remove all layout tracks and keep object tracks and rules', async () => {
        const { page, dialogs } = await open(from);
        try {
          const before = await snapshot(page);
          const original = before.state.bones[0];
          await page.locator('#sq-layout').selectOption(to);
          assertPrompt(dialogs, layoutProps[from]);
          assert.equal(await page.locator('#sq-layout').inputValue(), to);
          assert.deepEqual(await rowKeys(page), ['x', 'y']);
          assert.ok(await page.locator('#sq-bake').isEnabled());
          assert.deepEqual(await snapshot(page), before, 'Switching must only change the draft');
          assert.equal(await page.locator('#sq-columns').isVisible(), to === 'grid');
          assert.equal(await page.locator('#sq-radius').isVisible(), to === 'radial');
          assert.equal(await page.locator('#sq-spacingX').isVisible(), to !== 'radial');
          if (from === 'linear' && to === 'grid') assert.equal(await page.locator('#sq-spacingY').inputValue(), '20');
          const options = await page.locator('#sq-tween optgroup').last().locator('option')
            .evaluateAll(items => items.map(item => item.value).sort());
          assert.deepEqual(options, layoutProps[to].map(prop => 'sequence.' + prop).sort());
          assert.deepEqual(await layoutOptions(page, 'field'), await layoutOptions(page, 'tween'));
          await page.locator('#sq-apply').click();
          const updated = await page.evaluate(() => window.__tlDebug.state.bones[0]);
          assert.equal(updated.repeatEffect.sequence.layout, to);
          assert.deepEqual(updated.repeatEffect.sequence.tweens, original.repeatEffect.sequence.tweens
            .filter(track => ['x', 'y'].includes(track.prop)));
          assert.deepEqual(updated.repeatEffect.sequence.rules, original.repeatEffect.sequence.rules);
          assert.deepEqual(updated.tws, original.tws);
        } finally { await page.close(); }
      });

      await t.test('reject ' + from + ' -> ' + to + ': restore layout and all edited field values', async () => {
        const { page, dialogs } = await open(from, false);
        try {
          await page.locator('#sq-count').fill('4');
          await page.locator('#sq-angle').fill('17');
          await page.locator('#sq-rules input').fill('11');
          await row(page, 'sequence.angle').locator('[name=to]').fill('base + 37');
          await row(page, 'sequence.angle').locator('[data-tween-mode=delay]').selectOption('waveStep');
          await row(page, 'sequence.angle').locator('[data-tween-increment=delay]').fill('6');
          await row(page, 'x').locator('[name=to]').fill('base + 77');
          const before = await snapshot(page), form = await formSnapshot(page);
          await page.locator('#sq-layout').selectOption(to);
          assertPrompt(dialogs, layoutProps[from]);
          assert.deepEqual(await formSnapshot(page), form);
          assert.deepEqual(await snapshot(page), before);
          await page.locator('#sq-apply').click();
          const updated = await page.evaluate(() => window.__tlDebug.state.bones[0].repeatEffect.sequence);
          assert.equal(updated.layout, from);
          assert.equal(updated.count, 4);
          assert.equal(updated.angle, 17);
          assert.equal(updated.rules[0].expr, '11');
          const angle = updated.tweens.find(track => track.prop === 'sequence.angle');
          assert.equal(angle.to, 'base + 37');
          assert.deepEqual(angle.increments.delay, { mode: 'waveStep', value: 6 });
          assert.equal(updated.tweens.find(track => track.prop === 'x').to, 'base + 77');
          if (from === 'linear') assert.equal(updated.spacingY, 0);
        } finally { await page.close(); }
      });
    }

    await t.test('reselect ' + from + ': no confirmation or field changes despite layout tweens', async () => {
      const { page, dialogs } = await open(from);
      try {
        const before = await formSnapshot(page);
        await page.locator('#sq-layout').selectOption(from);
        assert.deepEqual(dialogs, []);
        assert.deepEqual(await formSnapshot(page), before);
      } finally { await page.close(); }
    });
  }

  for (const layout of Object.keys(layoutProps)) {
    await t.test(layout + ' rule menu matches tween properties and saves localized editable rules', async () => {
      const { page, dialogs } = await open(layout, true, []);
      try {
        assert.deepEqual(await page.locator('#sq-field optgroup').evaluateAll(groups => groups.map(group => group.label)),
          ['弹幕属性', '编排属性']);
        assert.ok(await page.locator('#sq-field optgroup').first().locator('option[value=length]').count());
        assert.deepEqual(await layoutOptions(page, 'field'), await layoutOptions(page, 'tween'));
        assert.deepEqual((await layoutOptions(page, 'field')).map(option => option.value).sort(),
          layoutProps[layout].map(prop => 'sequence.' + prop).sort());
        const expected = [{ key: 'length', mode: 'step', expr: '7' }];
        for (const prop of layoutProps[layout]) {
          const key = 'sequence.' + prop;
          await page.locator('#sq-field').selectOption(key);
          const item = ruleRow(page, key);
          const label = '编排属性 · ' + labels[prop];
          assert.equal(await item.locator('span').textContent(), label);
          assert.equal(await item.locator('input').getAttribute('aria-label'), label);
          assert.equal(await item.locator('.sq-choices').count(), 0, 'Layout fields use numeric rules rather than enum choices');
          const mode = prop === 'columns' || prop === 'radius' ? 'set' : 'formula';
          const expr = prop === 'columns' ? '3' : prop === 'radius' ? '80' : 'base + i * 2';
          await item.locator('select').selectOption(mode);
          await item.locator('input').fill(expr);
          expected.push({ key, mode, expr });
          await page.locator('#sq-field').selectOption(key);
          assert.equal(await ruleRow(page, key).count(), 1, 'Selecting an existing rule must preserve it');
          assert.equal(await item.locator('input').inputValue(), expr);
        }
        assert.ok(await page.locator('#sq-bake').isEnabled(), 'Static layout rules remain bakeable');
        await page.locator('#sq-apply').click();
        assert.deepEqual(await page.evaluate(() => window.__tlDebug.state.bones[0].repeatEffect.sequence.rules), expected);
        await reloadEditor(page);
        assert.deepEqual(dialogs, []);
        for (const { key, mode, expr } of expected) {
          assert.equal(await ruleRow(page, key).locator('input').inputValue(), expr);
          assert.equal(await ruleRow(page, key).locator('select').inputValue(), mode);
          if (key.startsWith('sequence.')) {
            assert.equal(await ruleRow(page, key).locator('span').textContent(), '编排属性 · ' + labels[key.slice(9)]);
          }
        }
      } finally { await page.close(); }
    });

    for (const mixed of [false, true]) {
      await t.test('switch ' + layout + ' with ' + (mixed ? 'layout rules and tweens' : 'only layout rules') + ' removes both kinds and persists', async () => {
        const props = mixed ? layoutProps[layout] : [];
        const { page, dialogs } = await open(layout, true, props, { ruleProps: layoutProps[layout] });
        try {
          const before = await snapshot(page), form = await formSnapshot(page);
          await page.locator('#sq-layout').selectOption(layout);
          assert.deepEqual(dialogs, []);
          assert.deepEqual(await formSnapshot(page), form);
          const to = { linear: 'grid', grid: 'radial', radial: 'linear' }[layout];
          await page.locator('#sq-layout').selectOption(to);
          assertSettingsPrompt(dialogs, layoutProps[layout], props);
          assert.deepEqual(await ruleKeys(page), ['length']);
          assert.deepEqual(await rowKeys(page), ['x', 'y']);
          assert.deepEqual(await snapshot(page), before);
          assert.deepEqual(await layoutOptions(page, 'field'), await layoutOptions(page, 'tween'));
          await page.locator('#sq-apply').click();
          const updated = await page.evaluate(() => window.__tlDebug.state.bones[0]);
          assert.equal(updated.repeatEffect.sequence.layout, to);
          assert.deepEqual(updated.repeatEffect.sequence.rules, before.state.bones[0].repeatEffect.sequence.rules
            .filter(rule => !rule.key.startsWith('sequence.')));
          assert.deepEqual(updated.repeatEffect.sequence.tweens, before.state.bones[0].repeatEffect.sequence.tweens
            .filter(track => !track.prop.startsWith('sequence.')));
          assert.deepEqual(updated.tws, before.state.bones[0].tws);
          await reloadEditor(page);
          assert.equal(await page.locator('#sq-layout').inputValue(), to);
          assert.deepEqual(await ruleKeys(page), ['length']);
          assert.deepEqual(await rowKeys(page), ['x', 'y']);
        } finally { await page.close(); }
      });
    }
  }

  for (const mixed of [false, true]) {
    await t.test('reject switching with ' + (mixed ? 'mixed layout rules and tweens' : 'only a shared angle rule') + ' preserves all draft values', async () => {
      const ruleProps = mixed ? layoutProps.radial : ['angle'], props = mixed ? layoutProps.radial : [];
      const { page, dialogs } = await open('radial', false, props, { ruleProps });
      try {
        await page.locator('#sq-count').fill('4');
        await ruleRow(page, 'length').locator('input').fill('9');
        await ruleRow(page, 'sequence.angle').locator('select').selectOption('sourceStep');
        await ruleRow(page, 'sequence.angle').locator('input').fill('13');
        await row(page, 'x').locator('[name=to]').fill('base + 77');
        const before = await snapshot(page), form = await formSnapshot(page);
        await page.locator('#sq-layout').selectOption('grid');
        assertSettingsPrompt(dialogs, ruleProps, props);
        assert.deepEqual(await formSnapshot(page), form);
        assert.deepEqual(await snapshot(page), before);
        await page.locator('#sq-apply').click();
        const updated = await page.evaluate(() => window.__tlDebug.state.bones[0].repeatEffect.sequence);
        assert.equal(updated.layout, 'radial');
        assert.equal(updated.count, 4);
        assert.equal(updated.rules[0].expr, '9');
        assert.deepEqual(updated.rules.find(rule => rule.key === 'sequence.angle'),
          { key: 'sequence.angle', mode: 'sourceStep', expr: '13' });
        assert.equal(updated.tweens.find(track => track.prop === 'x').to, 'base + 77');
        await reloadEditor(page);
        assert.equal(await ruleRow(page, 'sequence.angle').locator('input').inputValue(), '13');
      } finally { await page.close(); }
    });
  }

  await t.test('shared angle rule alone prompts and is removed even though both layouts support it', async () => {
    const { page, dialogs } = await open('linear', true, [], { ruleProps: ['angle'] });
    try {
      await page.locator('#sq-layout').selectOption('grid');
      assertSettingsPrompt(dialogs, ['angle']);
      assert.deepEqual(await ruleKeys(page), ['length']);
      assert.deepEqual(await rowKeys(page), ['x', 'y']);
      await page.locator('#sq-layout').selectOption('radial');
      assert.equal(dialogs.length, 1);
      await page.locator('#sq-field').selectOption('sequence.angle');
      await page.locator('#sq-layout').selectOption('grid');
      assert.equal(dialogs.length, 2, 'New unsaved layout rules must also be included');
      assertSettingsPrompt(dialogs.slice(1), ['angle']);
      assert.deepEqual(await ruleKeys(page), ['length']);
    } finally { await page.close(); }
  });

  await t.test('special object types allow static layout rules while layout tween options stay disabled', async () => {
    const { page, dialogs } = await open('linear', true, []);
    try {
      await page.locator('#sq-source').selectOption('blaster');
      await page.locator('#sq-layout').selectOption('radial');
      assert.equal(await page.locator('#sq-tween optgroup').last().evaluate(group => group.disabled), true);
      assert.equal(await page.locator('#sq-field optgroup').last().evaluate(group => group.disabled), false);
      assert.deepEqual(await layoutOptions(page, 'field'), await layoutOptions(page, 'tween'));
      await page.locator('#sq-field').selectOption('sequence.radius');
      await ruleRow(page, 'sequence.radius').locator('select').selectOption('step');
      await ruleRow(page, 'sequence.radius').locator('input').fill('10');
      assert.ok(await page.locator('#sq-apply').isEnabled());
      assert.ok(await page.locator('#sq-bake').isEnabled());
      assert.deepEqual(dialogs, []);
      await page.locator('#sq-apply').click();
      const blaster = await page.evaluate(() => window.__tlDebug.state.bones.find(bone => bone.kind === 'blaster'));
      assert.deepEqual(blaster.repeatEffect.sequence.rules, [{ key: 'sequence.radius', mode: 'step', expr: '10' }]);
    } finally { await page.close(); }
  });

  await t.test('rule labels and mixed deletion notices use each locale without internal property keys', async () => {
    for (const locale of ['en', 'ru', 'ja', 'ko']) {
      const { default: catalog } = await import('../src/' + locale + '.js');
      const { page, dialogs } = await open('linear', false, ['angle'], { ruleProps: ['angle'], locale });
      try {
        assert.deepEqual(await page.locator('#sq-field optgroup').evaluateAll(groups => groups.map(group => group.label)),
          [catalog['弹幕属性'], catalog['编排属性']]);
        const label = catalog['编排属性'] + ' · ' + catalog['角度增量'];
        assert.equal(await ruleRow(page, 'sequence.angle').locator('span').textContent(), label);
        assert.equal(await ruleRow(page, 'sequence.angle').locator('input').getAttribute('aria-label'), label);
        assert.deepEqual(await layoutOptions(page, 'field'), await layoutOptions(page, 'tween'));
        const form = await formSnapshot(page);
        await page.locator('#sq-layout').selectOption('grid');
        const key = '切换排列将删除以下编排设置：\n{items}\n\n是否继续？';
        assert.ok(catalog[key], locale + ' must translate the new confirmation');
        const items = catalog['属性规则'] + ':\n' + catalog['角度增量'] + '\n\n' + catalog['缓动'] + ':\n' + catalog['角度增量'];
        assert.deepEqual(dialogs, [{ type: 'confirm', message: catalog[key].replace('{items}', items) }]);
        assert.doesNotMatch(dialogs[0].message, /sequence[.]|\{items\}/);
        assert.deepEqual(await formSnapshot(page), form);
      } finally { await page.close(); }
    }
  });

  await t.test('shared angle alone still prompts and is removed when switching linear to grid', async () => {
    const { page, dialogs } = await open('linear', true, ['angle']);
    try {
      await page.locator('#sq-layout').selectOption('grid');
      assertPrompt(dialogs, ['angle']);
      assert.deepEqual(await rowKeys(page), ['x', 'y']);
      await page.locator('#sq-layout').selectOption('radial');
      assert.equal(dialogs.length, 1, 'A second switch without layout tracks needs no confirmation');
      await page.locator('#sq-tween').selectOption('sequence.angle');
      await page.locator('#sq-layout').selectOption('grid');
      assert.equal(dialogs.length, 2, 'New draft layout tracks also need confirmation');
      assertPrompt(dialogs.slice(1), ['angle']);
      assert.deepEqual(await rowKeys(page), ['x', 'y']);
    } finally { await page.close(); }
  });

  await t.test('switch directly without layout tracks, keeping ordinary x/y tween increments and rules', async () => {
    const { page, dialogs } = await open('linear', true, []);
    try {
      const before = await snapshot(page);
      for (const layout of ['grid', 'radial', 'linear']) {
        await page.locator('#sq-layout').selectOption(layout);
        assert.equal(await page.locator('#sq-layout').inputValue(), layout);
        assert.deepEqual(await rowKeys(page), ['x', 'y']);
      }
      assert.deepEqual(dialogs, []);
      assert.deepEqual(await snapshot(page), before);
      await page.locator('#sq-apply').click();
      const updated = await page.evaluate(() => window.__tlDebug.state.bones[0]);
      const original = before.state.bones[0];
      assert.deepEqual(updated.repeatEffect.sequence.tweens, original.repeatEffect.sequence.tweens);
      assert.deepEqual(updated.repeatEffect.sequence.rules, original.repeatEffect.sequence.rules);
      assert.deepEqual(updated.tws, original.tws);
    } finally { await page.close(); }
  });

  await t.test('rejecting a switch preserves invalid draft values and uses the last selected layout', async () => {
    const { page, dialogs } = await open('radial', false);
    try {
      await row(page, 'sequence.angle').locator('[name=to]').fill('base +');
      assert.ok(await page.locator('#sq-apply').isDisabled());
      const before = await formSnapshot(page);
      await page.locator('#sq-layout').selectOption('grid');
      assertPrompt(dialogs, layoutProps.radial);
      assert.deepEqual(await formSnapshot(page), before);
      await row(page, 'sequence.angle').locator('[name=to]').fill('base + 37');
      assert.ok(await page.locator('#sq-apply').isEnabled());
      await page.locator('#sq-apply').click();
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones[0].repeatEffect.sequence.layout), 'radial');
    } finally { await page.close(); }
  });

  await t.test('canceling the editor after accepting deletion never commits or persists scene changes', async () => {
    const { page, dialogs } = await open('radial');
    try {
      const before = await snapshot(page);
      await page.locator('#sq-count').fill('4');
      await row(page, 'x').locator('[name=to]').fill('base + 77');
      await page.locator('#sq-layout').selectOption('grid');
      assertPrompt(dialogs, layoutProps.radial);
      assert.deepEqual(await rowKeys(page), ['x', 'y']);
      assert.deepEqual(await snapshot(page), before);
      await page.locator('#sq-cancel').click();
      assert.equal(await page.locator('#sequence').isVisible(), false);
      assert.deepEqual(await snapshot(page), before);
      await page.locator('#seq-edit').click();
      assert.equal(await page.locator('#sq-layout').inputValue(), 'radial');
      assert.equal(await page.locator('#sq-count').inputValue(), '3');
      assert.deepEqual(await rowKeys(page), ['x', ...layoutProps.radial.map(prop => 'sequence.' + prop), 'y']);
      await page.locator('#sq-layout').selectOption('radial');
      assert.equal(dialogs.length, 1, 'Reopening resets the layout used for comparison');
      await page.locator('#sq-cancel').click();
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug?.sequenceChildren.length === 3);
      assert.deepEqual(await snapshot(page), before);
    } finally { await page.close(); }
  });

  await t.test('canceling the editor after deleting mixed layout rules and tweens restores both on reopen and reload', async () => {
    const { page, dialogs } = await open('radial', true, layoutProps.radial, { ruleProps: layoutProps.radial });
    try {
      const before = await snapshot(page);
      await ruleRow(page, 'sequence.angle').locator('input').fill('base + i * 13');
      await row(page, 'x').locator('[name=to]').fill('base + 77');
      await page.locator('#sq-layout').selectOption('grid');
      assertSettingsPrompt(dialogs, layoutProps.radial, layoutProps.radial);
      assert.deepEqual(await ruleKeys(page), ['length']);
      assert.deepEqual(await rowKeys(page), ['x', 'y']);
      assert.deepEqual(await snapshot(page), before);
      await page.locator('#sq-cancel').click();
      assert.deepEqual(await snapshot(page), before);
      await page.locator('#seq-edit').click();
      assert.equal(await page.locator('#sq-layout').inputValue(), 'radial');
      assert.equal(await ruleRow(page, 'sequence.angle').locator('input').inputValue(), 'base + i');
      assert.equal(await row(page, 'x').locator('[name=to]').inputValue(), 'base + 10');
      assert.deepEqual(await ruleKeys(page), ['length', ...layoutProps.radial.map(prop => 'sequence.' + prop)]);
      assert.deepEqual(await rowKeys(page), ['x', ...layoutProps.radial.map(prop => 'sequence.' + prop), 'y']);
      await page.locator('#sq-cancel').click();
      await reloadEditor(page);
      assert.deepEqual(await snapshot(page), before);
      assert.equal(await ruleRow(page, 'sequence.angle').locator('input').inputValue(), 'base + i');
      assert.deepEqual(dialogs.length, 1);
    } finally { await page.close(); }
  });
});
