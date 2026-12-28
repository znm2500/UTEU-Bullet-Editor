import { msg } from './i18n.js';

// Shift the whole queue as a unit. Reapplying the same start and step is idempotent.
export function staggerPlan(targets, source, options, api) {
  const { order, step, start, group, extend } = options;
  if (![step, start].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 60000)) {
    throw new Error(msg('请输入 0 到 60000 之间的整数帧数。'));
  }
  const axis = order === 'up' || order === 'down' ? 'y' : 'x';
  const descending = order === 'left' || order === 'up';
  const items = targets.map((b, i) => ({ b, pos: order === 'selection' ? i : api.base(b, axis) }));
  if (order === 'center') {
    const coords = items.map(item => item.pos);
    const center = (Math.max(...coords) + Math.min(...coords)) / 2;
    for (const item of items) item.pos = Math.abs(item.pos - center);
  }
  items.sort((a, b) => descending ? b.pos - a.pos : a.pos - b.pos);
  let rank = 0;
  return items.map(({ b, pos }, i) => {
    if (i && (!group || Math.abs(pos - items[i - 1].pos) > 1e-6)) rank++;
    const delay = start + step * rank;
    const template = source || b;
    const tws = structuredClone(template.tws);
    if (!tws.length) throw new Error(api.label(b) + msg(' 没有缓动，请选择一个动画来源。'));
    const first = Math.min(...tws.map(t => t.delay ?? 0));
    const props = new Set(tws.map(t => t.prop));
    for (const t of tws) {
      if (!api.accepts(b, t)) throw new Error(api.label(b) + msg(' 不支持此缓动属性或曲线。'));
      t.delay = (t.delay ?? 0) - first + delay;
      if (source && (t.prop === 'x' || t.prop === 'y')) {
        const offset = api.base(b, t.prop) - api.base(source, t.prop);
        if (typeof t.from === 'number') t.from += offset;
        t.to += offset;
      }
    }
    const end = Math.max(...tws.map(t => t.delay + t.dur)) + 1;
    if (b.time + end > 60000) throw new Error(msg('动画结束时间超过 60000 帧。'));
    const life = api.life(b);
    return { b, delay, end, cut: end > life, extend: extend && end > life,
      tws: [...(b.tws || []).filter(t => !props.has(t.prop)), ...tws] };
  });
}

export function staggerEditor(api) {
  const $ = name => document.getElementById('stagger-' + name);
  let targets, edits;
  function preview() {
    try {
      const source = targets.find(b => String(b.id) === $('source').value);
      edits = staggerPlan(targets, source, {
        order: $('order').value, step: $('step').valueAsNumber, start: $('start').valueAsNumber,
        group: $('group').checked, extend: $('extend').checked
      }, api);
      const rows = edits.slice(0, 6).map(({ b, delay }) => '#' + b.id + '  +' + delay);
      const cuts = edits.filter(item => item.cut).length;
      $('note').textContent = source ? msg('套用来源的全部缓动，替换同属性动画。X 和 Y 保留各自的起始位置。') :
        msg('保留各对象的缓动和段间间隔，重新设置第一条缓动的延迟。');
      $('times').textContent = edits.length + msg(' 个对象') + '  ·  ' + rows.join('  /  ') + (edits.length > 6 ? ' …' : '');
      $('cut').textContent = cuts ? cuts + msg($('extend').checked ? ' 个对象将延长寿命。' : ' 个对象会在动画完成前消失。') : '';
      $('apply').disabled = false;
    } catch (error) {
      edits = null; $('times').textContent = error.message; $('note').textContent = $('cut').textContent = '';
      $('apply').disabled = true;
    }
  }
  $('form').oninput = preview;
  $('form').onsubmit = event => {
    event.preventDefault(); preview();
    if (!edits) return;
    $('dialog').close(); api.apply(edits); targets = edits = null;
  };
  $('cancel').onclick = () => $('dialog').close();
  return selected => {
    targets = selected;
    const sources = targets.filter(b => b.tws?.length);
    $('source').replaceChildren(new Option(msg('各自的缓动'), ''), ...sources.map(b => new Option(api.label(b), b.id)));
    const source = sources.length === targets.length ? null : sources[0];
    $('source').value = source?.id ?? '';
    $('start').value = Math.min(...(source || targets[0]).tws.map(t => t.delay ?? 0));
    preview(); $('dialog').showModal();
  };
}
