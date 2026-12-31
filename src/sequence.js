import { msg } from './i18n.js';
import { curveTypes, directions, isCustom, validPoints, curveData, twEaseValue } from './curves.js';

export const sequenceDefaults = {
  waves: 1, count: 5, interval: 45, spacingX: 20, spacingY: 0, angle: 0,
  layout: 'linear', columns: 3, radius: 50, startAngle: 0, sweep: 360, orient: false,
  spawnStep: 0, tweenStep: 0, extend: true, rules: [], tweens: []
};
const range = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const variables = ['i', 'n', 'w', 'j', 'base', 'time', 'pi', 'e', 'board.x', 'board.y',
  'board.up', 'board.down', 'board.left', 'board.right'];
export const ruleModes = {
  set: '固定值', step: '逐份增量', waveStep: '逐波增量', sourceStep: '按选区递增',
  cycle: '逐份循环', waveCycle: '逐波循环', sourceCycle: '按选区循环', formula: '公式'
};
export const cycleMode = mode => ['cycle','waveCycle','sourceCycle'].includes(mode);
export const tweenStepModes = ['step', 'waveStep', 'sourceStep'];
const tweenValueKeys = ['from', 'to', 'delay', 'dur'];
export const sequenceTweenProps = {
  spacingX: '水平间距', spacingY: '垂直间距', angle: '角度增量',
  columns: '列数', radius: '半径', startAngle: '起始角', sweep: '张角'
};
export const isSequenceTween = prop => typeof prop === 'string' && prop.startsWith('sequence.');
export const sequenceRuleFields = () => Object.fromEntries(Object.entries(sequenceTweenProps).map(([key, label]) =>
  ['sequence.' + key, { label: msg('编排属性') + ' · ' + msg(label), type: key === 'columns' ? 'integer' : 'number',
    default: sequenceDefaults[key], ...(key === 'columns' ? { minimum: 1, maximum: 5000 } : key === 'radius' ? { minimum: 0 } : {}) }]));

// A sequence is an effect on the original object. Keep its source pose and tween queue editable.
export function compileSequence(host, cfg, api) {
  const { waves, count, interval, spacingX, spacingY, angle, spawnStep, tweenStep, rules, tweens, extend, index } = cfg;
  if (!range(count,1,5000) || !range(waves,1,5000) || count * waves > 5000 || !range(interval,1,60000) ||
      !range(index,0,4999) || !range(spawnStep,0,60000) || !range(tweenStep,0,60000) ||
      ![spacingX,spacingY,angle].every(Number.isFinite) || typeof extend !== 'boolean' ||
      !Array.isArray(rules) || !Array.isArray(tweens)) throw Error(msg('检查份数、波数和间隔，每次最多生成 5000 个对象。'));
  const { layout, columns, radius, startAngle, sweep, orient } = { ...sequenceDefaults, ...cfg };
  if (!['linear','grid','radial'].includes(layout)) throw Error(msg('未知的循环排列。'));
  const patternFor = values => api.pattern({ mode: layout, x: values.spacingX, y: values.spacingY, angle: values.angle,
    columns: values.columns, radius: values.radius, start: values.startAngle, sweep: values.sweep, orient,
    mirrorAngleOffset: cfg.mirrorAngleOffset });
  const layoutBase = { spacingX, spacingY, angle, columns, radius, startAngle, sweep };
  const pattern = patternFor(layoutBase);
  const fields = { ...api.fields(host), ...sequenceRuleFields() }, allowed = new Map([...api.props(host),
    ...Object.entries(sequenceTweenProps).map(([key, label]) => ['sequence.' + key, msg('编排属性') + ' · ' + msg(label)])]);
  const parse = expr => api.parse(expr, variables);
  const assigned = new Set();
  const expressions = rules.map(({ key, expr, mode = 'formula' }) => {
    if (!Object.hasOwn(fields,key) || assigned.has(key)) throw Error(msg('属性重复或不适用于选区。'));
    assigned.add(key);
    if (!Object.hasOwn(ruleModes, mode) || typeof expr !== 'string') throw Error(msg('请输入有效的公式。'));
    if (mode === 'formula') return { key, ast: parse(expr) };
    const cycle = cycleMode(mode);
    const raw = cycle ? expr.trim().split(/[,，、\s]+/) : [expr.trim()];
    if (raw.some(v => !v || !Number.isFinite(Number(v)))) throw Error(msg('请填写数值，循环值用逗号分隔。'));
    const values = raw.map(Number);
    return { key, apply(base, i, w) {
      if (mode === 'set') return values[0];
      const position = mode === 'sourceStep' || mode === 'sourceCycle' ? index :
        mode === 'waveStep' || mode === 'waveCycle' ? w : i;
      return cycle ? values[position % values.length] : base + position * values[0];
    } };
  });
  const tracks = tweens.map(tw => {
    const { prop, from, to, delay, dur, type, ease } = tw;
    if (!allowed.has(prop) || !curveTypes.includes(type) || !directions.includes(ease) ||
        isCustom(type) && !isSequenceTween(prop) && !api.customAllowed(host, prop) ||
        type === 'POINTS' && (!validPoints(tw.points) || tw.smooth !== undefined && typeof tw.smooth !== 'boolean')) {
      throw Error(msg('选区不支持这条缓动。'));
    }
    const increments = tw.increments ?? {};
    if (!increments || typeof increments !== 'object' || Array.isArray(increments) ||
        Object.entries(increments).some(([key, rule]) => !tweenValueKeys.includes(key) ||
          !rule || !tweenStepModes.includes(rule.mode) || !Number.isFinite(rule.value))) {
      throw Error(msg('请填写有效的缓动增量。'));
    }
    return { prop, type, ease, data: curveData(tw), increments, from: from === '' ? null : parse(from),
      to: parse(to), delay: parse(delay), dur: parse(dur) };
  });
  const layoutTracks = tracks.filter(t => isSequenceTween(t.prop));
  if (layoutTracks.length && api.canAnimateSequence && !api.canAnimateSequence(host))
    throw Error(msg('当前对象类型暂不支持编排属性动画。'));
  const objectTracks = tracks.filter(t => !isSequenceTween(t.prop));
  const layoutExpressions = expressions.filter(r => isSequenceTween(r.key));
  const objectExpressions = expressions.filter(r => !isSequenceTween(r.key));
  const replaced = new Set(objectTracks.map(t => t.prop));
  const make = (k, sampleTime) => {
    const i = k % count, w = Math.floor(k / count), time = host.time + w * interval + i * spawnStep;
    if (!range(time,0,59999)) throw Error(msg('生成时间超过回合上限。'));
    const b = { ...host, time, tws: host.tws.filter(t => !replaced.has(t.prop)).map(t => ({ ...t })) };
    delete b.repeatEffect;
    const board = api.board(time);
    const values = { i, n: count, w, j: index, time, pi: Math.PI, e: Math.E };
    function evaluate(ast, base, key) {
      const result = api.evaluate(ast, { strictDivision: true, random: api.random(host.id, k, key),
        var: name => name === 'base' ? base : name.startsWith('board.') ? board[name.slice(6)] : values[name] });
      if (!Number.isFinite(result)) throw Error(msg('公式结果无效。') + ' i=' + i + ', w=' + w);
      return result;
    }
    function trackValue(track, name, base, id) {
      const value = track[name] ? evaluate(track[name], base, 'tw' + id + name) : base;
      const rule = track.increments[name];
      const position = rule?.mode === 'sourceStep' ? index : rule?.mode === 'waveStep' ? w : i;
      const result = value + (rule ? position * rule.value : 0);
      if (!Number.isFinite(result)) throw Error(msg('公式结果无效。') + ' i=' + i + ', w=' + w);
      return result;
    }
    function resolveTrack(track, base, id) {
      const delay = Math.round(trackValue(track, 'delay', base, id));
      const dur = Math.round(trackValue(track, 'dur', base, id));
      if (!range(delay,0,60000) || !range(dur,1,60000)) throw Error(msg('缓动延迟不能为负，时长至少为 1 帧。'));
      const t = { prop: track.prop, type: track.type, ease: track.ease, delay, dur,
        to: trackValue(track, 'to', base, id), ...track.data };
      if (track.from || track.increments.from) t.from = trackValue(track, 'from', base, id);
      return t;
    }
    function ruleValue({ key, ast, apply }, base) {
      const field = fields[key];
      let v = apply ? apply(base, i, w) : evaluate(ast, base, key);
      if (!Number.isFinite(v)) throw Error(msg('公式结果无效。'));
      if (field.type === 'integer' || field.options) v = Math.round(v);
      if (v < (field.minimum ?? -Infinity) || v > (field.maximum ?? Infinity) || field.options && !Object.hasOwn(field.options, v))
        throw Error(field.label + msg(' 超出范围。') + ' i=' + i + ', w=' + w);
      return field.type === 'boolean' ? v !== 0 : v;
    }
    // Rules establish each copy's layout before animation resolves its base.
    const ruleLayout = { ...layoutBase };
    for (const rule of layoutExpressions) {
      const key = rule.key.slice(9);
      ruleLayout[key] = ruleValue(rule, layoutBase[key]);
    }
    const layoutTweens = layoutTracks.map((track, id) => {
      const t = resolveTrack(track, ruleLayout[track.prop.slice(9)], 'layout' + id);
      t.delay += i * tweenStep;
      return t;
    }).sort((a, b) => a.delay - b.delay);
    const sampledLayout = { ...ruleLayout };
    const animateSweep = layoutTracks.some(t => t.prop === 'sequence.sweep');
    const sweepSpan = value => value !== 0 && value % 360 === 0 ? value * (count - 1) / count : value;
    if (animateSweep) sampledLayout.sweep = sweepSpan(ruleLayout.sweep);
    const age = Math.max(0, (sampleTime ?? time) - host.time);
    for (const [id, track] of layoutTweens.entries()) {
      if (layoutTweens.slice(0, id).some(t => t.prop === track.prop && track.delay < t.delay + t.dur))
        throw Error(allowed.get(track.prop) + msg(' 的缓动发生重叠。'));
      const key = track.prop.slice(9);
      if (age < track.delay) continue;
      let from = track.from ?? ruleLayout[key], to = track.to;
      if (key === 'sweep') { from = sweepSpan(from); to = sweepSpan(to); }
      const progress = Math.min(1, (age - track.delay) / track.dur);
      sampledLayout[key] = from + (to - from) * twEaseValue(track, progress);
      if (!Number.isFinite(sampledLayout[key])) throw Error(msg('公式结果无效。'));
    }
    sampledLayout.radius = Math.max(0, sampledLayout.radius);
    sampledLayout.columns = Math.max(1, Math.min(5000, Math.round(sampledLayout.columns)));
    const currentPattern = layoutTracks.length || layoutExpressions.length ? patternFor(sampledLayout) : pattern;
    if (animateSweep) currentPattern.inclusive = true;
    const offset = api.place(currentPattern, null, i, count);
    b.x += offset.x; b.y += offset.y; b.angle += offset.angle;
    if (![b.x,b.y,b.angle].every(Number.isFinite)) throw Error(msg('公式结果无效。'));
    for (const rule of objectExpressions) {
      const base = Number(b[rule.key] ?? fields[rule.key].default ?? 0);
      b[rule.key] = ruleValue(rule, base);
    }
    // Translate authored paths along with their origin, retaining relative motion.
    for (const key of ['x','y','angle']) api.shift(b, key, b[key] - host[key]);
    if (b.kind === 'blaster' && !assigned.has('targetAngle')) b.targetAngle += b.angle - host.angle;
    for (const [id, track] of objectTracks.entries()) {
      const { prop } = track, base = api.base(b, prop);
      const t = resolveTrack(track, base, id), { delay, dur } = t;
      if (b.tws.some(t => t.prop === prop && delay < t.delay + t.dur && t.delay < delay + dur)) {
        throw Error(allowed.get(prop) + msg(' 的缓动发生重叠。'));
      }
      b.tws.push(t);
    }
    for (const t of b.tws) {
      t.delay = (t.delay ?? 0) + i * tweenStep;
      const end = t.delay + t.dur + 1;
      if (time + end > 60000) throw Error(msg('动画结束时间超过 60000 帧。'));
      if (extend && b.duration >= 0 && b.duration < end) b.duration = end;
      if (extend && b.timelineCut != null && b.timelineCut < end) b.timelineCut = end;
    }
    for (const t of layoutTweens) {
      const end = host.time + t.delay + t.dur + 1;
      if (end > 60000) throw Error(msg('动画结束时间超过 60000 帧。'));
      if (extend && b.duration >= 0) b.duration = Math.max(b.duration, end - time);
      if (extend && b.timelineCut != null) b.timelineCut = Math.max(b.timelineCut, end - time);
    }
    return b;
  };
  make.animated = layoutTracks.length > 0;
  return make;
}

// The regular exporter supplies numeric slots. Only changing values occupy columns.
// If a copy needs different GML, leave the whole batch to the per-object exporter.
export function sequenceGml(id, children, render, number) {
  const rows = [];
  let template;
  for (const b of children) {
    const row = [b.time];
    const code = render(b, value => {
      row.push(value);
      return '@@' + (row.length - 1) + '@@';
    });
    if (template !== undefined && (code !== template || row.length !== rows[0].length)) return null;
    template = code; rows.push(row);
  }
  rows.sort((a,b) => a[0] - b[0]);
  const columns = [0];
  const body = template.replace(/@@(\d+)@@/g, (_, k) => {
    const first = rows[0][k];
    if (rows.every(row => row[k] === first)) return number(first);
    if (!columns.includes(+k)) columns.push(+k);
    return '_params[' + columns.indexOf(+k) + ']';
  });
  const table = '_seq_' + id, cursor = table + '_next';
  const data = rows.map(row => '    [' + columns.map(k => number(row[k])).join(', ') + ']').join(',\n');
  return ['// Batch #' + id + '  [time, parameters...]', 'if (time == 0) {',
    '    ' + cursor + ' = 0;', '    ' + table + ' = [', data, '    ];', '}',
    'while (' + cursor + ' < array_length(' + table + ') && ' + table + '[' + cursor + '][0] == time) {',
    '    var _params = ' + table + '[' + cursor + '];', '    ' + cursor + '++;',
    body, '    _shot.processed = true;', '    if (_shot.duration >= 0) _shot.alarm[0] = max(1, _shot.duration);',
    '}', ''].join('\n');
}
