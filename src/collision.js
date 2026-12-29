// Room coordinates, clockwise degrees. spr_battle_soul has a 10 × 10 mask
// inside its 16 × 16 sprite. Contact at a shared edge is still a clear gap.
export const soulHalfSize = 5;

export function maskBox(pose, halfWidth, halfHeight, offset = 0) {
  const rad = pose.angle * Math.PI / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  return {
    x: pose.x + offset * c, y: pose.y + offset * s, c, s, halfWidth, halfHeight,
    dx: halfWidth * Math.abs(c) + halfHeight * Math.abs(s),
    dy: halfWidth * Math.abs(s) + halfHeight * Math.abs(c)
  };
}

// Both bone sprites have 6 px end caps outside the shaft collision mask.
export function boneMask(v) {
  return maskBox(v, Math.max(0, v.length / 2 - 1), 3, v.anchored ? (v.length + 10) / 2 : 0);
}

// Separating axes in the room and on the rotated projectile. Check the
// actual square, including its corners, without enlarging diagonal gaps.
export function touchesSoul(box, point) {
  if (box.halfWidth <= 0 || box.halfHeight <= 0) return false;
  const x = point.x - box.x, y = point.y - box.y;
  const reach = soulHalfSize * (Math.abs(box.c) + Math.abs(box.s));
  const eps = 1e-8;
  return Math.abs(x) + eps < box.dx + soulHalfSize && Math.abs(y) + eps < box.dy + soulHalfSize &&
    Math.abs(x * box.c + y * box.s) + eps < box.halfWidth + reach &&
    Math.abs(y * box.c - x * box.s) + eps < box.halfHeight + reach;
}

export function harmful(type, moving) {
  if (type === 3) return false;
  if (type === 1) return moving;
  if (type === 2) return !moving;
  return true;
}

// The GB draws a pulsating sprite. UTEU uses the unmodulated beam scale
// and a 14 px mask, and stops checking it early in the fade.
export function beamAt(frame, fire, fade, sx, sy) {
  const timer = frame - fire + 1, fading = Math.max(0, frame - fade + 1);
  if (timer <= 0 || fading >= 20) return null;
  const height = Math.abs(sy) * Math.min(timer, 9) / 5 * Math.pow(0.8, fading / 2);
  const alpha = 1 - 0.05 * fading;
  return { start: 30 * sx, width: 800 * 16, height, alpha, timer, active: alpha >= 0.8 && height > 0.05 };
}
