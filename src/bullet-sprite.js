import { msg } from './i18n.js';

const sprites = new Map();

// Freeze a single frame for playback, the hitbox, and the composite/layer PNGs.
async function decodeSprite(blob) {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    const width = image.naturalWidth, height = image.naturalHeight;
    if (!width || !height || width * height > 16777216) throw Error();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    let left = width, right = -1, top = height, bottom = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!pixels[(y * width + x) * 4 + 3]) continue;
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = y;
      }
    }
    if (right < 0) throw Error();
    return { canvas, width, height, left, right, top, bottom,
      xorigin: Math.floor(width / 2), yorigin: Math.floor(height / 2), tints: new Map() };
  } finally { URL.revokeObjectURL(url); }
}

export function spriteEntry(asset, getBlob, refresh) {
  if (!sprites.has(asset.id)) {
    const entry = {};
    entry.ready = decodeSprite(getBlob(asset)).then(sprite => { entry.sprite = sprite; }, () => { entry.failed = true; })
      .then(() => { refresh(); return entry.sprite; });
    sprites.set(asset.id, entry);
  }
  return sprites.get(asset.id);
}

export function spritePixels(sprite, type) {
  if (!type) return sprite.canvas;
  if (!sprite.tints.has(type)) {
    // Match battle_bullet's image_blend without tinting transparent pixels.
    const rgb = [[255,255,255], [20,196,255], [248,148,29], [0,255,0], [255,255,0]][type];
    if (!rgb) return sprite.canvas;
    const canvas = sprite.canvas.cloneNode();
    const ctx = canvas.getContext('2d');
    ctx.drawImage(sprite.canvas, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.data.length; i += 4) {
      for (let k = 0; k < 3; k++) data.data[i + k] *= rgb[k] / 255;
    }
    ctx.putImageData(data, 0, 0);
    sprite.tints.set(type, canvas);
  }
  return sprite.tints.get(type);
}

// Bounds are in local sprite coordinates. Negative scales mirror the offset too.
export function spriteRect(sprite, sx, sy, opaque = false) {
  if (!sprite) return { x: 0, y: 0, w: Math.abs(sx) * 5, h: Math.abs(sy) * 5 };
  const { width, height, xorigin, yorigin } = sprite;
  const { left, right, top, bottom } = opaque ? sprite : { left: 0, right: width - 1, top: 0, bottom: height - 1 };
  return {
    x: ((right + left + 1) / 2 - xorigin) * sx, y: ((bottom + top + 1) / 2 - yorigin) * sy,
    w: (right - left + 1) * Math.abs(sx) / 2, h: (bottom - top + 1) * Math.abs(sy) / 2
  };
}

export async function packageSprites(bindings) {
  const images = new Map();
  let bytes = 0;
  for (const { name, asset, entry } of bindings) {
    const key = name.toLowerCase();
    const previous = images.get(key);
    if (key === 'spr_default' || name.length > 96 || (previous && (previous.id !== asset?.id || previous.name !== name))) {
      throw Error(msg('请为每张弹幕贴图设置不同的精灵资源名，最多 96 个字符。') + ' ' + name);
    }
    if (previous) continue;
    const sprite = await entry?.ready;
    if (!sprite) throw Error(msg('请重新绑定弹幕贴图') + ' · ' + name);
    const png = sprite.canvas.toDataURL('image/png').split(',')[1];
    if (!png) throw Error(msg('无法导出弹幕贴图') + ' · ' + name);
    bytes += png.length * 1.5; // GameMaker stores the composite and layer separately.
    if (bytes > 32 * 1024 * 1024) throw Error(msg('资源包超过 32 MiB'));
    images.set(key, { name, id: asset.id, sprite, png });
  }
  return [...images.values()];
}
