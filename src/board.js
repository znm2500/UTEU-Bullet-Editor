// UTEU measures board dimensions from the pivot. Non-rectangular boards use
// symmetric radii, leaving the original side tweens intact for a return to rect.
export const shapes = { rect: '矩形', circle: '圆形', ellipse: '椭圆形', round: '圆角方框',
  diamond: '菱形', triangle: '三角形', polygon: '多边形' };

// Store points in units of the two radii so animated sizes scale the edited
// outline. Both soul confinement and layer clipping require a convex contour.
export function validPolygon(points, sides) {
  if (!Array.isArray(points) || points.length !== sides ||
      !points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) return false;
  return points.every(([x, y], i) => {
    const next = (i + 1) % sides, [u, v] = points[next];
    return points.every(([px, py], j) => j === i || j === next ||
      (u - x) * (py - y) - (v - y) * (px - x) > 1e-5);
  });
}

export function moveVertex(view, index, local) {
  const points = view.vertices.map(([x, y]) => [x / view.left, y / view.up]);
  const [x, y] = points[index], dx = local.x / view.left - x, dy = local.y / view.up - y;
  const at = t => [x + dx * t, y + dy * t];
  // Stop at the last convex position even if the pointer crosses an edge
  // between events. Each edge test varies linearly with a single vertex.
  points[index] = at(1);
  if (!validPolygon(points, points.length)) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      points[index] = at(mid);
      if (validPolygon(points, points.length)) lo = mid;
      else hi = mid;
    }
    points[index] = at(lo);
  }
  return points;
}

export function readShapes(board, invalid) {
  function read(value) {
    const { shape = 'rect', corner = 18, sides = 6 } = value;
    if (!Object.hasOwn(shapes, shape) || !Number.isFinite(corner) || corner < 1 ||
        !Number.isInteger(sides) || sides < 3 || sides > 32) invalid();
    if (value.polygonPoints !== undefined && (shape !== 'polygon' || !validPolygon(value.polygonPoints, sides))) invalid();
    return { shape, corner, sides, ...(value.polygonPoints && { polygonPoints: value.polygonPoints }) };
  }
  const keys = board.shapeKeys ?? [];
  if (!Array.isArray(keys)) invalid();
  const seen = new Set();
  const shapeKeys = keys.map(key => {
    if (!Number.isSafeInteger(key?.time) || key.time < 1 || key.time > 60000 || seen.has(key.time)) invalid();
    seen.add(key.time);
    return { ...read(key), time: key.time };
  }).sort((a, b) => a.time - b.time);
  return { ...read(board), shapeKeys };
}
export function shapeAt(board, time) {
  const value = board.shapeKeys?.findLast(key => key.time <= time) ?? board;
  const result = { shape: value.shape ?? 'rect', corner: value.corner ?? 18, sides: value.sides ?? 6 };
  if (value.polygonPoints) result.polygonPoints = value.polygonPoints;
  return result;
}
export function shapeView(board, dimensions, time, minRadius = 10) {
  const a = Object.assign(dimensions, shapeAt(board, time));
  if (a.shape === 'rect') return a;
  let rx = Math.max(minRadius, (a.left + a.right) / 2), ry = Math.max(minRadius, (a.up + a.down) / 2);
  if (a.shape === 'circle' || a.shape === 'round') rx = ry = Math.min(rx, ry);
  a.left = a.right = rx;
  a.up = a.down = ry;
  a.corner = Math.max(0.5, Math.min(a.corner, rx - 1, ry - 1));
  if (a.shape === 'polygon' && a.polygonPoints) {
    a.vertices = a.polygonPoints.map(([x, y]) => [rx * x, ry * y]);
  } else if (['polygon', 'diamond', 'triangle'].includes(a.shape)) {
    const n = a.shape === 'diamond' ? 4 : a.shape === 'triangle' ? 3 : a.sides;
    a.vertices = Array.from({ length: n }, (_, i) => {
      const t = Math.PI * 2 * i / n;
      return [rx * Math.sin(t), -ry * Math.cos(t)];
    });
  }
  return a;
}
export function boardPathLocal(ctx, a) {
  ctx.beginPath();
  appendBoardShape(ctx, a);
}
function appendBoardShape(ctx, a) {
  if (a.vertices) {
    for (const [i, [x, y]] of a.vertices.entries()) {
      if (i) ctx.lineTo(a.x + x, a.y + y);
      else ctx.moveTo(a.x + x, a.y + y);
    }
  } else if (a.shape === 'round') ctx.roundRect(a.x - a.left, a.y - a.up, 2 * a.left, 2 * a.up, a.corner);
  else if (a.shape === 'ellipse' || a.shape === 'circle') ctx.ellipse(a.x, a.y, a.left, a.up, 0, 0, 2 * Math.PI);
  else ctx.rect(a.x - a.left, a.y - a.up, a.left + a.right, a.up + a.down);
  ctx.closePath();
}
// The combined region is already in room coordinates. Apply the same rotation
// to a single board before using its path as a mask for the whole frame.
export function boardArea(a) {
  if (a.region) return a.region.area;
  const local = new Path2D();
  appendBoardShape(local, a);
  if (!a.angle) return local;
  const area = new Path2D();
  area.addPath(local, new DOMMatrix().translate(a.x, a.y).rotate(-a.angle).translate(-a.x, -a.y));
  return area;
}
// Project a single test point as battle_soul Step_2 does. Ellipse.limit uses
// a radial projection, Points.limit chooses the nearest edge segment.
export function limitLocal(a, x, y) {
  if (a.vertices) {
    let near, best = Infinity, outside = false, prev = a.vertices.at(-1);
    for (const v of a.vertices) {
      const dx = v[0] - prev[0], dy = v[1] - prev[1], px = x - prev[0], py = y - prev[1];
      if (dx === 0 && dy === 0) { prev = v; continue; }
      if (dx * py < dy * px - 1e-7) outside = true;
      const t = Math.max(0, Math.min(1, (dx * px + dy * py) / (dx * dx + dy * dy)));
      const dist = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (dist < best) { best = dist; near = { x: prev[0] + t * dx, y: prev[1] + t * dy }; }
      prev = v;
    }
    return outside ? near : null;
  }
  if (a.shape === 'ellipse' || a.shape === 'circle') {
    const scale = Math.hypot(x / a.left, y / a.up);
    return scale > 1 + 1e-9 ? { x: x / scale, y: y / scale } : null;
  }
  const r = a.shape === 'round' ? a.corner : 0;
  const cx = Math.max(-a.left + r, Math.min(a.right - r, x));
  const cy = Math.max(-a.up + r, Math.min(a.down - r, y));
  const d = Math.hypot(x - cx, y - cy);
  return d > r + 1e-8 ? { x: cx + (x - cx) * r / d, y: cy + (y - cy) * r / d } : null;
}
export function hasShapes(board) {
  return !!(board.shapeKeys?.length || board.shape && board.shape !== 'rect');
}
// Requires UTEU e934c19 or newer. Keep other boards and cover masks registered.
const replaceMain = `_uteu_replace_board = method(battle_board, function(_kind) {
    mainboard.destroy();
    switch (_kind) {
        case "rect": mainboard = Battle_CreateBoardRect(x, y, up, down, left, right, 0, angle); break;
        case "circle": mainboard = Battle_CreateBoardCircle(x, y, 10); break;
        case "ellipse": mainboard = Battle_CreateBoardEllipse(x, y, 10, 10); break;
        case "round": mainboard = Battle_CreateBoardRoundrect(x, y, 20, 2); break;
        default: mainboard = Battle_CreateBoardPoints(x, y); break;
    }
});`;
const resizeMain = `if (_uteu_shape != "rect") {
    var _main = battle_board.mainboard;
    var _rx = max(10, (battle_board.left + battle_board.right) * 0.5);
    var _ry = max(10, (battle_board.up + battle_board.down) * 0.5);
    _main.x = battle_board.x;
    _main.y = battle_board.y;
    _main.angle = battle_board.angle;
    switch (_uteu_shape) {
        case "circle":
            _main.radius_x = min(_rx, _ry);
            _main.radius_y = _main.radius_x;
            break;
        case "ellipse":
            _main.radius_x = _rx;
            _main.radius_y = _ry;
            break;
        case "round":
            _main.size = min(_rx, _ry) * 2;
            _main.corner_radius = min(_uteu_corner, _rx - 1, _ry - 1);
            _main.update();
            _main.hrect.update();
            _main.vrect.update();
            break;
        default:
            if (_uteu_rx != _rx || _uteu_ry != _ry) {
                _uteu_rx = _rx;
                _uteu_ry = _ry;
                _main.listVertex = [];
                for (var _v = 0; _v < _uteu_sides; _v++) {
                    if (array_length(_uteu_points)) {
                        var _pt = _uteu_points[_v];
                        array_push(_main.listVertex, [_rx * _pt[0], _ry * _pt[1]]);
                    } else {
                        var _rad = _v * 360 / _uteu_sides;
                        array_push(_main.listVertex, [_rx * dsin(_rad), -_ry * dcos(_rad)]);
                    }
                }
                _main.updateDivide();
            }
    }
}`;
export const restoreBoard = 'if (instance_exists(battle_board) && variable_instance_exists(id, "_uteu_shape") && _uteu_shape != "rect") { _uteu_replace_board("rect"); _uteu_shape = "rect"; }';
export function boardGml(board, number) {
  if (!hasShapes(board)) return '';
  let out = '\nif (time == 0) {\n' + replaceMain.replace(/^/gm, '    ') + '\n}\n';
  for (const { time, shape, sides, corner, polygonPoints } of [{ time: 0, ...shapeAt(board, 0) }, ...(board.shapeKeys || [])]) {
    const count = shape === 'diamond' ? 4 : shape === 'triangle' ? 3 : sides;
    out += 'if (time == ' + number(time) + ') {\n' +
      '    _uteu_shape = "' + (Object.hasOwn(shapes, shape) ? shape : 'rect') + '";\n' +
      '    _uteu_sides = ' + number(count) + '; _uteu_corner = ' + number(corner) + ';\n' +
      '    _uteu_points = [' + (polygonPoints || []).map(([x, y]) => '[' + number(x) + ', ' + number(y) + ']').join(', ') + '];\n' +
      '    _uteu_rx = -1; _uteu_ry = -1;\n' +
      '    _uteu_replace_board(_uteu_shape);\n}\n';
  }
  return out + resizeMain + '\n';
}
// Translate every polygon half-plane inward by the greatest projected soul
// probe. Clipping once per edge avoids oscillation at sharp triangle corners.
export function polygonForSoul(a) {
  const rad = a.angle * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
  let points = a.vertices;
  for (const [i, [x, y]] of a.vertices.entries()) {
    const next = a.vertices[(i + 1) % a.vertices.length];
    const dx = next[0] - x, dy = next[1] - y;
    const pad = 8 * Math.max(Math.abs(dx * s - dy * c), Math.abs(dx * c + dy * s));
    const dist = p => dx * (p[1] - y) - dy * (p[0] - x) - pad;
    const output = [];
    let prev = points.at(-1), d = dist(prev);
    for (const v of points) {
      const e = dist(v);
      if ((d < 0) !== (e < 0)) {
        const t = d / (d - e);
        output.push([prev[0] + (v[0] - prev[0]) * t, prev[1] + (v[1] - prev[1]) * t]);
      }
      if (e >= 0) output.push(v);
      prev = v; d = e;
    }
    if (output.length < 3) return null;
    points = output;
  }
  return points;
}
