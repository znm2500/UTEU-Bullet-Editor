import { msg } from './i18n.js';

export const attackNames = { gate: '夹缝骨', spike: '逐根刺出', gb: '定点龙骨炮' };
export const sides = {
  gate: ['right','left','swap','both'], spike: ['bottom','top','swap','both'],
  gb: ['left','right','top','bottom','swap','both','cross','four']
};
export const defaults = {
  gate: { side: 'swap', series: [0,-20,20], count: 2, spacing: 15, gap: 46, speed: 4, life: 90, reverse: 0, brake: 16, shiftDelay: 0, shiftTime: 0 },
  spike: { side: 'both', series: [38,52,38], count: 9, spacing: 14, stagger: 3, rise: 6, hold: 15, fall: 8, curve: 'CUBIC', order: 'forward', sequence: 'wave' },
  gb: { side: 'cross', series: [0], aim: 'soul', margin: 48, move: 15, wait: 12, fire: 12, scale: 1 }
};
export const limits = {
  shiftDelay: [0,60000], shiftTime: [0,60000], interval: [1,60000], count: [1,128], spacing: [0,2000,0.1], gap: [12,1200,0.1], speed: [0.1,100,0.1],
  life: [1,60000], reverse: [0,60000], brake: [1,60000], stagger: [0,600], rise: [1,600], hold: [0,3600], fall: [1,600],
  margin: [0,640], move: [1,600], wait: [1,600], fire: [1,600], scale: [0.1,8,0.1]
};
const enums = { clock: ['local','global'], color: ['white','blue','orange','swap'], aim: ['soul','board'],
  order: ['forward','reverse','swap'], sequence: ['wave','bone'], curve: ['LINEAR','SINE','CUBIC','QUART','BACK','EXPO'] };
export function readAttack(a) {
  if (!a || !Object.hasOwn(defaults, a.mode)) throw new Error(msg('攻击段类型无效。'));
  const data = { mode: a.mode };
  for (const key of ['interval','clock','color',...Object.keys(defaults[a.mode])]) {
    const v = a[key], range = limits[key];
    if (key === 'series') {
      if (!Array.isArray(v) || !v.length || v.length > 128 || v.some(n => !Number.isFinite(n) || n < (a.mode === 'spike' ? 1 : -2000) || n > 2000)) {
        throw new Error(msg('请用逗号分隔数值，刺出的长度必须为正数。'));
      }
    } else if (range ? !Number.isFinite(v) || v < range[0] || v > range[1] || (!range[2] && !Number.isInteger(v)) :
      !(key === 'side' ? sides[a.mode] : enums[key]).includes(v)) throw new Error(msg('请检查攻击段参数。'));
    data[key] = v;
  }
  if (a.mode === 'gate' && a.reverse && a.reverse + a.brake >= a.life) throw new Error(msg('折返结束帧必须早于骨头消失帧。'));
  if (a.mode === 'gate' && a.shiftTime && a.shiftTime + a.shiftDelay >= a.life) throw new Error(msg('移缝结束帧必须早于骨头消失帧。'));
  return data;
}
export function attackPlan(b) {
  const a = readAttack(b.attack);
  const last = b.time + b.duration - 1;
  if (!Number.isSafeInteger(b.time) || b.time < 0 || !Number.isSafeInteger(b.duration) || b.duration < 1 || last >= 60000) {
    throw new Error(msg('触发区间应在第 0 到 59999 帧之间。'));
  }
  const first = a.clock === 'global' ? Math.ceil(b.time / a.interval) * a.interval : b.time;
  const waves = Math.floor((last - first) / a.interval) + 1;
  if (waves < 1) throw new Error(msg('区间内没有触发帧，请调整间隔或计时基准。'));
  const perWave = a.mode === 'gb' ? ({ four: 4, both: 2, cross: 2 }[a.side] || 1) :
    a.count * (a.mode === 'gate' ? 2 : 1) * (a.side === 'both' ? 2 : 1);
  if (waves * perWave > 5000) throw new Error(msg('单段生成数量超过 5000，请缩短区间或增加间隔。'));
  const frames = Array.from({ length: waves }, (_, i) => first + i * a.interval);
  return { a, first, last, frames, perWave, size: perWave * waves };
}
const tone = (a, n) => a.color === 'swap' ? 1 + n % 2 : enums.color.indexOf(a.color);
function directions(a, n) {
  const [first, second] = sides[a.mode];
  if (a.side === 'swap') return [n % 2 ? second : first];
  if (a.side === 'both') return [first, second];
  if (a.side === 'four') return ['left','top','right','bottom'];
  if (a.side === 'cross') return n % 2 ? ['right','bottom'] : ['left','top'];
  return [a.side];
}
// Keep the GB target fixed after the spawn tick, even if the soul moves during charge.
export function captureAim(b, soul) {
  if (!b.aimAxis) return;
  b[b.aimAxis] = soul[b.aimAxis] + b.aimShift;
}
export function expandAttack(host, api, plan = attackPlan(host)) {
  const { a, frames } = plan;
  const result = [];
  for (const [wave, time] of frames.entries()) {
    const board = api.board(time), item = a.series[wave % a.series.length];
    const left = board.x - board.left, right = board.x + board.right;
    const top = board.y - board.up, bottom = board.y + board.down;
    const type = tone(a, wave);
    const gap = Math.min(a.gap, bottom - top - 20);
    const gapY = offset => Math.max(top + 10 + gap / 2, Math.min(bottom - 10 - gap / 2, board.y + offset));
    if (a.mode === 'gate' && bottom - top <= 20) throw new Error(msg('战斗框高度须大于 20 像素。'));
    function spawn(kind, fields) {
      const id = 'wave_' + host.id + '_' + result.length;
      const b = Object.assign(api.make(kind, id), { time, type, emissionRoot: host.id, attackRoot: host.id }, fields);
      result.push(b); return b;
    }
    for (const side of directions(a, wave)) {
      if (a.mode === 'gb') {
        const horizontal = side === 'left' || side === 'right';
        const axis = horizontal ? 'y' : 'x';
        const sign = side === 'left' || side === 'top' ? 1 : -1;
        const along = (a.aim === 'soul' ? api.soul(time) : board)[axis] + item;
        const edge = { left, right, top, bottom }[side];
        const angle = { left: 0, right: 180, top: 270, bottom: 90 }[side];
        const start = edge - sign * (a.margin + 160);
        const shot = spawn('blaster', { x: horizontal ? start : along, y: horizontal ? along : start,
          angle, targetAngle: angle, targetX: horizontal ? sign * 160 : 0, targetY: horizontal ? 0 : sign * 160,
          scaleX: a.scale, scaleY: a.scale, moveTime: a.move, pause: a.wait, duration: a.fire, releaseStay: 0 });
        if (a.aim === 'soul') Object.assign(shot, { aimAxis: axis, aimShift: item });
        continue;
      }
      for (let i = 0; i < a.count; i++) {
        if (a.mode === 'gate') {
          const sign = side === 'left' ? 1 : -1;
          const x = (sign === 1 ? left : right) - sign * (12 + i * a.spacing);
          // UTEU stretches a 14-pixel single-ended sprite to length + 10.
          const center = gapY(item);
          const shift = gapY(a.series[(wave + 1) % a.series.length]) - center;
          for (const above of [true, false]) {
            const length = (above ? center - top : bottom - center) - gap / 2 - 10;
            const b = spawn('normal', { x, y: above ? top : bottom, length, angle: above ? 270 : 90,
              point: 1, hspeed: sign * a.speed, duration: a.life });
            if (a.shiftTime) b.tws.push({ prop: 'length', from: length, to: length + (above ? shift : -shift),
              delay: a.shiftDelay, dur: a.shiftTime, type: 'SINE', ease: 'IN_OUT' });
            if (a.reverse) b.tws.push({ prop: 'hspeed', from: b.hspeed, to: -b.hspeed, delay: a.reverse,
              dur: a.brake, type: 'SINE', ease: 'IN_OUT' });
          }
        } else {
          const above = side === 'top';
          const reversed = a.order === 'reverse' || (a.order === 'swap' && wave % 2 === 1);
          const dir = (above && a.side === 'both' ? -1 : 1) * (reversed ? -1 : 1);
          const x = board.x + dir * (i - (a.count - 1) / 2) * a.spacing;
          const delay = i * a.stagger, reach = a.sequence === 'bone' ? a.series[i % a.series.length] : item;
          const b = spawn('normal', { x, y: above ? top - 10 : bottom + 10, angle: above ? 270 : 90,
            point: 1, length: 0, duration: delay + a.rise + a.hold + a.fall + 1 });
          b.tws = [
            { prop: 'length', from: 0, to: reach, delay, dur: a.rise, type: a.curve, ease: 'OUT' },
            { prop: 'length', from: reach, to: 0, delay: delay + a.rise + a.hold, dur: a.fall, type: a.curve, ease: 'IN' }
          ];
        }
      }
    }
  }
  return result;
}
// Emit one timing condition per clip. Count and interval changes never duplicate GML blocks.
export function attackGml(host, plan = attackPlan(host)) {
  const { a, last, first } = plan;
  const ref = a.clock === 'global' ? 'time' : '(time - ' + host.time + ')';
  const test = plan.frames.length === 1 ? 'time == ' + first :
    'time >= ' + host.time + ' && time <= ' + last + ' && (' + ref + ' mod ' + a.interval + ') == 0';
  const lines = ['// ' + attackNames[a.mode] + ' #' + host.id, 'if (' + test + ') {'];
  const put = (s, indent = 1) => lines.push('    '.repeat(indent) + s);
  put('var _wave = (time - ' + first + ') div ' + a.interval + ';');
  put('var _values = [' + a.series.join(', ') + '];');
  put('var _value = _values[_wave mod array_length(_values)];');
  put('var _tone = ' + (a.color === 'swap' ? '1 + (_wave mod 2)' : tone(a, 0)) + ';');
  const top = 'battle_board.y - battle_board.up', bottom = 'battle_board.y + battle_board.down';
  const left = 'battle_board.x - battle_board.left', right = 'battle_board.x + battle_board.right';
  if (a.mode === 'gb') {
    const aim = a.aim === 'soul' ? 'battle_soul' : 'battle_board';
    const fire = (side, indent) => {
      const h = side === 'left' || side === 'right';
      const op = side === 'left' || side === 'top' ? ' - ' : ' + ';
      const pos = { left, right, top, bottom }[side] + op;
      const angle = { left: 0, right: 180, top: 270, bottom: 90 }[side];
      const along = aim + (h ? '.y' : '.x') + ' + _value';
      const args = h ? [pos + (a.margin + 160), along, pos + a.margin, along] : [along, pos + (a.margin + 160), along, pos + a.margin];
      put('Battle_MakeGB(' + [...args, angle, angle, a.scale, a.scale, '_tone', a.wait, a.fire, a.move].join(', ') + ');', indent);
    };
    if (a.side === 'cross' || a.side === 'swap') {
      put('if ((_wave mod 2) == 0) {');
      for (const side of directions(a, 0)) fire(side, 2);
      put('} else {');
      for (const side of directions(a, 1)) fire(side, 2);
      put('}');
    } else for (const side of directions(a, 0)) fire(side, 1);
  } else {
    put('var _top = ' + top + ', _bottom = ' + bottom + ';');
    const both = a.side === 'both';
    if (a.mode === 'gate') {
      put('var _half = min(' + a.gap + ', max(0, _bottom - _top - 20)) * 0.5;');
      put('var _gap_y = clamp(battle_board.y + _value, _top + 10 + _half, _bottom - 10 - _half);');
      if (a.shiftTime) put('var _shift = clamp(battle_board.y + _values[(_wave + 1) mod array_length(_values)], _top + 10 + _half, _bottom - 10 - _half) - _gap_y;');
    }
    const side = a.side === 'swap' ? '(_wave mod 2)' : String(sides[a.mode].indexOf(a.side));
    if (both) put('for (var _edge = 0; _edge < 2; _edge++) {');
    else put('var _edge = ' + side + ';');
    const d = both ? 2 : 1;
    put('for (var _i = 0; _i < ' + a.count + '; _i++) {', d);
    const inner = s => put(s, d + 1);
    // UTEU Begin Step retries alarm initialization on every non-following bone.
    // These bones have no follow transform, so finish setup once on their spawn frame.
    const expire = name => {
      inner(name + '.processed = true;');
      inner(name + '.alarm[0] = ' + name + '.duration;');
    };
    if (a.mode === 'gate') {
      inner('var _dir = _edge == 0 ? -1 : 1;');
      inner('var _px = (_edge == 0 ? ' + right + ' : ' + left + ') - _dir * (12 + _i * ' + a.spacing + ');');
      inner('var _vx = _dir * ' + a.speed + ';');
      for (const [name, y, length, angle] of [['_upper','_top','_gap_y - _top',270],['_lower','_bottom','_bottom - _gap_y',90]]) {
        inner('var ' + name + ' = Battle_MakeBone(_px, ' + y + ', ' + length + ' - _half - 10, _vx, 0, _tone, 0, ' + angle + ', 0, 0, ' + a.life + ', 0, 0, noone, 0, 1);');
        expire(name);
        if (a.shiftTime) inner('Anim_Create(' + name + ', "length", ANIM_TWEEN.SINE, ANIM_EASE.IN_OUT, ' + name + '.length, ' + (angle === 270 ? '_shift' : '-_shift') + ', ' + a.shiftTime + ', ' + a.shiftDelay + ');');
        if (a.reverse) inner('Anim_Create(' + name + ', "hspeed", ANIM_TWEEN.SINE, ANIM_EASE.IN_OUT, _vx, -2 * _vx, ' + a.brake + ', ' + a.reverse + ');');
      }
    } else {
      const dir = a.order === 'swap' ? '((_wave mod 2) == 0 ? 1 : -1)' : a.order === 'reverse' ? '-1' : '1';
      inner('var _dir = ' + dir + (both ? ' * (_edge == 0 ? 1 : -1)' : '') + ';');
      inner('var _px = battle_board.x + _dir * (_i - ' + (a.count - 1) / 2 + ') * ' + a.spacing + ';');
      if (a.sequence === 'bone') inner('_value = _values[_i mod array_length(_values)];');
      inner('var _wait = _i * ' + a.stagger + ';');
      inner('var _spike = Battle_MakeBone(_px, _edge == 0 ? _bottom + 10 : _top - 10, 0, 0, 0, _tone, 0, _edge == 0 ? 90 : 270, 0, 0, _wait + ' + (a.rise + a.hold + a.fall + 1) + ', 0, 0, noone, 0, 1);');
      expire('_spike');
      inner('Anim_Create(_spike, "length", ANIM_TWEEN.' + a.curve + ', ANIM_EASE.OUT, 0, _value, ' + a.rise + ', _wait);');
      inner('Anim_Create(_spike, "length", ANIM_TWEEN.' + a.curve + ', ANIM_EASE.IN, _value, -_value, ' + a.fall + ', _wait + ' + (a.rise + a.hold) + ');');
    }
    put('}', d);
    if (both) put('}');
  }
  return lines.join('\n') + '\n}\n';
}
