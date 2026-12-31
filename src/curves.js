const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const nativeCurves = ['LINEAR', 'SINE', 'QUAD', 'CUBIC', 'QUART', 'QUINT', 'EXPO', 'CIRC', 'BACK', 'ELASTIC', 'BOUNCE'];
export const curveTypes = [...nativeCurves, 'POINTS', 'CUSTOM'];
export const directions = ['IN', 'OUT', 'IN_OUT'];
export const isCustom = type => type === 'CUSTOM' || type === 'POINTS';
export const curveLabels = {
  LINEAR: '线性', SINE: '正弦', QUAD: '二次', CUBIC: '三次', QUART: '四次', QUINT: '五次',
  EXPO: '指数', CIRC: '圆形', BACK: '回退', ELASTIC: '弹性', BOUNCE: '弹跳', CUSTOM: '贝塞尔',
  POINTS: '自定义曲线', IN: '缓入', OUT: '缓出', IN_OUT: '缓入缓出'
};

/* ---------------- 缓动（对应 Anim_Init 的 ANIM_TWEEN / ANIM_EASE） ---------------- */
function easeOutBounce(t) {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) { t -= 1.5 / 2.75; return 7.5625 * t * t + 0.75; }
  if (t < 2.5 / 2.75) { t -= 2.25 / 2.75; return 7.5625 * t * t + 0.9375; }
  t -= 2.625 / 2.75;
  return 7.5625 * t * t + 0.984375;
}

function easeIn(type, t, over) {
  const s = 1.70158 * (over || 1);
  switch (type) {
    case 'LINEAR': return t;
    case 'SINE': return 1 - Math.cos(t * Math.PI / 2);
    case 'QUAD': return t * t;
    case 'CUBIC': return t * t * t;
    case 'QUART': return t * t * t * t;
    case 'QUINT': return t * t * t * t * t;
    case 'EXPO': return t === 0 ? 0 : Math.pow(2, 10 * (t - 1));
    case 'CIRC': return -(Math.sqrt(1 - t * t) - 1);
    case 'BACK': return t * t * ((s + 1) * t - s);
    case 'ELASTIC': {
      if (t === 0) return 0;
      if (t === 1) return 1;
      const p = 0.3, sh = p / 4;
      return -Math.pow(2, 10 * (t - 1)) * Math.sin((t - 1 - sh) * (2 * Math.PI) / p);
    }
    case 'BOUNCE': return 1 - easeOutBounce(1 - t);
  }
  return t;
}

function easeOut(type, t, over) {
  const s = 1.70158 * (over || 1);
  switch (type) {
    case 'LINEAR': return t;
    case 'SINE': return Math.sin(t * Math.PI / 2);
    case 'QUAD': return -t * (t - 2);
    case 'CUBIC': { const u = t - 1; return u * u * u + 1; }
    case 'QUART': { const u = t - 1; return -(u * u * u * u - 1); }
    case 'QUINT': { const u = t - 1; return u * u * u * u * u + 1; }
    case 'EXPO': return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
    case 'CIRC': return Math.sqrt(1 - (t - 1) * (t - 1));
    case 'BACK': { const u = t - 1; return u * u * ((s + 1) * u + s) + 1; }
    case 'ELASTIC': {
      if (t === 0) return 0;
      if (t === 1) return 1;
      const p = 0.3, sh = p / 4;
      return Math.pow(2, -10 * t) * Math.sin((t - sh) * (2 * Math.PI) / p) + 1;
    }
    case 'BOUNCE': return easeOutBounce(t);
  }
  return t;
}

export function easeValue(type, ease, t) {
  t = clamp(t, 0, 1);
  if (ease === 'IN') return easeIn(type, t, 1);
  if (ease === 'OUT') return easeOut(type, t, 1);
  // UTEU's BOUNCE.IN_OUT uses the outgoing curve for both halves.
  if (type === 'BOUNCE' && t < 0.5) return easeOutBounce(t * 2) / 2;
  if (t < 0.5) return easeIn(type, t * 2, 1.525) / 2;
  return 0.5 + easeOut(type, t * 2 - 1, 1.525) / 2;
}

const DEFAULT_BEZ = [0.25, 0.1, 0.25, 1];
export const BEZ_PRESETS = [
  ['线性', [0, 0, 1, 1]],
  ['缓入', [0.42, 0, 1, 1]],
  ['缓出', [0, 0, 0.58, 1]],
  ['缓入缓出', [0.42, 0, 0.58, 1]],
  ['强缓入', [0.7, 0, 1, 1]],
  ['强缓出', [0, 0, 0.3, 1]],
  ['回弹', [0.34, 1.56, 0.64, 1]],
  ['慢启动', [0.6, 0.04, 0.98, 0.34]]
];
// Projects store only the interior controls as [x1, y1, x2, y2, ...].
// An empty array is a straight line. Two controls keep the original cubic path.
export function twBez(tw) {
  const b = tw?.bez;
  return Array.isArray(b) && b.length % 2 === 0 ? b : DEFAULT_BEZ;
}

export function bezControls(bez) {
  return Array.from({ length: bez.length / 2 }, (_, i) => [bez[2 * i], bez[2 * i + 1]]);
}

// Evaluate the same control polygon as UTEU's Bezier_GetValue. Reuse the
// scratch space for the X search, then evaluate Y once at the final parameter.
export function bezCoord(bez, axis, t, work) {
  const u = 1 - t;
  if (!bez.length) return t;
  if (bez.length === 2) return 2 * u * t * bez[axis] + t * t;
  if (bez.length === 4) {
    return 3 * u * u * t * bez[axis] + 3 * u * t * t * bez[axis + 2] + t * t * t;
  }
  const degree = bez.length / 2 + 1;
  work[0] = 0;
  for (let i = 1; i < degree; i++) work[i] = bez[2 * (i - 1) + axis];
  work[degree] = 1;
  for (let n = degree; n > 0; n--) {
    for (let i = 0; i < n; i++) work[i] += (work[i + 1] - work[i]) * t;
  }
  return work[0];
}

function bezierEase(bez, p) {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  if (!bez.length) return p;
  const work = bez.length > 4 ? new Float64Array(bez.length / 2 + 2) : null;
  let lo = 0, hi = 1, t = p;
  for (let i = 0; i < 24; i++) {
    t = (lo + hi) / 2;
    if (bezCoord(bez, 0, t, work) > p) hi = t; else lo = t;
  }
  return bezCoord(bez, 1, t, work);
}

// Only interior points are stored. The endpoints always map 0 to 0 and 1 to 1.
export function validPoints(points) {
  return Array.isArray(points) && points.every((point, i) =>
    Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
    point[0] > (i ? points[i - 1][0] : 0) && point[0] < 1);
}

export function curveData(tw) {
  if (tw.type === 'POINTS') {
    const points = validPoints(tw.points) ? tw.points : [[0.25, 0.1], [0.75, 0.9]];
    return { points: points.map(([x, y]) => [x, y]), smooth: tw.smooth !== false };
  }
  if (tw.type === 'CUSTOM') {
    const bez = twBez(tw).map((v, i) => {
      const n = v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : (DEFAULT_BEZ[i] ?? 0);
      return i % 2 ? n : clamp(n, 0, 1);
    });
    // Higher degrees need ordered X coordinates for a single-valued time axis.
    // Cubic handles may cross, as in existing projects.
    if (bez.length > 4) return { bez: bezControls(bez).sort((a, b) => a[0] - b[0]).flat() };
    return { bez };
  }
  return {};
}

// Share the same cubic coefficients between the graph, playback and curve assets.
// Edits replace the points array, so repeated frame samples can reuse these segments.
const cache = new WeakMap();
export function pointSegments(tw) {
  const { points, smooth = true } = tw;
  const saved = cache.get(points);
  if (saved?.smooth === smooth) return saved.segments;
  const keys = [[0, 0], ...points, [1, 1]];
  const slopes = keys.slice(1).map(([x, y], i) => (y - keys[i][1]) / (x - keys[i][0]));
  // Harmonic-mean tangents are flat at reversals and preserve monotone intervals.
  const tangent = i => {
    if (!i) return slopes[0];
    if (i === slopes.length) return slopes[i - 1];
    const l = slopes[i - 1], r = slopes[i];
    return l * r > 0 ? 2 / (1 / l + 1 / r) : 0;
  };
  const segments = slopes.map((_, i) => {
    const [x, y] = keys[i], [end, to] = keys[i + 1];
    const width = end - x, delta = to - y;
    const c = smooth ? width * tangent(i) : delta;
    const d = smooth ? width * tangent(i + 1) : delta;
    return { x, y, end, to, width, a: smooth ? c + d - 2 * delta : 0,
      b: smooth ? 3 * delta - 2 * c - d : 0, c, d };
  });
  cache.set(points, { smooth, segments });
  return segments;
}

export function twEaseValue(tw, p) {
  if (tw?.type === 'CUSTOM') return bezierEase(twBez(tw), p);
  if (tw?.type === 'POINTS') {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    const s = pointSegments(tw).find(s => p <= s.end);
    if (p === s.end) return s.to;
    const u = (p - s.x) / s.width;
    return ((s.a * u + s.b) * u + s.c) * u + s.y;
  }
  return easeValue(tw?.type ?? 'LINEAR', tw?.ease ?? 'IN', p);
}

// GameMaker's Bezier channel stores tangent offsets from each key. A third of
// the segment width makes its X coordinate linear in the curve parameter, so
// these handles describe the same Hermite polynomial used by the preview.
export function pointCurveChannel(tw) {
  const segments = pointSegments(tw);
  const smooth = tw.smooth !== false;
  const points = [{ x: 0, y: 0, th0: 0, tv0: 0, th1: 0, tv1: 0 }];
  for (const [i, s] of segments.entries()) {
    points[i].th1 = smooth ? s.width / 3 : 0;
    points[i].tv1 = smooth ? s.c / 3 : 0;
    points.push({ x: s.end, y: s.to, th0: smooth ? -s.width / 3 : 0,
      tv0: smooth ? -s.d / 3 : 0, th1: 0, tv1: 0 });
  }
  return { function: smooth ? 2 : 0, points };
}
