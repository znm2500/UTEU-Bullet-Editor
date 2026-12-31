import { msg } from './i18n.js';

// Both the clip end and the turn end are exclusive. -1 leaves that limit open.
export function emissionCount(host, first, end = Infinity, start = host.time) {
  const span = Math.min(host.duration < 0 ? Infinity : host.duration, end - start);
  const limit = host.emitCount === -1 ? Infinity : host.emitCount;
  return Math.max(0, Math.min(limit, Math.ceil((span - first) / host.emitInterval)));
}

// Only instantiate shots whose lifetimes intersect the requested frames.
export function shotsBetween(plan, from, to) {
  const { start, period, count, life, cache, skip } = plan;
  const lo = Math.max(0, Math.floor((from - life - start) / period) + 1);
  const hi = Math.min(count - 1, Math.floor((to - start) / period));
  for (const i of cache.keys()) if (i < lo || i > hi) cache.delete(i);
  const result = [];
  for (let i = lo; i <= hi; i++) {
    if (skip.has(i)) continue;
    if (!cache.has(i)) cache.set(i, plan.make(i).bone);
    result.push(cache.get(i));
  }
  return result;
}

// One Step condition and constructor per pattern. Constant velocity needs
// two samples at most. For animated origins store only changing values.
export function periodicGml(plan, render, number, total) {
  const { start, period, count, skip, emitter, key, linear, expire } = plan;
  if (!count || skip.size === count) return '';
  const prefix = '_emit_' + key, age = prefix + '_t', index = prefix + '_i';
  const shot = prefix + '_shot';
  const init = [], body = [], columns = [];
  let template;
  for (let i = 0; i < (linear ? Math.min(2, count) : count); i++) {
    let slot = 0;
    const code = render(plan.make(i).bone, shot, value => {
      (columns[slot] ??= []).push(value);
      return '@@' + slot++ + '@@';
    });
    if (i && code !== template) throw Error(msg('发射参数结构发生变化 #{id}', { id: emitter.id }));
    template = code;
  }
  const expressions = columns.map((values, k) => {
    const base = values[0];
    if (values.every(v => v === base)) return number(base);
    if (linear) return '(' + number(base) + ' + ' + index + ' * (' + number(values[1] - base) + '))';
    const name = prefix + '_v' + k;
    init.push(name + ' = [' + values.map(number).join(', ') + '];');
    return name + '[' + index + ']';
  });
  const spawn = template.replace(/@@(\d+)@@/g, (_, k) => expressions[k]);
  const limits = [age + ' >= 0'];
  if (emitter.duration >= 0 || emitter.emitCount !== -1) limits.push(age + ' < ' + count * period);
  limits.push(age + ' % ' + period + ' == 0');
  const lines = ['// Step · #' + emitter.id, 'var ' + age + ' = time - ' + start + ';'];
  // Keep only overlapping handles. Retire the old one before spawning its replacement.
  if (expire && start + expire < total) {
    const pool = prefix + '_pool', due = prefix + '_due', slot = prefix + '_slot';
    const slots = Math.min(count, Math.ceil(expire / period));
    init.push(pool + ' = array_create(' + slots + ', noone);');
    const handle = pool + '[' + slot + ']';
    lines.push('var ' + due + ' = ' + age + ' - ' + expire + ';',
      'if (' + due + ' >= 0 && ' + due + ' < ' + count * period + ' && ' + due + ' % ' + period + ' == 0) {',
      '    var ' + slot + ' = (' + due + ' div ' + period + ') % ' + slots + ';');
    if (plan.arrayStart != null) {
      lines.push('    if (is_array(' + handle + ')) {',
        '        for (var _cut_i = ' + plan.arrayStart + '; _cut_i < array_length(' + handle + '); _cut_i++) {',
        '            if (instance_exists(' + handle + '[_cut_i])) instance_destroy(' + handle + '[_cut_i]);',
        '        }', '    }');
    } else lines.push('    if (instance_exists(' + handle + ')) instance_destroy(' + handle + ');');
    lines.push('    ' + handle + ' = noone;', '}');
    body.push(pool + '[' + index + ' % ' + slots + '] = ' + shot + ';');
  }
  if (init.length) lines.push('if (time == 0) {', ...init.map(s => '    ' + s), '}');
  lines.push('if (' + limits.join(' && ') + ') {', '    var ' + index + ' = ' + age + ' div ' + period + ';');
  if (skip.size) lines.push('    if (' + [...skip].map(i => index + ' != ' + i).join(' && ') + ') {');
  const pad = skip.size ? '        ' : '    ';
  for (const line of [spawn, ...body]) lines.push(pad + line.trim().replace(/\n/g, '\n' + pad));
  if (skip.size) lines.push('    }');
  lines.push('}', '');
  return lines.join('\n');
}
