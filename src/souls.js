export const soulColors = {
  soulRed: '#ff0000', soulBlue: '#0000ff', soulGravity: '#0000ff', soulGreen: '#00ff00',
  soulPurple: '#800080', soulYellow: '#ffff00', soulAqua: '#00ffff', soulOrange: '#f8941d'
};
export const soulHints = {
  soulGreen: '方向键转动护盾，挡住格挡箭矢。按住 X 或 Shift 减速。',
  soulPurple: '沿轨道移动，点按垂直方向键换轨。网格交点可转向。',
  soulYellow: '方向键移动，按 Z 或回车射击。鼠标瞄准时也可点击画布射击。',
  soulAqua: '松键传送模式下，按方向键移动落点，松开后传送。靠近弹幕模式的感应半径为 30。',
  soulOrange: '自动沿最后的方向持续移动，支持八方向转向。按住 X 或 Shift 减速。'
};
const rad = Math.PI / 180;
export function railsFor(actor, origin) {
  const xs = [], ys = [];
  const n = Math.min(16, Math.max(0, Math.round(actor.railPairs ?? 1)));
  for (let i = -n; i <= n; i++) {
    const d = i * Math.max(11, actor.railGap ?? 32);
    if (actor.railMode !== 0 && actor.railMode != null) xs.push(origin.x + d);
    if (actor.railMode !== 1) ys.push(origin.y + d);
  }
  return { xs, ys };
}
export function stepRails(point, actor, input, contains) {
  const { xs, ys } = point.rails ??= railsFor(actor, point);
  if (point.cross) {
    const c = point.cross;
    point[c.axis] = c.to + (c.from - c.to) * --c.left / 10;
    if (!c.left) point.cross = null;
    return;
  }
  const ix = xs.findIndex(v => Math.abs(v - point.x) <= 5);
  const iy = ys.findIndex(v => Math.abs(v - point.y) <= 5);
  const { horizontal, vertical, speed, pressed } = input;
  if (ix >= 0 && vertical) { point.x = xs[ix]; point.y += vertical * speed; }
  if (iy >= 0 && horizontal) { point.y = ys[iy]; point.x += horizontal * speed; }
  const move = (axis, values, index, dir) => {
    const to = values[index + dir];
    if (index < 0 || !dir || to == null || !contains({ ...point, [axis]: to + dir * 8 })) return;
    point.cross = { axis, from: values[index], to, left: 10 };
  };
  if (ix < 0) move('y', ys, iy, Number(pressed.has('ArrowDown')) - Number(pressed.has('ArrowUp')));
  if (iy < 0) move('x', xs, ix, Number(pressed.has('ArrowRight')) - Number(pressed.has('ArrowLeft')));
}
export function stepShield(point, actor, { held, pressed, speed }) {
  let angle = point.shield ?? actor.shieldAngle ?? 90;
  if (actor.shieldMode === 0) {
    const dir = ['Up', 'Left', 'Down', 'Right'].find(k => pressed.has('Arrow' + k));
    if (dir && !point.turn) {
      const change = ({ Up: 90, Left: 180, Down: -90, Right: 0 })[dir] - angle;
      const delta = change > 180 ? change - 360 : change < -180 ? change + 360 : change;
      if (delta) point.turn = { from: angle, delta, t: 0, duration: Math.abs(delta) / (10 * speed) };
    }
    if (point.turn) {
      const t = point.turn;
      angle = t.from + t.delta * (1 - Math.cos(Math.PI * Math.min(1, ++t.t / t.duration))) / 2;
      if (t.t >= t.duration) point.turn = null;
    }
  } else {
    // Match the continuous steering in soul_block/Step_0, including its
    // direction priority and stationary antipodes.
    const step = 2 * speed;
    const turn = (to, sign) => Math.abs(angle - to) < step ? to : angle + Math.sign(sign) * step;
    if (held.has('ArrowLeft')) angle = turn(180, (180 - angle) * angle);
    else if (held.has('ArrowUp')) angle = turn(90, (90 - angle) * (angle + 90));
    else if (held.has('ArrowRight')) angle = turn(0, -angle);
    else if (held.has('ArrowDown')) angle = turn(-90, (angle - 90) * (angle + 90));
  }
  point.shield = angle > 180 ? angle - 360 : angle < -180 ? angle + 360 : angle;
  point.flash = Math.max(0, (point.flash || 0) - 1);
}
// Test the arrow's 25 x 13 mask against the 3 x 60 shield in both local bases.
export function arrowBlocked(point, arrow) {
  const a = -point.shield * rad, b = arrow.angle * rad;
  const ax = Math.cos(a), ay = Math.sin(a), bx = Math.cos(b), by = Math.sin(b);
  const dx = arrow.x + 12.5 * bx - point.x - 31.5 * ax;
  const dy = arrow.y + 12.5 * by - point.y - 31.5 * ay;
  const c = Math.abs(Math.cos(a - b)), s = Math.abs(Math.sin(a - b));
  return Math.abs(dx * ax + dy * ay) <= 1.5 + 12.5 * c + 6.5 * s &&
    Math.abs(dx * ay - dy * ax) <= 30 + 12.5 * s + 6.5 * c &&
    Math.abs(dx * bx + dy * by) <= 12.5 + 1.5 * c + 30 * s &&
    Math.abs(dx * by - dy * bx) <= 6.5 + 1.5 * s + 30 * c;
}
export function setupSoul(b, num) {
  switch (b.kind) {
    case 'soulBlue': case 'soulGravity':
      return 'gravity_jump = ' + num(b.jumpGravity ?? 0.15) + '; gravity_fall = ' + num(b.fallGravity ?? 0.15) +
        '; jump_speed = ' + num(b.jumpSpeed ?? 4.8) + '; max_speed = ' + num(b.maxFall ?? 20) + '; ';
    case 'soulGreen':
      return 'type = ' + (b.shieldMode === 0 ? 0 : 1) + '; a.type = type; a.image_angle = ' + num(b.shieldAngle ?? 90) + '; a.x = x; a.y = y; ';
    case 'soulPurple': {
      const { xs, ys } = railsFor(b, { x: 0, y: 0 });
      return xs.map(d => 'AddPoint(x + (' + num(d) + '), y, 1, 0); ').join('') +
        ys.map(d => 'AddPoint(x, y + (' + num(d) + '), 0, 1); ').join('');
    }
    case 'soulYellow':
      return b.aimMode ? 'type = 1; if (!instance_exists(battle_soul_yellow_target)) instance_create_depth(x, y, -9999, battle_soul_yellow_target); ' : 'type = 0; ';
    case 'soulOrange': return 'dir = ' + num(b.orangeDir) + '; ';
    case 'soulAqua': return 'type = ' + (b.aquaMode === 0 ? 0 : 1) + '; soul_auxiliary.x = x; soul_auxiliary.y = y; ';
    default: return '';
  }
}
// The native confirm binding only fires in mode 0. Mode 1 already handles a
// pointer tap in Gesture_64, so add just the missing keyboard binding.
export const aimedShot = `
if (instance_exists(battle_soul_yellow) && instance_exists(battle_soul_yellow_target)) {
    with (battle_soul_yellow) {
        if (type == 1 && moveable && Battle_GetState() == BATTLE_STATE.IN_TURN && Input_IsPressed(INPUT.CONFIRM)) {
            var _shot = instance_create_depth(x, y, DEPTH_BATTLE.SOUL + 1, battle_soul_yellow_bullet);
            _shot.image_angle = point_direction(x, y, battle_soul_yellow_target.x, battle_soul_yellow_target.y) - 90;
        }
    }
}
`;
