import { msg } from './i18n.js';
import { boardPathLocal } from './board.js';
import { drawRegion } from './board-layers.js';
import { sequenceDefaults, compileSequence, ruleModes, cycleMode, tweenStepModes, sequenceTweenProps, sequenceRuleFields, isSequenceTween } from './sequence.js';
import { curveTypes, nativeCurves, directions, isCustom, curveData } from './curves.js';
import { curveButton, editCurve } from './curve-editor.js';

const $ = key => document.getElementById('sq-' + key);
const numbers = Object.keys(sequenceDefaults).filter(key => typeof sequenceDefaults[key] === 'number');
const input = (tag, attrs) => Object.assign(document.createElement(tag), attrs);
const sample = v => Math.round(v * 100) / 100;

export function composer(api) {
  const dialog = document.getElementById('sequence');
  const g = $('canvas').getContext('2d');
  const tweenCurves = new WeakMap();
  let scene, sources, draft, frameId, currentLayout;
  const stop = () => { cancelAnimationFrame(frameId); frameId = 0; $('play').textContent = msg('播放'); };
  const ruleFields = b => ({ ...api.fields(b), ...sequenceRuleFields() });
  function row(box, title, key) {
    const item = input('div', { className: box === 'tweens' ? 'sq-tween' : 'sq-rule' });
    const line = box === 'tweens' ? input('div', { className: 'sq-rule' }) : item;
    if (line !== item) item.append(line);
    item.dataset.key = key;
    const del = input('button', { type: 'button', textContent: '×', title: msg('移除') + title });
    del.onclick = () => { item.remove(); refresh(); };
    line.append(input('span', { textContent: title }), del);
    $(box).append(item);
    return item;
  }
  function addRule(key, expr, mode = 'formula') {
    const definition = ruleFields(sources[0])[key];
    const title = definition?.label || key;
    const item = row('rules', title, key);
    const picker = input('select', {});
    picker.setAttribute('aria-label', msg('取值方式'));
    for (const [value, label] of Object.entries(ruleModes)) picker.add(new Option(msg(label), value));
    picker.value = mode;
    item.insertBefore(picker, item.lastChild);
    const field = input('input', { type: 'text', value: expr, spellcheck: false });
    const choices = input('div', { className: 'sq-choices' });
    const options = definition?.options || (definition?.type === 'boolean' ? { 0: msg('关'), 1: msg('开') } : {});
    for (const [value, label] of Object.entries(options)) {
      const button = input('button', { type: 'button', textContent: value + ' ' + label });
      button.dataset.value = value;
      button.onclick = () => {
        const previous = field.value.trim();
        field.value = cycleMode(picker.value) && previous ? previous.replace(/[,，、\s]+$/, '') + ', ' + value : value;
        field.focus(); field.setSelectionRange(field.value.length, field.value.length); refresh();
      };
      choices.append(button);
    }
    item.insertBefore(field, item.lastChild);
    if (choices.childElementCount) item.append(choices);
    const hint = () => {
      const cycle = cycleMode(picker.value);
      choices.hidden = !cycle && picker.value !== 'set';
      field.placeholder = cycle ? '10, 20, 30' : picker.value === 'formula' ? 'base + i * 5' : '0';
    };
    picker.onchange = () => {
      if (field.value === 'base' && picker.value !== 'formula') field.value = '';
      hint(); field.select(); refresh();
    };
    hint();
    field.setAttribute('aria-label', title);
    return field;
  }
  function addTween(t) {
    const label = isSequenceTween(t.prop) ? msg('编排属性') + ' · ' + msg(sequenceTweenProps[t.prop.slice(9)]) :
      new Map(api.props(sources[0])).get(t.prop) || t.prop;
    const item = row('tweens', label, t.prop);
    const grid = input('div', { className: 'sq-grid' });
    const canCustomize = () => isSequenceTween(t.prop) || sources.every(b => api.customAllowed(b, t.prop));
    const choices = { type: canCustomize() ? curveTypes : nativeCurves, ease: directions };
    for (const [key, title] of Object.entries({ from: '起点', to: '终点', dur: '时长', delay: '延迟', type: '曲线', ease: '缓动方式' })) {
      const el = input('label', { textContent: msg(title) });
      const field = input(choices[key] ? 'select' : 'input', { name: key });
      for (const v of choices[key] || []) field.add(new Option(api.curves[v] || v, v));
      field.value = t[key]; field.spellcheck = false;
      if (key === 'from') field.placeholder = 'base';
      el.append(field);
      if (choices[key]) grid.append(el);
      else {
        const controls = input('div', { className: 'sq-tween-value' });
        const mode = input('select', {});
        mode.dataset.tweenMode = key;
        mode.setAttribute('aria-label', label + ' · ' + msg(title) + ' · ' + msg('取值方式'));
        mode.add(new Option(msg('固定值 / 公式'), ''));
        for (const value of tweenStepModes) mode.add(new Option(msg(ruleModes[value]), value));
        const rule = t.increments?.[key];
        mode.value = rule?.mode || '';
        const amount = input('input', { type: 'number', step: 'any', value: rule?.value ?? 0 });
        const stepLabel = input('label', { textContent: msg('增量'), hidden: !mode.value });
        stepLabel.append(amount);
        amount.dataset.tweenIncrement = key;
        amount.setAttribute('aria-label', label + ' · ' + msg(title) + ' · ' + msg('增量'));
        amount.title = msg('结果 = 原值 + 编号 × 增量，编号从 0 开始。');
        mode.oninput = () => { stepLabel.hidden = !mode.value; };
        controls.append(el, mode, stepLabel);
        grid.append(controls);
      }
    }
    const type = grid.querySelector('[name=type]'), ease = grid.querySelector('[name=ease]');
    const curve = { type: t.type, ease: t.ease, ...curveData(t) };
    const preview = input('div', {});
    function sync() {
      curve.type = type.value;
      curve.ease = ease.value;
      Object.assign(curve, curveData(curve));
      tweenCurves.set(item, curveData(curve));
      ease.disabled = isCustom(curve.type);
      preview.innerHTML = curveButton(curve);
    }
    type.oninput = ease.oninput = sync;
    preview.onclick = () => {
      stop();
      editCurve(curve, {
        title: label, canCustomize,
        apply(data) {
          Object.assign(curve, data);
          type.value = data.type;
          ease.value = data.ease;
          sync();
          refresh();
        }
      });
    };
    sync();
    item.append(grid, preview); return grid.querySelector('[name=to]');
  }
  function showLayout() {
    const layout = $('layout').value, radial = layout === 'radial';
    for (const k of ['spacingX','spacingY']) $(k).parentElement.hidden = radial;
    $('columns').parentElement.hidden = layout !== 'grid';
    for (const k of ['radius','startAngle','sweep','orient']) $(k).parentElement.hidden = !radial;
    if (sources?.length) { showRuleOptions(); showTweenOptions(); }
  }
  function visibleLayoutKeys() {
    return $('layout').value === 'radial' ? ['radius', 'startAngle', 'sweep', 'angle'] :
      ['spacingX', 'spacingY', 'angle', ...($('layout').value === 'grid' ? ['columns'] : [])];
  }
  function showRuleOptions() {
    const fields = sources.map(api.fields);
    $('field').replaceChildren(new Option(msg('＋ 添加属性'), ''));
    const objects = input('optgroup', { label: msg('弹幕属性') });
    for (const [key, field] of Object.entries(fields[0])) if (fields.every(f => Object.hasOwn(f, key))) {
      objects.append(new Option(field.label, key));
    }
    const layout = input('optgroup', { label: msg('编排属性') });
    for (const key of visibleLayoutKeys()) layout.append(new Option(msg(sequenceTweenProps[key]), 'sequence.' + key));
    $('field').append(objects, layout);
  }
  function showTweenOptions() {
    const props = sources.map(b => new Map(api.props(b)));
    $('tween').replaceChildren(new Option(msg('＋ 添加缓动'), ''));
    const objects = input('optgroup', { label: msg('弹幕属性') });
    for (const [key, label] of props[0]) if (props.every(p => p.has(key))) objects.append(new Option(label, key));
    const layout = input('optgroup', { label: msg('编排属性') });
    layout.disabled = !sources.every(api.canAnimateSequence);
    if (layout.disabled) layout.title = msg('当前对象类型暂不支持编排属性动画。');
    for (const key of visibleLayoutKeys()) layout.append(new Option(msg(sequenceTweenProps[key]), 'sequence.' + key));
    $('tween').append(objects, layout);
  }
  function configure() {
    const selection = $('source').value === 'selected';
    sources = selection ? scene.selected : [api.create($('source').value, scene.frame, scene.nextId)];
    const cfg = sources[0].repeatEffect?.sequence || { ...sequenceDefaults, count: sources.length > 1 ? 1 : sequenceDefaults.count };
    $('remove').hidden = !selection || !sources.some(b => b.repeatEffect?.sequence);
    $('start').value = Math.min(...sources.map(b => b.time));
    for (const k of numbers) $(k).value = cfg[k] ?? sequenceDefaults[k];
    $('layout').value = currentLayout = cfg.layout ?? 'linear';
    $('orient').checked = !!cfg.orient;
    showLayout();
    $('extend').checked = cfg.extend;
    $('rules').replaceChildren(); $('tweens').replaceChildren();
    const fields = sources.map(api.fields);
    const free = fields.some(f => f.x && f.y);
    $('layout').disabled = !free && $('layout').value === 'linear';
    for (const [id,key] of [['spacingX','x'], ['spacingY','y'], ['angle','angle']]) {
      $(id).disabled = !fields.some(f => f[key]);
    }
    showRuleOptions();
    showTweenOptions();
    for (const r of cfg.rules) addRule(r.key, r.expr, r.mode);
    for (const t of cfg.tweens) addTween(t);
    $('note').textContent = msg('循环取值用逗号分隔。新增缓动会替换同属性轨道，其他动画保留。');
    const signature = b => JSON.stringify({ ...b.repeatEffect?.sequence, index: null });
    if (sources.some(b => signature(b) !== signature(sources[0]))) {
      $('note').textContent = msg('选区规则不同。应用后将统一使用第一项的编排设置。') + ' ' + $('note').textContent;
    }
    $('apply').textContent = $('remove').hidden ? msg('应用编排') : msg('更新编排');
    $('form').querySelector('.sq-controls').scrollTop = 0;
    refresh(true);
  }
  function collect() {
    const start = $('start').valueAsNumber;
    if (!Number.isSafeInteger(start) || start < 0 || start > 59999) throw Error(msg('生成时间超过回合上限。'));
    const settings = Object.fromEntries(numbers.map(k => [k, $(k).parentElement.hidden ? sequenceDefaults[k] : $(k).valueAsNumber]));
    settings.layout = $('layout').value;
    settings.orient = settings.layout === 'radial' && $('orient').checked;
    settings.extend = $('extend').checked;
    settings.rules = [...$('rules').children].map(r => ({ key: r.dataset.key, mode: r.querySelector('select').value, expr: r.querySelector('input').value.trim() }));
    settings.tweens = [...$('tweens').children].map(r => {
      const increments = Object.fromEntries([...r.querySelectorAll('[data-tween-mode]')].filter(field => field.value).map(field =>
        [field.dataset.tweenMode, { mode: field.value,
          value: r.querySelector('[data-tween-increment=' + field.dataset.tweenMode + ']').valueAsNumber }]));
      return { prop: r.dataset.key, ...tweenCurves.get(r),
        ...Object.fromEntries([...r.querySelectorAll('[name]')].map(field => [field.name, field.value.trim()])),
        ...(Object.keys(increments).length ? { increments } : {}) };
    });
    const loops = settings.waves * settings.count;
    if (loops * sources.length + ($('source').value === 'selected' ? scene.used : scene.allUsed) > 5000) throw Error(msg('循环和发射事件合计超过 ') + 5000 + msg(' 个。'));
    const shift = start - Math.min(...sources.map(b => b.time));
    const children = [], hosts = [];
    const indices = new Set(sources.map(s => s.repeatEffect?.sequence?.index));
    const keepIndices = indices.size === sources.length && !indices.has(undefined);
    let end = start + 1;
    for (const [j, original] of sources.entries()) {
      const sequence = { ...settings, index: keepIndices ? original.repeatEffect.sequence.index : j };
      const host = { ...original, time: original.time + shift, repeatEffect: { sequence, loopCount: loops } };
      if ($('source').value !== 'selected') {
        const center = api.board(start);
        if (settings.layout === 'radial') { host.x = center.x; host.y = center.y; }
        if (settings.layout === 'grid') {
          host.x = center.x - (Math.min(settings.count, settings.columns) - 1) * settings.spacingX / 2;
          host.y = center.y - (Math.ceil(settings.count / settings.columns) - 1) * settings.spacingY / 2;
        }
      }
      const make = compileSequence(host, sequence, api);
      hosts.push(host);
      for (let k = 0; k < loops; k++) {
        const b = api.sequenceChild(host, make, k);
        end = Math.max(end, b.time + 1, Number.isFinite(api.life(b)) ? api.end(b) : b.time + 60);
        children.push(b);
      }
    }
    const total = settings.extend ? Math.min(60000, Math.max(scene.total, end)) : scene.total;
    return { hosts, children, start, end, total, settings, existing: $('source').value === 'selected' };
  }
  function refresh(reset = false) {
    stop();
    try {
      const config = collect();
      const { children, start, end, total, settings } = config;
      const resetTime = reset || !draft || start !== draft.start;
      draft = config;
      $('seek').min = start; $('seek').max = Math.min(59999, Math.max(start, end - 1));
      if (resetTime) $('seek').value = start;
      const times = Array.from({ length: Math.min(6, settings.waves) }, (_, w) => start + w * settings.interval);
      $('frames').textContent = msg('波次起点') + '  ' + times.join(' · ') + (settings.waves > 6 ? ' …' : '');
      $('status').textContent = settings.waves + msg(' 波') + ' × ' + settings.count + msg(' 份') + ' × ' + sources.length + ' = ' + children.length + msg(' 个对象') +
        (end > total ? ' · ' + msg('尾段超过回合总长') : total > scene.total ? ' · ' + msg('总长延至') + ' ' + total : '');
      $('status').removeAttribute('data-error');
      const animatedLayout = settings.tweens.some(t => isSequenceTween(t.prop));
      $('bake').disabled = children.length > 2000 || animatedLayout;
      $('bake').title = msg(animatedLayout ? '编排属性动画需保留编排，不能拆成独立对象。' :
        children.length > 2000 ? '拆分上限为 2000 个对象。' : '拆成独立对象');
      for (const k of ['play','seek','apply']) $(k).disabled = false;
      paint();
    } catch (error) {
      draft = null; $('status').dataset.error = ''; $('status').textContent = error.message;
      $('frames').textContent = $('sample').textContent = $('frame').textContent = '';
      g.resetTransform(); g.clearRect(0, 0, g.canvas.width, g.canvas.height);
      for (const k of ['play','seek','apply','bake']) $(k).disabled = true;
    }
  }
  function paint() {
    if (!draft || !dialog.open) return;
    const w = g.canvas.clientWidth, h = g.canvas.clientHeight;
    if (!w || !h) return;
    if (g.canvas.width !== w) g.canvas.width = w;
    if (g.canvas.height !== h) g.canvas.height = h;
    const t = +$('seek').value, board = api.playableBoard(t);
    $('frame').textContent = t + ' / ' + $('seek').max;
    const close = $('zoom').checked;
    const zoom = close ? Math.min(w / (board.left + board.right + 110), h / (board.up + board.down + 110)) : Math.min(w / 640, h / 480);
    g.resetTransform(); g.clearRect(0,0,w,h);
    g.setTransform(zoom,0,0,zoom, w / 2 - (close ? board.x : 320) * zoom, h / 2 - (close ? board.y : 240) * zoom);
    g.fillStyle = '#111'; g.fillRect(0,0,640,480);
    g.fillStyle = '#666';
    for (let x = 0; x < 640; x += 20) for (let y = 0; y < 480; y += 20) g.fillRect(x,y,1,1);
    if (board.region) drawRegion(g,board.region,'#000');
    else {
      g.save(); g.translate(board.x, board.y); g.rotate(-board.angle * Math.PI / 180); g.translate(-board.x, -board.y);
      boardPathLocal(g, board); g.restore(); g.lineWidth = 8; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#000'; g.fill();
    }
    g.save(); api.draw(g, draft.children, t, api.soul(t),board); g.restore();
    const active = draft.children.filter(b => b.time <= t && b.time + api.life(b) > t);
    const b = active.at(-1);
    $('sample').textContent = msg('当前在场 ') + active.length + (b ? '   ·   ' + msg('生成帧') + ' ' + b.time +
      '   ·   X ' + sample(b.x) + '   Y ' + sample(b.y) + '   ·   ' + msg('缓动') + ' × ' + b.tws.length : '');
  }
  $('field').onchange = e => {
    if (!e.target.value) return;
    const existing = [...$('rules').children].find(r => r.dataset.key === e.target.value);
    const key = e.target.value, definition = ruleFields(sources[0])[key];
    const choices = definition.options || definition.type === 'boolean';
    const field = existing?.querySelector('input') || (choices ?
      addRule(key, '', sources.length > 1 ? 'sourceCycle' : 'cycle') : addRule(key, 'base'));
    e.target.value = ''; field.select(); refresh();
  };
  $('tween').onchange = e => {
    if (!e.target.value) return;
    const field = addTween({ prop: e.target.value, from: '', to: 'base + 20', dur: '20', delay: '0', type: 'SINE', ease: 'OUT' });
    e.target.value = ''; field.select(); refresh();
  };
  $('source').onchange = configure;
  $('form').oninput = e => {
    if (e.target === $('layout')) {
      if ($('layout').value === currentLayout) return;
      const rules = [...$('rules').children].filter(r => isSequenceTween(r.dataset.key));
      const tracks = [...$('tweens').children].filter(r => isSequenceTween(r.dataset.key));
      if (rules.length || tracks.length) {
        const names = items => items.map(r => msg(sequenceTweenProps[r.dataset.key.slice(9)])).join('\n');
        const message = rules.length ? msg('切换排列将删除以下编排设置：\n{items}\n\n是否继续？', {
          items: msg('属性规则') + ':\n' + names(rules) +
            (tracks.length ? '\n\n' + msg('缓动') + ':\n' + names(tracks) : '')
        }) : msg('切换排列将删除以下编排属性缓动：\n{tracks}\n\n是否继续？', { tracks: names(tracks) });
        if (!confirm(message)) {
          $('layout').value = currentLayout;
          return;
        }
      }
      for (const item of [...rules, ...tracks]) item.remove();
      currentLayout = $('layout').value;
      if ($('layout').value === 'grid' && !$('spacingY').valueAsNumber) $('spacingY').value = 20;
      showLayout(); refresh();
    } else if (e.target === $('seek')) { stop(); paint(); }
    else if (e.target === $('zoom')) paint();
    else if (!['sq-field','sq-tween','sq-source'].includes(e.target.id)) refresh();
  };
  $('ab').onclick = () => {
    const step = $('interval').valueAsNumber;
    if (step > 0) {
      $('start').value = scene.ab.a; $('waves').value = Math.ceil((scene.ab.b - scene.ab.a) / step); refresh(true);
    }
  };
  $('play').onclick = () => {
    if (frameId) { stop(); return; }
    const from = +$('seek').value >= +$('seek').max ? draft.start : +$('seek').value, then = performance.now();
    $('play').textContent = msg('暂停');
    const tick = now => {
      if (!dialog.open) return;
      $('seek').value = from + Math.floor((now-then)*0.06); paint();
      if (+$('seek').value >= +$('seek').max) stop(); else frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
  };
  function close() { stop(); dialog.close(); }
  $('cancel').onclick = close;
  $('examples').onclick = () => { close(); api.examples(); };
  $('repeat').onclick = () => { close(); api.repeat(); };
  $('stagger').onclick = () => { close(); api.stagger(); };
  $('remove').onclick = () => { close(); api.remove(sources); };
  $('bake').onclick = () => { if (draft) { close(); api.commit(draft, true); } };
  $('form').onsubmit = e => { e.preventDefault(); if (draft) { close(); api.commit(draft, false); } };
  dialog.onclose = () => { if (!dialog.open) { stop(); draft = scene = sources = null; } };
  new ResizeObserver(paint).observe(g.canvas);
  function open(data) {
    scene = data;
    $('source').replaceChildren(...scene.kinds.map(([kind,label]) => new Option(msg('新建 ') + label, kind)));
    if (data.selected.length) {
      const name = data.selected.length === 1 ? api.label(data.selected[0]) : data.selected.length + msg(' 个对象');
      $('source').prepend(new Option(msg('选区 ') + name, 'selected'));
    }
    $('source').value = data.selected.length ? 'selected' : data.kind;
    $('ab').disabled = !data.ab; $('repeat').hidden = !data.hasSelection; $('stagger').hidden = !data.canStagger;
    dialog.showModal(); configure();
  }
  return { open, paint };
}
