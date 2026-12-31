import { msg, initLanguage } from './i18n.js';
import { suggestName, resourceNames, createPackage } from './uteu.js';
import { soulColors, soulHints, railsFor, stepRails, stepShield, arrowBlocked, setupSoul, aimedShot } from './souls.js';
import { boneDefinitions, soulKinds, specialKinds, isSoul, isMediaObject, numberField, integerField } from './definitions.js';
import { shapes, shapeAt, shapeView, readShapes, validPolygon, moveVertex, boardPathLocal, boardArea, limitLocal, polygonForSoul, boardGml, hasShapes, restoreBoard } from './board.js';
import { isBoardLayer, layerShape, uniformLayer, layerShapes, layerView, combineBoards, drawRegion,
  confineToRegion, layerStateGml, removeLayerGml, layerGml } from './board-layers.js';
import { desktop, notify } from './desktop.js';
import { attackPlan, attackGml, expandAttack, attackNames, readAttack, captureAim } from './attack.js';
import { waveEditor } from './wave.js';
import { staggerEditor } from './stagger.js';
import { compileSequence, sequenceGml } from './sequence.js';
import { emissionCount, shotsBetween, periodicGml } from './emitter.js';
import { composer } from './composer.js';
import { soulHalfSize, maskBox, boneMask, touchesSoul, harmful, beamAt } from './collision.js';
import { curveLabels, curveTypes as TWQ_TYPES, directions as TWQ_EASES, nativeCurves, isCustom,
  curveData, validPoints, twBez, twEaseValue, easeValue } from './curves.js';
import { curveButton, drawCurveClip, editCurve } from './curve-editor.js';
import { shakerFrames, shakerOffset, shakerGml } from './shaker.js';
import { spriteEntry, spritePixels, spriteRect, packageSprites } from './bullet-sprite.js';
import { presetMirror } from './preset-transform.js';
import { presetParameterTools } from './preset-parameters.js';
import { presetParameterPanel } from './preset-parameter-panel.js';
import { presetAnimationTools } from './preset-animation.js';
import { workspaceHistory, writeWorkspace, localDatabase, projectDrafts } from './workspace.js';

/* =========================================================================
   UTEU-Bullet Editor · 桌面弹幕编辑器
   - 房间坐标：640×480，原点左上
   - 战斗框：中心 (x,y) + 半宽 left/right + 半高 up/down（与 battle_board 一致）
   - 骨头：对齐 Battle_MakeBone 参数；两端贴图头部 + 6px 白色中段，length 为生成函数参数
   - 导出：带 if (time == N) 的回合 Step_0.gml 片段
   ========================================================================= */
(async function () {
  'use strict';


  // Canvas does not inherit CSS fonts. Read the active locale's stack once per switch.
  let canvasFamily = 'FZXS, Galmuri11, sans-serif';
  let labelFont = '17px ' + canvasFamily;
  let smallCanvasSize = 14;
  let smallCanvasFont = smallCanvasSize + 'px ' + canvasFamily;
  function syncCanvasFonts() {
    const style = getComputedStyle(document.body);
    canvasFamily = style.fontFamily;
    labelFont = style.fontSize + ' ' + canvasFamily;
    smallCanvasSize = Math.max(14, Math.round(parseFloat(style.fontSize) * .83));
    smallCanvasFont = smallCanvasSize + 'px ' + canvasFamily;
  }

  const GAME_W = 640, GAME_H = 480, GRID = 10, BONE_W = 6, HEAD_H = 10;
  const TL_TICKS = 28, TL_LABEL_HEIGHT = 24, TL_PAD_R = 8;
  let TL_RULER = TL_TICKS;
  let TL_LANE = 34;
  const STORAGE_KEY = 'uteu_v1';
  const TYPE_COLORS = ['#ffffff', 'rgb(20,196,255)', 'rgb(248,148,29)', 'rgb(0,255,0)', '#ffff00'];

  /* 工程贴图 spr_bone（14×10，横向骨骼） */
  const BONE_SPRITE_SRC = 'spr_bone.png';
  const boneImg = new Image();
  let boneTinted = null;

  function buildBoneTinted(img) {
    const list = [];
    for (let t = 0; t < TYPE_COLORS.length; t++) {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      if (t !== 0) {
        g.globalCompositeOperation = 'multiply';
        g.fillStyle = TYPE_COLORS[t];
        g.fillRect(0, 0, c.width, c.height);
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(img, 0, 0);
      }
      list.push(c);
    }
    return list;
  }

  boneImg.onload = function () {
    boneTinted = buildBoneTinted(boneImg);
    draw();
  };
  boneImg.src = BONE_SPRITE_SRC;

  const gmAssetRoot = 'assets/gm/';
  const gmSprites = {
    spr_soul_block: [-17, 30, 2], spr_battle_soul_yellow_target: [15, 15, 1], spr_battle_soul_yellow_bullet: [4, 6, 1],
    spr_arrow: [0, 11, 3], spr_gb: [36, 21, 4], spr_gb_beam: [0, 8, 1], spr_battle_soul: [8, 8, 2],
    spr_battle_platform_green: [2, 4, 1], spr_battle_platform_purple: [2, 4, 1],
    spr_soul_light: [301, 325, 1], spr_soul_guangbiao: [12, 4, 2], spr_bone_1: [0, 5, 1]
  };
  const gmImages = new Map();
  const gmTints = new Map();
  // 工程贴图只设置了横向切线，所有切片均为 Stretch。
  const gmHorizontalSlices = {
    spr_gb_beam: [6, 0], spr_bone_1: [6, 6],
    spr_battle_platform_green: [1, 1], spr_battle_platform_purple: [1, 1]
  };

  function drawHorizontalSlices(sprite, x, y, width, height, left, right) {
    if (width <= 0 || height <= 0) return;
    const borderScale = Math.min(1, width / (left + right));
    const leftWidth = left * borderScale;
    const rightWidth = right * borderScale;
    const centerWidth = width - leftWidth - rightWidth;
    const sw = sprite.width;
    const sh = sprite.height;
    ctx.drawImage(sprite, 0, 0, left, sh, x, y, leftWidth, height);
    if (centerWidth > 0) {
      ctx.drawImage(sprite, left, 0, sw - left - right, sh, x + leftWidth, y, centerWidth, height);
    }
    if (right) ctx.drawImage(sprite, sw - right, 0, right, sh, x + width - rightWidth, y, rightWidth, height);
  }

  function drawGmSprite(name, frame = 0, sx = 1, sy = sx, color = null) {
    const [ox, oy, frames] = gmSprites[name];
    const key = name + '-' + clamp(Math.floor(frame), 0, frames - 1);
    if (!gmImages.has(key)) {
      const img = new Image();
      img.onload = () => { draw(); if ($('wave').open) wavePanel.paint(); if ($('sequence').open) sequencePanel.paint(); };
      gmImages.set(key, img);
      img.src = gmAssetRoot + key + '.png';
    }
    const img = gmImages.get(key);
    if (!img.naturalWidth) return false;
    let sprite = img;
    if (color) {
      const tint = key + ':' + color;
      if (!gmTints.has(tint)) {
        const layer = document.createElement('canvas');
        layer.width = img.naturalWidth;
        layer.height = img.naturalHeight;
        const g = layer.getContext('2d');
        g.drawImage(img, 0, 0);
        g.globalCompositeOperation = 'multiply';
        g.fillStyle = color;
        g.fillRect(0, 0, layer.width, layer.height);
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(img, 0, 0);
        gmTints.set(tint, layer);
      }
      sprite = gmTints.get(tint);
    }
    const slice = gmHorizontalSlices[name];
    if (slice) drawHorizontalSlices(sprite, -ox * sx, -oy * sy, sprite.width * sx, sprite.height * sy, ...slice);
    else ctx.drawImage(sprite, -ox * sx, -oy * sy, sprite.width * sx, sprite.height * sy);
    return true;
  }

  /* 背景参考：战斗界面底部两行 UI（已裁切，黑底透明），仅作排版参考 */
  const UI_REF_Y = 396;
  const UI_REF_SRC = 'ui_ref.png';
  const uiRefImg = new Image();
  let uiRefReady = false;
  uiRefImg.onload = function () { uiRefReady = true; draw(); };
  uiRefImg.src = UI_REF_SRC;

  const DEFAULT_BOARD = { x: 320, y: 320, angle: 0, up: 65, down: 65, left: 65, right: 65, tws: [] };

  const cv = document.getElementById('cv');
  let ctx = cv.getContext('2d');

  const DEFAULT_TIMELINE_TOTAL = 600;
  function defaultCamera() {
    const fields = boneDefinitions.camera.parameters;
    return { ...Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.default ?? 0])),
      id: 'camera', kind: 'camera', time: 0, duration: -1, tws: [], movable: true, target: '' };
  }

  function cameraPoseData(source = {}) {
    return {
      x: finiteModNumber(source.x, 0), y: finiteModNumber(source.y, 0),
      angle: finiteModNumber(source.angle, 0),
      scale: Math.max(0.01, finiteModNumber(source.scale, finiteModNumber(source.scale_x, finiteModNumber(source.scale_y, 1))))
    };
  }

  function cameraTracks(items) {
    return (Array.isArray(items) ? items : []).flatMap(item => {
      if (!item || !['x', 'y', 'angle', 'scale', 'scale_x'].includes(item.prop)) return [];
      return [{ ...item, prop: item.prop === 'scale_x' ? 'scale' : item.prop }];
    });
  }

  // UTEU camera.target expects one instance, not a layer struct or a group.
  function canTargetCameraObject(b) {
    return !!b && !b.repeatEffect && !isEmitter(b) && !boneMode(b).pair &&
      (!specialKinds.has(b.kind) || ['platform', 'blaster', 'guardArrow'].includes(b.kind));
  }

  function initializeCamera(workspace, saved = workspace.camera) {
    const cues = workspace.bones.filter(b => b.kind === 'camera').sort((a, b) => a.time - b.time);
    workspace.bones = workspace.bones.filter(b => b.kind !== 'camera');
    const source = saved || (cues[0]?.time === 0 ? cues.shift() : {});
    const camera = { ...defaultCamera(), ...cameraPoseData(source), movable: source.movable !== false };
    if (isSceneParent(source.target) || (Number.isSafeInteger(source.target) &&
        canTargetCameraObject(workspace.bones.find(b => b.id === source.target)))) camera.target = source.target;
    camera.tws = cameraTracks(source.tws).map(t => normalizeCustom(camera, t));
    if (source.mods) camera.mods = normalizedMods({ mods: cameraTracks(source.mods) }, modHostProps(camera));
    const legacy = (Array.isArray(source.cues) ? source.cues : []).concat(cues);
    if (legacy.length) camera.cues = legacy.map(cue => ({ kind: 'camera', time: cue.time, ...cameraPoseData(cue) }));
    workspace.camera = camera;
  }

  const sceneState = { total: DEFAULT_TIMELINE_TOTAL, board: Object.assign({}, DEFAULT_BOARD, { tws: [] }),
    camera: defaultCamera(), bones: [] };
  let state = sceneState;
  const fallbackSoul = { id: -1, kind: 'soulRed', time: 0, duration: -1, angle: 0, type: 0, tws: [] };

  function effectiveSoulCues(embedded, timeOf = cue => cue.time, visible = () => true) {
    const cues = new Map();
    for (const cue of state.bones.filter(isSoul).map(creationHost).concat(embedded)) {
      if (visible(cue)) cues.set(timeOf(cue), cue);
    }
    return [...cues].map(([t, b]) => ({ b, t })).sort((a, b) => a.t - b.t);
  }

  function soulAtTime(time) {
    const visible = previewVisibility();
    return effectiveSoulCues(emissionSchedule().soulCues, undefined,
      cue => cue.emissionRoot == null || soulIsVisible(cue, visible))
      .findLast(cue => cue.t <= time)?.b || fallbackSoul;
  }

  function soulIsVisible(soul, visible = previewVisibility()) {
    return !soul.hidden && visible(boneById(soul.emissionRoot) || soul);
  }
  let presetLibrary = [];
  let settings = { grid: true, snap: false, snapStep: 10, angleSnap: false, angleStep: 15, twoPoint: false, twoPointAngle: false, showOut: false };
  let zoom = 2;
  let autoFit = true;
  function fitZoom() {
    const available = Math.min((stageEl.clientWidth - 32) / GAME_W, (stageEl.clientHeight - 32) / GAME_H);
    return clamp(Math.floor(available * 4) / 4, 0.5, 1);
  }
  let dpr = 1;
  let selected = new Set();
  let boardSelected = false;
  let nextId = 1;
  const edits = workspaceHistory();
  let projectFile = null;
  let drag = null;
  let dragRowId = null;
  let clipboard = [];
  let copiedTweens = [];
  let curTime = 0;
  let playing = false;
  let playRequest = 0;
  const previewRemoved = new Set();
  let playLast = 0;
  let playSpeed = 1;
  let tlZoom = 1;
  let tlOffset = 0;
  let tlDrag = null;
  let tlHover = null;
  let tlHoverBoneId = null;
  let abA = null, abB = null;
  const TL_H_KEY = 'uteu_tlh';
  const TL_H_DEFAULT = Math.min(186, Math.max(132, Math.round(window.innerHeight * 0.20))), TL_H_MIN = 44;
  let tlHeight = TL_H_DEFAULT;
  const TL_TOTAL_KEY = 'uteu_tltotal';

  const $ = (id) => document.getElementById(id);

  /* ---------------- 工具 ---------------- */
  const S = (v) => v / zoom;                                // 屏幕像素 -> 游戏单位
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  let canvasSnap = false;
  const coordinateSnap = () => settings.snap || canvasSnap;
  const snapAbs = (v) => coordinateSnap() ? Math.round(v / settings.snapStep) * settings.snapStep : Math.round(v);
  /* 吸附以 战斗框 左上角为基准 */
  const snapV = (v, axis) => {
    if (!coordinateSnap()) return Math.round(v);
    const r = boardRect();
    const base = axis === 'y' ? r.y : r.x;
    return Math.round((v - base) / settings.snapStep) * settings.snapStep + base;
  };
  const normAngle = (a) => { a = a % 360; return a < 0 ? a + 360 : a; };
  const snapAngle = (a) => settings.angleSnap ? normAngle(Math.round(a / settings.angleStep) * settings.angleStep) : normAngle(a);
  const pointDir = (x1, y1, x2, y2) => normAngle(Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI);
  const fmt = (n) => Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);

  let indexedBones, boneIndices;
  function boneById(id) {
    if (id === 'camera') return state.camera;
    if (id == null) return undefined;
    const list = state.bones;
    if (indexedBones !== list || boneIndices.size !== list.length) {
      indexedBones = list;
      boneIndices = new Map(list.map((b, index) => [b.id, index]));
    }
    const index = boneIndices.get(id);
    if (index !== undefined && list[index]?.id === id) return list[index];
    // A reorder or a one-for-one replacement can leave the length unchanged.
    const found = list.findIndex(b => b.id === id);
    if (found < 0) return undefined;
    boneIndices.set(id, found);
    return list[found];
  }
  function primaryBone() {
    for (const id of selected) { const b = boneById(id); if (b) return b; }
    return null;
  }
  // 跳板的 length 是完整宽度，骨头的 length 不含两端骨节。
  function endCapWidth(v) { return v.src?.kind === 'platform' ? 0 : 10; }
  function halfVisible(v) { return (v.length + endCapWidth(v)) / 2; }
  function snappedLength(v, width) {
    const min = v.src.kind === 'platform' ? 1 : 0;
    return Math.max(min, snapAbs(width - endCapWidth(v)));
  }
  function shaftBounds(v) {
    // 跳板高 9 像素，原点距顶边 4 像素。
    return v.src.kind === 'platform'
      ? { x: 0, y: 0.5, w: halfVisible(v), h: 4.5 }
      : { x: 0, y: 0, w: halfVisible(v), h: HEAD_H / 2 };
  }

  function customAllowed(host, prop) {
    // Rotated instances move X/Y tracks to templateMotion. Their other tracks still export per frame.
    return !isEmitter(host) && modHostProps(host, true).includes(prop);
  }
  function normalizeCustom(host, tw, board = false) {
    if (!isCustom(tw.type)) return tw;
    if (!(board ? BOARD_PROPS.includes(tw.prop) : customAllowed(host, tw.prop))) {
      tw.type = 'CIRC';
      return tw;
    }
    return Object.assign(tw, curveData(tw));
  }

  function tweenProgress(tw, dt) {
    const d = Math.max(1, tw.dur || 1);
    return clamp((dt - (tw.delay || 0)) / d, 0, 1);
  }

  // Resolve one axis at a time, from the last explicit placement forward.
  // This also covers seek and parent binding without replaying player inputs.
  function soulContinuityBase(host, prop) {
    if ((prop !== 'x' && prop !== 'y') || host.resetPosition || !host.id) return null;
    const cues = state.bones.filter(isSoul).map(creationHost).sort((a, b) => a.time - b.time || a.id - b.id);
    const index = cues.findIndex(b => b.id === host.id);
    if (index < 0 || !index && !host.time) return null;
    let first = index;
    while (first && !cues[first].resetPosition) first--;
    let value = state.board[prop];
    for (let i = first; i < index; i++) {
      const prev = cues[i];
      if (prev.kind === 'soulGravity') continue;
      if (prev.resetPosition || !i && !prev.time) value = prev[prop];
      const elapsed = cues[i + 1].time - prev.time;
      const source = { ...prev, resetPosition: 1, [prop]: value };
      value = tweenValue(source, prop, elapsed);
      if (prev.followBoard) value += boardView(cues[i + 1].time)[prop] - boardView(prev.time)[prop];
    }
    return value;
  }

  /* 缓动的初始值：显式 from 优先，否则取宿主生成时的属性值 */
  function twBase(host, prop, baseOnly = false) {
    host = creationHost(host);
    if (host.kind === 'presetInstance' && prop.startsWith('param.')) {
      const preset = presetById(host.presetId);
      return preset ? presetParameters.values(preset, host.presetValues)[prop.slice(6)] ?? 0 : 0;
    }
    if (host !== state.board) {
      const mode = boneMode(host);
      if (isSoul(host)) {
        const base = soulContinuityBase(host, prop);
        if (base !== null) return base;
      }
      if (mode.edge) {
        const [axis, side, sign, angle] = mode.edge;
        if (prop === 'angle') return angle + (host.emissionAngle ?? 0);
        if (prop === axis) {
          const a = boardView(host.time, !baseOnly);
          const edge = mode.definition.placement[axis];
          return a[axis] + sign * (a[side] - (host.point ? 0 : (edge.addHalfLength ? host.length / 2 : 0) + (edge.inset ?? 0))) +
          (host.loopEdgeOffset ?? 0);
        }
        if (prop === (axis === 'x' ? 'hspeed' : 'vspeed')) return 0;
      }
      if (mode.pair && prop === 'angle') return mode.definition.parameters.angle.default + (host.emissionAngle ?? 0);
      if (mode.pair && PAIR_LENGTH_KEYS.includes(prop)) {
        return Math.max(0, host[prop] ?? pairParts(host)[PAIR_LENGTH_KEYS.indexOf(prop)].length);
      }
      return host[prop] ?? mode.definition.parameters[prop]?.default ?? 0;
    }
    return host[prop] || 0;
  }
  function twStart(host, tw, baseOnly = false) {
    return typeof tw.from === 'number' ? tw.from : twBase(host, tw.prop, baseOnly);
  }
  /* 把某个属性的缓动整体平移 delta（to 与显式 from 一起动），曲线形状不变 */
  function shiftTw(host, prop, delta) {
    if (!delta) return;
    (Array.isArray(host.tws) ? host.tws : []).forEach(function (t) {
      if (!t || t.prop !== prop) return;
      t.to += delta;
      if (typeof t.from === 'number') t.from += delta;
    });
  }

  /* 轨迹手柄编辑各轴最后结束的一项；同时结束时取队列中靠后的项。 */
  function lastTween(b, prop) {
    let last = null;
    for (const t of b.tws || []) {
      if (t && t.prop === prop && (!last || twSpan(t).e >= twSpan(last).e)) last = t;
    }
    return last;
  }
  function xTw(b) {
    return lastTween(b, 'x');
  }
  function yTw(b) {
    return lastTween(b, 'y');
  }

  /* 统一一条缓动的字段（旧存档兼容） */
  function normTw(b, t) {
    const o = Object.assign({ prop: 'x', dur: 60, delay: 0, type: 'CIRC', ease: 'OUT' }, t || {});
    if (!boneTweenProps(b).some(function ([key]) { return key === o.prop; })) o.prop = 'angle';
    if (typeof o.to !== 'number') o.to = twBase(b, o.prop);
    if (typeof o.from === 'number' && isFinite(o.from)) o.from = o.from;
    else delete o.from;
    delete o.tx;
    delete o.ty;
    o.dur = Math.max(1, Math.round(o.dur || 1));
    o.delay = Math.max(0, Math.round(o.delay || 0));
    return normalizeCustom(b, o);
  }

  /* 旧版单一位置缓动（tx/ty）拆成 x、y 两条 */
  function legacyPosTws(b, t) {
    const base = {
      dur: t.dur === undefined ? 60 : t.dur,
      delay: t.delay || 0,
      type: t.type || 'CIRC',
      ease: t.ease || 'OUT'
    };
    const out = [];
    out.push(normTw(b, Object.assign({}, base, {
      prop: 'x', to: typeof t.tx === 'number' ? t.tx : b.x + 120
    })));
    out.push(normTw(b, Object.assign({}, base, {
      prop: 'y', to: typeof t.ty === 'number' ? t.ty : b.y
    })));
    return out;
  }

  /* 战斗框位置、角度和四边宽度 */
  const BOARD_PROPS = ['x', 'y', 'angle', 'up', 'down', 'left', 'right'];
  function normBoardTw(a, t) {
    const o = Object.assign({ prop: 'x', dur: 60, delay: 0, type: 'CIRC', ease: 'OUT' }, t || {});
    if (BOARD_PROPS.indexOf(o.prop) < 0) o.prop = 'x';
    if (typeof o.to !== 'number') o.to = a[o.prop];
    if (typeof o.from === 'number' && isFinite(o.from)) o.from = o.from;
    else delete o.from;
    delete o.tx;
    delete o.ty;
    o.dur = Math.max(1, Math.round(o.dur || 1));
    o.delay = Math.max(0, Math.round(o.delay || 0));
    return normalizeCustom(a, o, true);
  }
  const formulaArity = new Map(Object.entries({ sin: 1, cos: 1, tan: 1, abs: 1, min: 2, max: 2, clamp: 3, floor: 1, ceil: 1, round: 1, sqrt: 1, pow: 2, lerp: 3, sign: 1, random: 1, random_range: 2, irandom: 1, irandom_range: 2, choose: 1 }));
  // Preserve the short formula names in older projects.
  const BOARD_ALIAS = Object.fromEntries(BOARD_PROPS.flatMap(key => [['board.' + key, key], ['a' + key, key]]));

  const MOD_LABELS = { formula: '公式', random: '随机', shaker: '抖动' };
  const MOD_SPEED = { x: 'hspeed', y: 'vspeed', angle: 'rotate' };
  const MOD_BONE_PROPS = [...new Set(['x', 'y', 'angle', 'length', 'hspeed', 'vspeed', 'rotate', 'alpha',
    'angleX', 'angleY', 'angleZ', 'rotateX', 'rotateY', 'rotateZ', 'scaleX', 'scaleY', 'scaleZ', 'gap',
    'radiusX', 'radiusY', 'ringRotate', 'phase', 'extraAngle', 'scale',
    ...Object.values(boneDefinitions).flatMap(definition => Object.keys(definition.parameters)),
    'emitCount', 'emitInterval', 'emitOffset', 'emitPhase', 'loopCount'])];

  const BONE_REF_RE = new RegExp('^b(\\d+)\\.(' + MOD_BONE_PROPS.join('|') + ')$');

  function modRuntimeProps(host, forCurve = false) {
    if (!host) return [];
    host = creationOrigins.get(host) || host;
    if (isBoardLayer(host)) return boneMode(host).definition.tweenable;
    if (host === state.board) return BOARD_PROPS;
    if (host.kind === 'camera') return ['x', 'y', 'angle', 'scale'];
    if (host.kind === 'presetInstance') return ['x', 'y', 'angle', ...presetAnimation.props(host).map(([key]) => key)];
    if (host.kind === 'parent') return boneMode(host).definition.tweenable;
    if (host.kind === 'loop') return ['x', 'y', 'angle'];
    if (isEmitter(host)) return ['x', 'y', 'angle', 'hspeed', 'vspeed', 'rotate'];
    if (specialKinds.has(host.kind) && !['platform', 'texture'].includes(host.kind)) return [];
    const supported = boneTweenProps(host).map(([prop]) => prop);
    return supported;
  }

  function modPropertyFields(host) {
    if (!host) return {};
    host = creationOrigins.get(host) || host;
    if (host === state.board) return {
      ...Object.fromEntries(BOARD_PROPS.map(key => [key, numberField(propertyName(host, key), 0, ['x','y','angle'].includes(key) ? undefined : 10)])),
      corner: numberField(msg('圆角半径'), 18, 1),
      sides: { ...integerField(msg('边数'), 6, 3), maximum: 32 }
    };
    const fields = { ...boneMode(host).definition.parameters };
    if (isEmitter(host)) Object.assign(fields, {
      ...boneDefinitions.parent.parameters,
      emitCount: { ...integerField(msg('发射次数'), 10, -1), maximum: EMISSION_LIMIT },
      emitInterval: { ...integerField(msg('发射间隔'), 5, 1), maximum: 60000 },
      emitOffset: { ...integerField(msg('发射偏移'), 0, 0), maximum: 60000 },
      emitPhase: { ...integerField(msg('发射余数'), 0, 0), maximum: 60000 }
    });
    if (host.kind === 'loop') fields.loopCount = { ...integerField(msg('循环次数'), 8, 1), maximum: EMISSION_LIMIT };
    if (host.kind === 'audio') fields.audioIn = integerField(msg('音频起始帧'), 0, 0);
    if (boneMode(host).pair) fields.gapCenterOffset = numberField(msg('间隙位置偏移'), 0);
    if (host.kind === 'presetInstance') fields.duration = integerField(msg('持续时间'), -1, -1);
    if (host.kind === 'presetInstance') for (const parameter of presetAnimation.definitions(host)) {
      fields['param.' + parameter.key] = { label: parameter.label, type: parameter.integer ? 'integer' : 'number',
        default: parameter.default, minimum: parameter.min, maximum: parameter.max };
    }
    return Object.fromEntries(Object.entries(fields).filter(([key, field]) =>
      field && (field.editable !== false || modRuntimeProps(host).includes(key)) && !['presetId', 'follow_target'].includes(key) &&
      !(host === state.camera && key === 'time') && ['number', 'integer', 'boolean'].includes(field.type)));
  }

  function modHostProps(host, forCurve = false) {
    const live = modRuntimeProps(host, forCurve);
    return forCurve ? live : [...new Set([...live, ...Object.keys(modPropertyFields(host))])];
  }

  function spawnMod(host, mod) {
    return mod.sample === 'spawn' || !modRuntimeProps(host).includes(mod.prop);
  }

  let creationCache = new WeakMap();
  const creationBusy = new WeakSet(), creationOrigins = new WeakMap();
  const creationContexts = new WeakMap(), creationReaders = new WeakMap();
  let creationErrors = new Map();
  function resetCreationValues() { creationCache = new WeakMap(); creationErrors = new Map(); }
  function modulationBase(host, prop) {
    if (prop.startsWith('param.')) return presetParameters.values(presetById(host.presetId), host.presetValues)[prop.slice(6)] ?? 0;
    const value = host[prop] ?? modPropertyFields(host)[prop]?.default;
    if (value !== undefined) return Number(value);
    return boneMode(host).pair && PAIR_LENGTH_KEYS.includes(prop) ? twBase({ ...host, mods: [] }, prop) : 0;
  }
  function seedCreationHost(host, seed, time) {
    if (!(host.mods || []).some(mod => spawnMod(host, mod))) return host;
    const local = { ...host };
    creationContexts.set(local, { source: host, seed, time });
    presetAnimation.transform(local, host, sample => seedCreationHost(sample, seed, time));
    return creationHost(local);
  }

  // Keep authored values untouched. All consumers share the same creation sample,
  // including seeks, nested presets, repeat expansion and GML/package export.
  function creationHost(host) {
    if (!host?.mods?.length || creationOrigins.has(host)) return host;
    const mods = host.mods.filter(mod => spawnMod(host, mod));
    if (!mods.length) return host;
    if (creationCache.has(host)) return creationCache.get(host);
    if (creationBusy.has(host)) throw Error(msg('生成属性公式存在循环引用。'));
    creationBusy.add(host);
    try {
      const fields = modPropertyFields(host), values = {}, pending = new Set();
      const read = prop => {
        if (Object.hasOwn(values, prop)) return values[prop];
        const field = fields[prop];
        if (!field) return 0;
        const tracks = mods.filter(mod => mod.prop === prop);
        if (!tracks.length) return modulationBase(host, prop);
        if (pending.has(prop)) throw Error(msg('生成属性公式存在循环引用。'));
        pending.add(prop);
        let value = modulationBase(host, prop);
        for (const mod of tracks) value += rawModValue(mod, 0, host, true) * (mod.mirrorSign ?? 1);
        if (!Number.isFinite(value)) throw Error(field.label + msg('的公式结果无效。'));
        if (field.type === 'boolean') value = value !== 0;
        else {
          const integer = field.type === 'integer' || !!field.options;
          if (integer) value = Math.round(value);
          value = clamp(value, integer ? Math.ceil(field.minimum ?? -Infinity) : field.minimum ?? -Infinity,
            integer ? Math.floor(field.maximum ?? Infinity) : field.maximum ?? Infinity);
          if (prop === 'time') value = clamp(value, 0, 60000);
          if (integer && !Number.isSafeInteger(value)) throw Error(field.label + msg('的公式结果无效。'));
          if (prop === 'emitCount' && value !== -1 && value < 1) throw Error(field.label + msg('的公式结果无效。'));
          if (field.options && !Object.hasOwn(field.options, value)) throw Error(field.label + msg('的公式结果超出可选值。'));
        }
        pending.delete(prop);
        return values[prop] = value;
      };
      creationReaders.set(host, read);
      for (const prop of new Set(mods.map(mod => mod.prop))) read(prop);
      const copy = { ...host, ...values, mods: (host.mods || []).filter(mod => !spawnMod(host, mod)) };
      if (values.sides !== undefined && copy.polygonPoints?.length !== values.sides) delete copy.polygonPoints;
      for (const prop of Object.keys(values).filter(key => key.startsWith('param.'))) {
        copy.presetValues = { ...copy.presetValues, [prop.slice(6)]: values[prop] };
        delete copy[prop];
      }
      creationOrigins.set(copy, host);
      creationCache.set(host, copy);
      presetAnimation.transform(copy, host, sample => creationHost(sample));
      return copy;
    } catch (error) {
      creationErrors.set(host, error.message);
      creationCache.set(host, host);
      return host;
    } finally { creationBusy.delete(host); creationReaders.delete(host); }
  }

  function finiteModNumber(value, fallback) {
    return value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : fallback;
  }

  function normalizedMods(host, props = modHostProps(host)) {
    const mods = [];
    const ids = new Set();
    for (const raw of Array.isArray(host.mods) ? host.mods : []) {
      if (!raw || !props.includes(raw.prop) || !Object.hasOwn(MOD_LABELS, raw.kind)) continue;
      const integer = (value, fallback, min) => clamp(Math.round(finiteModNumber(value, fallback)), min, 60000);
      let id = integer(raw.id, 1, 1);
      while (ids.has(id)) id++;
      ids.add(id);
      const kind = raw.kind;
      const delay = integer(raw.delay ?? raw.start, 0, 0);
      if (kind === 'shaker') {
        mods.push({ id, kind, prop: raw.prop, delay,
          shake_distance: Math.max(0, finiteModNumber(raw.shake_distance, 5)),
          shake_speed: integer(raw.shake_speed, 1, 0),
          shake_random: [true, 1, 'true'].includes(raw.shake_random),
          shake_decrease: Math.max(0, finiteModNumber(raw.shake_decrease, 1)) });
        continue;
      }
      const interval = integer(raw.interval, 12, 1);
      mods.push({
        id, kind, prop: raw.prop, delay, ...(raw.sample === 'spawn' ? { sample: 'spawn' } : {}),
        dur: integer(raw.dur, 60, 0),
        weight: finiteModNumber(raw.weight, 1),
        fadein: integer(raw.fadein ?? raw.fadeIn, 0, 0),
        fadeout: integer(raw.fadeout ?? raw.fadeOut, 0, 0),
        expr: typeof raw.expr === 'string' ? raw.expr : 'sin(t * 0.2) * 3',
        min: finiteModNumber(raw.min ?? raw.clampMin, null), max: finiteModNumber(raw.max ?? raw.clampMax, null),
        interval, smooth: Math.min(interval, integer(raw.smooth, 4, 0)),
        dist: Math.max(0, finiteModNumber(raw.dist, 2))
      });
    }
    return mods;
  }

  function modDuration(mod, host) {
    if (mod.kind === 'shaker') {
      const frames = shakerFrames(mod);
      if (Number.isFinite(frames)) return frames;
    } else if (mod.dur) return mod.dur;
    return host === state.board || host === state.camera ? Math.max(0, timelineTotal() - mod.delay) :
      Number.isFinite(objectLifespan(host)) ? Math.max(0, objectLifespan(host) - mod.delay) : Infinity;
  }

  function hash01(x) {
    const s = Math.sin(x * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }
  /* ---- 受限公式：tokenizer / parser / 求值 / 转译 GML ---- */
  function formulaTokens(src) {
    const out = [];
    let i = 0;
    while (i < src.length) {
      const c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      if (/[0-9.]/.test(c)) {
        const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(src.slice(i));
        const n = match ? Number(match[0]) : NaN;
        if (!Number.isFinite(n)) throw new Error(msg('数字格式错误'));
        out.push({ t: 'num', v: n });
        i += match[0].length;
        continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        let j = i;
        while (j < src.length && /[A-Za-z0-9_.]/.test(src[j])) j++;
        out.push({ t: 'id', v: src.slice(i, j) });
        i = j;
        continue;
      }
      if ('+-*/%^(),'.indexOf(c) >= 0) { out.push({ t: c }); i++; continue; }
      throw new Error(msg('非法字符 ') + c);
    }
    return out;
  }
  function parseFormulaSrc(src) {
    const ts = formulaTokens(src);
    let i = 0;
    const peek = function () { return ts[i]; };
    const next = function () { return ts[i++]; };
    const expect = function (t) {
      const x = next();
      if (!x || x.t !== t) throw new Error(msg('缺少 ') + t);
      return x;
    };
    function parseExpr() {
      let a = parseTerm();
      while (peek() && (peek().t === '+' || peek().t === '-')) {
        const op = next().t;
        a = { t: 'op', op: op, a: a, b: parseTerm() };
      }
      return a;
    }
    function parseTerm() {
      let a = parseUnary();
      while (peek() && (peek().t === '*' || peek().t === '/' || peek().t === '%')) {
        const op = next().t;
        a = { t: 'op', op: op, a: a, b: parseUnary() };
      }
      return a;
    }
    function parseUnary() {
      if (peek() && peek().t === '-') { next(); return { t: 'neg', a: parseUnary() }; }
      if (peek() && peek().t === '+') { next(); return parseUnary(); }
      return parsePower();
    }
    function parsePower() {
      const a = parsePrimary();
      if (peek() && peek().t === '^') { next(); return { t: 'op', op: '^', a: a, b: parseUnary() }; }
      return a;
    }
    function parsePrimary() {
      const x = next();
      if (!x) throw new Error(msg('公式不完整'));
      if (x.t === 'num') return { t: 'num', v: x.v };
      if (x.t === '(') { const a = parseExpr(); expect(')'); return a; }
      if (x.t === 'id') {
        if (peek() && peek().t === '(') {
          next();
          const args = [];
          if (peek() && peek().t !== ')') {
            args.push(parseExpr());
            while (peek() && peek().t === ',') { next(); args.push(parseExpr()); }
          }
          expect(')');
          return { t: 'call', name: x.v, args: args };
        }
        return { t: 'var', name: x.v };
      }
      throw new Error(msg('意外的符号'));
    }
    const ast = parseExpr();
    if (i < ts.length) throw new Error(msg('公式有多余内容'));
    return ast;
  }
  const formulaCache = new Map();
  function parseFormula(src, host) {
    const variables = host ? presetAnimation.variables(host) : [];
    const source = String(src || '');
    const key = JSON.stringify([variables, source]);
    if (formulaCache.has(key)) return formulaCache.get(key);
    let res;
    try {
      if (source.length > 512) throw new Error(msg('公式最多 512 个字符'));
      const ast = parseFormulaSrc(source);
      validateFormulaAst(ast, variables);
      res = { ast, err: null };
    }
    catch (e) { res = { ast: null, err: e.message || String(e) }; }
    if (formulaCache.size >= 256) formulaCache.clear();
    formulaCache.set(key, res);
    return res;
  }
  function formulaFn(name, args, random = Math.random) {
    function randomInteger(first, last) {
      const low = Math.floor(Math.min(first, last));
      const high = Math.floor(Math.max(first, last));
      return low + Math.floor(random() * (high - low + 1));
    }
    switch (name) {
      case 'sin': return Math.sin(args[0]);
      case 'cos': return Math.cos(args[0]);
      case 'tan': return Math.tan(args[0]);
      case 'abs': return Math.abs(args[0]);
      case 'min': return Math.min.apply(null, args);
      case 'max': return Math.max.apply(null, args);
      case 'clamp': return Math.min(args[2], Math.max(args[1], args[0]));
      case 'floor': return Math.floor(args[0]);
      case 'ceil': return Math.ceil(args[0]);
      case 'round': return Math.round(args[0]);
      case 'sqrt': return Math.sqrt(Math.max(0, args[0]));
      case 'pow': return Math.pow(args[0], args[1]);
      case 'lerp': return args[0] + (args[1] - args[0]) * args[2];
      case 'sign': return Math.sign(args[0]) || 0;
      case 'random': return random() * (args[0] ?? 1);
      case 'random_range': return args[0] + random() * (args[1] - args[0]);
      case 'irandom': return randomInteger(0, args[0]);
      case 'irandom_range': return randomInteger(args[0], args[1]);
      case 'choose': return args[Math.floor(random() * args.length)];
    }
    return 0;
  }
  function evalFormulaAst(node, ctx) {
    if (!node) return 0;
    switch (node.t) {
      case 'num': return node.v;
      case 'var': return ctx.var(node.name);
      case 'neg': return -evalFormulaAst(node.a, ctx);
      case 'op': {
        const a = evalFormulaAst(node.a, ctx);
        const b = evalFormulaAst(node.b, ctx);
        if (node.op === '+') return a + b;
        if (node.op === '-') return a - b;
        if (node.op === '*') return a * b;
        if (node.op === '/') return b === 0 ? (ctx.strictDivision ? NaN : 0) : a / b;
        if (node.op === '%') return b === 0 ? (ctx.strictDivision ? NaN : 0) : a % b;
        if (node.op === '^') return Math.pow(a, b);
        return 0;
      }
      case 'call': {
        if (!formulaArity.has(node.name)) return 0;
        return formulaFn(node.name, node.args.map(arg => evalFormulaAst(arg, ctx)), ctx.random);
      }
    }
    return 0;
  }

  function validateFormulaAst(node, extra = []) {
    if (node.t === 'var' && !['t', 'time', 'base', 'pi', 'e', 'scale', ...extra, ...MOD_BONE_PROPS, ...BOARD_PROPS].includes(node.name) &&
        !Object.hasOwn(BOARD_ALIAS, node.name) && !BONE_REF_RE.test(node.name)) {
      throw new Error(msg('未知变量 ') + node.name);
    }
    if (node.t === 'call') {
      const arity = formulaArity.get(node.name);
      const actual = node.args.length;
      if (arity === undefined) throw new Error(msg('未知函数 ') + node.name);
      if (node.name === 'random' ? actual > 1 :
          ['min', 'max', 'choose'].includes(node.name) ? actual < arity : actual !== arity) {
        throw new Error(node.name + msg(' 的参数数量不正确'));
      }
      node.args.forEach(arg => validateFormulaAst(arg, extra));
    }
    if (node.a) validateFormulaAst(node.a, extra);
    if (node.b) validateFormulaAst(node.b, extra);
  }

  function modValue(mod, dt, host) {
    return (mod.mirrorSign ?? 1) * rawModValue(mod, dt, host);
  }

  function rawModValue(mod, dt, host, creation = false) {
    const local = creation ? 0 : dt - mod.delay;
    if (mod.kind === 'shaker') {
      return shakerOffset(mod, local, index => loopFormulaRandom(host.id ?? 'board', index, mod.id)() * 2 - 1);
    }
    const duration = creation ? Infinity : modDuration(mod, host);
    if (local < 0 || local > duration) return 0;
    let raw;
    if (mod.kind === 'formula') {
      const parsed = parseFormula(mod.expr, host);
      if (creation && parsed.err) throw Error(parsed.err);
      const ast = parsed.ast;
      if (!ast) return 0;
      raw = evalFormulaAst(ast, { strictDivision: creation || host.kind === 'presetInstance',
        random: creation || host.kind === 'presetInstance' || presetAnimation.has(host) ? loopFormulaRandom(creationContexts.get(host)?.seed ?? host.id ?? 'board', creation ? 'spawn' : dt, mod.id) : Math.random, var(name) {
        if (name === 't') return local;
        const time = (creation ? creationContexts.get(host)?.time : undefined) ?? ((host === state.board ? 0 : host.time || 0) + dt);
        if (name === 'time') return time;
        if (name === 'base') return modulationBase(host, mod.prop);
        if (name === 'pi') return Math.PI;
        if (name === 'e') return Math.E;
        const parameter = presetAnimation.key(host, name);
        if (parameter && creation && host.kind === 'presetInstance') return creationReaders.get(host)('param.' + parameter);
        if (parameter) return host.kind === 'presetInstance' ? presetAnimation.values(host, time).read(parameter) :
          presetParameters.values(presetAnimation.preset(host))[parameter];
        if (Object.hasOwn(BOARD_ALIAS, name)) return tweenValue(state.board, BOARD_ALIAS[name], time);
        const ref = BONE_REF_RE.exec(name);
        if (!ref) return finiteModNumber(host[name], 0);
        const other = boneById(Number(ref[1]));
        if (!other) return 0;
        const age = time - other.time;
        if (age < 0 || (other.kind !== 'presetInstance' && age >= objectLifespan(other))) return 0;
        return tweenValue(other, ref[2], age, exportSpeed(other, ref[2]), false);
      } });
      if (!Number.isFinite(raw)) {
        if (creation || host.kind === 'presetInstance') throw Error(msg('自定义属性值无效。'));
        raw = 0;
      }
      if (mod.min !== null) raw = Math.max(mod.min, raw);
      if (mod.max !== null) raw = Math.min(mod.max, raw);
    } else {
      const interval = mod.smooth ? mod.interval : 1;
      const k = Math.floor(local / interval);
      const sample = index => ((creation ? loopFormulaRandom(creationContexts.get(host)?.seed ?? host.id ?? 'board', 'spawn:' + index, mod.id)() :
        hash01(mod.id * 131.7 + index * 17.31)) * 2 - 1) * mod.dist;
      const next = sample(k);
      raw = mod.smooth ? formulaFn('lerp', [sample(k - 1), next, Math.min(1, (local - k * interval) / mod.smooth)]) : next;
    }
    const inWeight = !creation && mod.fadein ? Math.min(1, local / mod.fadein) : 1;
    const outWeight = !creation && mod.fadeout ? Math.min(1, (duration - local) / mod.fadeout) : 1;
    return raw * mod.weight * inWeight * outWeight;
  }

  function modOffset(host, prop, dt) {
    host = creationHost(host);
    host = creationHost(presetAnimation.at(host, (host.time || 0) + dt));
    let total = 0;
    for (const mod of host.mods || []) {
      if (mod.prop !== prop || spawnMod(host, mod)) continue;
      try { total += modValue(mod, dt, host); }
      catch (error) {
        if (host.kind !== 'presetInstance' || emissionBuilding || presetAnimation.reading(host)) throw error;
        emissionCache?.errors.set(host.id, error.message);
      }
    }
    return total;
  }

  /* 预览时刻的框参数（未缓动的属性取基准值） */
  function boardView(time = curTime, includeMods = true) {
    const a = state.board;
    return shapeView(creationHost(a), Object.fromEntries(BOARD_PROPS.map(function (key) {
      return [key, tweenValue(a, key, time) + (includeMods ? modOffset(a, key, time) : 0)];
    })), time);
  }

  /* ---------------- 时间轴 / 预览视图 ---------------- */
  function objectLifespan(b) {
    b = creationHost(b);
    if (b === state.camera) return Infinity;
    if (b.repeatEffect?.sequence && !emissionBuilding) {
      emissionSchedule();
      return loopSpans.get(b.id) ?? 1;
    }
    if (b.kind === 'camera') return 1;
    if (Number.isSafeInteger(b.timelineCut)) return b.timelineCut;
    if (isSoul(b)) return Infinity;
    if (b.kind === 'audio') return audioEndFrame(b) - b.time;
    if (b.kind === 'loop') return Math.min(b.duration < 0 ? Infinity : b.duration,
      emissionBuilding ? Infinity : (emissionSchedule(), loopSpans.get(b.id) ?? 1));
    if (b.kind === 'presetInstance') {
      if (b.duration >= 0) return b.duration;
      if (emissionBuilding) return Infinity;
      const children = emissionSchedule().presetInstances.get(b.id) || [];
      return children.reduce((duration, child) =>
        Math.max(duration, child.time - b.time + (isSoul(child) ? 1 : objectLifespan(child))), 1);
    }
    if (b.kind === 'guardArrow' && b.distance - b.arrowSpeed > b.range) return 1;
    if (b.kind === 'guardArrow' && b.arrowSpeed > 0) {
      const flight = Math.floor((b.distance + b.range) / b.arrowSpeed) + 1;
      return b.duration < 0 ? flight : Math.min(flight, b.duration);
    }
    if (b.duration < 0) return Infinity;
    if (b.kind === 'roundWall') return b.pause + 32 + b.duration;
    if (b.kind === 'boneWall') return b.duration + 2 * b.pause + 24;
    if (b.kind === 'blaster') return blasterLifespan(b);
    return b.duration;
  }

  function boneEnd(b) {
    b = creationHost(b);
    const life = objectLifespan(b);
    return b.time + (Number.isFinite(life) ? life : 0);
  }
  /* 总长由用户设定；骨头/缓动超出总长时不会自动加长总长 */
  function timelineTotal() { return state.total ?? DEFAULT_TIMELINE_TOTAL; }

  const timeUnitLabels = { frames: '帧', seconds: '秒', beats: '拍' };
  function timeUnit() {
    return Object.hasOwn(timeUnitLabels, sceneState.timeUnit) ? sceneState.timeUnit : 'frames';
  }
  function timeUnitLabel() { return timeUnitLabels[timeUnit()]; }

  // Beat coordinates are continuous across tempo changes and are zero-based.
  function tempoCoordinate(value, inverse = false, tempos = state.tempos) {
    let frame = 0, beat = 0, bpm = 120;
    for (const tempo of tempos || []) {
      const nextBeat = beat + (tempo.frame - frame) * bpm / 3600;
      if (value < (inverse ? nextBeat : tempo.frame)) break;
      frame = tempo.frame;
      beat = nextBeat;
      bpm = tempo.bpm;
    }
    return inverse ? frame + (value - beat) * 3600 / bpm : beat + (value - frame) * bpm / 3600;
  }

  function timeCoordinate(frame) {
    return timeUnit() === 'seconds' ? frame / 60 : timeUnit() === 'beats' ? tempoCoordinate(frame) : frame;
  }

  function coordinateFrame(value) {
    return timeUnit() === 'seconds' ? value * 60 : timeUnit() === 'beats' ? tempoCoordinate(value, true) : value;
  }

  function timeInputValue(frames, start = 0) {
    if (!Number.isFinite(frames)) return '';
    if (frames < 0) return String(frames);
    const value = timeCoordinate(start + frames) - timeCoordinate(start);
    return String(Number(value.toFixed(7)));
  }

  function readTimeValue(input, start = 0, fallback = NaN) {
    if (String(input).trim() === '') return fallback;
    const value = Number(input);
    if (!Number.isFinite(value)) return fallback;
    if (value < 0) return Math.round(value);
    return Math.round(coordinateFrame(timeCoordinate(start) + value) - start);
  }

  function timeText(frames, start = 0) {
    if (!Number.isFinite(frames)) return '∞';
    const value = Number(timeInputValue(frames, start));
    const suffix = document.documentElement.lang === 'en' ? { frames: 'f', seconds: 's', beats: 'b' }[timeUnit()] : timeUnitLabel();
    return fmt(value) + suffix;
  }

  function configureTimeInput(input, value, start = 0, min = 0, max = Infinity) {
    input.step = timeUnit() === 'frames' ? '1' : 'any';
    input.min = timeInputValue(min, start);
    input.max = timeInputValue(max, start);
    setVal(input, timeInputValue(value, start));
  }
  /* 预览时刻相对生成时刻经过的帧数（限制在存活区间内） */
  function viewDt(b) {
    let dt = curTime - b.time;
    if (dt < 0) dt = 0;
    dt = Math.min(dt, objectLifespan(b));
    return dt;
  }
  /* 某个速度属性在 dt 帧时的值（无缓动时取生成值） */
  function twSpan(tw) {
    const s = Math.max(0, tw.delay || 0);
    return { s: s, e: s + Math.max(1, tw.dur || 1) };
  }
  function speedAt(b, prop, f, includeMods = true) {
    return tweenValue(b, prop, f) + (includeMods ? modOffset(b, prop, f) : 0);
  }
  function speedKey(host, prop, start, includeMods) {
    // These tracks depend only on local age, their initial speed and the
    // authored tween data. Formulas and transformed presets depend on context.
    if (host.mods?.length || host.templateMotion) return null;
    return JSON.stringify([prop, start, includeMods, twBase(host, prop), host.tws.filter(t => t.prop === prop)]);
  }
  /* 速度按帧积分成位移（与游戏里每步 hspeed/vspeed/rotate 累加一致） */
  function integrateSpeed(b, prop, f0, f1, includeMods = true) {
    if (f1 <= f0) return 0;
    if (presetAnimation.has(b)) return presetAnimation.integral(b, prop, f0, f1, includeMods);
    if (!(b.tws || []).some(t => t && t.prop === prop) && (!includeMods || !(b.mods || []).some(m => m.prop === prop))) {
      return twBase(b, prop) * (f1 - f0);
    }
    const controlled = (b.mods || []).some(mod => mod.prop === prop || exportSpeed(b, mod.prop) === prop) ||
      (b.tws || []).some(t => isCustom(t.type) && (t.prop === prop || exportSpeed(b, t.prop) === prop));
    if (controlled && includeMods) {
      // A live formula using Math.random must be resampled on every evaluation.
      const stochastic = b.mods?.some(mod => mod.prop === prop && mod.kind === 'formula' &&
        /\b(?:i?random(?:_range)?|choose)\s*\(/i.test(mod.expr));
      if (!stochastic) return presetAnimation.integral(b, prop, f0, f1, true);
      let sum = 0;
      for (let frame = f0; frame < f1; frame++) sum += speedAt(b, prop, frame) * Math.min(1, f1 - frame);
      return sum;
    }
    const n = Math.max(1, Math.min(600, Math.ceil(f1 - f0)));
    const step = (f1 - f0) / n;
    let acc = 0;
    for (let i = 0; i < n; i++) acc += speedAt(b, prop, f0 + (i + 0.5) * step, includeMods) * step;
    return acc;
  }
  function travel(b, prop, dt) { return integrateSpeed(b, prop, 0, dt); }

  /* 位置/角度：引擎里 Anim_Step 每帧绝对赋值，缓动期间速度被覆盖；
     延迟段照常按速度移动（缓动开始时瞬间跳到初始值）；缓动结束后速度从终值继续累加 */
  function tweenValue(b, prop, dt, speedProp, includeSpeedMods = true) {
    b = creationHost(b);
    const integrationHost = presetAnimation.origin(b);
    b = creationHost(presetAnimation.at(b, b.time + dt));
    if (b.templateMotion && isMotionProperty(prop)) {
      return templateMotionValue(b.templateMotion, prop, dt);
    }
    let active = null;
    let finished = null;
    let end = 0;
    for (const t of b.tws || []) {
      if (!t || t.prop !== prop) continue;
      const span = twSpan(t);
      if (dt < span.s) continue;
      if (dt <= span.e) active = t;
      else if (span.e >= end) {
        end = span.e;
        finished = t;
      }
    }
    if (active) {
      const start = twStart(b, active, !includeSpeedMods);
      return start + (active.to - start) * twEaseValue(active, tweenProgress(active, dt));
    }
    // After a position tween, manual control resumes at its final coordinate.
    const value = finished ? finished.to : twBase(b, prop, !includeSpeedMods);
    return value + (speedProp ? integrateSpeed(integrationHost, speedProp, end, dt, includeSpeedMods) : 0);
  }
  const presetPoseCache = new Map();

  function presetPoseAt(host, time) {
    const cached = presetPoseCache.get(host);
    if (cached?.time === time) return cached.pose;
    const dt = time - host.time;
    const pose = ['x', 'y', 'angle'].map(prop => modOffset(host, prop, dt));
    presetPoseCache.set(host, { time, pose });
    return pose;
  }

  function supportsPresetPose(bone) {
    return isBoardLayer(bone) || !specialKinds.has(bone.kind) || ['platform', 'texture'].includes(bone.kind);
  }

  function localObjectPose(bone, dt) {
    bone = creationHost(bone);
    bone = creationHost(presetAnimation.at(bone, bone.time + dt));
    if (isSoul(bone) && bone.followBoard) {
      const from = boardView(bone.time), to = boardView(bone.time + dt);
      return { x: tweenValue(bone, 'x', dt) + to.x - from.x,
        y: tweenValue(bone, 'y', dt) + to.y - from.y, angle: soulAngle(bone) };
    }
    const x = tweenValue(bone, 'x', dt, 'hspeed') + modOffset(bone, 'x', dt);
    const y = tweenValue(bone, 'y', dt, 'vspeed') + modOffset(bone, 'y', dt);
    let angle = bone.kind === 'solid' ? -tweenValue(bone, 'angleZ', dt, 'rotateZ') - modOffset(bone, 'angleZ', dt) :
      tweenValue(bone, 'angle', dt, bone.kind === 'circle' ? 'ringRotate' : 'rotate') + modOffset(bone, 'angle', dt);
    if (bone.point_at && !bone.follow && dt > 0) {
      const prev = Math.max(0, dt - 1);
      const dx = x - tweenValue(bone, 'x', prev, 'hspeed') - modOffset(bone, 'x', prev);
      const dy = y - tweenValue(bone, 'y', prev, 'vspeed') - modOffset(bone, 'y', prev);
      if (dx || dy) angle = -Math.atan2(dy, dx) * 180 / Math.PI + (bone.angle_offset ?? 180) + speedAt(bone, 'rotate', prev);
    }
    if (bone.kind === 'roundWall') {
      const board = boardView(bone.time);
      return { x: board.x, y: board.y, angle: 0 };
    }
    if (bone.kind === 'guardArrow') {
      const soul = sceneParentPose('soul', bone.time + dt, true);
      const distance = bone.distance - bone.arrowSpeed * dt;
      const turn = bone.type && bone.arrowSpeed ? clamp((dt - Math.max(0, Math.ceil((bone.distance - 220) / bone.arrowSpeed))) / 30, 0, 1) : 0;
      const direction = bone.approach + 180 * easeValue('SINE', 'IN_OUT', turn);
      const offset = rotatePoint(distance, 0, direction);
      return { x: soul.x + offset.x, y: soul.y + offset.y, angle: -direction };
    }
    if (bone.kind === 'blaster') return blasterPose({ src: bone, dt });
    if (bone.kind === 'boneWall') {
      const pose = wallGeometry(bone, bone.time + dt);
      return transformObjectPose(pose, bone.loopWallTransform);
    }
    const parent = bone.presetModHost;
    if (!parent) return { x, y, angle: -angle };
    const [dx, dy, da] = presetPoseAt(parent, bone.time + dt);
    const point = rotatePoint(x - parent.x, y - parent.y, da);
    return { x: parent.x + point.x + dx, y: parent.y + point.y + dy, angle: -(angle + da) };
  }

  function shiftBoundPose(bone, dx, dy, da) {
    bone.x += dx;
    bone.y += dy;
    shiftTw(bone, 'x', dx);
    shiftTw(bone, 'y', dy);
    if (bone.kind === 'solid') {
      bone.angleZ -= da;
      shiftTw(bone, 'angleZ', -da);
    } else {
      bone.angle += da;
      shiftTw(bone, 'angle', da);
    }
  }

  function canBindObject(b) {
    return Boolean(b && !b.repeatEffect?.sequence && !['camera', 'roundWall', 'guardArrow', 'attack'].includes(b.kind) && !isSoul(b));
  }

  function isSceneParent(id) {
    return id === 'board' || id === 'soul';
  }

  function soulAngle(actor) {
    if (actor?.kind === 'soulYellow') return -180;
    return actor?.kind === 'soulBlue' || actor?.kind === 'soulGravity'
      ? -({ 0: 90, 90: 180, 180: -90, 270: 0 }[actor.gravityDir] || 0) : 0;
  }

  function sceneParentPose(id, time, live = false) {
    const board = boardView(time);
    if (id === 'board') return { x: board.x, y: board.y, angle: -board.angle };
    if (live && (playing || pausedOnHit) && time === curTime && soulPreview) {
      const actor = soulAtTime(time);
      return { x: soulPreview.x, y: soulPreview.y, angle: soulPreview.angle ?? soulAngle(actor) };
    }
    const soul = emissionBuilding
      ? effectiveSoulCues([]).findLast(cue => cue.t <= time)?.b
      : soulAtTime(time);
    if (!soul || soul === fallbackSoul) return { x: board.x, y: board.y, angle: 0 };
    const pose = localObjectPose(soul, Math.max(0, time - soul.time));
    return { x: pose.x, y: pose.y, angle: soulAngle(soul) };
  }

  function relativeParentPose(reference, current) {
    const rotation = reference.angle - current.angle;
    const rotated = rotatePoint(reference.x, reference.y, rotation);
    return { x: current.x - rotated.x, y: current.y - rotated.y, angle: rotation };
  }

  function bindingTransform(bone, time, visiting = new Set(), live = false) {
    const own = objectBindingTransform(bone, time, visiting, live);
    const outer = bone.outerBindingHost && bindingTransform(bone.outerBindingHost, time, visiting, live);
    if (!own || !outer) return own || outer;
    const point = rotatePoint(own.x, own.y, outer.angle);
    return { x: point.x + outer.x, y: point.y + outer.y, angle: own.angle + outer.angle };
  }

  function objectBindingTransform(bone, time, visiting, live) {
    const binding = bone.parentBinding;
    if (isSceneParent(binding?.id) && !bone.parentFollower) {
      if (time < binding.at || bone.kind === 'audio') return null;
      return relativeParentPose(binding.pose, sceneParentPose(binding.id, time, live));
    }
    const parent = creationHost(bone.parentFollower || bone.boundInstance || (binding && boneById(binding.id)));
    if (!parent || !canBindObject(parent) || visiting.has(parent) || bone.kind === 'audio') return null;
    const start = Math.max(parent.time, bone.parentFollower ? parent.time : binding.at + (parent.time - (binding.parentStart ?? parent.time)));
    const age = objectLifespan(parent);
    if (time < start || parent.time + age <= start) return null;
    const now = Math.min(time, parent.time + Math.max(0, age - 1));
    const reference = bone.parentFollower ? localObjectPose(parent, 0) : binding.pose;
    if (!reference) return null;
    const current = worldObjectPose(parent, now, visiting, live);
    return relativeParentPose(reference, current);
  }

  function transformObjectPose(pose, transform) {
    if (!transform) return pose;
    const rotated = rotatePoint(pose.x, pose.y, transform.angle);
    return { x: rotated.x + transform.x, y: rotated.y + transform.y, angle: pose.angle - transform.angle };
  }

  function followTransform(b, time, visiting = new Set(), live = false) {
    if (!b.follow) return null;
    const target = creationHost(followInstance(b));
    const scene = b.follow_board ? 'board' : b.follow_target === -1 ? 'soul' : null;
    const center = frame => {
      if (scene) return sceneParentPose(scene, frame, live && frame !== b.time);
      if (target && !visiting.has(target)) return worldObjectPose(target,
        Math.min(frame, target.time + Math.max(0, objectLifespan(target) - 1)), visiting, live);
      return { x: b.follow_x ?? 0, y: b.follow_y ?? 0, angle: -(b.follow_angle ?? 0) };
    };
    const start = center(b.time);
    return relativeParentPose({ ...start, angle: 0 }, center(time));
  }

  function worldObjectPose(bone, time, visiting = new Set(), live = false) {
    bone = creationHost(bone);
    const dt = Math.max(0, Math.min(time - bone.time, objectLifespan(bone)));
    const pose = localObjectPose(bone, dt);
    if (visiting.has(bone)) return pose;
    visiting.add(bone);
    const bound = transformObjectPose(pose, bindingTransform(bone, time, visiting, live));
    const result = transformObjectPose(bound, followTransform(bone, time, visiting, live));
    visiting.delete(bone);
    return result;
  }

  const lastBoundAudioTime = new WeakMap();
  function syncBoundAudioTimes() {
    const resolved = new Set();
    function update(bone) {
      if (resolved.has(bone)) return;
      resolved.add(bone);
      const relation = bone.parentBinding;
      const parent = relation && boneById(relation.id);
      if (bone.kind !== 'audio' || !parent || !Number.isFinite(relation.offset)) return;
      update(parent);
      const last = lastBoundAudioTime.get(bone);
      if (last !== undefined && last !== bone.time) relation.offset = bone.time - parent.time;
      bone.time = Math.max(0, parent.time + relation.offset);
      lastBoundAudioTime.set(bone, bone.time);
    }
    state.bones.forEach(update);
  }

  /* 透明度缓动：只有声明了 alpha 参数的对象参与，其它对象恒为 1 */
  function boneAlpha(b, dt) {
    if (!boneMode(b).definition.parameters?.alpha) return 1;
    return clamp(tweenValue(b, 'alpha', dt) + modOffset(b, 'alpha', dt), 0, 1);
  }

  /* 骨头在 curTime 时刻的显示状态；编辑时写回 b 的生成值 */
  function boneView(b) {
    return boneViewAt(b, curTime);
  }
  function boneViewAt(b, frame) {
    b = creationHost(b);
    b = creationHost(presetAnimation.at(b, Math.max(b.time, frame)));
    const life = objectLifespan(b);
    const dt = clamp(frame - b.time, 0, life);
    return {
      id: b.id,
      ...worldObjectPose(b, b.time + dt, undefined, true),
      anchored: !!b.point && !boneMode(b).pair,
      length: Math.max(exclusiveProps(b).has('length') ? 1 : 0,
        tweenValue(b, 'length', dt) + modOffset(b, 'length', dt)),
      alpha: boneAlpha(b, dt),
      type: b.type,
      out: b.out,
      dt: dt,
      active: frame >= b.time && frame - b.time < life && !previewRemoved.has(b.id),
      src: b
    };
  }

  /* ---------------- 状态存取 ---------------- */
  function snapshot() {
    return JSON.stringify(projectObject());
  }

  function timelineAnnotations({ markers, tempos }) {
    const cleanMarkers = new Map();
    for (const marker of Array.isArray(markers) ? markers : []) {
      if (!marker || !Number.isSafeInteger(marker.frame) || marker.frame < 0 || marker.frame > 60000 ||
          typeof marker.label !== 'string' || !marker.label.trim()) continue;
      cleanMarkers.set(marker.frame, { frame: marker.frame, label: marker.label.trim().slice(0, 64) });
    }
    const cleanTempos = new Map();
    for (const tempo of Array.isArray(tempos) ? tempos : []) {
      if (!tempo || !Number.isSafeInteger(tempo.frame) || tempo.frame < 0 || tempo.frame > 60000 ||
          !Number.isFinite(tempo.bpm) || tempo.bpm < 1 || tempo.bpm > 600) continue;
      cleanTempos.set(tempo.frame, { frame: tempo.frame, bpm: tempo.bpm });
    }
    const byFrame = (a, b) => a.frame - b.frame;
    return { markers: [...cleanMarkers.values()].sort(byFrame), tempos: [...cleanTempos.values()].sort(byFrame) };
  }
  // Only convert schema fields. A user may legitimately name a track or
  // resource "Arena", so never run text replacements over serialized JSON.
  function readBoardSchema(data) {
    if (!data || typeof data !== 'object') return data;
    const legacy = ['arena', 'arean'];
    const migrate = obj => {
      if (!obj || typeof obj !== 'object') return;
      for (const key of legacy) {
        if (!Object.hasOwn(obj, key)) continue;
        obj.board ??= obj[key];
        delete obj[key];
      }
    };
    const binding = bone => {
      if (legacy.includes(bone?.parentBinding?.id)) bone.parentBinding.id = 'board';
      if (bone?.loopTemplate) binding(bone.loopTemplate);
    };
    const workspace = item => {
      migrate(item);
      migrate(item?.trackNames);
      if (Array.isArray(item?.bones)) item.bones.forEach(binding);
    };
    workspace(data);
    for (const list of [data.presets, data.workspaces]) if (Array.isArray(list)) list.forEach(workspace);
    return data;
  }

  function readTrackNames(names) {
    return Object.fromEntries(Object.entries(names || {}).filter(([key, name]) =>
      /^(board|camera|soul|0|[1-9]\d{0,5})$/.test(key) && typeof name === 'string' && name.trim()
    ).map(([key, name]) => [key, name.trim().slice(0, 64)]));
  }
  function historyEntry() {
    projectFile.name = $('export-name').value;
    return { file: projectFile, json: snapshot() };
  }
  function pushUndo() { edits.record(historyEntry()); }
  function isDirty(file, json) {
    return file.clean !== json || file.cleanName !== file.name;
  }
  function restore(json) {
    const s = readBoardSchema(JSON.parse(json));
    sceneState.board = s.board;
    sceneState.bones = s.bones;
    sceneState.total = s.total ?? DEFAULT_TIMELINE_TOTAL;
    sceneState.timeUnit = s.timeUnit;
    Object.assign(sceneState, timelineAnnotations(s));
    sceneState.trackNames = readTrackNames(s.trackNames);
    sceneState.soulHidden = s.soulHidden === true;
    initializeCamera(sceneState, s.camera ?? null);
    presetLibrary = s.presets || [];
    for (const preset of presetLibrary) if (!preset.camera) initializeCamera(preset);
    nextId = s.nextId;
    if (presetsView) {
      state = presetLibrary.find((preset) => preset.id === presetId) || presetLibrary[0] || newPresetData();
      presetId = state.id;
    }
    const ids = new Set(['camera', ...state.bones.map(b => b.id)]);
    selected = new Set([...selected].filter((id) => ids.has(id)));
    twSel = modSel = null;
    closeFormulaInspector();
    clampTimelineToWorkspace();
    renderAll();
    save();
  }
  function applyHistory(redo) {
    commitFormulaPreview();
    const current = historyEntry();
    const entry = edits.step(current, redo);
    if (!entry) return;
    if (entry.file !== projectFile) {
      archiveDraft(current);
      projectFile = entry.file;
      $('export-name').value = projectFile.name;
      renderProjectStatus();
    }
    restore(entry.json);
    setDirty(isDirty(projectFile, entry.json));
    flashStage('undo');
    playEditorSound('snd_hurt.wav');
  }
  function undo() { applyHistory(false); }
  function redo() { applyHistory(true); }
  function setDirty(dirty) {
    $('file-label').toggleAttribute('data-dirty', dirty);
  }
  function renderProjectStatus() {
    $('project-status').textContent = projectFile.status?.() || '';
  }
  function recoveryMessage(name) {
    return () => msg('已恢复未保存的修改 · {name}', { name });
  }
  function beginProject(name, clean, status = null) {
    projectFile = { name, clean, cleanName: name, status };
    $('export-name').value = name;
    renderProjectStatus();
    setDirty(clean === null);
  }
  let saveTimer = null;
  let storageWarning = false;
  let recoveryVersion = 0;
  function flushScene() {
    if (saveTimer === null) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    const { file, json } = historyEntry();
    const dirty = isDirty(file, json);
    const version = ++recoveryVersion;
    setDirty(dirty);
    try {
      writeWorkspace(localStorage, STORAGE_KEY, json, file.name, dirty);
      storageWarning = false;
    } catch {
      if (!dirty) {
        // A stale dirty copy must not replace a successful disk save on restart.
        if (desktop.available) {
          try { localStorage.removeItem(STORAGE_KEY); } catch { /* Storage is disabled. */ }
        }
        storageWarning = false;
        return;
      }
      // A large project may exceed the localStorage quota. Once the draft is
      // durable, a small pointer is enough to recover it automatically.
      archiveDraft({ file, json }, version);
      if (!storageWarning) notify(msg('自动保存失败，请按 Ctrl+S 保存项目。'), true);
      storageWarning = true;
    }
  }
  function save() {
    if (!projectFile) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushScene, 250);
  }
  window.addEventListener('pagehide', flushScene);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushScene(); });
  $('export-name').addEventListener('input', save);
  /* 没有灵魂时默认补一条红色灵魂：灵魂位置缓动永远有地方可挂 */
  function ensureDefaultSoul() {
    if (presetsView) return false;
    if (state.bones.some(function (b) { return soulKinds.includes(b.kind); })) return false;
    const soul = makeBone(state.board?.x ?? DEFAULT_BOARD.x, state.board?.y ?? DEFAULT_BOARD.y, 'soulRed', nextId++);
    soul.time = 0;
    soul.resetPosition = 1;
    soul.hidden = false;
    state.bones.push(soul);
    return true;
  }
  async function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      let data = JSON.parse(raw);
      const info = data?._workspace;
      if (info?.draft && typeof info.name === 'string') {
        const saved = await drafts.read(info.name);
        if (!saved) return;
        data = JSON.parse(saved.json);
      }
      const s = readBoardSchema(data);
      if (s && s.board && Array.isArray(s.bones)) {
        if (Number.isSafeInteger(s.total)) sceneState.total = clamp(s.total, 10, 60000);
        sceneState.timeUnit = s.timeUnit;
        Object.assign(sceneState, timelineAnnotations(s));
        sceneState.trackNames = readTrackNames(s.trackNames);
        state.board = Object.assign({}, DEFAULT_BOARD, s.board);
        state.board.tws = (Array.isArray(s.board.tws) ? s.board.tws : []).map(function (t) {
          return normBoardTw(state.board, t);
        });
        if (state.board.mods) state.board.mods = normalizedMods(state.board);
        if (Array.isArray(s.presets)) presetLibrary = s.presets;
        state.bones = s.bones.map(function (b) {
          const c = { ...b };
          if (!isEmitter(c)) {
            for (const [key, field] of Object.entries(boneMode(c).definition.parameters)) {
              if (field.default !== undefined) c[key] ??= field.default;
            }
          }
          if (isEmitter(c) && !c.emitOrientationVersion) {
            // 旧发射器未使用角度，早期版本的骨头默认角度曾写入此处。
            Object.assign(c, { angle: 0, rotate: 0, emitOrientationVersion: 1 });
          }
          if (isEmitter(c) && c.emitTemplate) c.emitAnchor ??= { x: c.x, y: c.y };
          if (typeof c.hspeed !== 'number') c.hspeed = 0;
          if (typeof c.vspeed !== 'number') c.vspeed = 0;
          if (typeof c.time !== 'number') c.time = 0;
          if (typeof c.duration !== 'number') c.duration = boneMode(c).definition.parameters.duration?.default ?? -1;
          /* 队列：旧版 pos 项拆成 x、y 两条 */
          const rawTws = Array.isArray(c.tws) ? c.tws : [];
          c.tws = [];
          rawTws.forEach(function (t) {
            if (!t) return;
            if (t.prop === 'pos') c.tws = c.tws.concat(legacyPosTws(c, t));
            else c.tws.push(normTw(c, t));
          });
          /* 更早的单一位移缓动 → 队列 */
          if (c.tw && c.tw.on) {
            c.tws = legacyPosTws(c, c.tw).concat(c.tws);
            if (c.tw.ang) {
              c.tws.push(normTw(c, {
                prop: 'angle', to: c.tw.ta, dur: c.tw.dur, delay: c.tw.delay,
                type: c.tw.type, ease: c.tw.ease
              }));
            }
          }
          if (c.mods) c.mods = normalizedMods(c);
          delete c.tw;
          return c;
        });
        initializeCamera(sceneState, s.camera ?? null);
        sceneState.soulHidden = s.soulHidden === true;
        nextId = s.nextId || (state.bones.reduce((m, b) => Math.max(m, b.id), 0) + 1);
        if (Array.isArray(s.presets)) {
          presetLibrary = s.presets;
          for (const preset of presetLibrary) {
            initializeCamera(preset);
            if (preset.board?.mods) preset.board.mods = normalizedMods(preset.board, [...BOARD_PROPS, 'corner', 'sides']);
            for (const bone of preset.bones || []) {
              if (bone.mods) bone.mods = normalizedMods(bone);
              for (const tw of bone.tws || []) normalizeCustom(bone, tw);
            }
            for (const tw of preset.board?.tws || []) normalizeCustom(preset.board, tw, true);
          }
        } else {
          for (const emitter of sceneState.bones.filter((b) => isEmitter(b) && b.emitTemplate)) {
            const preset = newPresetData(emitter.emitName || msg('模板 #') + emitter.id);
            preset.bones.push(emitter);
            emitter.emitTemplate = false;
            translateWorkspaceBone(emitter, -DEFAULT_BOARD.x, -DEFAULT_BOARD.y);
          }
          const moved = new Set(presetLibrary.flatMap((preset) => preset.bones));
          sceneState.bones = sceneState.bones.filter((b) => !moved.has(b));
        }
        if (typeof info?.name === 'string') return info;
        return { legacy: true };
      }
    } catch (e) { /* 忽略损坏的存档 */ }
  }

  /* ---------------- 画布尺寸 ---------------- */
  let canvasOffset = { x: 0, y: 0 };
  const scenePan = { x: 0, y: 0 };
  const presetPan = { x: 0, y: 0 };
  function panCanvas(dx, dy) {
    const pan = presetsView ? presetPan : scenePan;
    pan.x += dx;
    pan.y += dy;
    if (presetsView) {
      canvasOffset.x += dx;
      canvasOffset.y += dy;
    } else {
      applyScenePan();
    }
  }

  /* 场景视图：平移的是 640×480 画布本身（用相对偏移移动整块预览），画布内的坐标系保持不变 */
  function applyScenePan() {
    if (presetsView) { cv.style.transform = ''; return; }
    /* 至少保留一小块在可视区内，避免整块画布被拖丢 */
    const st = $('stage');
    const maxX = Math.max(0, (st.clientWidth + cv.offsetWidth) / 2 - 60);
    const maxY = Math.max(0, (st.clientHeight + cv.offsetHeight) / 2 - 60);
    scenePan.x = clamp(scenePan.x, -maxX, maxX);
    scenePan.y = clamp(scenePan.y, -maxY, maxY);
    const x = Math.round(scenePan.x), y = Math.round(scenePan.y);
    cv.style.transform = (x || y) ? 'translate(' + x + 'px,' + y + 'px)' : '';
  }

  function resizeCanvas() {
    dpr = window.devicePixelRatio || 1;
    const width = presetsView ? Math.max(1, stageEl.clientWidth) : GAME_W * zoom;
    const height = presetsView ? Math.max(1, stageEl.clientHeight) : GAME_H * zoom;
    canvasOffset = presetsView
      ? { x: width / 2 + presetPan.x, y: height / 2 + presetPan.y }
      : { x: 0, y: 0 };
    cv.width = Math.round(width * dpr);
    cv.height = Math.round(height * dpr);
    cv.style.width = width + 'px';
    cv.style.height = height + 'px';
    applyScenePan();
  }

  /* ---------------- 画布缩放 ---------------- */
  function syncCanvasZoomUI() {
    $('opt-zoom').value = String(zoom);
    $('zoom-v').textContent = Math.round(zoom * 100) + '%';
  }
  /* 以屏幕坐标 (clientX, clientY) 为锚点缩放，保持光标下的位置不动 */
  function zoomCanvasAt(nz, clientX, clientY) {
    const n = clamp(nz, 0.5, 4);
    if (Math.abs(n - zoom) < 0.001) return;
    const { x: gx, y: gy } = toGame({ clientX, clientY });
    autoFit = false;
    zoom = n;
    resizeCanvas();
    const r1 = cv.getBoundingClientRect();
    const dx = clientX - (r1.left + canvasOffset.x + gx * zoom);
    const dy = clientY - (r1.top + canvasOffset.y + gy * zoom);
    panCanvas(dx, dy);
    syncCanvasZoomUI();
    draw();
  }

  /* ---------------- 绘制 ---------------- */
  function boardRect() {
    const a = boardView();
    return { x: a.x - a.left, y: a.y - a.up, w: a.left + a.right, h: a.up + a.down };
  }

  function boardWorld(a, x, y) {
    const point = rotatePoint(x, y, a.angle);
    return { x: a.x + point.x, y: a.y + point.y };
  }

  function boardLocal(a, x, y) {
    return rotatePoint(x - a.x, y - a.y, -a.angle);
  }

  function rotateBoardCanvas(a) {
    ctx.translate(a.x, a.y);
    ctx.rotate(-a.angle * Math.PI / 180);
    ctx.translate(-a.x, -a.y);
  }

  function layerAt(v) {
    return layerView(v, k => animatedField(v.src, k, v.dt));
  }

  // Keep the primary board as the reference for formulas and bindings. Only
  // compose the playable area at the point of drawing or moving the soul.
  function playableBoard(time = curTime, objects) {
    const main = boardView(time);
    if (time >= timelineTotal()) return main;
    if (!objects) {
      const visible = previewVisibility();
      objects = [...state.bones, ...emissionSchedule().bones].filter(b => isBoardLayer(b) && !b.repeatEffect &&
        !b.hidden && visible(boneById(b.loopRoot ?? b.emissionRoot) || b));
    }
    const extras = [];
    for (const b of objects) {
      if (!isBoardLayer(b) || time < b.time || time >= b.time + objectLifespan(b)) continue;
      extras.push(layerAt(boneViewAt(b,time)));
    }
    if (extras.length) main.time = state.board.shapeKeys?.findLast(key => key.time <= time)?.time ?? 0;
    return combineBoards(main, extras);
  }
  let drawingBoard = null;
  function clipToBoard(a, outside = false) {
    // Each preview creates its own board view per frame. Reuse both paths for all bullets.
    a.area ??= boardArea(a);
    if (!outside) { ctx.clip(a.area); return; }
    if (!a.outsideArea) {
      const viewport = new Path2D();
      viewport.rect(0, 0, ctx.canvas.width, ctx.canvas.height);
      a.outsideArea = new Path2D(a.area);
      a.outsideArea.addPath(viewport, ctx.getTransform().inverse());
    }
    ctx.clip(a.outsideArea, 'evenodd');
  }

  function boneCenter(v) {
    if (!v.anchored) return v;
    const delta = rotatePoint(halfVisible(v), 0, -v.angle);
    return { ...v, x: v.x + delta.x, y: v.y + delta.y, anchored: false };
  }
  function boneCorners(b) {
    b = boneCenter(b);
    const { x, y, w, h } = b.src.kind === 'bullet' ? bulletBounds(b) : shaftBounds(b);
    const rad = b.angle * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
    return [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]].map(function (p) {
      return [b.x + p[0] * c - p[1] * s, b.y + p[0] * s + p[1] * c];
    });
  }
  function boneOutOfBoard(b, board = drawingBoard) {
    if (isBoardLayer(b.src)) return false;
    const a = board || playableBoard();
    return boneCorners(b).some(function (p) {
      if (a.region) return !a.region.contains(p[0], p[1]);
      const point = boardLocal(a, p[0], p[1]);
      return !!limitLocal(a, point.x, point.y);
    });
  }

  function previewVisibility() {
    const soloActive = state.bones.some((b) => b.solo);
    return (b) => !b.hidden && (!soloActive || !!b.solo);
  }

  function cameraScaleAt(camera, time) {
    return Math.max(0.01, tweenValue(camera, 'scale', time) + modOffset(camera, 'scale', time));
  }

  function cameraFocus(time) {
    const id = state.camera.target;
    if (!id) return null;
    if (isSceneParent(id)) return sceneParentPose(id, time, true);
    const b = boneById(id);
    if (!canTargetCameraObject(b) || previewRemoved.has(id) || time < b.time || time >= b.time + objectLifespan(b)) return null;
    return worldObjectPose(b, time, undefined, true);
  }

  function applyCameraPreview(emitted) {
    const camera = state.camera;
    let current = camera;
    for (const cue of (camera.cues || []).concat(emitted)) {
      if (cue.kind === 'camera' && cue.time <= curTime && cue.time >= current.time) current = cue;
    }
    const pose = cameraPoseData(creationHost(current));
    for (const prop of boneDefinitions.camera.tweenable) {
      if (current === camera || camera.tws.some(tw => tw.prop === prop) || camera.mods?.some(mod => mod.prop === prop)) {
        pose[prop] = prop === 'scale' ? cameraScaleAt(camera, curTime) :
          tweenValue(camera, prop, curTime) + modOffset(camera, prop, curTime);
      }
    }
    const focus = cameraFocus(curTime);
    if (!focus && pose.x === 0 && pose.y === 0 && pose.scale === 1 && pose.angle === 0) return;
    ctx.translate(GAME_W / 2, GAME_H / 2);
    ctx.scale(pose.scale, pose.scale);
    ctx.rotate(pose.angle * Math.PI / 180);
    ctx.translate(-(focus?.x ?? pose.x + GAME_W / 2), -(focus?.y ?? pose.y + GAME_H / 2));
  }

  // UTEU 的 GB 整体在 BULLET_OUTSIDE_HIGH 层，位于灵魂上方。
  // 先收集所有来源的 GB，保留同层顺序和每门炮先光束、后炮头的画法。
  function drawBattleLayers(groups, frame, drawObject, drawSoul) {
    const blasters = [];
    for (const group of groups) {
      for (let b of group) {
        b = creationHost(b);
        if (isSoul(b) || isBoardLayer(b) || frame < b.time || frame >= b.time + objectLifespan(b)) continue;
        const v = boneViewAt(b, frame);
        if (!v.active) continue;
        if (b.kind === 'blaster') blasters.push(v);
        else drawObject(v, v.alpha);
      }
    }
    drawSoul();
    for (const v of blasters) drawObject(v, v.alpha);
  }

  function draw() {
    resetCreationValues();
    presetPoseCache.clear();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = false;   /* 像素画关闭平滑，避免骨头变糊 */
    ctx.translate(canvasOffset.x * dpr, canvasOffset.y * dpr);
    ctx.scale(zoom * dpr, zoom * dpr);

    /* 背景 */
    ctx.fillStyle = '#000000';
    const left = -canvasOffset.x / zoom, top = -canvasOffset.y / zoom;
    const right = left + cv.width / (zoom * dpr), bottom = top + cv.height / (zoom * dpr);
    ctx.fillRect(left, top, right - left, bottom - top);

    const previewOn = previewVisibility();
    const visibleBones = state.bones.map(creationHost).filter((b) => b.kind !== 'attack' && !b.repeatEffect && !isSoul(b) && previewOn(b));
    const emittedBones = previewEmissions(curTime, curTime).filter((b) => {
      const source = boneById(b.loopRoot ?? b.emissionRoot);
      return !source || previewOn(source);
    });
    if (playing || pausedOnHit) applyCameraPreview(emittedBones);
    if (playing) {
      const shake = blasterCameraOffset(visibleBones, emittedBones);
      ctx.translate(-shake.x, -shake.y);
    }

    /* 网格：以 战斗框 左上角为基准对齐 */
    const gr = boardRect();
    const gox = ((gr.x % GRID) + GRID) % GRID;
    const goy = ((gr.y % GRID) + GRID) % GRID;
    if (presetsView) {
      const x0 = Math.ceil(left / GRID) * GRID, y0 = Math.ceil(top / GRID) * GRID;
      ctx.lineWidth = S(1);
      if (settings.grid) {
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.beginPath();
        for (let x = x0; x <= right; x += GRID) { ctx.moveTo(x, top); ctx.lineTo(x, bottom); }
        for (let y = y0; y <= bottom; y += GRID) { ctx.moveTo(left, y); ctx.lineTo(right, y); }
        ctx.stroke();
      }
      ctx.strokeStyle = '#8696ac';
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(left, 0); ctx.lineTo(right, 0);
      ctx.moveTo(0, top); ctx.lineTo(0, bottom);
      ctx.stroke();
      ctx.fillStyle = '#a9b8ca';
      ctx.font = S(13) + 'px FZXS, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      for (let x = Math.ceil(left / 100) * 100; x <= right; x += 100) {
        ctx.fillText(String(x), x + S(3), clamp(2, top + S(2), bottom - S(14)));
      }
      for (let y = Math.ceil(top / 100) * 100; y <= bottom; y += 100) {
        if (y) ctx.fillText(String(y), clamp(2, left + S(2), right - S(32)), y + S(2));
      }
    } else if (settings.grid) {
      ctx.lineWidth = S(1);
      for (let x = gox; x <= GAME_W; x += GRID) {
        const cell = Math.round((x - gr.x) / GRID);
        ctx.strokeStyle = (cell % 5 === 0) ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.045)';
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, GAME_H); ctx.stroke();
      }
      for (let y = goy; y <= GAME_H; y += GRID) {
        const cell = Math.round((y - gr.y) / GRID);
        ctx.strokeStyle = (cell % 5 === 0) ? 'rgba(255,255,255,0.13)' : 'rgba(255,255,255,0.045)';
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(GAME_W, y); ctx.stroke();
      }
      /* 标尺数字（相对框每 100px 标一次实际坐标） */
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.font = S(12) + 'px FZXS, Consolas, monospace';
      ctx.textBaseline = 'top';
      for (let x = gox; x <= GAME_W; x += GRID) {
        if (Math.round((x - gr.x) / GRID) % 10 === 0) ctx.fillText(String(Math.round(x)), x + S(2), S(2));
      }
      for (let y = goy; y <= GAME_H; y += GRID) {
        if (Math.round((y - gr.y) / GRID) % 10 === 0) ctx.fillText(String(Math.round(y)), S(3), y + S(2));
      }
    }

    /* 游戏预览保留原素材的颜色，编辑器的黑白主题仅用于控件。 */
    if (!presetsView && uiRefReady && $('opt-hud').checked) {
      ctx.drawImage(uiRefImg, 0, UI_REF_Y, GAME_W, uiRefImg.height);
    }

    /* 战斗框 */
    const r = boardRect();
    const a = drawingBoard = playableBoard(curTime, visibleBones.concat(emittedBones.filter(b => !b.hidden)));
    ctx.save();
    if (a.region) drawRegion(ctx, a.region, 'rgba(255,255,255,0.045)');
    else {
      ctx.save();
      rotateBoardCanvas(a);
      boardPathLocal(ctx, a);
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      if (a.shape === 'rect') {
        ctx.lineWidth = 5;
        ctx.strokeRect(r.x - 2.5, r.y - 2.5, r.w + 5, r.h + 5);
      } else {
        // Exclude the interior so all five pixels of the outline are outside.
        ctx.rect(-100000, -100000, 200000, 200000);
        ctx.clip('evenodd');
        boardPathLocal(ctx, a);
        ctx.lineWidth = 10;
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.save();
    clipToBoard(a);
    rotateBoardCanvas(a);

    /* 战斗框 中心线 */
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = S(1);
    ctx.setLineDash([S(4), S(4)]);
    ctx.beginPath(); ctx.moveTo(a.x, r.y); ctx.lineTo(a.x, r.y + r.h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r.x, a.y); ctx.lineTo(r.x + r.w, a.y); ctx.stroke();
    ctx.setLineDash([]);

    ctx.restore();
    /* 战斗框 坐标标注 */
    rotateBoardCanvas(a);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = S(12) + 'px FZXS, Consolas, monospace';
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    if (!boardSelected) ctx.fillText('(' + fmt(r.x) + ', ' + fmt(r.y) + ')', r.x + S(2), r.y - S(3));
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('(' + fmt(r.x + r.w) + ', ' + fmt(r.y + r.h) + ')', r.x + r.w - S(2), r.y + r.h + S(3));
    ctx.restore();

    /* 暂停时的残影始终放在当前帧对象下方。 */
    if (!playing && !pausedOnHit && $('tl-ghosts').checked) visibleBones.forEach(function (b) {
      // Active objects are sampled by drawBattleLayers below.
      if (curTime >= b.time && curTime - b.time < objectLifespan(b) && !previewRemoved.has(b.id)) return;
      const v = boneView(b);
      if (!v.active) drawBoneGroup(v, 0.16 * v.alpha);
    });
    const groups = [visibleBones, emittedBones];
    let soulPoint = null;
    const masks = $('opt-hitboxes').checked ? [] : null;
    drawBattleLayers(groups, curTime, (v, alpha) => {
      drawBoneGroup(v, alpha);
      if (masks && hasProjectileMask(v.src)) masks.push(v);
    }, () => {
      if (state.soulHidden) return;
      if (playing || pausedOnHit) for (const shot of soulShots) {
        ctx.save(); ctx.translate(shot.x, shot.y); ctx.rotate(shot.angle);
        drawGmSprite('spr_battle_soul_yellow_bullet'); ctx.restore();
      }
      const soul = soulAtTime(curTime);
      if (!soulIsVisible(soul, previewOn)) return;
      /* 播放时灵魂跟着玩家模拟位置走；缓动区间内由缓动覆盖，区间结束自动交还 */
      const host = soul === fallbackSoul ? { ...soul, x: a.x, y: a.y } : soul;
      const sv = boneView(host);
      soulPoint = (playing || pausedOnHit) && soulPreview?.id === soul.id ? soulPreview : sv;
      drawBoneGroup(sv, sv.alpha);
    });
    drawContactPreview(masks, soulPoint);
    if (!playing && selected.has('camera')) drawBoneGroup(boneView(state.camera), 1);
    if (placement && placementPoint) {
      const ghost = makeBone(placementPoint.x, placementPoint.y, placement.kind, 0);
      const gv = boneView(ghost);
      drawBoneGroup(gv, 0.65 * gv.alpha);
    }

    drawingBoard = null;
    /* 选中框与手柄 */
    if (selected.size === 1) {
      const b = primaryBone();
      if (b) {
        drawSelection(boneView(b), curTime >= b.time);
      }
    } else if (selected.size > 1) {
      for (const id of selected) {
        const b = boneById(id);
        if (b && !isEmitter(b) && !(isBoardLayer(b) && (playing || pausedOnHit))) drawOutline(boneView(b), '#ffff00');
      }
    }
    if (selected.size === 1) {
      const sb = primaryBone();
      if (sb && !((isEmitter(sb) || isBoardLayer(sb)) && (playing || pausedOnHit))) drawTweenGuide(sb);
    }

    /* 框被选中：高亮 + 框的缓动轨迹 */
    if (boardSelected) {
      ctx.save();
      rotateBoardCanvas(a);
      ctx.strokeStyle = '#ffff00';
      ctx.lineWidth = S(1);
      ctx.setLineDash([S(6), S(3)]);
      boardPathLocal(ctx, a);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffff00';
      ctx.font = S(15) + 'px ' + canvasFamily;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = S(3);
      ctx.strokeStyle = '#000';
      ctx.strokeText(msg('战斗框'), r.x, r.y - S(6));
      ctx.fillText(msg('战斗框'), r.x, r.y - S(6));
      ctx.restore();
      drawPath(boardPath());
      if (!playing) drawBoardHandles();
    }

    presetParameterUI.preview(curTime);

    /* 框选 */
    if (drag && drag.mode === 'marquee') {
      const x1 = Math.min(drag.sx, drag.cx), y1 = Math.min(drag.sy, drag.cy);
      const w = Math.abs(drag.cx - drag.sx), h = Math.abs(drag.cy - drag.sy);
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(x1, y1, w, h);
      ctx.strokeStyle = 'rgba(255,255,0,0.8)';
      ctx.lineWidth = S(1);
      ctx.setLineDash([S(4), S(3)]);
      ctx.strokeRect(x1, y1, w, h);
      ctx.setLineDash([]);
    }
  }

  // 顶点和边顺序与 battle_bullet_bone_3d 的 Begin Step 一致。
  const SOLID_MESHES = [
    {
      vertices: [
        [1, 1, 1],
        [1, 1, -1],
        [1, -1, 1],
        [1, -1, -1],
        [-1, 1, 1],
        [-1, 1, -1],
        [-1, -1, 1],
        [-1, -1, -1]
      ],
      edges: [
        [0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3],
        [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]
      ]
    },
    {
      vertices: [
        [-0.942809042, 0, -0.333333333],
        [0.471404521, 0.816496581, -0.333333333],
        [0.471404521, -0.816496581, -0.333333333],
        [0, 0, 1]
      ],
      edges: [
        [0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [3, 2]
      ]
    },
    {
      vertices: [
        [0, 1, 0],
        [0, 0, 1],
        [0, 0, -1],
        [1, 0, 0],
        [-1, 0, 0],
        [0, -1, 0]
      ],
      edges: [
        [0, 1], [0, 2], [0, 3], [0, 4], [5, 1], [5, 2],
        [5, 3], [5, 4]
      ]
    },
    {
      vertices: [
        [1, 1, 1],
        [1, 1, -1],
        [-1, 1, 1],
        [-1, 1, -1],
        [0.618033989, 1.618033989, 0],
        [-0.618033989, 1.618033989, 0],
        [0, 0.618033989, 1.618033989],
        [0, 0.618033989, -1.618033989],
        [1.618033989, 0, 0.618033989],
        [-1.618033989, 0, 0.618033989],
        [1.618033989, 0, -0.618033989],
        [-1.618033989, 0, -0.618033989],
        [1, -1, 1],
        [1, -1, -1],
        [-1, -1, 1],
        [-1, -1, -1],
        [0, -0.618033989, 1.618033989],
        [0, -0.618033989, -1.618033989],
        [0.618033989, -1.618033989, 0],
        [-0.618033989, -1.618033989, 0]
      ],
      edges: [
        [4, 5], [0, 4], [1, 4], [2, 5], [3, 5], [0, 6],
        [2, 6], [1, 7], [3, 7], [6, 16], [7, 17], [0, 8],
        [1, 10], [2, 9], [3, 11], [8, 10], [9, 11], [8, 12],
        [9, 14], [10, 13], [11, 15], [12, 16], [13, 17], [14, 16],
        [15, 17], [18, 19], [12, 18], [13, 18], [14, 19], [15, 19]
      ]
    },
    {
      vertices: [
        [0, 1, 1.618033989],
        [0, -1, 1.618033989],
        [0, 1, -1.618033989],
        [0, -1, -1.618033989],
        [1, 1.618033989, 0],
        [-1, 1.618033989, 0],
        [1, -1.618033989, 0],
        [-1, -1.618033989, 0],
        [1.618033989, 0, 1],
        [-1.618033989, 0, 1],
        [1.618033989, 0, -1],
        [-1.618033989, 0, -1]
      ],
      edges: [
        [0, 1], [2, 3], [4, 5], [6, 7], [4, 0], [4, 2],
        [4, 8], [4, 10], [5, 0], [5, 2], [5, 9], [5, 11],
        [6, 1], [6, 3], [6, 8], [6, 10], [7, 1], [7, 3],
        [7, 9], [7, 11], [0, 8], [0, 9], [1, 8], [1, 9],
        [2, 10], [2, 11], [3, 10], [3, 11], [8, 10], [9, 11]
      ]
    }
  ];

  function animatedField(b, prop, dt, speed) {
    return tweenValue(b, prop, dt, speed) + modOffset(b, prop, dt);
  }

  function forEachSolidEdge(v, visit) {
    const b = v.src;
    const mesh = SOLID_MESHES[boneParam(b, 'shape')] || SOLID_MESHES[0];
    const rotations = ['X', 'Y', 'Z'].map(function (axis) {
      const angle = (axis === 'Z' ? v.angle : animatedField(b, 'angle' + axis, v.dt, 'rotate' + axis)) * Math.PI / 180;
      return [Math.cos(angle), Math.sin(angle)];
    });
    const scales = ['X', 'Y', 'Z'].map(function (axis) { return animatedField(b, 'scale' + axis, v.dt); });
    const [[cx, sx], [cy, sy], [cz, sz]] = rotations;
    const verts = mesh.vertices.map(function (point) {
      let [x, y, z] = point.map(function (value, axis) { return value * scales[axis]; });
      [y, z] = [y * cx - z * sx, y * sx + z * cx];
      [z, x] = [z * cy - x * sy, z * sy + x * cy];
      return [x * cz - y * sz, x * sz + y * cz, z];
    });
    const gap = animatedField(b, 'gap', v.dt);
    const edges = mesh.edges.map(function ([i, j]) { return [verts[i], verts[j]]; });
    edges.sort(function ([a, b1], [c, d]) { return c[2] + d[2] - a[2] - b1[2]; });
    for (const [start, end] of edges) {
      const [dx, dy, dz] = end.map(function (value, axis) { return value - start[axis]; });
      const length = Math.max(0, Math.hypot(dx, dy) + 10 - gap - Math.hypot(dx, dy, dz) / (Math.abs(dz) / 50 + 5));
      visit(Object.assign({}, v, {
        x: v.x + (start[0] + end[0]) / 2,
        y: v.y + (start[1] + end[1]) / 2,
        angle: Math.atan2(dy, dx) * 180 / Math.PI,
        length
      }));
    }
  }

  function insideBullet(b) {
    return !isEmitter(b) && !!boneMode(b).definition.parameters.out && !boneParam(b, 'out');
  }

  function insideBoardOnly(b) {
    return b.kind === 'platform' || insideBullet(b);
  }

  function drawBoneGroup(v, alpha) {
    if (playing && previewRemoved.has(v.id)) return;
    const fade = boardFade.checked && insideBullet(v.src);
    if (!fade && (!boardMask.checked || !insideBoardOnly(v.src))) {
      drawBoneContents(v, alpha);
      return;
    }
    const board = drawingBoard || playableBoard();
    ctx.save();
    clipToBoard(board);
    drawBoneContents(v, alpha);
    ctx.restore();
    if (fade) {
      ctx.save();
      clipToBoard(board, true);
      drawBoneContents(v, alpha * 0.5);
      ctx.restore();
    }
  }

  function drawBoneContents(v, alpha) {
    const b = v.src;
    if (specialKinds.has(b.kind)) {
      drawSpecialObject(v, alpha);
      return;
    }
    if (isEmitter(b)) {
      if (playing || pausedOnHit || (!selected.has(b.id) && b.id !== 0)) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      diamond(ctx, v.x, v.y, S(8), '#292929', '#a7d0ff');
      ctx.beginPath();
      ctx.arc(v.x, v.y, S(2), 0, Math.PI * 2);
      ctx.fillStyle = '#a7d0ff';
      ctx.fill();
      const rad = v.angle * Math.PI / 180;
      ctx.beginPath();
      ctx.moveTo(v.x, v.y);
      ctx.lineTo(v.x + Math.cos(rad) * S(15), v.y + Math.sin(rad) * S(15));
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (b.kind === 'bullet') {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(v.x, v.y);
      ctx.rotate(v.angle * Math.PI / 180);
      ctx.scale(animatedField(b, 'scaleX', v.dt), animatedField(b, 'scaleY', v.dt));
      const sprite = bulletSprite(b);
      if (sprite) ctx.drawImage(spritePixels(sprite, b.type), -sprite.xorigin, -sprite.yorigin);
      else {
        ctx.fillStyle = TYPE_COLORS[b.type] || '#fff';
        ctx.fillRect(-5, -5, 10, 10);
      }
      ctx.restore();
      return;
    }
    forEachBonePart(v, part => drawBone(part, alpha, part.anchored));
  }

  // Rendering, hitbox display and play testing all use the same child poses.
  function forEachBonePart(v, visit) {
    const b = v.src;
    if (boneMode(b).pair) {
      for (const part of pairViews(v)) {
        if (!previewRemoved.has(part.id + ':' + part.key)) visit(part);
      }
      return;
    }
    if (b.kind === 'circle') {
      const turn = v.angle * Math.PI / 180;
      const count = boneParam(b, 'count');
      const spin = animatedField(b, 'phase', v.dt, 'rotate');
      const radiusX = animatedField(b, 'radiusX', v.dt);
      const radiusY = animatedField(b, 'radiusY', v.dt);
      const tilt = animatedField(b, 'extraAngle', v.dt);
      for (let i = 0; i < count; i++) {
        const phase = i * 360 / count;
        const t = -(phase + spin) * Math.PI / 180;
        const dx = radiusX * Math.cos(t);
        const dy = radiusY * Math.sin(t);
        const x = dx * Math.cos(turn) - dy * Math.sin(turn);
        const y = dx * Math.sin(turn) + dy * Math.cos(turn);
        const initial = -phase * Math.PI / 180;
        const bearing = b.roting === 0 || b.roting === false
          ? Math.atan2(radiusY * Math.sin(initial), radiusX * Math.cos(initial)) : Math.atan2(y, x);
        const angle = bearing * 180 / Math.PI - tilt;
        visit({ ...v, x: v.x + x, y: v.y + y, angle });
      }
      return;
    }
    if (b.kind === 'solid') {
      forEachSolidEdge(v, visit);
      return;
    }
    if (b.kind === 'arrow') {
      const length = v.length * animatedField(b, 'scale', v.dt);
      const tilt = animatedField(b, 'extraAngle', v.dt);
      visit(v);
      visit({ ...v, length, angle: v.angle + tilt });
      visit({ ...v, length, angle: v.angle - tilt });
      return;
    }
    if (b.kind === 'roundWall' || b.kind === 'boneWall') {
      if (v.dt < b.pause) return;
      if (b.kind === 'roundWall') {
        const a = boardView(b.time);
        const radius = (a.left + a.right + a.up + a.down) / 2;
        const count = Math.max(1, Math.round(radius / 11));
        const age = v.dt - b.pause;
        const factor = clamp(age / 16, 0, 1) - (b.duration < 0 ? 0 : clamp((age - 16 - b.duration) / 16, 0, 1));
        const length = Math.max(0, 2 * (radius - b.radius - 5) * factor);
        for (let i = 0; i < count; i++) {
          const angle = i * 360 / count + b.rotate * v.dt;
          const point = rotatePoint(radius, 0, angle);
          visit({ ...v, x: v.x + point.x, y: v.y + point.y, angle: -angle, length });
        }
        return;
      }
      const { span } = wallGeometry(b, b.time + v.dt);
      const age = Math.floor(v.dt) - b.pause;
      const rise = clamp((age + 1) / 8, 0, 1);
      const retreat = b.duration < 0 ? 0 : clamp((age - b.duration - 15) / 16, 0, 1);
      const y = b.length / 2 + 5 - b.length * rise + b.length * 2 * retreat;
      const vertical = b.side === 1 || b.side === 2;
      const reversed = b.side === 2 || b.side === 3;
      const shake = [2, 2, -1, -1, 1, 1, 0][age - 8] ?? 0;
      for (let i = vertical ? 0 : -3; i < span + HEAD_H + 1; i += HEAD_H + 1) {
        const offset = i - span / 2 + shake;
        const p = rotatePoint(reversed ? -offset : offset, y, -v.angle);
        visit({ ...v, x: v.x + p.x, y: v.y + p.y, angle: v.angle - 90, length: b.length });
      }
      return;
    }
    visit(v);
  }

  function wallGeometry(b, time = curTime) {
    const a = boardView(b.followBoard ? time : b.time);
    const w = a.left + a.right;
    const h = a.up + a.down;
    const cx = (a.right - a.left) / 2;
    const cy = (a.down - a.up) / 2;
    if (!b.followBoard) a.angle = 0;
    const edge = (x, y, span, angle) => ({ ...boardWorld(a, x, y), span, angle: angle - a.angle });
    switch (b.side) {
      case 1: return edge(-a.left, cy, h, 90);
      case 2: return edge(a.right, cy, h, -90);
      case 3: return edge(cx, -a.up, w, 180);
      default: return edge(cx, a.down, w, 0);
    }
  }

  // UTEU battle_bullet_gb, 60 Hz. Alarm 0 starts compression, then fires
  // eight ticks later. Blast and exit timers advance independently.
  function blasterAlarms(b) {
    const squeeze = Math.max(1, twBase(b, 'moveTime')) + Math.max(1, twBase(b, 'pause'));
    const fire = squeeze + 8;
    const retreat = fire + Math.max(1, twBase(b, 'releaseStay'));
    return { charge: 1, squeeze, fire, retreat, fade: fire + 9 + b.duration };
  }

  // Closed form of the Step approach. Very short entries can overshoot, so
  // reproduce the sign change directly for those few ticks.
  function blasterEntry(start, target, frame, duration) {
    if (frame <= 0) return start;
    if (frame >= duration) return target;
    if (duration < 5) {
      for (let i = 0; i < frame; i++) {
        start += (target - start) * 5 / duration;
        start += Math.sign(target - start) / 2;
        if (Math.abs(target - start) < 1.5) return target;
      }
      return start;
    }
    const factor = (1 - 5 / duration) ** frame;
    const distance = Math.abs(target - start) * factor - duration * (1 - factor) / 10;
    return distance < 1.5 ? target : target - Math.sign(target - start) * distance;
  }

  function blasterPose({ src: b, dt }) {
    if (b.presetBlasterMotion) {
      const { source, origin, angle } = b.presetBlasterMotion;
      return transformObjectPose(blasterPose({ src: source, dt }), { ...origin, angle });
    }
    const frame = Math.floor(dt);
    const entry = (from, to) => blasterEntry(from, to, frame, twBase(b, 'moveTime'));
    const direction = entry(b.angle, twBase(b, 'targetAngle'));
    const age = frame - blasterAlarms(b).fire;
    const stay = twBase(b, 'releaseStay');
    const first = Math.max(1, stay);
    const slow = Math.max(0, Math.min(age, stay + 9) - first + 1);
    const fast = Math.max(0, age - stay - 10);
    const distance = 0.5 * slow * (age - first + 1 - (slow - 1) / 2) + fast * (fast + 1);
    const delta = rotatePoint(-distance, 0, direction);
    return { x: entry(b.x, b.x + twBase(b, 'targetX')) + delta.x,
      y: entry(b.y, b.y + twBase(b, 'targetY')) + delta.y, angle: -direction };
  }

  function blasterLifespan(b) {
    const { retreat, fade } = blasterAlarms(b);
    const sx = twBase(b, 'scaleX'), sy = twBase(b, 'scaleY');
    const shrink = Math.ceil(2 * Math.log(0.05 / (1.8 * sy)) / Math.log(0.8));
    const start = Math.max(retreat - 1, fade + Math.max(1, shrink) - 1);
    // The head must also leave the viewport. Find the exit without simulating
    // every preceding frame, even for long holds and delayed emitters.
    const outside = frame => {
      const { x, y } = blasterPose({ src: b, dt: frame });
      return x < -sx || y < 0 || x > GAME_W + 57 * sx || y > GAME_H + 41 * sy;
    };
    if (outside(start)) return start;
    let low = start, high = start + 1;
    while (high - start < 65536 && !outside(high)) high = start + 2 * (high - start);
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (outside(mid)) high = mid; else low = mid;
    }
    return high;
  }

  const blasterShakes = new WeakMap();

  function blasterCameraOffset(visible, emitted) {
    let latest = null;
    let age = 10;
    for (const objects of [visible, emitted]) {
      for (const b of objects) {
        if (b.kind !== 'blaster' || twBase(b, 'scaleY') < 2) continue;
        const elapsed = Math.floor(curTime - b.time - blasterAlarms(b).fire);
        if (elapsed < 0 || elapsed >= 10 || elapsed > age) continue;
        latest = b;
        age = elapsed;
      }
    }
    if (!latest) return { x: 0, y: 0 };
    // Camera_Shake(5,5,1,1,1,1): 随机偏移隔帧更新，每次衰减 1。
    if (!blasterShakes.has(latest)) {
      blasterShakes.set(latest, Array.from({ length: 5 }, (_, i) => ({
        x: (Math.random() * 2 - 1) * (5 - i),
        y: (Math.random() * 2 - 1) * (5 - i)
      })));
    }
    return blasterShakes.get(latest)[Math.floor(age / 2)];
  }

  function drawGmBone(length, type, anchored) {
    const sx = (length + 10) / 14;
    const tint = TYPE_COLORS[type] || '#ffffff';
    if (anchored && drawGmSprite('spr_bone_1', 0, sx, 1, type ? tint : null)) return;
    const image = boneTinted?.[type] || boneTinted?.[0];
    const left = anchored ? 0 : -(length + 10) / 2;
    if (image) drawHorizontalSlices(image, left, -HEAD_H / 2, length + 10, HEAD_H, 6, 6);
    else {
      ctx.fillStyle = tint;
      ctx.fillRect(left, -BONE_W / 2, length + 10, BONE_W);
    }
  }

  function drawSoulExtras(p, b, color, frame = curTime) {
    ctx.save();
    // The exported turn ends at total. A pause or an A/B stop before it keeps the rails.
    if (b.kind === 'soulPurple' && frame < timelineTotal()) {
      const { xs, ys } = p.rails || railsFor(b, p);
      clipToBoard(drawingBoard || playableBoard(frame));
      ctx.strokeStyle = '#400040'; ctx.lineWidth = 2; ctx.beginPath();
      for (const x of xs) { ctx.moveTo(x - 1, -1000); ctx.lineTo(x - 1, 1480); }
      for (const y of ys) { ctx.moveTo(-1000, y - 1); ctx.lineTo(1640, y - 1); }
      ctx.stroke();
    } else if (b.kind === 'soulGreen' || b.kind === 'soulAqua' && b.aquaMode === 0) {
      clipToBoard(drawingBoard || playableBoard(frame));
      ctx.translate(p.x, p.y); ctx.strokeStyle = color; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, 30, 0, 2 * Math.PI); ctx.stroke();
      if (b.kind === 'soulGreen') {
        ctx.rotate(-(p.shield ?? b.shieldAngle ?? 90) * Math.PI / 180);
        drawGmSprite('spr_soul_block', p.flash > 0 ? 1 : 0);
      }
    } else if (b.kind === 'soulAqua' && p.cursor && (p.x !== p.cursor.x || p.y !== p.cursor.y)) {
      ctx.translate(p.cursor.x, p.cursor.y); ctx.globalAlpha *= 0.5;
      drawGmSprite('spr_battle_soul', 0, 1, 1, color);
    } else if (b.kind === 'soulOrange' && p.trail) {
      for (const t of p.trail) {
        ctx.save(); ctx.translate(t.x, t.y); ctx.globalAlpha *= t.life / 20;
        drawGmSprite('spr_battle_soul', 0, t.life / 20, t.life / 20, '#ffa000'); ctx.restore();
      }
    } else if (b.kind === 'soulYellow' && b.aimMode) {
      const target = aimTarget || { x: p.x, y: p.y - 50 };
      ctx.translate(target.x, target.y); ctx.rotate(-frame * 5 * Math.PI / 180);
      drawGmSprite('spr_battle_soul_yellow_target');
    }
    ctx.restore();
  }

  function drawSpecialObject(v, alpha) {
    const b = v.src;
    if (isBoardLayer(b)) {
      ctx.save(); ctx.globalAlpha = alpha;
      drawLayerOutline(v, b.kind === 'boardCut' ? '#ff976d' : '#55eacf');
      ctx.restore(); return;
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    if (b.kind === 'camera') {
      if (!playing) {
        const scale = cameraScaleAt(b, v.dt);
        const width = GAME_W / scale, height = GAME_H / scale;
        const selectedCamera = selected.has(b.id);
        const focus = cameraFocus(curTime);
        diamond(ctx, focus?.x ?? v.x, focus?.y ?? v.y, S(8), '#204d60', '#8be8ff');
        if (selectedCamera || b.id === 0) {
          ctx.translate(focus?.x ?? v.x + GAME_W / 2, focus?.y ?? v.y + GAME_H / 2);
          ctx.rotate(v.angle * Math.PI / 180);
          ctx.strokeStyle = '#8be8ff';
          ctx.lineWidth = S(1);
          ctx.setLineDash([S(5), S(4)]);
          ctx.strokeRect(-width / 2, -height / 2, width, height);
        }
      }
    } else if (b.kind === 'parent' || b.kind === 'loop') {
      if (!playing) {
        diamond(ctx, v.x, v.y, S(8), b.kind === 'loop' ? '#493969' : '#26475b', '#c1cce6');
        ctx.fillStyle = '#dbe3f7';
        ctx.font = S(12) + 'px ' + canvasFamily;
        ctx.fillText(b.kind === 'loop' ? msg('循环') : msg('父'), v.x + S(12), v.y);
      }
    } else if (b.kind === 'presetInstance') {
      if (playing) { ctx.restore(); return; }
      ctx.translate(v.x, v.y);
      ctx.rotate(v.angle * Math.PI / 180);
      diamond(ctx, 0, 0, S(10), '#453463', '#d1b4ff');
      ctx.strokeStyle = '#d1b4ff';
      ctx.lineWidth = S(1);
      ctx.beginPath();
      ctx.moveTo(S(10), 0);
      ctx.lineTo(S(18), 0);
      ctx.stroke();
    } else if (b.kind === 'guardArrow') {
      ctx.translate(v.x, v.y);
      ctx.rotate(v.angle * Math.PI / 180);
      drawGmSprite('spr_arrow', b.type ? 2 : playing && soulPreview?.frontArrow === b.id ? 1 : 0);
    } else if (b.kind === 'roundWall' || b.kind === 'boneWall') {
      clipToBoard(drawingBoard || playableBoard(b.time + v.dt));
      if (v.dt >= b.pause) {
        forEachBonePart(v, part => drawBone(part, alpha));
      } else if (b.kind === 'roundWall') {
        ctx.strokeStyle = Math.floor(v.dt / 5) % 2 ? '#ffff00' : '#ff0000';
        ctx.beginPath(); ctx.arc(v.x, v.y, b.radius, 0, Math.PI * 2); ctx.stroke();
      } else {
        const { span } = wallGeometry(b, b.time + v.dt);
        ctx.translate(v.x, v.y);
        ctx.rotate(v.angle * Math.PI / 180);
        ctx.strokeStyle = Math.floor(Math.max(0, v.dt - 10) / 5 + (v.dt >= 10 ? 1 : 0)) % 2 ? '#ffff00' : '#ff0000';
        ctx.lineWidth = 1;
        ctx.strokeRect(-span / 2, -b.length, span - 1, b.length - 1);
      }
    } else if (b.kind === 'blaster') {
      ctx.translate(v.x, v.y);
      ctx.rotate(v.angle * Math.PI / 180);
      const { squeeze, fire, fade } = blasterAlarms(b);
      const frame = Math.floor(v.dt);
      const elapsed = frame - fire;
      const sx = twBase(b, 'scaleX');
      const sy = twBase(b, 'scaleY');
      const tint = b.type ? TYPE_COLORS[b.type] : null;
      const beam = beamAt(frame, fire, fade, sx, sy);
      if (beam) {
        ctx.save();
        ctx.translate(beam.start, 0);
        ctx.globalAlpha *= beam.alpha;
        drawGmSprite('spr_gb_beam', 0, beam.width / 16, beam.height * (1 + Math.sin(beam.timer / Math.PI) / 4), tint);
        ctx.restore();
      }
      ctx.save();
      if (elapsed >= 0 && (elapsed + 1) % 4 >= 2) ctx.scale(1, -1);
      const compression = elapsed < 0 ? Math.pow(0.975, Math.max(0, frame - squeeze)) : 1;
      drawGmSprite('spr_gb', elapsed < 0 ? 0 : 3, sx, sy * compression, tint);
      ctx.restore();
    } else if (isSoul(b)) {
      const point = soulPreview?.id === b.id && (playing || pausedOnHit) ? soulPreview : v;
      const color = soulColors[b.kind];
      const rotation = (point.angle != null && point === soulPreview ? point.angle : soulAngle(b)) * Math.PI / 180;
      drawSoulExtras(point, b, color);
      ctx.translate(point.x, point.y);
      ctx.save();
      ctx.rotate(rotation);
      drawGmSprite('spr_battle_soul', 0, 1, 1, color);
      if (point.light > 0) drawGmSprite('spr_soul_light', 0, point.light * 0.08, point.light * 0.08, color);
      ctx.restore();
      if (point.light > 0) drawGmSprite('spr_soul_guangbiao', 1, point.light);
    } else {
      ctx.translate(v.x, v.y);
      ctx.rotate(v.angle * Math.PI / 180);
      if (b.kind === 'platform') {
        drawGmSprite(b.sticky ? 'spr_battle_platform_green' : 'spr_battle_platform_purple', 0, v.length / 4, 1);
      } else if (b.kind === 'texture') {
        const image = textureImage(b);
        const scale = tweenValue(b, 'scale', v.dt);
        ctx.scale(1, b.presetImageY ?? 1);
        if (image?.naturalWidth) ctx.drawImage(image, -image.width * scale / 2, -image.height * scale / 2,
          image.width * scale, image.height * scale);
        else diamond(ctx, 0, 0, S(8), '#274557', '#b7d0df');
      } else {
        ctx.font = S(15) + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#a7d0ff';
        ctx.fillText('♪', 0, 0);
      }
    }
    ctx.restore();
  }

  function pairParts(b) {
    const [axis, low, high, lowAngle, highAngle] = boneMode(b).pair;
    const a = boardView(b.time);
    const gap = boneParam(b, 'gap');
    const splitOffset = b.gapCenterOffset ?? 0;
    const lowDistance = b[axis] - (a[axis] - a[low]);
    const highDistance = a[axis] + a[high] - b[axis];
    const lowLength = lowDistance + splitOffset - gap;
    const highLength = highDistance - splitOffset - gap;
    return [
      { length: lowLength, offset: 5 - lowDistance + lowLength / 2, anchor: -lowDistance, angle: lowAngle },
      { length: highLength, offset: highDistance - 5 - highLength / 2, anchor: highDistance, angle: highAngle }
    ];
  }

  function pairViews(v) {
    const b = v.src;
    const axis = boneMode(b).pair[0];
    const unlocked = b.gapLocked === false;
    const anchored = pairUsesAnchors(b);
    const gapShift = unlocked ? 0 : tweenValue(b, 'gapPosition', v.dt) + modOffset(b, 'gapPosition', v.dt);
    return pairParts(b).flatMap(function (part, index) {
      const key = PAIR_LENGTH_KEYS[index];
      const length = unlocked ? Math.max(0, tweenValue(b, key, v.dt) + modOffset(b, key, v.dt)) :
        part.length + (index === 0 ? gapShift : -gapShift);
      if (length < 0) return [];
      const angle = b.point_at && !b.follow && v.dt > 0 && (speedAt(b, 'hspeed', v.dt) || speedAt(b, 'vspeed', v.dt)) ? v.angle : -part.angle + v.angle;
      const rad = angle * Math.PI / 180;
      const dx = Math.cos(rad), dy = Math.sin(rad);
      const shift = anchored ? part.anchor : part.offset;
      const turn = (bindingTransform(b, b.time + v.dt)?.angle ?? 0) + (followTransform(b, b.time + v.dt, undefined, true)?.angle ?? 0);
      const offset = rotatePoint(axis === 'x' ? shift : 0, axis === 'y' ? shift : 0, turn);
      const pivot = { x: v.x + offset.x, y: v.y + offset.y };
      const h = anchored ? halfVisible({ length }) : 0;
      return [Object.assign({}, v, {
        x: pivot.x + dx * h, y: pivot.y + dy * h, angle, length, key,
        pivot, dx, dy, endX: pivot.x + dx * h * 2, endY: pivot.y + dy * h * 2
      })];
    });
  }

  function pairUsesAnchors(b) {
    return !!b.point || b.gapLocked === false || b.gapCenterOffset !== undefined ||
      [...b.tws || [], ...b.mods || []].some(function (t) { return t.prop === 'gapPosition'; });
  }

  function drawBone(b, alpha, anchored = false) {
    const h = halfVisible(b);
    const a = alpha === undefined ? 1 : alpha;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle * Math.PI / 180);
    drawGmBone(b.length, b.type, anchored);

    /* 越界警告 */
    if (settings.showOut && boneOutOfBoard(b)) {
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle * Math.PI / 180);
      ctx.strokeStyle = '#ff5c5c';
      ctx.lineWidth = S(1.5);
      ctx.setLineDash([S(4), S(3)]);
      ctx.strokeRect((anchored ? 0 : -h) - S(2), -HEAD_H / 2 - S(2), h * 2 + S(4), HEAD_H + S(4));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      return;
    }
    ctx.restore();
  }

  function drawOutline(b, color) {
    if (isBoardLayer(b.src)) { drawLayerOutline(b, color); return; }
    const { x, y, w, h } = shaftBounds(b);
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle * Math.PI / 180);
    ctx.strokeStyle = color;
    ctx.lineWidth = S(1.5);
    ctx.strokeRect(x - w - S(1), y - h - S(1), w * 2 + S(2), h * 2 + S(2));
    ctx.stroke();
    ctx.restore();
  }

  /* 缓动路径：生成点 → 目标点的虚线 + 目标点菱形手柄 */
  function pathPoint(b, t) {
    return { x: tweenValue(b, 'x', t, 'hspeed') + modOffset(b, 'x', t),
      y: tweenValue(b, 'y', t, 'vspeed') + modOffset(b, 'y', t) };
  }

  function pathKeys(b) {
    return (b.tws || []).flatMap(function (tw, index) {
      if (tw.prop !== 'x' && tw.prop !== 'y') return [];
      const span = twSpan(tw);
      return [['start', span.s], ['end', span.e]].map(function ([edge, time]) {
        const point = pathPoint(b, time);
        // 同时重叠的轨道可能覆盖此属性的值，手柄仍指向本段自己的端点。
        point[tw.prop] = edge === 'start' ? twStart(b, tw) : tw.to;
        return { tw, index, edge, time, ...point };
      });
    });
  }

  function diamond(ctx, x, y, radius, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y);
    ctx.lineTo(x, y + radius);
    ctx.lineTo(x - radius, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
  /* 选中骨头的轨迹：按引擎时序采样（延迟段漂移 → 缓动绝对赋值 → 结束后速度续走） */
  function tweenPath(b) {
    const tracks = [...(b.tws || []), ...(b.mods || [])].filter(function (t) {
      return ['x', 'y', 'hspeed', 'vspeed'].includes(t.prop);
    });
    if (!tracks.length) return null;
    let end = Math.max(...tracks.map(t => t.kind ?
      Math.min(timelineTotal(), t.delay + modDuration(t, b)) : twSpan(t).e));
    const moving = twBase(b, 'hspeed') !== 0 || twBase(b, 'vspeed') !== 0 ||
      tracks.some(function (t) { return t.prop === 'hspeed' || t.prop === 'vspeed'; });
    if (moving) {
      const life = (typeof b.duration !== 'number' || b.duration < 0) ? end + 120 : b.duration;
      end = Math.max(end, Math.min(600, life));
    }
    if (b.duration >= 0) end = Math.min(end, b.duration);
    if (!(end > 0)) return null;
    const steps = Math.max(2, Math.min(120, Math.ceil(end)));
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const f = end * i / steps;
      const point = pathPoint(b, f);
      pts.push([point.x, point.y]);
    }
    return pts;
  }
  function boardPath() { return tweenPath(state.board); }

  function drawPath(pts) {
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = S(1);
    ctx.setLineDash([S(4), S(4)]);
    ctx.beginPath();
    pts.forEach(function (p, i) {
      if (i) ctx.lineTo(p[0], p[1]);
      else ctx.moveTo(p[0], p[1]);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.restore();
  }
  function drawTweenGuide(b) {
    const path = tweenPath(b);
    if (!path) return;
    const pair = boneMode(b).pair;
    if (pair) {
      for (const part of pairParts(b)) {
        const unlocked = b.gapLocked === false;
        if (!unlocked && part.length < 0) continue;
        const offset = pairUsesAnchors(b) ? part.anchor : part.offset;
        drawPath(path.map(function ([x, y]) {
          return pair[0] === 'x' ? [x + offset, y] : [x, y + offset];
        }));
      }
    }
    drawPath(path);
    ctx.save();
    const point = pathPoint(b, viewDt(b));
    ctx.beginPath();
    ctx.arc(point.x, point.y, S(3), 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = S(1);
    for (const key of pathKeys(b)) {
      const active = twSel?.key === twHostKey(b) && twSel.index === key.index;
      const selectedKey = active && twSel.edge === key.edge;
      const color = TW_COLORS[key.tw.prop];
      diamond(ctx, key.x, key.y, S(selectedKey ? 7 : active ? 6 : 4.5),
        key.edge === 'end' || selectedKey ? color : '#171b23', selectedKey ? '#ffffff' : color);
    }
    ctx.restore();
  }

  function drawSelection(b, onStage) {
    const color = onStage ? '#ffff00' : 'rgba(255,255,255,0.45)';
    if (isBoardLayer(b.src)) {
      if (!playing && !pausedOnHit) drawLayerOutline(b, b.active ? '#ffff00' : 'rgba(255,255,255,0.45)', true);
      return;
    }
    if (b.src.kind === 'soulGravity' || (b.src === state.camera && cameraFocus(curTime))) return;
    if (isEmitter(b.src)) {
      if (playing || pausedOnHit) return;
      diamond(ctx, b.x, b.y, S(11), '#292929', color);
      return;
    }
    if (specialKinds.has(b.src.kind) && b.src.kind !== 'platform') {
      const point = b.src.kind === 'boneWall' ? wallGeometry(b.src) : b.src.kind === 'blaster' ? blasterPose(b) : b;
      ctx.strokeStyle = color;
      ctx.lineWidth = S(1);
      ctx.strokeRect(point.x - S(11), point.y - S(11), S(22), S(22));
      return;
    }
    if (boneMode(b.src).pair) {
      pairViews(b).forEach(function (part) {
        drawOutline(part, color);
        if (b.src.gapLocked === false) drawLengthHandle(part.endX, part.endY);
      });
      return;
    }
    if (b.src.kind === 'bullet') {
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.angle * Math.PI / 180);
      ctx.strokeStyle = color; ctx.lineWidth = S(1);
      const { x, y, w, h } = bulletBounds(b);
      ctx.strokeRect(x - w - S(2), y - h - S(2), w * 2 + S(4), h * 2 + S(4)); ctx.restore(); return;
    }
    drawOutline(boneCenter(b), color);
    if (b.src.kind === 'circle' || b.src.kind === 'solid') return;
    const unused = unusedBoneFields(b.src);
    const rad = b.angle * Math.PI / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    const h = halfVisible(b) * (b.anchored ? 2 : 1);

    /* 旋转手柄 */
    if (!unused.includes('angle')) {
      const rd = h + S(20);
      const rx = b.x + c * rd, ry = b.y + s * rd;
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = S(1);
      ctx.setLineDash([S(3), S(3)]);
      ctx.beginPath();
      ctx.moveTo(b.x + c * h, b.y + s * h);
      ctx.lineTo(rx, ry);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(rx, ry, S(5), 0, Math.PI * 2);
      ctx.fillStyle = '#ffff00';
      ctx.fill();
      ctx.strokeStyle = '#0b0b0f';
      ctx.lineWidth = S(1.5);
      ctx.stroke();
    }

    /* 两端拉伸手柄 */
    if (!unused.includes('length')) {
      drawLengthHandle(b.x + c * h, b.y + s * h);
      if (!b.anchored) drawLengthHandle(b.x - c * h, b.y - s * h);
    }
  }

  function drawLengthHandle(x, y) {
    const h = S(4);
    ctx.fillStyle = '#ffff00';
    ctx.fillRect(x - h, y - h, h * 2, h * 2);
    ctx.strokeStyle = '#0b0b0f';
    ctx.lineWidth = S(1);
    ctx.strokeRect(x - h, y - h, h * 2, h * 2);
  }

  function drawLayerOutline(view, color, handles = false) {
    const a = layerAt(view);
    ctx.save();
    rotateBoardCanvas(a);
    ctx.strokeStyle=color; ctx.lineWidth=S(1.5); ctx.setLineDash([S(5),S(3)]);
    boardPathLocal(ctx,a); ctx.stroke();
    ctx.restore();
    if (!handles) return;
    const hs=boardHandles(a);
    ctx.save(); ctx.lineWidth=S(1); ctx.strokeStyle='#000'; ctx.fillStyle=color;
    drawBoardKnobs(hs);
    ctx.beginPath(); ctx.arc(...hs.rotate,S(5),0,Math.PI*2); ctx.fill(); ctx.stroke();
    diamond(ctx,a.x,a.y,S(9),'#000',color);
    ctx.strokeStyle=color; ctx.lineWidth=S(2); ctx.beginPath();
    ctx.moveTo(a.x-S(4),a.y); ctx.lineTo(a.x+S(4),a.y);
    if (!a.cut) { ctx.moveTo(a.x,a.y-S(4)); ctx.lineTo(a.x,a.y+S(4)); }
    ctx.stroke(); ctx.restore();
  }

  function boardHandles(a = boardView()) {
    const at = (x, y) => {
      const point = boardWorld(a, x, y);
      return [point.x, point.y];
    };
    if (a.shape === 'polygon') {
      const [x, y] = a.vertices.reduce((top, p) => p[1] < top[1] ? p : top);
      return { move: [a.x, a.y], vertices: a.vertices.map(p => at(...p)),
        up: at(x, y), rotate: at(x, y - S(22)) };
    }
    return {
      move: [a.x, a.y],
      up: at(0, -a.up),
      down: at(0, a.down),
      left: at(-a.left, 0),
      right: at(a.right, 0),
      rotate: at(0, -a.up - S(22))
    };
  }

  function drawBoardKnobs(hs) {
    const size = S(4);
    for (const [x, y] of hs.vertices || [hs.up, hs.down, hs.left, hs.right]) {
      ctx.fillRect(x - size, y - size, size * 2, size * 2);
      ctx.strokeRect(x - size, y - size, size * 2, size * 2);
    }
  }

  function drawBoardHandles() {
    const hs = boardHandles();
    ctx.fillStyle = '#ffff00';
    ctx.strokeStyle = '#0b0b0f';
    ctx.lineWidth = S(1);
    drawBoardKnobs(hs);
    /* 中心移动手柄 */
    const m = hs.move, s = S(4);
    ctx.fillRect(m[0] - s, m[1] - s, s * 2, s * 2);
    ctx.strokeRect(m[0] - s, m[1] - s, s * 2, s * 2);
    if (boardSelected) {
      ctx.beginPath();
      ctx.moveTo(...hs.up);
      ctx.lineTo(...hs.rotate);
      ctx.strokeStyle = '#ffff00';
      ctx.stroke();
      diamond(ctx, ...hs.rotate, S(5), '#ffff00', '#0b0f16');
    }
  }

  /* ---------------- 命中测试 ---------------- */
  function angleDelta(a, b) {
    let d = normAngle(b) - normAngle(a);
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return d;
  }
  function toGame(e) {
    const rect = cv.getBoundingClientRect();
    return { x: (e.clientX - rect.left - canvasOffset.x) / zoom,
      y: (e.clientY - rect.top - canvasOffset.y) / zoom };
  }

  function hitBoneTest(b, px, py) {
    b = boneCenter(b);
    if (isBoardLayer(b.src)) {
      const a=layerAt(b), p=boardLocal(a,px,py);
      if (Math.hypot(p.x,p.y)<=S(10)) return true;
      const q=limitLocal(a,p.x,p.y);
      if (q) return Math.hypot(q.x-p.x,q.y-p.y)<=S(5);
      return selected.has(b.id) || [[-5,0],[5,0],[0,-5],[0,5]].some(([x,y])=>limitLocal(a,p.x+S(x),p.y+S(y)));
    }
    if (b.src.kind === 'soulGravity' || b.src.kind === 'attack') return false;
    if (b.src.kind === 'presetInstance') {
      if (Math.hypot(px - b.x, py - b.y) <= S(12)) return true;
      for (const child of emissionSchedule().presetInstances.get(b.id) || []) {
        const view = boneView(child);
        if (!view.active || !view.alpha || child.hidden) continue;
        if (['bullet', 'blaster', 'texture', 'audio'].includes(child.kind) || isSoul(child)) {
          if (hitBoneTest(view, px, py)) return true;
        } else {
          let hit = false;
          forEachBonePart(view, part => {
            if (hitBoneTest({ ...part, src: { ...child, kind: 'normal' } }, px, py)) hit = true;
          });
          if (hit) return true;
        }
      }
      return false;
    }
    if (isEmitter(b.src) || ['parent', 'loop'].includes(b.src.kind)) return Math.hypot(px - b.x, py - b.y) <= S(12);
    if (b.src.kind === 'boneWall') {
      const pos = wallGeometry(b.src);
      return Math.hypot(px - pos.x, py - pos.y) <= S(14);
    }
    if (b.src.kind === 'blaster') {
      const pos = blasterPose(b);
      return Math.hypot(px - pos.x, py - pos.y) <= Math.max(S(12), twBase(b.src, 'scaleX') * 8);
    }
    const rad = b.angle * Math.PI / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    const dx = px - b.x, dy = py - b.y;
    const lx = dx * c + dy * s;
    const ly = -dx * s + dy * c;
    if (b.src.kind === 'bullet') {
      const { x, y, w, h } = bulletBounds(b);
      return Math.abs(lx - x) <= w + S(3) && Math.abs(ly - y) <= h + S(3);
    }
    if (b.src.kind === 'guardArrow') return lx >= -S(3) && lx <= 25 + S(3) && Math.abs(ly) <= 7 + S(3);
    if (b.src.kind === 'roundWall') return Math.hypot(lx, ly) <= S(14);
    if (b.src.kind === 'texture') {
      const image = textureImage(b.src);
      const scale = tweenValue(b.src, 'scale', b.dt);
      return Math.abs(lx) <= Math.max(S(10), (image?.naturalWidth || 0) * scale / 2) &&
        Math.abs(ly) <= Math.max(S(10), (image?.naturalHeight || 0) * scale / 2);
    }
    if (isSoul(b.src) || ['audio', 'camera'].includes(b.src.kind)) return Math.hypot(lx, ly) <= S(12);
    const { x, y, w, h } = shaftBounds(b);
    return Math.abs(lx - x) <= w + S(2) && Math.abs(ly - y) <= h + S(3);
  }

  function hitHandle(b, px, py) {
    if (isBoardLayer(b.src)) {
      const hs = boardHandles(layerAt(b));
      for (const k of hs.vertices ? ['rotate'] : ['rotate','left','right','up','down']) {
        if (Math.hypot(px-hs[k][0],py-hs[k][1])<=S(7)) return 'layer-'+k;
      }
      return null;
    }
    if (isEmitter(b.src) || b.src.kind === 'bullet' || b.src.kind === 'circle' || b.src.kind === 'solid') return null;
    if (specialKinds.has(b.src.kind) && b.src.kind !== 'platform') return null;
    const unused = unusedBoneFields(b.src);
    const rad = b.angle * Math.PI / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    const h = halfVisible(b) * (b.anchored ? 2 : 1);
    const rd = h + S(20);
    const rx = b.x + c * rd, ry = b.y + s * rd;
    if (!unused.includes('angle') && Math.hypot(px - rx, py - ry) <= S(8)) return 'rotate';
    if (unused.includes('length')) return null;
    const ends = [[b.x + c * h, b.y + s * h], [b.x - c * h, b.y - s * h]];
    for (let i = 0; i < (b.anchored ? 1 : ends.length); i++) {
      const e = ends[i];
      if (Math.abs(px - e[0]) <= S(7) && Math.abs(py - e[1]) <= S(7)) return i === 0 ? 'end+' : 'end-';
    }
    return null;
  }

  function hitVertex(view, px, py, bone = null) {
    if (view.shape !== 'polygon') return null;
    const p = boardLocal(view, px, py);
    let nearest = S(7), hit = null;
    view.vertices.forEach(([x, y], index) => {
      const distance = Math.hypot(p.x - x, p.y - y);
      if (distance <= nearest) {
        nearest = distance;
        hit = { kind: 'vertex', view, index, bone };
      }
    });
    return hit;
  }

  function hitTest(px, py) {
    if (boardSelected) {
      const vertex = hitVertex(boardView(), px, py);
      if (vertex) return vertex;
    }
    if (selected.size === 1) {
      const b = primaryBone();
      if (b && (b !== state.camera || b.movable)) {
        const view = boneView(b);
        if (isBoardLayer(b)) {
          const vertex = hitVertex(layerAt(view), px, py, b);
          if (vertex) return vertex;
        }
        const pair = boneMode(b).pair;
        if (pair && b.gapLocked === false) {
          const part = pairViews(view).sort(function (a, b) {
            return Math.hypot(px - a.endX, py - a.endY) - Math.hypot(px - b.endX, py - b.endY);
          }).find(function (p) {
            return Math.hypot(px - p.endX, py - p.endY) <= S(7);
          });
          if (part) return { kind: 'handle', handle: 'pair-length', bone: b, part };
        }
        const keys = pathKeys(b).filter(function (key) {
          return Math.hypot(px - key.x, py - key.y) <= S(8);
        }).sort(function (a, z) {
          return Math.hypot(px - a.x, py - a.y) - Math.hypot(px - z.x, py - z.y) ||
            Number(z.index === twSel?.index) - Number(a.index === twSel?.index);
        });
        if (keys.length) {
          return { kind: 'handle', handle: 'path-key', bone: b, key: keys[0] };
        }
        const h = pair ? null : hitHandle(view, px, py);
        if (h) return { kind: 'handle', handle: h, bone: b };
      }
    }
    let templateHit = null;
    const bones = selected.has('camera') && state.camera.movable && !cameraFocus(curTime) ? [...state.bones, state.camera] : state.bones;
    for (let i = bones.length - 1; i >= 0; i--) {
      const b = bones[i];
      if (isEmitter(b) && !selected.has(b.id)) continue;
      const view = boneView(b);
      if (!$('tl-ghosts').checked && !view.active && !selected.has(b.id)) continue;
      const parts = boneMode(b).pair ? pairViews(view) : [view];
      if (parts.some(function (part) { return hitBoneTest(part, px, py); })) {
        if (!b.emitTemplate || selected.has(b.id)) return { kind: 'bone', bone: b };
        templateHit ||= { kind: 'bone', bone: b };
      }
    }
    if (templateHit) return templateHit;
    const main = boardView(), hs = boardHandles(main);
    if (!boardSelected && hs.vertices) {
      const vertex = hitVertex(main, px, py);
      if (vertex) return vertex;
    }
    const parts = hs.vertices ? ['move'] : ['move', 'up', 'down', 'left', 'right'];
    if (boardSelected) parts.unshift('rotate');
    for (const k of parts) {
      if (Math.hypot(px - hs[k][0], py - hs[k][1]) <= S(7)) return { kind: 'board', part: k };
    }
    return null;
  }

  /* ---------------- 鼠标交互 ---------------- */
  cv.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    canvasSnap = e.ctrlKey;
    if (placement) {
      if (placement.mode === 'click') {
        if (e.shiftKey) placeObject(toGame(e), placement.kind);
        else finishPlacement(toGame(e));
      }
      return;
    }
    if (playing && soulAtTime(curTime).kind === 'soulYellow' && soulAtTime(curTime).aimMode) {
      aimTarget = toGame(e); soulPressed.add('fire'); e.preventDefault(); return;
    }
    if (playing) setPlaying(false);
    cv.setPointerCapture(e.pointerId);
    const p = toGame(e);
    const hit = hitTest(p.x, p.y);

    if (hit?.kind === 'vertex') {
      if (!hit.bone && !boardSelected) selectBoardInspector('board');
      const start = boardWorld(hit.view, ...hit.view.vertices[hit.index]);
      drag = { mode: 'vertex', ...hit, dx: start.x - p.x, dy: start.y - p.y, pushed: false };
      cv.style.cursor = 'grabbing';
      return;
    }

    if (hit && hit.kind === 'handle') {
      boardSelected = false;
      if (hit.handle.startsWith('layer-')) {
        drag = { mode:'layer-handle', bone:hit.bone, part:hit.handle.slice(6), view:layerAt(boneView(hit.bone)),
          sx:p.x, sy:p.y, pushed:false };
      } else if (hit.handle === 'pair-length') {
        const b = hit.bone;
        const key = hit.part.key;
        const tracks = (b.tws || []).filter(function (t) { return t.prop === key; })
          .map(function (t) { return { track: t, from: t.from, to: t.to }; });
        drag = { mode: 'pair-length', bone: b, part: hit.part, sx: p.x, sy: p.y,
          base: twBase(b, key), tracks, length: hit.part.length, pushed: false };
      } else if (hit.handle === 'rotate') {
        drag = { mode: 'rotate', bone: hit.bone, pushed: false };
      } else if (hit.handle === 'path-key') {
        const { bone, key } = hit;
        const prop = key.tw.prop;
        selectTw({ host: bone, key: twHostKey(bone), index: key.index }, key.edge);
        seek(bone.time + key.time);
        drag = { mode: 'path-key', tw: key.tw, edge: key.edge, origin: p[prop],
          value: key[prop], pushed: false };
      } else {
        drag = {
          mode: settings.twoPoint && !boneMode(hit.bone).edge ? 'stretch2' : 'stretch',
          bone: hit.bone,
          side: hit.handle === 'end+' ? 1 : -1,
          pushed: false
        };
      }
      return;
    }

    if (hit && hit.kind === 'bone') {
      const b = hit.bone;
      boardSelected = false;
      if (inspectorView === 'board') openInspector('properties');
      if (e.shiftKey || e.metaKey) {
        if (selected.has(b.id)) selected.delete(b.id);
        else selected.add(b.id);
      } else if (!selected.has(b.id)) {
        selected = new Set([b.id]);
      }
      drag = {
        mode: 'move',
        sx: p.x, sy: p.y,
        items: moveTargets(true),
        pushed: false
      };
      tlReveal(b.id);
      renderAll();
      return;
    }

    if (hit && hit.kind === 'board') {
      boardSelected = true;
      selected.clear();
      if (inspectorView !== 'tweens') openInspector('board');
      drag = {
        mode: 'board-' + hit.part,
        origin: hit.part === 'move' ? moveOrigin(state.board) : null,
        view: boardView(),
        sx: p.x, sy: p.y,
        pushed: false
      };
      renderAll();
      return;
    }

    drag = { mode: 'marquee', sx: p.x, sy: p.y, cx: p.x, cy: p.y, add: !!(e.shiftKey || e.metaKey) };
    if (!drag.add) { selected.clear(); boardSelected = false; }
    renderAll();
  });

  cv.addEventListener('pointermove', function (e) {
    canvasSnap = e.ctrlKey;
    const p = toGame(e);
    placementPoint = p;
    if (playing) aimTarget = p;
    if (placement) { draw(); return; }

    if (!drag) {
      const hit = hitTest(p.x, p.y);
      if (hit?.kind === 'vertex') cv.style.cursor = 'grab';
      else if (hit?.handle === 'pair-length') cv.style.cursor = Math.abs(hit.part.dx) >= Math.abs(hit.part.dy) ? 'ew-resize' : 'ns-resize';
      else if (hit && hit.kind === 'handle') cv.style.cursor = 'crosshair';
      else if (hit && hit.kind === 'bone') cv.style.cursor = 'move';
      else if (hit && hit.kind === 'board') cv.style.cursor = 'pointer';
      else cv.style.cursor = 'default';
      return;
    }

    if (drag.mode === 'vertex') {
      const local = boardLocal(drag.view, snapV(p.x + drag.dx, 'x'), snapV(p.y + drag.dy, 'y'));
      const polygonPoints = moveVertex(drag.view, drag.index, local);
      if (!drag.pushed) { pushUndo(); drag.pushed = true; }
      if (drag.bone) drag.bone.polygonPoints = polygonPoints;
      else writeShape({ polygonPoints });
      renderAll();
      return;
    }

    if (drag.mode === 'move') {
      const dx = p.x - drag.sx, dy = p.y - drag.sy;
      if (!drag.pushed && (!drag.items.length || (dx === 0 && dy === 0))) return;
      if (!drag.pushed) { pushUndo(); drag.pushed = true; }
      for (const item of drag.items) {
        moveTarget(item, dx ? snapV(item.view.x + dx, 'x') - item.view.x : 0,
          dy ? snapV(item.view.y + dy, 'y') - item.view.y : 0);
      }
      renderAll();
      return;
    }

    if (drag.mode === 'pair-length') {
      const b = drag.bone;
      const part = drag.part;
      const delta = (p.x - drag.sx) * part.dx + (p.y - drag.sy) * part.dy;
      const raw = Math.max(0, part.length + delta);
      const length = snapAbs(raw);
      if (length === drag.length) return;
      if (!drag.pushed) { pushUndo(); drag.pushed = true; }
      drag.length = length;
      const change = length - part.length;
      b[part.key] = Math.max(0, drag.base + change);
      for (const { track, from, to } of drag.tracks) {
        track.to = Math.max(0, to + change);
        if (typeof from === 'number') track.from = Math.max(0, from + change);
      }
      renderAll();
      return;
    }

    if (drag.mode === 'stretch') {
      const b = drag.bone;
      if (!b) return;
      if (!drag.pushed) { pushUndo(); drag.pushed = true; }
      const v = boneView(b);
      const rad = v.angle * Math.PI / 180;
      const proj = Math.abs((p.x - v.x) * Math.cos(rad) + (p.y - v.y) * Math.sin(rad));
      const wantLen = snappedLength(v, proj * (v.anchored ? 1 : 2));
      /* 当前帧在长度缓动内时，改的是整条缓动曲线（生成值与目标一起平移），不直接覆盖 length */
      const dl = wantLen - v.length;
      b.length += dl;
      shiftTw(b, 'length', dl);
      renderAll();
      return;
    }

    if (drag.mode === 'stretch2') {
      const b = drag.bone;
      if (!b) return;
      if (!drag.pushed) { pushUndo(); drag.pushed = true; }
      /* 记录固定不动的另一端（以拖拽开始时的状态为准） */
      if (drag.ox === undefined) {
        const v0 = boneView(b);
        const rad0 = v0.angle * Math.PI / 180, h0 = v0.anchored ? 0 : halfVisible(v0);
        drag.ox = v0.x - Math.cos(rad0) * h0 * drag.side;
        drag.oy = v0.y - Math.sin(rad0) * h0 * drag.side;
        drag.rad = (v0.angle + (drag.side > 0 ? 0 : 180)) * Math.PI / 180;
      }
      const v = boneView(b);
      const px = snapV(p.x, 'x'), py = snapV(p.y, 'y');
      let ux, uy, dist;
      if (settings.twoPointAngle) {
        /* 端点自由拖动，角度实时变化（受角度吸附影响） */
        const ang = settings.angleSnap
          ? snapAngle(pointDir(drag.ox, drag.oy, px, py))
          : normAngle(pointDir(drag.ox, drag.oy, px, py));
        /* 当前帧在角度缓动内时同样整体平移角度缓动，而不是拿显示角度反推生成角度 */
        const dA = angleDelta(v.angle, ang);
        b.angle = normAngle(b.angle - dA);
        shiftTw(b, 'angle', -dA);
        ux = Math.cos(ang * Math.PI / 180);
        uy = Math.sin(ang * Math.PI / 180);
        dist = Math.hypot(px - drag.ox, py - drag.oy);
      } else {
        /* 仅改 length 与原点：端点沿当前角度方向移动，角度不变 */
        ux = Math.cos(drag.rad);
        uy = Math.sin(drag.rad);
        dist = (px - drag.ox) * ux + (py - drag.oy) * uy;
      }
      /* 缓动期间按差值平移整条长度曲线 */
      const wantLen = snappedLength(v, dist);
      const dl = wantLen - v.length;
      b.length += dl;
      shiftTw(b, 'length', dl);
      dist = v.anchored ? 0 : wantLen + endCapWidth(v);
      /* 原点：按显示位置的差值平移（无缓动时直接落在 b.x/b.y；有缓动时连曲线一起平移） */
      const wantX = drag.ox + ux * dist / 2;
      const wantY = drag.oy + uy * dist / 2;
      const dx = wantX - v.x, dy = wantY - v.y;
      b.x += dx;
      b.y += dy;
      shiftTw(b, 'x', dx);
      shiftTw(b, 'y', dy);
      renderAll();
      return;
    }

    if (drag.mode === 'layer-handle') {
      if (!drag.pushed) { pushUndo(); drag.pushed=true; }
      const b=drag.bone, a=drag.view, v=layerAt(boneView(b));
      if (drag.part==='rotate') {
        const wanted = a.angle - angleDelta(pointDir(a.x,a.y,drag.sx,drag.sy),pointDir(a.x,a.y,p.x,p.y));
        const delta = angleDelta(v.angle, settings.angleSnap ? snapAngle(wanted) : Math.round(wanted));
        b.angle+=delta; shiftTw(b,'angle',delta);
      } else {
        const local=rotatePoint(p.x-drag.sx,p.y-drag.sy,-a.angle);
        const key=uniformLayer(b) || ['left','right'].includes(drag.part) ? 'radiusX':'radiusY';
        const delta={left:-local.x,right:local.x,up:-local.y,down:local.y}[drag.part];
        const change=Math.max(1,snapAbs(a[drag.part]+delta))-v[drag.part];
        b[key]=Math.max(1,b[key]+change); shiftTw(b,key,change);
      }
      renderAll(); return;
    }
    if (drag.mode === 'rotate') {
      const b = drag.bone;
      if (!b) return;
      if (!drag.pushed) { pushUndo(); drag.pushed = true; }
      const v = boneView(b);
      const oldAngle = b.angle;
      const target = -snapAngle(pointDir(v.x, v.y, p.x, p.y));
      b.angle += angleDelta(-v.angle, target);
      if (Array.isArray(b.tws)) {
        b.tws.forEach(function (t) {
          if (t && t.prop === 'angle') t.to = normAngle(t.to + angleDelta(oldAngle, b.angle));
        });
      }
      renderAll();
      return;
    }

    if (drag.mode === 'path-key') {
      const prop = drag.tw.prop;
      const value = snapV(drag.value + p[prop] - drag.origin, prop);
      const field = drag.edge === 'start' ? 'from' : 'to';
      if (p[prop] === drag.origin && !drag.pushed) return;
      if (!drag.pushed) { pushUndo(); drag.pushed = true; }
      drag.tw[field] = value;
      renderAll();
      return;
    }

    if (drag.mode === 'marquee') {
      drag.cx = p.x; drag.cy = p.y;
      draw();
      return;
    }

    if (drag.mode.indexOf('board-') === 0) {
      if (!drag.pushed) { pushUndo(); drag.pushed = true; }
      const dx = p.x - drag.sx, dy = p.y - drag.sy;
      if (drag.mode === 'board-move') {
        moveTarget(drag.origin, dx ? snapAbs(drag.view.x + dx) - drag.view.x : 0,
          dy ? snapAbs(drag.view.y + dy) - drag.view.y : 0);
      } else if (drag.mode === 'board-rotate') {
        const a = drag.view;
        const start = pointDir(a.x, a.y, drag.sx, drag.sy);
        const current = pointDir(a.x, a.y, p.x, p.y);
        const wanted = a.angle - angleDelta(start, current);
        const angle = settings.angleSnap ? snapAngle(wanted) : Math.round(wanted);
        const change = angleDelta(boardView().angle, angle);
        state.board.angle += change;
        shiftTw(state.board, 'angle', change);
      } else {
        const local = rotatePoint(dx, dy, -drag.view.angle);
        const side = drag.mode.slice(6);
        const changes = { up: -local.y, down: local.y, left: -local.x, right: local.x };
        const viewSize = Math.max(10, snapAbs(drag.view[side] + changes[side]));
        const change = viewSize - boardView()[side];
        for (const key of shapeSideKeys(drag.view.shape, side)) {
          state.board[key] = Math.max(10, state.board[key] + change);
          shiftTw(state.board, key, change);
        }
      }
      renderAll();
    }
  });

  function endDrag() {
    canvasSnap = false;
    if (!drag) return;
    if (drag.mode === 'vertex') cv.style.cursor = 'grab';
    if (drag.mode === 'marquee') {
      const x1 = Math.min(drag.sx, drag.cx), x2 = Math.max(drag.sx, drag.cx);
      const y1 = Math.min(drag.sy, drag.cy), y2 = Math.max(drag.sy, drag.cy);
      state.bones.forEach(function (b) {
        const v = boneView(b);
        if (v.x >= x1 && v.x <= x2 && v.y >= y1 && v.y <= y2) selected.add(b.id);
      });
    }
    drag = null;
    renderAll();
    save();
  }
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  window.addEventListener('keyup', (e) => { if (e.key === 'Control') canvasSnap = false; });
  window.addEventListener('blur', () => { canvasSnap = false; });

  /* Ctrl + 滚轮：以光标为中心缩放画布 */
  cv.addEventListener('wheel', function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    zoomCanvasAt(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
  }, { passive: false });

  /* 渲染区屏蔽浏览器自带缩放（Ctrl/⌘+滚轮、触控板捏合） */
  const stageEl = $('stage');
  $('reset-view-position').addEventListener('click', function () {
    const pan = presetsView ? presetPan : scenePan;
    panCanvas(-pan.x, -pan.y);
    stageEl.scrollTo(0, 0);
    if (!presetsView) {
      autoFit = true;
      zoom = fitZoom();
      resizeCanvas();
      syncCanvasZoomUI();
    }
    draw();
  });
  let viewDrag = null;
  stageEl.addEventListener('pointerdown', function (e) {
    if (e.button !== 1 || drag || viewDrag) return;
    e.preventDefault();
    viewDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    this.setPointerCapture(e.pointerId);
    this.classList.add('panning');
  });
  stageEl.addEventListener('pointermove', function (e) {
    if (viewDrag?.id !== e.pointerId) return;
    panCanvas(e.clientX - viewDrag.x, e.clientY - viewDrag.y);
    viewDrag.x = e.clientX;
    viewDrag.y = e.clientY;
    draw();
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stageEl.addEventListener(event, function (e) {
      if (viewDrag?.id !== e.pointerId) return;
      viewDrag = null;
      this.classList.remove('panning');
    });
  }
  for (const event of ['mousedown', 'auxclick']) {
    stageEl.addEventListener(event, function (e) {
      if (e.button === 1) e.preventDefault();
    });
  }
  stageEl.addEventListener('wheel', function (e) {
    if (e.ctrlKey || e.metaKey) e.preventDefault();
  }, { passive: false });
  stageEl.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  cv.addEventListener('dblclick', function (e) {
    if (placement) return;
    const p = toGame(e);
    placeObject(p, resourceKind);
  });

  /* ---------------- 数据操作 ---------------- */
  const PAIR_LENGTH_KEYS = ['firstLength', 'secondLength'];

  const standardBoneKeys = new Set([
    'x', 'y', 'length', 'hspeed', 'vspeed', 'type', 'out', 'angle', 'rotate', 'auto_destroy', 'duration', 'time'
  ]);
  const pairGeometry = { pairH: ['x', 'left', 'right', 0, 180], pairV: ['y', 'up', 'down', 270, 90] };
  const BONE_MODES = Object.fromEntries(Object.entries(boneDefinitions).map(function ([id, definition]) {
    const parameters = Object.entries(definition.parameters);
    const edge = Object.entries(definition.placement).find(([, value]) => value?.source === 'boardEdge');
    const pair = pairGeometry[id];
    return [id, {
      definition,
      fn: definition.gml.function,
      edge: edge && [edge[0], edge[1].side, -edge[1].inwardSign, definition.parameters.angle.default],
      pair,
      extra: parameters.filter(([key, field]) => !standardBoneKeys.has(key) && field.editable !== false &&
        key !== 'follow' && !key.startsWith('follow_') && key !== 'gapLocked' && !PAIR_LENGTH_KEYS.includes(key)),
      argumentFields: new Map(parameters.map(([key, field]) => [field.gmlArgument || key, [key, field]]))
    }];
  }));
  const OBJECT_LABELS = Object.fromEntries(Object.entries(boneDefinitions).map(([id, def]) => [id, def.name]));
  OBJECT_LABELS.emitter = '发射器';
  const isEmitter = (b) => b.kind === 'emitter';
  const EMISSION_LIMIT = 5000;
  let emissionCache = null;
  const emitterOverrideKeys = ['angle', 'rotate', 'hspeed', 'vspeed', 'duration', 'emitCount',
    'emitInterval', 'emitOffset', 'emitPhase'];
  let resourceKind = 'normal';
  let placement = null;
  let placementPoint = null;

  function emitterTargetId(target) {
    return typeof target === 'string' && target.startsWith('emitter:') ? Number(target.slice(8)) : null;
  }

  function presetTargetId(target) {
    if (typeof target !== 'string' || !target.startsWith('preset:')) return null;
    return Number(target.slice(7));
  }

  function presetById(id) {
    return presetLibrary.find((preset) => preset.id === id);
  }

  function* objectTemplates(bones) {
    for (const bone of bones) {
      for (let item = bone; item; item = item.loopTemplate) yield item;
    }
  }

  function projectEmitters() {
    return [sceneState, ...presetLibrary].flatMap((workspace) => workspace.bones.filter(isEmitter));
  }

  function wouldCycle(owner, target, project = new Map(projectEmitters().map((emitter) => [emitter.id, emitter])),
    findPreset = presetById) {
    const seen = new Set([owner.id]);
    const resolved = new Set();
    const stack = [{ target }];
    while (stack.length) {
      const job = stack.pop();
      if (job.done) {
        seen.delete(job.id);
        resolved.add(job.id);
        continue;
      }
      const preset = findPreset(presetTargetId(job.target));
      const targets = preset ? preset.bones.filter((b) => isEmitter(b) && !b.emitTemplate) :
        [project.get(emitterTargetId(job.target))].filter(Boolean);
      for (const emitter of targets) {
        if (seen.has(emitter.id)) return true;
        if (resolved.has(emitter.id)) continue;
        stack.push({ enter: emitter });
      }
      if (job.enter) {
        if (seen.has(job.enter.id)) return true;
        if (resolved.has(job.enter.id)) continue;
        seen.add(job.enter.id);
        stack.push({ done: true, id: job.enter.id }, { target: job.enter.emitTarget });
      }
    }
    return false;
  }

  function emissionHost(shot, values = {}) {
    const host = { ...shot.emissionBase, time: shot.time };
    if (isEmitter(host)) {
      host.x = templateOffset(host, 'x') + (values.x ?? 0);
      host.y = templateOffset(host, 'y') + (values.y ?? 0);
      for (const key of emitterOverrideKeys) {
        if (values[key] !== undefined) host[key] = values[key];
      }
      if (values.emitOffset !== undefined && values.emitPhase === undefined) delete host.emitPhase;
      return host;
    }
    const { definition, edge, pair } = boneMode(host);
    for (const [key, value] of Object.entries(values)) {
      if (key === 'x' || key === 'y') host[key] += value;
      else if (key !== 'time' && Object.hasOwn(definition.parameters, key) &&
        definition.parameters[key].editable !== false) host[key] = value;
    }
    if (edge || pair) host.emissionAngle = (shot.useBaseValues ? host.emissionAngle ?? 0 : shot.emissionAngle) +
      (values.angle ?? 0);
    else if (host.kind === 'solid') host.angleZ += shot.emissionAngle;
    else host.angle += shot.emissionAngle;
    presetAnimation.transform(host, shot.emissionBase, sampled => {
      const result = emissionHost({ ...shot, emissionBase: sampled }, values);
      const extra = (host.tws || []).filter(t => !(shot.emissionBase.tws || []).includes(t));
      result.tws = [...result.tws || [], ...extra];
      if (!host.templateMotion) delete result.templateMotion;
      return result;
    });
    return host;
  }

  function emissionTweens(host, tweens) {
    const props = new Set(boneTweenProps(host).map(([key]) => key));
    return (tweens || []).filter((t) => props.has(t?.prop))
      .map(t => isCustom(t.type) ? normalizeCustom(host, { ...t }) : t);
  }

  function emissionPhase(emitter) {
    return clamp(emitter.emitPhase ?? emitter.emitOffset % emitter.emitInterval, 0, emitter.emitInterval - 1);
  }

  function firstEmissionFrame(emitter) {
    // 旧存档可能把首发推迟了多个周期，保留它的首发帧。
    return emitter.emitPhase === undefined ? emitter.emitOffset : emissionPhase(emitter);
  }

  function scheduledEmissionCount(emitter, first = firstEmissionFrame(emitter), start = emitter.time) {
    return emissionCount(emitter, first, emitter.emitCount === -1 ? timelineTotal() : Infinity, start);
  }

  function templateOffset(emitter, axis) {
    return emitter[axis] - (emitter.emitAnchor?.[axis] ?? emitter[axis]);
  }

  function rotatePoint(x, y, angle) {
    const rad = -angle * Math.PI / 180;
    return { x: x * Math.cos(rad) - y * Math.sin(rad), y: x * Math.sin(rad) + y * Math.cos(rad) };
  }

  function templateMotionValue(motion, prop, dt) {
    const { host, origin, angle } = motion;
    if (prop === 'x' || prop === 'y') {
      const point = rotatePoint(tweenValue(host, 'x', dt, 'hspeed') + modOffset(host, 'x', dt),
        tweenValue(host, 'y', dt, 'vspeed') + modOffset(host, 'y', dt), angle);
      return origin[prop] + point[prop];
    }
    const speed = rotatePoint(tweenValue(host, 'hspeed', dt) + modOffset(host, 'hspeed', dt),
      tweenValue(host, 'vspeed', dt) + modOffset(host, 'vspeed', dt), angle);
    return speed[prop === 'hspeed' ? 'x' : 'y'];
  }

  function isMotionProperty(prop) {
    return prop === 'x' || prop === 'y' || prop === 'hspeed' || prop === 'vspeed';
  }

  function applyTemplateEmission(bone, shot, authored) {
    const { override, angle } = authored;
    const values = override.values;
    const origin = { x: shot.emissionBase.x, y: shot.emissionBase.y };
    const offset = rotatePoint(values.x ?? 0, values.y ?? 0, angle);
    const speed = rotatePoint(values.hspeed ?? 0, values.vspeed ?? 0, angle);
    const worldValues = { ...values, x: offset.x, y: offset.y, hspeed: speed.x, vspeed: speed.y };
    Object.assign(bone, emissionHost(shot, worldValues));
    const authoredTws = emissionTweens(bone, override.tws);
    bone.tws = authoredTws.filter((t) => !isMotionProperty(t.prop)).map((t) => ({ ...t }));
    shiftTw(bone, 'angle', shot.emissionAngle);
    shiftTw(bone, 'angleZ', shot.emissionAngle);
    const motionTracks = authoredTws.filter((t) => isMotionProperty(t.prop));
    if (motionTracks.length) {
      const host = { ...bone, x: values.x ?? 0, y: values.y ?? 0, hspeed: values.hspeed ?? 0,
        vspeed: values.vspeed ?? 0, tws: motionTracks };
      // 组合两个局部坐标轴后再旋转，独立缓动不会互相覆盖。
      bone.templateMotion = { host, origin, angle };
    }
  }

  function emitterPosition(emitter, dt, origin, rotation) {
    const dx = tweenValue(emitter, 'x', dt, 'hspeed') - emitter.x + modOffset(emitter, 'x', dt);
    const dy = tweenValue(emitter, 'y', dt, 'vspeed') - emitter.y + modOffset(emitter, 'y', dt);
    const move = rotatePoint(dx, dy, rotation);
    return { x: origin.x + move.x, y: origin.y + move.y };
  }

  function instantiatePresetBone(source, origin, angle, time, id, bone = {}) {
    const authoredTime = source.time;
    source = seedCreationHost(source, id, time);
    time += source.time - authoredTime;
    const point = rotatePoint(source.x, source.y, angle);
    const speed = rotatePoint(source.hspeed, source.vspeed, angle);
    Object.assign(bone, source, { id, time, x: origin.x + point.x, y: origin.y + point.y,
      hspeed: speed.x, vspeed: speed.y, tws: source.tws.map(t => ({ ...t })) });
    if (source.mods) bone.mods = source.mods.map(mod => ({ ...mod }));
    if (source.repeatEffect) bone.presetSourcePlacement = { source, origin, angle, timeOffset: time - source.time };
    const mode = boneMode(bone);
    if (mode.edge || mode.pair) bone.emissionAngle = angle + (source.emissionAngle ?? 0);
    else if (bone.kind === 'solid') bone.angleZ -= angle;
    else bone.angle += angle;
    if (source.follow && !source.follow_board && !source.follow_target) {
      const center = rotatePoint(source.follow_x ?? 0, source.follow_y ?? 0, angle);
      bone.follow_x = origin.x + center.x;
      bone.follow_y = origin.y + center.y;
    }
    if (source.kind === 'blaster') {
      const target = rotatePoint(twBase(source, 'targetX'), twBase(source, 'targetY'), angle);
      bone.targetX = target.x;
      bone.targetY = target.y;
      bone.targetAngle = twBase(source, 'targetAngle') + angle;
      if (angle % 90 !== 0) bone.presetBlasterMotion = { source, origin, angle };
    }
    shiftTw(bone, 'angle', angle);
    shiftTw(bone, 'angleZ', bone.kind === 'solid' ? -angle : angle);
    if (angle % 360 === 0) {
      shiftTw(bone, 'x', origin.x);
      shiftTw(bone, 'y', origin.y);
    } else if (source.tws.some((t) => isMotionProperty(t.prop)) || source.mods?.some(m => isMotionProperty(m.prop))) {
      let host = source;
      if (presetAnimation.has(source)) {
        // Local tracks keep their age; parameter sampling and time references use scene time.
        host = { ...source, time };
        presetAnimation.transform(host, source, sampled => ({ ...sampled, time }));
      }
      bone.templateMotion = { host, origin, angle };
      bone.tws = bone.tws.filter((t) => !isMotionProperty(t.prop));
      if (bone.mods) bone.mods = bone.mods.filter(m => !isMotionProperty(m.prop));
    }
    presetAnimation.transform(bone, source, sampled => instantiatePresetBone(sampled, origin, angle, time, id));
    return bone;
  }

  let emissionBuilding = false;
  const loopSpans = new Map();

  const LOOP_PATTERN_FIELDS = {
    linear: [['x', '水平间距', 24], ['y', '垂直间距', 0], ['angle', '每份旋转', 0]],
    radial: [['radius', '半径', 80], ['start', '起始角', 0], ['sweep', '张角', 360], ['angle', '每份旋转', 0],
      ['orient', '旋转跟随径向', false]],
    grid: [['columns', '列数', 4], ['x', '水平间距', 24], ['y', '垂直间距', 24], ['angle', '每份旋转', 0]],
    formula: []
  };

  function canRepeatObject(bone) {
    return canBindObject(bone) && !['parent', 'loop'].includes(bone.kind);
  }

  function attachedLoop(host) {
    if (!host.repeatEffect || host.emitTemplate) return null;
    const localSource = base => {
      const source = { ...base, x: 0, y: 0, time: 0, tws: base.tws.map(track => ({ ...track })) };
      for (const key of ['repeatEffect', 'parentBinding', 'parentFollower', 'outerBindingHost', 'boundInstance',
        'templateMotion', 'hidden', 'solo']) delete source[key];
      shiftTw(source, 'x', -base.x);
      shiftTw(source, 'y', -base.y);
      return source;
    };
    const source = localSource(host);
    presetAnimation.transform(source, host, localSource);
    return { ...host.repeatEffect, kind: 'loop', id: host.id, loopRoot: host.loopRoot ?? host.id,
      x: host.x, y: host.y, angle: host.angle - (host.presetMirrorAngle ?? 0), time: host.time, track: host.track,
      duration: -1, loopTemplate: source, effectHost: host };
  }

  function loopPatternData(pattern) {
    const mode = pattern?.mode ?? 'formula';
    if (!Object.hasOwn(LOOP_PATTERN_FIELDS, mode)) throw new Error(msg('未知的循环排列。'));
    const result = { mode, mirrorAngleOffset: pattern?.mirrorAngleOffset === 180 ? 180 : 0 };
    for (const [key, label, fallback] of LOOP_PATTERN_FIELDS[mode]) {
      const value = pattern?.[key] ?? fallback;
      const valid = typeof fallback === 'boolean' ? typeof value === 'boolean' : Number.isFinite(value);
      if (!valid || (key === 'columns' && (!Number.isInteger(value) || value < 1 || value > EMISSION_LIMIT)) ||
          (key === 'radius' && value < 0)) throw new Error(label + msg('无效。'));
      result[key] = value;
    }
    return result;
  }

  function loopFormulaRandom(id, index, key) {
    let seed = 2166136261;
    for (const char of id + ':' + index + ':' + key) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function loopPlacement(pattern, formulas, i, n, id) {
    if (pattern.mode === 'linear') return { x: i * pattern.x, y: i * pattern.y, angle: i * pattern.angle };
    if (pattern.mode === 'grid') return {
      x: (i % pattern.columns) * pattern.x, y: Math.floor(i / pattern.columns) * pattern.y, angle: i * pattern.angle
    };
    if (pattern.mode === 'radial') {
      const full = !pattern.inclusive && pattern.sweep !== 0 && pattern.sweep % 360 === 0;
      const heading = pattern.start + pattern.sweep * i / Math.max(1, full ? n : n - 1);
      return { ...rotatePoint(pattern.radius, 0, heading), angle: i * pattern.angle + (pattern.orient ? heading - (pattern.mirrorAngleOffset ?? 0) : 0) };
    }
    const values = { i, n, pi: Math.PI, e: Math.E, base: 0 };
    const evaluate = key => evalFormulaAst(formulas[key], { var: name => values[name], random: loopFormulaRandom(id, i, key) });
    return { x: evaluate('x'), y: evaluate('y'), angle: evaluate('angle') };
  }

  function loopFormulaSource(source, formulas, fields, i, n, id) {
    let result = source;
    for (const [key, ast] of Object.entries(formulas || {})) {
      if (['x', 'y', 'angle'].includes(key)) continue;
      const field = fields[key];
      const values = { i, n, pi: Math.PI, e: Math.E, base: Number(source[key] ?? field.default ?? 0) };
      let value = evalFormulaAst(ast, { var: name => values[name], random: loopFormulaRandom(id, i, key) });
      if (!Number.isFinite(value)) throw new Error(msg('第 ') + (i + 1) + msg(' 份的 ') + field.label + msg(' 结果无效。'));
      if (field.type === 'boolean') value = value !== 0;
      else {
        if (field.type === 'integer' || field.options) value = Math.round(value);
        value = clamp(value, field.minimum ?? -Infinity, field.maximum ?? Infinity);
        if (field.options && !Object.hasOwn(field.options, value)) throw new Error(field.label + msg('的公式结果超出可选值。'));
      }
      if (result === source) result = { ...source };
      result[key] = value;
    }
    presetAnimation.transform(result, source, sampled => loopFormulaSource(sampled, formulas, fields, i, n, id));
    return result;
  }

  const loopInstancePool = [];
  let usedLoopInstances = 0;

  function reuseLoopInstance() {
    const index = usedLoopInstances++;
    const instance = loopInstancePool[index] ?? (loopInstancePool[index] = {});
    for (const key of Object.keys(instance)) delete instance[key];
    blasterShakes.delete(instance);
    return instance;
  }

  function loopFormulaParameters(host) {
    if (!host) return {};
    const fields = isEmitter(host) ? Object.fromEntries(emitterOverrideKeys.map(key => [key,
      boneDefinitions.normal.parameters[key] || integerField({
        emitCount: msg('发射次数'), emitInterval: msg('发射间隔'), emitOffset: msg('发射偏移'), emitPhase: msg('发射余数')
      }[key] || key, 0, ['emitCount', 'emitInterval'].includes(key) ? 1 : 0)])) : boneMode(host).definition.parameters;
    return { ...fields, time: integerField(msg('相对生成帧'), 0), ...Object.fromEntries(
      ['x', 'y', 'angle'].map(key => [key, numberField(fields[key]?.label || key, 0)])) };
  }

  function readLoopExpressions(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([key, expression]) =>
      /^[A-Za-z][A-Za-z0-9_]*$/.test(key) && typeof expression === 'string' && expression.trim()));
  }

  function validateLoop(loop) {
    if (!Number.isSafeInteger(loop.loopCount) || loop.loopCount < 1 || loop.loopCount > EMISSION_LIMIT) {
      throw new Error(msg('循环次数必须在 1 到 ') + EMISSION_LIMIT + msg(' 之间。'));
    }
    if (!canBindObject(loop.loopTemplate)) throw new Error(msg('请选择有效的模板对象。'));
    if (loopPatternData(loop.loopPattern).mode !== 'formula') return null;
    const check = node => {
      if (node.t === 'var' && !['i', 'n', 'pi', 'e', 'base'].includes(node.name)) throw new Error(msg('未知循环变量 ') + node.name);
      node.args?.forEach(check);
      if (node.a) check(node.a);
      if (node.b) check(node.b);
    };
    const fields = loopFormulaParameters(loop.loopTemplate);
    return Object.fromEntries(Object.entries(readLoopExpressions(loop.loopExpr)).map(([key, source]) => {
      if (!Object.hasOwn(fields, key) || fields[key].editable === false) throw new Error(msg('此对象不支持参数 ') + key);
      const ast = parseFormulaSrc(source);
      validateFormulaAst(ast, ['i', 'n', 'base']);
      check(ast);
      return [key, ast];
    }));
  }

  // A regular emitter is a clock and a spawn template. Keep one rule per
  // independent projectile. Individually edited firings use the normal exporter.
  function periodicPlans(root) {
    if (!isEmitter(root) || root.loopRoot != null || root.emitCount === 1) return null;
    const preset = presetById(presetTargetId(root.emitTarget));
    const sources = preset ? presetParameters.resolve(preset) : [null];
    const period = root.emitInterval, first = firstEmissionFrame(root);
    const count = scheduledEmissionCount(root, first);
    if (!count || !sources.length) return null;
    const skip = new Set(Object.keys(root.emitOverrides || {}).map(path => Number(path.split('.')[0]))
      .filter(i => Number.isSafeInteger(i) && i >= 0 && i < count));
    const plans = [];
    for (const [part, source] of sources.entries()) {
      const kind = source?.kind ?? root.emitTarget;
      if (kind === 'blaster' && source && (root.rotate || root.tws.some(t => t.prop === 'angle') || root.mods?.length)) return null;
      if (!['normal','bullet','blaster','top','bottom','left','right','arrow','circle','solid','pairH','pairV',
        'platform','boneWall','roundWall'].includes(kind) ||
          source && (source.repeatEffect || source.follow || hasPoseParent(source) || source.timelineCut != null ||
            source.mods?.some(mod => spawnMod(source, mod)) || exclusiveProps(source).size || copyChildAlpha(source) || source.tws.some(t => isMotionProperty(t.prop)) &&
            (root.angle || root.rotate || root.tws.length || root.mods?.length || hasPoseParent(root)))) return null;
      const start = root.time + first + (source?.time || 0);
      const key = root.id + '_' + part;
      const make = i => {
        const dt = first + i * period, time = start + i * period;
        const position = emitterPosition(root, dt, root, 0);
        const turn = tweenValue(root, 'angle', dt, 'rotate') + modOffset(root, 'angle', dt);
        const pose = transformObjectPose({ ...position, angle: -turn }, bindingTransform(root, root.time + dt));
        const angle = -pose.angle, id = 'em_' + key + '_' + i;
        const emissionPath = source ? i + '.' + part : String(i);
        const base = source ? instantiatePresetBone(source, pose, angle, time, id) :
          { ...makeBone(pose.x, pose.y, kind, id), x: pose.x, y: pose.y, time };
        const shot = { kind, time, emissionPath, emissionRoot: root.id, emissionSource: root.id,
          emissionBase: base, useBaseValues: !!source, emissionAngle: source ? 0 : angle };
        const bone = source ? base : emissionHost(shot);
        bone.emissionRoot = root.id;
        bone.emissionPath = emissionPath;
        return { shot, bone };
      };
      const { bone } = make(0);
      if (exclusiveProps(bone).size || copyChildAlpha(bone) || bone.presetBlasterMotion) return null;
      const end = bulletEndFrame(bone);
      const linear = !root.tws.length && !root.mods?.length && !hasPoseParent(root) && !(source && root.rotate);
      // GB retreat can start anywhere on screen. After acceleration it exits
      // within sqrt(room diagonal + sprite margins) ticks in any direction.
      let life = objectLifespan(bone);
      if (kind === 'blaster') life += 15 + Math.ceil(Math.sqrt(GAME_W + GAME_H + 60 * (bone.scaleX + bone.scaleY)));
      const arrayStart = boneMode(bone).pair ? 0 : kind === 'boneWall' ? 1 : null;
      plans.push({ key, emitter: root, start, period, count, skip, make, linear, life, arrayStart,
        expire: end === null ? null : end - start, cache: new Map(), sample: bone });
    }
    return plans;
  }

  function previewEmissions(from, to) {
    const { bones, periodic } = emissionSchedule();
    if (!periodic.length) return bones;
    return bones.concat(periodic.flatMap(plan => shotsBetween(plan, from, to)));
  }

  function emissionSchedule() {
    if (emissionCache) return emissionCache;
    emissionBuilding = true;
    const previouslyUsed = usedLoopInstances;
    usedLoopInstances = 0;
    try { return buildEmissionSchedule(); }
    finally {
      // Keep reusable slots without retaining references into a discarded schedule.
      for (let i = usedLoopInstances; i < previouslyUsed; i++) {
        for (const key of Object.keys(loopInstancePool[i])) delete loopInstancePool[i][key];
      }
      emissionBuilding = false;
    }
  }

  function buildEmissionSchedule() {
    if (emissionCache) return emissionCache;
    presetAnimation.reset();
    const authoredBones = state.bones.map(creationHost);
    const emitters = new Map(projectEmitters().map(creationHost).map((b) => [b.id, b]));
    let bones = [];
    const shots = [];
    const periodic = [];
    const errors = new Map();
    let steps = 0;
    let overflow = false;
    const roots = new Map(authoredBones.map(b => [b.id, b]));
    const sourceObjects = [...objectTemplates([sceneState, ...presetLibrary].flatMap(workspace => workspace.bones))];
    const sourceById = new Map(sourceObjects.map(bone => [bone.id, bone]));
    const presetOwners = new Map(presetLibrary.flatMap(p => p.bones.map(b => [b.id, p])));
    const scheduled = authoredBones.filter(b => !b.repeatEffect && (isEmitter(b) || b.kind === 'presetInstance'));
    function expandLoops(seeds, onInstance, errorId) {
      const loopQueue = seeds.map(b => attachedLoop(b) || b)
        .filter(b => b.kind === 'loop' && b.loopTemplate).reverse();
      while (loopQueue.length && !overflow) {
        let loop = loopQueue.pop();
        const placedHost = loop.effectHost;
        const placement = placedHost?.presetSourcePlacement;
        if (placement) {
          const local = attachedLoop({ ...placement.source, id: placedHost.id });
          loop = { ...local, loopRoot: loop.loopRoot };
        }
        const placeChild = child => {
          if (!placement) return child;
          const placed = instantiatePresetBone(child, placement.origin, placement.angle,
            child.time + placement.timeOffset, child.id);
          if (hasPoseParent(placedHost)) placed.outerBindingHost = placedHost;
          return placed;
        };
        const loopRoot = loop.loopRoot ?? loop.id;
        try {
          if (loop.sequence) {
            const make = compileSequence(loop.effectHost, loop.sequence, sequenceApi);
            const count = loop.sequence.count * loop.sequence.waves;
            if (steps + count > EMISSION_LIMIT) throw Error(msg('循环和发射事件合计超过 ') + EMISSION_LIMIT + msg(' 个。'));
            steps += count;
            const children = Array.from({ length: count }, (_, k) => {
              const child = sequenceApi.sequenceChild(loop.effectHost, make, k, error => errors.set(errorId ?? loopRoot, error.message));
              Object.assign(child, { id: 'sq_' + loop.id + '_' + k, loopRoot });
              return placeChild(child);
            });
            for (const child of children) onInstance(child);
            continue;
          }
          const formulas = validateLoop(loop);
          const pattern = loopPatternData(loop.loopPattern);
          const fields = formulas ? loopFormulaParameters(loop.loopTemplate) : null;
          for (let i = 0; i < loop.loopCount; i++) {
            if (++steps > EMISSION_LIMIT) {
              overflow = true;
              throw new Error(msg('循环和发射事件合计超过 ') + EMISSION_LIMIT + msg(' 个。'));
            }
            const placement = loopPlacement(pattern, formulas, i, loop.loopCount, loop.id);
            if (![placement.x, placement.y, placement.angle].every(Number.isFinite)) {
              throw new Error(msg('第 ') + (i + 1) + msg(' 份的排列结果无效。'));
            }
            const local = rotatePoint(placement.x, placement.y, loop.angle);
            const source = loopFormulaSource(loop.loopTemplate, formulas, fields, i, loop.loopCount, loop.id);
            const time = Math.max(0, loop.time + (formulas?.time ? source.time : 0));
            if (!Number.isSafeInteger(time)) throw new Error(msg('公式生成帧超出整数范围。'));
            const child = instantiatePresetBone(source, { x: loop.x + local.x, y: loop.y + local.y },
              (loop.effectHost ? 0 : loop.angle) + placement.angle, time, 'lp_' + loop.id + '_' + i, reuseLoopInstance());
            Object.assign(child, { track: loop.track, loopRoot });
            if (!loop.effectHost) child.parentFollower = loop;
            else if (hasPoseParent(loop.effectHost)) child.outerBindingHost = loop.effectHost;
            delete child.emitTemplate;
            const edgeAxis = boneMode(child).edge?.[0];
            if (edgeAxis) child.loopEdgeOffset = local[edgeAxis];
            if (child.kind === 'boneWall') {
              const pivot = wallGeometry(child, child.time);
              const rotated = rotatePoint(pivot.x, pivot.y, child.angle);
              child.loopWallTransform = { x: child.x - rotated.x, y: child.y - rotated.y, angle: child.angle };
            }
            const placed = placeChild(child);
            if (placed.kind === 'loop' || placed.repeatEffect) loopQueue.push(attachedLoop(placed) || placed);
            else if (placed.kind !== 'parent') onInstance(placed);
          }
        } catch (error) { errors.set(errorId ?? loopRoot, error.message); }
      }
    }
    loopSpans.clear();
    expandLoops(authoredBones, child => {
      child = creationHost(child);
      roots.set(child.id, child);
      if (isEmitter(child) || child.kind === 'presetInstance') scheduled.push(child);
      else bones.push(child);
    });
    for (const root of scheduled) {
      if (overflow) break;
      if (root.emitTemplate) continue;
      const presetRoot = root.kind === 'presetInstance';
      const resolved = new Map();
      const sourcesFor = preset => {
        if (resolved.has(preset.id)) return resolved.get(preset.id);
        const own = presetRoot && preset.id === root.presetId;
        if (own) presetAnimation.validate(root);
        const resolve = presetParameters.compile(preset);
        const sources = resolve(own ? presetAnimation.evaluate(root, root.time) : undefined);
        resolved.set(preset.id, sources);
        if (own && presetAnimation.animated(root)) {
          let sampledTime, sampledBones;
          const sample = time => {
            if (sampledTime !== time) {
              sampledBones = resolve(presetAnimation.evaluate(root, time));
              sampledTime = time;
            }
            return sampledBones;
          };
          for (const [i, source] of sources.entries()) {
            // Do not register the authored object when resolve had no bindings.
            if (source === preset.bones[i]) continue;
            presetAnimation.register(source, time => sample(time)[i], error => errors.set(root.id, error.message));
          }
        }
        return sources;
      };
      const parameterSource = bone => {
        const owner = presetOwners.get(bone?.id);
        return owner ? sourcesFor(owner).find(b => b.id === bone.id) : bone;
      };
      let rules;
      try {
        if (presetRoot && presetById(root.presetId)) sourcesFor(presetById(root.presetId));
        // Validate dependencies before expanding so invalid bindings never produce a partial pattern.
        const pending = [presetRoot ? 'preset:' + root.presetId : root.emitTarget], checked = new Set();
        while (pending.length) {
          const target = pending.pop();
          if (checked.has(target)) continue;
          checked.add(target);
          const preset = presetById(presetTargetId(target));
          const child = emitters.get(emitterTargetId(target));
          const templates = preset ? sourcesFor(preset) : child ? [parameterSource(child)] : [];
          for (const bone of objectTemplates(templates)) if (isEmitter(bone)) pending.push(bone.emitTarget);
        }
        rules = periodicPlans(root);
      } catch (error) { errors.set(root.id, error.message); continue; }
      const reflect = presetMirror(presetRoot && !!root.mirrorX, presetRoot && !!root.mirrorY,
        boneDefinitions, id => parameterSource(sourceById.get(id)));
      const mirror = source => {
        const result = reflect(source);
        return presetAnimation.transform(result, source, sample => reflect(sample));
      };
      const target = presetRoot ? 'preset:' + root.presetId : root.emitTarget;
      if (wouldCycle(root, target, emitters)) {
        errors.set(root.id, msg('发射器存在循环引用。'));
        continue;
      }
      const seed = { emitter: root, time: root.time, x: root.x, y: root.y, angle: 0, path: '', index: 0,
        scopes: [{ overrides: root.emitOverrides, prefix: 0, angle: 0 }] };
      if (rules) periodic.push(...rules);
      const stack = rules ? [...rules[0].skip].map(index => ({ ...seed, index, single: true })) :
        [presetRoot ? { ...seed, emitter: { ...root, kind: 'emitter', emitTarget: target,
          emitOffset: 0, emitPhase: 0, emitInterval: 1, emitCount: 1, duration: -1 } } : seed];
      while (stack.length) {
        const job = stack.pop();
        if (job.presetBone) {
          const { presetBone: source, time, x, y, angle, path, emitter, instance: placed } = job;
          const kind = source.kind;
          const stored = root.emitOverrides?.[path];
          const override = stored?.kind === kind ? stored : null;
          const shot = { kind, time, emissionPath: path, emissionRoot: root.id, emissionAngle: 0,
            emissionSource: emitter.id, useBaseValues: true };
          if (isEmitter(source)) {
            shot.emissionBase = source;
            const instance = emissionHost(shot, override?.values);
            instance.x += source.x - templateOffset(source, 'x');
            instance.y += source.y - templateOffset(source, 'y');
            instance.tws = source.tws.map((t) => ({ ...t }));
            shiftTw(instance, 'x', instance.x - source.x);
            shiftTw(instance, 'y', instance.y - source.y);
            instance.tws.push(...emissionTweens(instance, override?.tws));
            const offset = rotatePoint(instance.x, instance.y, angle);
            const scopes = job.scopes.concat({ overrides: source.emitOverrides, prefix: path.length + 1, angle });
            stack.push({ emitter: instance, time, x: placed ? placed.x : x + offset.x, y: placed ? placed.y : y + offset.y,
              angle, path, scopes, index: 0, bindingHost: placed });
          } else {
            shot.emissionBase = placed || instantiatePresetBone(source, { x, y }, angle, time, 'em_' + root.id + '_p_' + path.replaceAll('.', '_'));
            const bone = override ? emissionHost(shot, override.values) : shot.emissionBase;
            if (override) {
              const tweens = emissionTweens(bone, override.tws);
              if (Object.keys(override.values).some(isMotionProperty) || tweens.some((t) => isMotionProperty(t.prop))) {
                delete bone.templateMotion;
              }
              bone.tws = bone.tws.concat(tweens);
            }
            bones.push(bone);
            shot.lifeEnd = shot.time + objectLifespan(bone);
            bone.emissionRoot = shot.emissionRoot;
            bone.emissionPath = shot.emissionPath;
          }
          shots.push(shot);
          continue;
        }
        const { emitter, index } = job;
        const first = firstEmissionFrame(emitter);
        const count = scheduledEmissionCount(emitter, first, job.time);
        if (index >= count) continue;
        if (++steps > EMISSION_LIMIT) {
          overflow = true;
          errors.set(root.id, msg('发射事件超过 ') + EMISSION_LIMIT + msg(' 个，请减少次数或嵌套。'));
          break;
        }
        const targetId = emitterTargetId(emitter.emitTarget);
        const child = targetId === null ? null : mirror(parameterSource(emitters.get(targetId)));
        if (targetId !== null && !child) {
          errors.set(root.id, msg('目标发射器已删除。'));
          break;
        }
        const dt = first + index * emitter.emitInterval;
        const time = job.time + dt;
        if (!Number.isSafeInteger(time)) {
          errors.set(root.id, msg('生成帧超出整数范围。'));
          break;
        }
        const host = emitter.time === job.time ? emitter : { ...emitter, time: job.time };
        let { x, y } = emitterPosition(host, dt, job, job.angle);
        let angle = job.angle + tweenValue(host, 'angle', dt, 'rotate') + modOffset(host, 'angle', dt);
        if (job.bindingHost || (!presetRoot && !job.path)) {
          const pose = transformObjectPose({ x, y, angle: -angle }, bindingTransform(job.bindingHost || root, time));
          x = pose.x; y = pose.y; angle = -pose.angle;
        }
        const path = job.path ? job.path + '.' + index : String(index);
        if (!job.single && index + 1 < count) stack.push({ ...job, index: index + 1 });
        const preset = presetById(presetTargetId(emitter.emitTarget));
        if (emitter.emitTarget?.startsWith('preset:')) {
          if (!preset) {
            errors.set(root.id, msg('发射预设已删除。'));
            break;
          }
          // 先建立整份预设的实例映射，再解析预设内部的父子关系。
          const instances = new Map();
          const jobs = [];
          for (const [i, original] of sourcesFor(preset).entries()) {
            const childPath = path + '.' + i;
            const source = seedCreationHost(mirror(original), 'em_' + root.id + '_p_' + childPath.replaceAll('.', '_'), time + original.time);
            if (isEmitter(source) && source.emitTemplate) continue;
            if (++steps > EMISSION_LIMIT || !Number.isSafeInteger(time + source.time)) {
              overflow = true;
              errors.set(root.id, msg('预设发射事件过多或生成帧超出范围。'));
              break;
            }
            const instance = instantiatePresetBone(source, { x, y }, angle, time + source.time,
              'em_' + root.id + '_p_' + childPath.replaceAll('.', '_'));
            instances.set(source.id, instance);
            if (!source.repeatEffect && !['parent', 'loop'].includes(source.kind)) {
              jobs.push({ presetBone: source, time: instance.time, x, y, angle, path: childPath,
                emitter, scopes: job.scopes, instance: isEmitter(source) && !source.parentBinding ? null : instance });
            }
          }
          for (const instance of instances.values()) {
            if (instance.follow_target > 0 && instances.has(instance.follow_target)) {
              instance.followInstance = instances.get(instance.follow_target);
            }
            const relation = instance.parentBinding;
            if (!relation) continue;
            if (isSceneParent(relation.id)) {
              const at = time + relation.at;
              instance.parentBinding = { ...relation, at, pose: sceneParentPose(relation.id, at) };
              continue;
            }
            const boundInstance = instances.get(relation.id);
            if (!boundInstance) {
              delete instance.parentBinding;
              continue;
            }
            const point = rotatePoint(relation.pose.x, relation.pose.y, angle);
            instance.boundInstance = boundInstance;
            instance.parentBinding = { ...relation, at: time + relation.at,
              parentStart: time + (relation.parentStart ?? boundInstance.time - time),
              pose: { x: x + point.x, y: y + point.y, angle: relation.pose.angle - angle } };
          }
          let loopIndex = preset.bones.length;
          expandLoops([...instances.values()], instance => {
            const childPath = path + '.' + loopIndex++;
            jobs.push({ presetBone: instance, time: instance.time, x: 0, y: 0, angle: 0,
              path: childPath, emitter, scopes: job.scopes, instance });
          }, root.id);
          if (overflow) stack.length = 0;
          else stack.push(...jobs.reverse());
          continue;
        }
        const defaultSource = child ? null : mirror(makeBone(0, 0,
          Object.hasOwn(BONE_MODES, emitter.emitTarget) ? emitter.emitTarget : 'normal', 'em_' + root.id + '_' + steps));
        const kind = child ? 'emitter' : defaultSource.kind;
        const stored = root.emitOverrides?.[path];
        const override = stored?.kind === kind && !stored.local ? stored : null;
        const authored = job.scopes.map((scope) =>
          ({ override: scope.overrides?.[path.slice(scope.prefix)], angle: scope.angle }))
          .find((entry) => entry.override?.local && entry.override.kind === kind);
        const shot = { kind, time, emissionPath: path, emissionRoot: root.id, emissionAngle: angle,
          emissionSource: emitter.id };
        if (child) {
          shot.emissionBase = child;
          const values = { ...authored?.override.values, ...override?.values };
          const instance = emissionHost(shot, values);
          instance.tws = child.tws.map((t) => ({ ...t }));
          // 模板的绝对坐标缓动转为当前发射实例的偏移坐标。
          shiftTw(instance, 'x', instance.x - child.x);
          shiftTw(instance, 'y', instance.y - child.y);
          instance.tws.push(...emissionTweens(instance, authored?.override.tws), ...emissionTweens(instance, override?.tws));
          shots.push(shot);
          const offset = rotatePoint(instance.x, instance.y, angle);
          const scopes = child.emitOverrides ? job.scopes.concat({
            overrides: child.emitOverrides, prefix: path.length + 1, angle
          }) : job.scopes;
          stack.push({ emitter: instance, time, x: x + offset.x, y: y + offset.y, angle, path, scopes, index: 0 });
        } else {
          shot.emissionBase = { ...defaultSource, x, y };
          const bone = emissionHost(shot, override?.values);
          bone.tws = emissionTweens(bone, override?.tws);
          if (authored) {
            const ownTweens = bone.tws;
            applyTemplateEmission(bone, shot, authored);
            if (override) {
              const sceneValues = emissionHost(shot, override.values);
              for (const key of Object.keys(override.values)) {
                if (key === 'angle' && (boneMode(bone).edge || boneMode(bone).pair)) bone.emissionAngle = sceneValues.emissionAngle;
                else if (key in sceneValues) bone[key] = sceneValues[key];
              }
              if (Object.keys(override.values).some(isMotionProperty) || ownTweens.some((t) => isMotionProperty(t.prop))) {
                delete bone.templateMotion;
              }
              bone.tws.push(...ownTweens);
            }
          }
          bones.push(bone);
          shot.lifeEnd = shot.time + objectLifespan(bone);
          bone.emissionRoot = shot.emissionRoot;
          bone.emissionPath = shot.emissionPath;
          shots.push(shot);
        }
      }
    }
    const presetInstances = new Map([...roots.values()].filter(b => b.kind === 'presetInstance').map(b => [b.id, []]));
    bones = bones.filter(bone => {
      const parent = roots.get(bone.emissionRoot);
      const cuts = [];
      if (parent?.kind === 'presetInstance' && parent.duration >= 0) cuts.push(parent.time + parent.duration);
      for (let loop = bone.parentFollower || parent?.parentFollower; loop; loop = loop.parentFollower) {
        if (loop.kind === 'loop' && loop.duration >= 0) cuts.push(loop.time + loop.duration);
      }
      if (!cuts.length) return true;
      const available = Math.min(...cuts) - bone.time;
      if (available <= 0) return false;
      if (!isSoul(bone) && objectLifespan(bone) > available) setTimelineCut(bone, available);
      return true;
    });
    for (const bone of bones) {
      presetInstances.get(bone.emissionRoot)?.push(bone);
      const parent = roots.get(bone.emissionRoot);
      if (parent?.loopRoot != null && roots.get(parent.loopRoot)?.repeatEffect) {
        presetInstances.get(parent.loopRoot)?.push(bone);
      }
      if (parent?.kind === 'presetInstance' && parent.mods?.some(mod => ['x','y','angle'].includes(mod.prop)) && supportsPresetPose(bone)) {
        bone.presetModHost = parent;
      }
    }
    for (const bone of bones) {
      const root = roots.get(bone.emissionRoot);
      if (root?.loopRoot != null) bone.loopRoot = root.loopRoot;
      if (root?.kind === 'presetInstance' && (root.parentBinding || root.parentFollower || root.outerBindingHost)) {
        bone.outerBindingHost = root;
      }
      if (bone.loopRoot == null) continue;
      const life = bone.time - (roots.get(bone.loopRoot)?.time ?? bone.time) + (isSoul(bone) ? 1 : objectLifespan(bone));
      for (let loop = bone.parentFollower; loop; loop = loop.parentFollower) {
        if (loop.kind === 'loop') loopSpans.set(loop.id, Math.max(loopSpans.get(loop.id) ?? 1, life));
      }
      loopSpans.set(bone.loopRoot, Math.max(loopSpans.get(bone.loopRoot) ?? 1, life));
    }
    for (const bone of bones) {
      if (isSoul(bone) && !boneById(bone.emissionRoot) && boneById(bone.loopRoot)) {
        bone.emissionPath = bone.emissionRoot.match(/\d+/g).join('.') + '.' + bone.emissionPath;
        bone.emissionRoot = bone.loopRoot;
      }
    }
    const soulCues = bones.filter(b =>
      isSoul(b) && !roots.get(b.emissionRoot)?.suppressedSoulCues?.includes(b.emissionPath));
    for (const cue of soulCues) {
      const offset = roots.get(cue.emissionRoot)?.soulCueOffsets?.[cue.emissionPath];
      if (Number.isSafeInteger(offset)) cue.time = Math.max(0, cue.time + offset);
    }
    const attacks = new Map();
    for (const host of authoredBones) {
      if (host.kind !== 'attack') continue;
      try {
        const plan = attackPlan(host);
        if (bones.length + plan.size > 20000) throw new Error(msg('场景展开超过 20000 个对象，请减少波次。'));
        const children = expandAttack(host, attackApi, plan);
        for (const b of children) if (liveAims.has(b.id)) captureAim(b, liveAims.get(b.id));
        bones.push(...children);
        attacks.set(host.id, plan);
      } catch (error) { errors.set(host.id, error.message); }
    }
    for (const [host, message] of creationErrors) errors.set(host.id, message);
    emissionCache = { bones, shots, periodic, errors, presetInstances, soulCues, attacks, steps };
    return emissionCache;
  }

  function boneMode(b) { return BONE_MODES[b.kind] || BONE_MODES.normal; }

  function boneParam(b, key) {
    return b[key] ?? boneMode(b).definition.parameters[key]?.default;
  }

  function unusedBoneFields(b) {
    if (isEmitter(b)) return ['length', 'type', 'out', 'auto'];
    const fields = boneMode(b).definition.parameters;
    return [...standardBoneKeys].filter((key) => !fields[key] || fields[key].editable === false)
      .map((key) => key === 'auto_destroy' ? 'auto' : key);
  }

  function makeBone(x, y, kind, id) {
    const b = {
      kind: kind,
      id,
      x: snapV(x, 'x'), y: snapV(y, 'y'),
      length: 0,
      angle: 0,
      type: 0,
      out: 0,
      rotate: 0,
      auto_destroy: false,
      duration: -1,
      hspeed: 0,
      vspeed: 0,
      time: Math.round(curTime)
    };
    b.tws = [];
    if (b.kind === 'loop') Object.assign(b, { loopCount: 8, loopPattern: { mode: 'linear', x: 24 }, loopExpr: { x: '', y: '', angle: '' } });
    if (isEmitter(b)) {
      Object.assign(b, { emitCount: 10, emitInterval: 5, emitOffset: 0, emitPhase: 0, emitTarget: 'normal',
        emitOrientationVersion: 1, duration: 46 });
    } else {
      for (const [key, field] of Object.entries(boneMode(b).definition.parameters)) {
        if (field.default !== undefined) b[key] = field.default;
      }
    }
    return b;
  }

  function placeObject(p, kind, time, asset) {
    pushUndo();
    const b = makeBone(p.x, p.y, kind, nextId++);
    if (isBoardLayer(b)) {
      b.boardDepth = state.bones.reduce((d,item) => isBoardLayer(item) ? Math.min(d,item.boardDepth-1) : d, -1);
    }
    if (!specialKinds.has(kind)) b.duration = 60;
    if (asset && kind === 'bullet') assignBulletImage(b, asset);
    else if (asset) {
      b.assetId = asset.id;
      b.assetName = asset.name;
      b.gmlAsset = asset.name.replace(/\.[^.]+$/, '');
      b.name = asset.name;
    }
    if (typeof time === 'number') b.time = clamp(Math.round(time), 0, timelineTotal());
    state.bones.push(b);
    selected = new Set([b.id]);
    boardSelected = false;
    twSel = null;
    openInspector('properties');
    renderAll();
    save();
  }

  $('layer-mode').addEventListener('click', e => {
    const kind=e.target.dataset.layer;
    if (!['boardAdd','boardCut'].includes(kind)) return;
    const layers=state.bones.filter(b=>selected.has(b.id) && isBoardLayer(b) && b.kind!==kind);
    if (!layers.length) return;
    pushUndo();
    for (const b of layers) b.kind=kind;
    renderAll(); save();
  });

  function startPlacement(mode) {
    if (playing) setPlaying(false);
    placement = { mode, kind: resourceKind };
    cv.classList.add('placing');
    $('resource-message').textContent = mode === 'alt' ? msg('松开左 Alt 放置，Esc 取消。') : msg('点击放置，按住 Shift 连放，Esc 退出。');
    draw();
  }

  function finishPlacement(point) {
    if (!placement) return;
    const { kind } = placement;
    placement = null;
    cv.classList.remove('placing');
    $('resource-message').textContent = '';
    if (point) placeObject(point, kind);
    else draw();
  }

  cv.addEventListener('pointerenter', function (e) {
    placementPoint = toGame(e);
    if (placement) draw();
  });
  cv.addEventListener('pointerleave', function () {
    if (!drag) canvasSnap = false;
    placementPoint = null;
    if (placement) draw();
  });
  window.addEventListener('blur', function () { finishPlacement(null); });

  /* 内置资源按类型分组，保留虚拟路径供本地资源库引用。 */
  const RESOURCE_FOLDERS = [
    { path: 'objects', name: '内置对象' },
    { path: 'objects/boards', name: '战斗框' },
    { path: 'objects/bones', name: '骨头' },
    { path: 'objects/bones/basic', name: '普通' },
    { path: 'objects/bones/edges', name: '贴边' },
    { path: 'objects/bones/groups', name: '组合' },
    { path: 'objects/bones/special', name: '特殊' },
    { path: 'objects/emitter', name: '发射器' },
    { path: 'objects/souls', name: '灵魂' },
    { path: 'objects/patterns', name: '预设弹幕' },
    { path: 'objects/groups', name: '循环与父物体' },
    { path: 'imports', name: '外部资源' }
  ];
  const RESOURCE_TYPES = [
    ['objects/bones/basic', ['normal', 'bullet']],
    ['objects/bones/edges', ['top', 'bottom', 'left', 'right']],
    ['objects/bones/groups', ['pairH', 'pairV']],
    ['objects/bones/special', ['circle', 'solid', 'arrow']],
    ['objects/emitter', ['emitter']],
    ['objects/boards', ['boardAdd','boardCut']],
    ['objects/souls', [...soulKinds, 'soulGravity']],
    ['objects/patterns', ['boneWall', 'roundWall', 'guardArrow', 'blaster', 'platform']],
    ['objects/groups', ['parent']]
  ];
  const openResourceFolders = new Set(['objects', 'objects/bones', 'objects/bones/basic', 'objects/emitter', 'objects/boards', 'objects/groups']);
  const knownAssetFolders = new Set();
  let activeResourceFolder = 'imports';
  let resourceEntries = [];
  const imagesById = new Map(), imagesByName = new Map();
  const libraryRequest = localDatabase('uteu-resources');

  async function reloadLibrary() {
    try {
      resourceEntries = await libraryRequest('readonly', (store) => store.getAll());
      imagesById.clear();
      imagesByName.clear();
      for (const entry of resourceEntries) {
        if (isImageAsset(entry)) {
          imagesById.set(entry.id, entry);
          // Only relink by filename when there is exactly one candidate.
          imagesByName.set(entry.name, imagesByName.has(entry.name) ? null : entry);
        }
        if (entry.kind !== 'file' || !entry.folder.startsWith('imports/') || knownAssetFolders.has(entry.folder)) continue;
        knownAssetFolders.add(entry.folder);
        openResourceFolders.add(entry.folder);
      }
      renderResources();
      syncBulletImage(primaryBone());
      draw();
    } catch {
      $('resource-message').textContent = msg('无法访问本地资源库。');
    }
  }

  const previewMimeTypes = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
    bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif', ico: 'image/x-icon',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
    m4a: 'audio/mp4', aac: 'audio/aac'
  };

  function resourcePreviewMime(name, type) {
    if (/^(image|audio)\//i.test(type)) return type;
    const extension = name.split('.').pop().toLowerCase();
    return Object.hasOwn(previewMimeTypes, extension) ? previewMimeTypes[extension] : '';
  }

  const resourcePreview = $('resource-preview');
  let previewAsset = null;
  let previewUrl = null;
  const textureImages = new Map();
  const audioLengths = new WeakMap();
  const audioWaveforms = new WeakMap();

  function findMediaAsset(b) {
    return resourceEntries.find((entry) => entry.id === b.assetId) ||
      resourceEntries.find((entry) => entry.kind === 'file' && entry.name === b.assetName &&
        resourcePreviewMime(entry.name, entry.blob.type).startsWith(b.kind === 'audio' ? 'audio/' : 'image/'));
  }

  function typedMediaBlob(asset) {
    const type = resourcePreviewMime(asset.name, asset.blob.type);
    return asset.blob.type === type ? asset.blob : asset.blob.slice(0, asset.blob.size, type);
  }

  function audioNaturalFrames(b) {
    const asset = findMediaAsset(b);
    if (!asset) return null;
    if (!audioLengths.has(asset.blob)) {
      audioLengths.set(asset.blob, null);
      const audio = new Audio();
      const url = URL.createObjectURL(typedMediaBlob(asset));
      const finish = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          audioLengths.set(asset.blob, Math.max(1, Math.ceil(audio.duration * 60 - 1e-6)));
        }
        audio.removeAttribute('src');
        URL.revokeObjectURL(url);
        if (primaryBone()?.kind === 'audio') syncInputs(false);
        drawTimeline();
      };
      audio.addEventListener('loadedmetadata', finish, { once: true });
      audio.addEventListener('error', finish, { once: true });
      audio.preload = 'metadata';
      audio.src = url;
    }
    return audioLengths.get(asset.blob);
  }

  function audioInFrame(b) {
    return Math.max(0, Math.trunc(b.audioIn || 0));
  }

  function audioAvailableFrames(b) {
    return Math.max(0, (audioNaturalFrames(b) ?? Infinity) - audioInFrame(b));
  }

  function audioEndFrame(b) {
    const source = audioAvailableFrames(b);
    const requested = b.duration < 0 ? Infinity : b.duration;
    return Math.max(b.time, Math.min(timelineTotal(), b.time + Math.min(requested, source)));
  }

  function audioWaveform(b) {
    const asset = findMediaAsset(b);
    if (!asset) return null;
    if (!audioWaveforms.has(asset.blob)) {
      audioWaveforms.set(asset.blob, null);
      decodeWaveform(asset.blob).then(waveform => {
        audioWaveforms.set(asset.blob, waveform);
        drawTimeline();
      }).catch(() => {});
    }
    return audioWaveforms.get(asset.blob);
  }

  async function decodeWaveform(blob) {
    const decoder = new OfflineAudioContext(1, 1, 22050);
    const audio = await decoder.decodeAudioData(await blob.arrayBuffer());
    const bins = Math.min(audio.length, 4096);
    const peaks = new Float32Array(bins);
    for (let channel = 0; channel < audio.numberOfChannels; channel++) {
      const data = audio.getChannelData(channel);
      for (let i = 0; i < bins; i++) {
        const end = Math.floor((i + 1) * data.length / bins);
        let peak = peaks[i];
        for (let j = Math.floor(i * data.length / bins); j < end; j++) {
          peak = Math.max(peak, Math.abs(data[j]));
        }
        peaks[i] = peak;
      }
    }
    return { peaks, frames: audio.duration * 60 };
  }

  function textureImage(b) {
    const asset = findMediaAsset(b);
    if (!asset) return null;
    if (!textureImages.has(asset.id)) {
      const image = new Image();
      const url = URL.createObjectURL(typedMediaBlob(asset));
      image.onload = () => { URL.revokeObjectURL(url); draw(); };
      image.onerror = () => URL.revokeObjectURL(url);
      textureImages.set(asset.id, image);
      image.src = url;
    }
    return textureImages.get(asset.id);
  }

  function isImageAsset(asset) {
    return asset?.kind === 'file' && resourcePreviewMime(asset.name, asset.blob.type).startsWith('image/');
  }

  function boundImage(b) {
    return imagesById.get(b.assetId) || imagesByName.get(b.assetName || (b.gmlAsset && b.gmlAsset + '.png'));
  }

  function refreshBulletImage() {
    syncBulletImage(primaryBone());
    draw();
  }

  function imageEntry(asset) {
    return spriteEntry(asset, typedMediaBlob, refreshBulletImage);
  }

  function bulletSprite(b) {
    const asset = boundImage(b);
    return asset && imageEntry(asset).sprite;
  }

  function bulletBounds(v, opaque = false) {
    return spriteRect(bulletSprite(v.src), animatedField(v.src, 'scaleX', v.dt), animatedField(v.src, 'scaleY', v.dt), opaque);
  }

  function bulletImageName(asset) {
    return 'spr_uteu_' + suggestName(asset.name.replace(/\.[^.]+$/, '')) + '_' + asset.id.slice(5, 13);
  }

  function assignBulletImage(b, asset) {
    if (!asset) {
      delete b.assetId; delete b.assetName; delete b.gmlAsset;
      return;
    }
    // Keep manual sprite names and preserve the project reference when relinking.
    const oldAsset = imagesById.get(b.assetId);
    const keepName = b.gmlAsset && b.gmlAsset !== 'spr_default' &&
      (!oldAsset || asset.id === oldAsset.id || b.gmlAsset !== bulletImageName(oldAsset));
    const name = keepName ? b.gmlAsset : bulletImageName(asset);
    Object.assign(b, { assetId: asset.id, assetName: asset.name, gmlAsset: name });
  }

  function syncBulletImage(b) {
    const panel = $('bullet-sprite');
    panel.hidden = b?.kind !== 'bullet';
    if (panel.hidden) return;
    const input = $('bullet-image');
    if (input.assets !== resourceEntries || input.lang !== document.documentElement.lang) {
      input.assets = resourceEntries;
      input.lang = document.documentElement.lang;
      const options = [...imagesById.values()].map(a => {
        const label = a.diskName || a.name;
        return new Option(imagesByName.get(a.name) ? label : label + ' · ' + a.id.slice(5, 13), a.id);
      });
      input.replaceChildren(new Option(msg('默认或按名称引用'), ''), ...options);
    }
    const linked = !!(b.assetId || b.assetName);
    const asset = linked && boundImage(b);
    input.value = asset?.id || '';
    $('bullet-reset').disabled = !linked && (!b.gmlAsset || b.gmlAsset === 'spr_default');
    const entry = asset && imageEntry(asset);
    const sprite = entry?.sprite;
    const info = $('bullet-image-info');
    const missing = linked && (!asset || entry.failed);
    info.classList.toggle('warn', missing);
    info.textContent = missing ? msg('请重新绑定弹幕贴图') + ' · ' + (b.assetName || b.gmlAsset) :
      sprite ? sprite.width + ' × ' + sprite.height + ' px · ' + asset.name : msg('可拖入图片或从资源库选择');
    const icon = $('bullet-thumbnail').getContext('2d');
    icon.clearRect(0, 0, 44, 44);
    icon.imageSmoothingEnabled = false;
    if (sprite) {
      const scale = 40 / Math.max(sprite.width, sprite.height), w = sprite.width * scale, h = sprite.height * scale;
      icon.drawImage(sprite.canvas, (44 - w) / 2, (44 - h) / 2, w, h);
    } else if (!linked) {
      icon.fillStyle = '#fff'; icon.fillRect(17, 17, 10, 10);
    }
  }

  function previewResource(asset) {
    const type = resourcePreviewMime(asset.name, asset.blob.type);
    if (!type) {
      downloadFile(asset.blob, asset.name);
      return;
    }
    previewAsset = asset;
    previewUrl = URL.createObjectURL(typedMediaBlob(asset));
    const media = document.createElement(type.startsWith('image/') ? 'img' : 'audio');
    if (media.tagName === 'IMG') media.alt = asset.name;
    else {
      media.controls = true;
      media.preload = 'metadata';
    }
    const message = $('resource-preview-message');
    message.hidden = true;
    media.addEventListener('error', () => {
      message.textContent = msg('无法预览此文件，可以下载原文件。');
      message.hidden = false;
    });
    $('resource-preview-title').textContent = asset.name;
    $('resource-make-bullet').hidden = !isImageAsset(asset);
    $('resource-preview-content').replaceChildren(media);
    media.src = previewUrl;
    resourcePreview.showModal();
  }

  $('resource-preview-download').addEventListener('click', function () {
    if (previewAsset) downloadFile(previewAsset.blob, previewAsset.name);
  });
  resourcePreview.addEventListener('close', function () {
    const audio = $('resource-preview-content').querySelector('audio');
    if (audio) audio.pause();
    $('resource-preview-content').replaceChildren();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    previewAsset = null;
  });

  function renderResources() {
    const tree = $('resource-tree');
    tree.replaceChildren();
    const folders = RESOURCE_FOLDERS.concat(resourceEntries.filter((entry) => entry.kind === 'folder'));
    const elements = new Map();
    for (const { path, name } of folders.sort((a, b) => a.path.split('/').length - b.path.split('/').length)) {
      const branch = document.createElement('details');
      branch.open = openResourceFolders.has(path);
      branch.classList.toggle('res-root', path.indexOf('/') < 0);
      const title = document.createElement('summary');
      title.dataset.folder = path;
      title.textContent = name;
      title.classList.toggle('is-current', path === activeResourceFolder);
      branch.append(title);
      branch.addEventListener('toggle', function () {
        if (branch.open) openResourceFolders.add(path);
        else openResourceFolders.delete(path);
      });
      const parent = path.slice(0, path.lastIndexOf('/'));
      (elements.get(parent) || tree).append(branch);
      elements.set(path, branch);
    }
    for (const [path, kinds] of RESOURCE_TYPES) {
      for (const kind of kinds) {
        const entry = document.createElement('button');
        entry.type = 'button';
        entry.className = 'resource-entry';
        entry.dataset.kind = kind;
        entry.draggable = true;
        entry.textContent = OBJECT_LABELS[kind];
        if (path === 'objects/boards') {
          entry.textContent = msg(kind === 'boardAdd' ? '＋ 加框' : '− 减框');
          entry.title = msg(kind === 'boardAdd' ? '在当前帧扩大灵魂活动范围' : '在当前帧挖去一块活动区域');
        }
        entry.setAttribute('aria-pressed', String(resourceKind === kind));
        elements.get(path).append(entry);
      }
    }
    for (const asset of resourceEntries.filter((entry) => entry.kind === 'file')) {
      const entry = document.createElement('button');
      entry.type = 'button';
      entry.className = 'resource-entry';
      entry.dataset.asset = asset.id;
      entry.textContent = asset.name;
      const type = resourcePreviewMime(asset.name, asset.blob.type);
      entry.draggable = !!type;
      entry.title = isImageAsset(asset) ? msg('点击预览或新建弹幕，按住 Shift 拖出可放置通用弹幕') :
        type ? msg('点击预览，拖到画布或时间轴创建对象') : msg('下载已导入的资源');
      (elements.get(asset.folder) || elements.get('imports')).append(entry);
    }
  }

  $('resource-tree').addEventListener('click', function (e) {
    const folder = e.target.closest('[data-folder]');
    if (folder) {
      activeResourceFolder = folder.dataset.folder;
      for (const item of this.querySelectorAll('[data-folder]')) item.classList.toggle('is-current', item === folder);
      return;
    }
    const item = e.target.closest('.resource-entry');
    if (!item) return;
    if (item.dataset.kind) {
      resourceKind = item.dataset.kind;
      if (placement) placement.kind = resourceKind;
      activeResourceFolder = item.parentElement.querySelector('summary').dataset.folder;
      for (const button of this.querySelectorAll('[data-kind]')) {
        button.setAttribute('aria-pressed', String(button === item));
      }
      for (const summary of this.querySelectorAll('[data-folder]')) {
        summary.classList.toggle('is-current', summary.dataset.folder === activeResourceFolder);
      }
      $('resource-message').textContent = msg('待放置：') + OBJECT_LABELS[resourceKind];
      return;
    }
    const asset = resourceEntries.find((entry) => entry.id === item.dataset.asset);
    if (!asset) return;
    previewResource(asset);
  });
  $('resource-tree').addEventListener('dblclick', function (e) {
    if (e.target.closest('[data-kind]')) startPlacement('click');
  });

  const resourceDragType = 'application/x-uteu-resource';
  const mediaDragType = 'application/x-uteu-media';
  const presetDragType = 'application/x-uteu-preset';
  const objectDragType = 'application/x-uteu-object';
  $('resource-tree').addEventListener('dragstart', function (e) {
    const item = e.target.closest('.resource-entry');
    if (!item?.draggable || !e.dataTransfer) return;
    finishPlacement(null);
    if (isBoardLayer(item.dataset)) {
      if (playing) setPlaying(false);
      placement = { mode: 'drop', kind: item.dataset.kind };
      placementPoint = null;
    }
    e.dataTransfer.effectAllowed = 'copy';
    if (item.dataset.kind) e.dataTransfer.setData(resourceDragType, item.dataset.kind);
    else e.dataTransfer.setData(mediaDragType, item.dataset.asset);
  });

  function registerResourceDrop(zone, apply, acceptMedia = false) {
    function clear() {
      zone.classList.remove('resource-drop');
      if (zone === cv && placement?.mode === 'drop' && placementPoint) {
        placementPoint = null;
        draw();
      }
    }
    zone.addEventListener('dragover', function (e) {
      const types = e.dataTransfer?.types;
      if (!types?.includes(resourceDragType) && !(acceptMedia && types?.includes(mediaDragType))) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      zone.classList.add('resource-drop');
      if (zone === cv && placement?.mode === 'drop') {
        placementPoint = toGame(e);
        canvasSnap = e.ctrlKey;
        draw();
        canvasSnap = false;
      }
    });
    zone.addEventListener('dragleave', function (e) {
      if (!zone.contains(e.relatedTarget)) clear();
    });
    zone.addEventListener('drop', async function (e) {
      clear();
      if (placement?.mode === 'drop') finishPlacement(null);
      if (acceptMedia && e.dataTransfer?.types.includes(mediaDragType)) {
        e.preventDefault();
        const asset = resourceEntries.find((entry) => entry.id === e.dataTransfer.getData(mediaDragType));
        if (asset) {
          const type = resourcePreviewMime(asset.name, asset.blob.type);
          if (!type) return;
          const kind = type.startsWith('audio/') ? 'audio' : e.shiftKey ? 'bullet' : 'texture';
          if (kind === 'bullet' && !await imageEntry(asset).ready) { invalidBulletImage(); return; }
          apply(kind, e, asset);
        }
        return;
      }
      if (!e.dataTransfer?.types.includes(resourceDragType)) return;
      e.preventDefault();
      const kind = e.dataTransfer.getData(resourceDragType);
      if (Object.hasOwn(OBJECT_LABELS, kind) && kind !== 'camera' && kind !== 'attack') apply(kind, e);
    });
    document.addEventListener('dragend', clear);
  }

  document.addEventListener('dragend', () => {
    if (placement?.mode === 'drop') finishPlacement(null);
  });
  registerResourceDrop(cv, function (kind, e, asset) {
    if (playing) setPlaying(false);
    canvasSnap = e.ctrlKey;
    try { placeObject(toGame(e), kind, undefined, asset); }
    finally { canvasSnap = false; }
  }, true);
  /* 拖到时间轴：在战斗框中心创建，开始帧取落点对应的时间 */
  registerResourceDrop($('tl-scroll'), function (kind, e, asset) {
    if (playing) setPlaying(false);
    const rect = $('tl-cv').getBoundingClientRect();
    const time = tlTimeAt(e.clientX - rect.left, tlMetrics());
    placeObject({ x: state.board.x, y: state.board.y }, kind, time, asset);
  }, true);
  $('resource-folder').addEventListener('click', function () {
    $('folder-parent').textContent = activeResourceFolder;
    $('folder-name').value = '';
    $('folder-error').textContent = '';
    $('resource-folder-dialog').showModal();
  });
  $('folder-cancel').addEventListener('click', function () { $('resource-folder-dialog').close(); });
  $('resource-folder-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    const name = $('folder-name').value.trim();
    if (!name) return;
    if (/[\\/]/.test(name) || name === '.' || name === '..') {
      $('folder-error').textContent = msg('请输入有效的文件夹名称。');
      return;
    }
    const parent = activeResourceFolder;
    const path = parent + '/' + name;
    if (RESOURCE_FOLDERS.concat(resourceEntries).some((entry) => entry.path === path)) {
      $('folder-error').textContent = msg('该文件夹已存在。');
      return;
    }
    try {
      await libraryRequest('readwrite', (store) => store.add({ id: 'folder:' + path, kind: 'folder', path, name }));
      activeResourceFolder = path;
      openResourceFolders.add(parent);
      openResourceFolders.add(path);
      await reloadLibrary();
      $('resource-folder-dialog').close();
    } catch {
      $('folder-error').textContent = msg('无法保存文件夹。');
    }
  });
  $('resource-import').addEventListener('click', function () { $('resource-files').click(); });
  $('resource-files').addEventListener('change', function () {
    const files = [...this.files];
    this.value = '';
    importResourceFiles(files);
  });

  function assetPathSegment(value, fallback, limit = 120) {
    let name = value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, limit).replace(/[. ]+$/, '');
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = '_' + name;
    return name || fallback;
  }

  async function importResourceFiles(files, bulletOnly = false) {
    if (!files.length) return [];
    const project = assetPathSegment($('export-name').value.trim().replace(/\.json$/i, ''), 'bone_layout');
    const folder = 'imports/' + project;
    const entries = [];
    let failures = 0;
    const useDisk = desktop.available;
    for (const file of files) {
      try {
        const entry = { id: 'file:' + crypto.randomUUID(), kind: 'file', folder, name: file.name, blob: file };
        if (bulletOnly) {
          if (file.size > 32 * 1024 * 1024) throw Error(msg('单个文件不能超过 32 MiB'));
          if (!isImageAsset(entry) || !await imageEntry(entry).ready) { invalidBulletImage(); return []; }
        }
        entry.diskName = useDisk ? await desktop.storeAsset(project, assetPathSegment(file.name, 'resource', 155), file) : null;
        entries.push(entry);
      } catch (error) {
        if (bulletOnly) { notify(error.message, true); return []; }
        failures++;
      }
    }
    try {
      if (entries.length) {
        await libraryRequest('readwrite', store => {
          store.put({ id: 'folder:' + folder, kind: 'folder', path: folder, name: project });
          for (const entry of entries) store.add(entry);
        });
        openResourceFolders.add('imports');
        openResourceFolders.add(folder);
        await reloadLibrary();
      }
      const location = useDisk ? 'asset/' + project + '/' : msg('浏览器资源库');

      $('resource-message').textContent = msg('已导入 ') + entries.length + msg(' 个文件到 ') + location +
        (failures ? '，' + failures + msg(' 个文件写入失败。') : '。');
      return entries;
    } catch {
      $('resource-message').textContent = msg('无法更新本地资源列表。');
      if (bulletOnly) notify($('resource-message').textContent, true);
      return [];
    }
  }

  const resourcePanel = $('resources');
  function invalidBulletImage() {
    notify(msg('请选择一张可读取且非全透明的图片（最多 1677 万像素）。'), true);
  }

  async function changeBulletImage(asset, file) {
    const targets = state.bones.filter(b => selected.has(b.id) && b.kind === 'bullet');
    if (!targets.length) return;
    if (file) {
      [asset] = await importResourceFiles([file], true);
      if (!asset) return;
    } else if (asset !== null && (!isImageAsset(asset) || !await imageEntry(asset).ready)) {
      syncBulletImage(primaryBone());
      invalidBulletImage();
      return;
    }
    if (!targets.every(b => state.bones.includes(b) && selected.has(b.id))) return;
    pushUndo();
    for (const b of targets) assignBulletImage(b, asset);
    renderAll(); save();
  }

  $('bullet-import').onclick = () => $('bullet-file').click();
  $('bullet-file').onchange = function () {
    const file = this.files[0];
    this.value = '';
    if (file) changeBulletImage(null, file);
  };
  $('bullet-reset').onclick = () => changeBulletImage(null);
  $('bullet-image').onchange = function () {
    changeBulletImage(this.value ? imagesById.get(this.value) : null);
  };
  const bulletDrop = $('bullet-sprite');
  registerResourceDrop(bulletDrop, (_, e, asset) => { if (asset) changeBulletImage(asset); }, true);
  bulletDrop.ondragover = e => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    bulletDrop.classList.add('resource-drop');
  };
  bulletDrop.ondrop = e => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    if (e.dataTransfer.files.length === 1) changeBulletImage(null, e.dataTransfer.files[0]);
    else invalidBulletImage();
  };
  $('resource-make-bullet').onclick = async () => {
    const asset = previewAsset;
    if (!isImageAsset(asset) || !await imageEntry(asset).ready) { invalidBulletImage(); return; }
    if (asset !== previewAsset) return;
    resourcePreview.close();
    if (playing) setPlaying(false);
    placeObject(boardView(), 'bullet', curTime, asset);
    tlReveal(primaryBone().id);
  };

  resourcePanel.addEventListener('dragover', function (event) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    this.classList.add('file-drop');
  });
  resourcePanel.addEventListener('dragleave', function (event) {
    if (!this.contains(event.relatedTarget)) this.classList.remove('file-drop');
  });
  resourcePanel.addEventListener('drop', function (event) {
    this.classList.remove('file-drop');
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    importResourceFiles([...event.dataTransfer.files]);
  });

  function isSelectedForDeletion(b) {
    return selected.has(b.id);
  }

  function deleteSelected() {
    const emitted = emissionSchedule().soulCues.filter(isSelectedForDeletion);
    if (!emitted.length && !state.bones.some(isSelectedForDeletion)) return;
    pushUndo();
    for (const cue of emitted) {
      const root = boneById(cue.emissionRoot);
      (root.suppressedSoulCues ??= []).push(cue.emissionPath);
    }
    for (const child of state.bones) {
      if (!selected.has(child.parentBinding?.id) || selected.has(child.id)) continue;
      if (child.kind !== 'audio') {
        const pose = worldObjectPose(child, curTime);
        const local = localObjectPose(child, viewDt(child));
        const dx = pose.x - local.x, dy = pose.y - local.y, da = local.angle - pose.angle;
        shiftBoundPose(child, dx, dy, da);
      }
      delete child.parentBinding;
    }
    state.bones = state.bones.filter((b) => !isSelectedForDeletion(b));
    if (presetsView && state.parameterBindings) {
      const remaining = new Set(state.bones.map(b => b.id));
      state.parameterBindings = state.parameterBindings.filter(binding => binding.objectId === '*' || remaining.has(binding.objectId));
    }
    if (selected.has(state.camera.target)) state.camera.target = '';
    selected = new Set(state.bones.filter((b) => selected.has(b.id)).map((b) => b.id));
    renderAll();
    save();
  }

  function copySelected() {
    const current = twCurrent();
    const indices = current ? (twSel.indices || [current.index]) : [];
    copiedTweens = current ? indices.map(index => structuredClone(current.host.tws[index])) : [];
    clipboard = current ? [] : structuredClone(state.bones.filter(b => selected.has(b.id)));
  }

  function pasteTweens() {
    const host = twqHost();
    if (!host) return;
    const tweens = structuredClone(copiedTweens).filter(tween => twPropAllowed(host, tween.prop) &&
      (!isCustom(tween.type) || customAllowed(host, tween.prop)));
    if (!tweens.length) return;
    pushUndo();
    const origin = Math.min(...tweens.map(tween => twSpan(tween).s));
    const desired = Math.max(0, Math.round(curTime - twHostStart(host)));
    for (const tween of tweens) tween.delay = twSpan(tween).s - origin;
    const start = fitTweenGroup(host, tweens, desired);
    const indices = [];
    for (const tween of tweens) {
      tween.delay = fitTween(host, tween, start + tween.delay);
      (host.tws ??= []).push(tween);
      indices.push(host.tws.length - 1);
    }
    selectTw({ host, key: twHostKey(host), index: indices[0] }, undefined, indices);
    revealRows();
    save();
  }

  function pasteCopied() {
    if (copiedTweens.length) { pasteTweens(); return; }
    if (!clipboard.length) return;
    if (presetsView && clipboard.some(b => b.kind === 'attack')) { notify(msg('请在场景时间轴上编辑攻击段。'), true); return; }
    pushUndo();
    const ids = [];
    const copiedIds = new Map(clipboard.map((bone) => [bone.id, nextId++]));
    /* 粘贴起点 = 当前预览时间：多个对象保留相对间隔，最早的落在预览时间 */
    const baseT = clipboard.reduce(function (m, c) { return Math.min(m, c.time || 0); }, Infinity);
    const pasteAt = Math.max(0, Math.round(curTime));
    /* 现有轨道占用情况，用于判断粘贴后是否重叠 */
    const occ = twLanePack(state.bones).map(function (lane) {
      return lane.items.map(function (it) { return { t: it.t, end: it.end }; });
    });
    const freeLane = function (lane, t, d) {
      const arr = occ[lane];
      if (!arr || !arr.length) return true;
      const end = d < 0 ? Infinity : t + d;
      return !arr.some(function (o) { return o.t < end && t < o.end; });
    };
    clipboard.forEach(function (c) {
      const t = Math.max(0, Math.round(pasteAt + ((c.time || 0) - baseT)));
      let lane = typeof c.track === 'number' && c.track >= 0 ? Math.floor(c.track) : null;
      /* 指定了轨道且会重叠时，向下另开一条空轨道 */
      if (lane != null) {
        while (!freeLane(lane, t, c.duration)) lane++;
      }
      const b = structuredClone(c);
      Object.assign(b, { id: copiedIds.get(c.id), time: t });
      translateWorkspaceBone(b, snapV(c.x + GRID, 'x') - c.x, snapV(c.y + GRID, 'y') - c.y);
      const child = copiedIds.get(emitterTargetId(c.emitTarget));
      if (child !== undefined) b.emitTarget = 'emitter:' + child;
      if (copiedIds.has(b.follow_target)) b.follow_target = copiedIds.get(b.follow_target);
      if (b.parentBinding) {
        const parent = copiedIds.get(b.parentBinding.id);
        if (parent !== undefined) {
          b.parentBinding.id = parent;
          b.parentBinding.at = Math.max(0, b.parentBinding.at + t - c.time);
          if (Number.isSafeInteger(b.parentBinding.parentStart)) b.parentBinding.parentStart += t - c.time;
          b.parentBinding.pose.x += b.x - c.x;
          b.parentBinding.pose.y += b.y - c.y;
        }
      }
      if (lane != null) {
        b.track = lane;
        while (occ.length <= lane) occ.push([]);
        occ[lane].push({ t: t, end: c.duration < 0 ? Infinity : t + c.duration });
      }
      state.bones.push(b);
      ids.push(b.id);
    });
    selected = new Set(ids);
    renderAll();
    save();
  }

  // Capture authored values once so a drag and a keyboard nudge translate the same path.
  function moveOrigin(b, view, angle = 0) {
    return { b, x: b.x, y: b.y, view, angle,
      tracks: (b.tws || []).filter(t => t.prop === 'x' || t.prop === 'y')
        .map(track => ({ track, from: track.from, to: track.to })) };
  }

  function moveTargets(withView = false) {
    const items = [];
    for (const id of selected) {
      const b = boneById(id);
      if (!b || (b === state.camera && !b.movable)) continue;
      const bound = bindingTransform(b, curTime), follow = followTransform(b, curTime);
      if ((bound && selected.has(b.parentBinding?.id)) || (follow && selected.has(followInstance(b)?.id))) continue;
      items.push(moveOrigin(b, withView ? boneView(b) : null, (bound?.angle || 0) + (follow?.angle || 0)));
    }
    return items;
  }

  function moveTarget(item, dx, dy) {
    const delta = item.angle ? rotatePoint(dx, dy, -item.angle) : { x: dx, y: dy };
    for (const axis of ['x', 'y']) {
      if (typeof item[axis] === 'number') item.b[axis] = item[axis] + delta[axis];
    }
    for (const { track, from, to } of item.tracks) {
      track.to = to + delta[track.prop];
      if (typeof from === 'number') track.from = from + delta[track.prop];
    }
  }

  function nudge(dx, dy) {
    const items = moveTargets();
    if (!items.length) return;
    pushUndo();
    for (const item of items) moveTarget(item, dx, dy);
    renderAll();
    save();
  }

  /* ---------------- 左侧面板 ---------------- */
  let inspectorView = 'properties';
  let presetsView = false;
  let sceneSelection = null;
  let presetId = null;
  const inspectorTabs = [...document.querySelectorAll('[data-inspector]')];

  function openInspector(view) {
    if (view !== 'mods' && inspectorView === 'mods') closeFormulaInspector();
    if (view === 'loop' && !selectedLoopHost()) view = boardSelected ? 'board' : 'properties';
    if (inspectorView !== view) document.querySelector('.inspector-body').scrollTop = 0;
    if (view === 'loop' && selectedLoopHost() !== editedLoop) loadLoopInspector();
    inspectorView = view;
    for (const tab of inspectorTabs) {
      const active = tab.dataset.inspector === view;
      tab.setAttribute('aria-pressed', String(active || (view === 'board' && tab.dataset.inspector === 'properties')));
      $(tab.getAttribute('aria-controls')).hidden = !active;
    }
    $('inspect-board').hidden = view !== 'board';

  }
  function selectBoardInspector(view) {
    boardSelected = true;
    selected.clear();
    twSel = null;
    resetTweenSubtracksOnSelection();
    openInspector(view);
    renderAll();
  }
  for (const tab of inspectorTabs) {
    tab.addEventListener('click', function () {
      openInspector(boardSelected && tab.dataset.inspector === 'properties' ? 'board' : tab.dataset.inspector);
    });
  }
  $('scene-board').addEventListener('click', function () { selectBoardInspector('board'); });
  function selectCameraInspector() {
    boardSelected = false;
    twSel = modSel = null;
    selectSingle('camera');
    openInspector('properties');
    renderAll();
    document.querySelector('.inspector-body').scrollTop = 0;
  }
  $('scene-camera').addEventListener('click', selectCameraInspector);
  /* 灵魂按钮：选中当前灵魂（位置缓动在灵魂轨下方的缓动子轨里编辑），没有灵魂时用默认红色灵魂 */
  $('scene-soul').addEventListener('click', function () {
    const seeded = soulAtTime(curTime) === fallbackSoul && ensureDefaultSoul();
    let b = soulAtTime(curTime);
    if (b === fallbackSoul) {
      const souls = state.bones.filter(function (x) { return soulKinds.includes(x.kind); })
        .sort(function (x, z) { return x.time - z.time; });
      b = souls.find(function (x) { return x.time >= curTime; }) || souls[souls.length - 1];
      if (!b) return;
      if (curTime < b.time || soulAtTime(curTime) !== b) seek(b.time);
    }
    selected = new Set(b === fallbackSoul ? [] : [b.emissionRoot ?? b.id]);
    boardSelected = false;
    twSel = null;
    openInspector('properties');
    renderAll();
    if (seeded) save();
  });
  $('soul-color').onchange = event => {
    const b = primaryBone(), kind = event.target.value;
    if (!b || !soulKinds.includes(b.kind) || !soulKinds.includes(kind) || b.kind === kind) return;
    pushUndo();
    if (playing) setPlaying(false);
    b.kind = kind;
    for (const [key, field] of Object.entries(boneMode(b).definition.parameters)) {
      if (field.default !== undefined) b[key] ??= field.default;
    }
    renderAll(); save();
  };
  $('scene-soul-vis').addEventListener('click', function () {
    pushUndo();
    state.soulHidden = !state.soulHidden;
    if (state.soulHidden) for (const name of ['snd_dong', 'snd_shoot', 'snd_ding']) stopGameEffect(name);
    renderAll();
    save();
  });

  function emitterLabel(emitter) {
    const fallback = (emitter.emitTemplate ? msg('模板 #') : msg('发射器 #')) + emitter.id;
    const name = emitter.name?.trim() || emitter.emitName?.trim();
    return name ? name + '（#' + emitter.id + '）' : fallback;
  }

  function defaultWorkspaceBoard(forPreset) {
    const board = structuredClone(DEFAULT_BOARD);
    if (forPreset) board.x = board.y = 0;
    return board;
  }

  function newPresetData(name = msg('预设 ') + (presetLibrary.length + 1)) {
    const board = defaultWorkspaceBoard(true);
    const preset = { id: nextId++, name, board, camera: defaultCamera(), bones: [], total: DEFAULT_TIMELINE_TOTAL };
    presetLibrary.push(preset);
    return preset;
  }

  function selectPreset(id) {
    state = presetLibrary.find((preset) => preset.id === id) || presetLibrary[0] || newPresetData();
    presetId = state.id;
    if (!state.camera) initializeCamera(state);
    selected = new Set();
    boardSelected = false;
    twSel = null;
    openInspector('properties');
  }

  function choosePreset(id) {
    if (presetsView) {
      if (playing) setPlaying(false);
      if (state.id !== id) twOpenState = {};
      selectPreset(id);
      curTime = 0;
      tlOffset = 0;
      abA = abB = null;
      clampTimelineToWorkspace();
    } else {
      presetId = id;
    }
  }

  function switchWorkspace(showPresets) {
    if (presetsView === showPresets) return;
    twOpenState = {};
    finishPlacement(null);
    if (playing) setPlaying(false);
    presetsView = showPresets;
    $('app').classList.toggle('presets', showPresets);
    $('tab-scene').setAttribute('aria-pressed', String(!showPresets));
    $('tab-presets').setAttribute('aria-pressed', String(showPresets));
    closePresetContextMenu();
    if (showPresets) {
      sceneSelection = { ids: [...selected], board: boardSelected, view: inspectorView, time: curTime,
        offset: tlOffset, a: abA, b: abB };
      selectPreset(presetId);
      curTime = 0;
      tlOffset = 0;
      abA = abB = null;
    } else {
      state = sceneState;
      selected = new Set(sceneSelection.ids.filter((id) => boneById(id)));
      boardSelected = sceneSelection.board;
      curTime = sceneSelection.time;
      tlOffset = sceneSelection.offset;
      abA = sceneSelection.a;
      abB = sceneSelection.b;
      twSel = null;
      openInspector(sceneSelection.view);
    }
    clampTimelineToWorkspace();
    resizeCanvas();
    renderAll();
    save();
  }

  function renderPresets() {
    const list = $('preset-list');
    const active = presetById(presetId) || presetLibrary[0];
    const signature = JSON.stringify(presetLibrary.map((p) => [p.id, p.name]));
    if (list.dataset.signature !== signature) {
      list.dataset.signature = signature;
      const buttons = presetLibrary.map((preset) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.presetId = preset.id;
        button.draggable = true;
        button.textContent = preset.name.trim() || msg('预设 #') + preset.id;
        button.title = msg('双击编辑预设');
        return button;
      });
      if (!buttons.length) {
        const empty = document.createElement('p');
        empty.className = 'hint';
        empty.textContent = msg('尚无预设。');
        buttons.push(empty);
      }
      list.replaceChildren(...buttons);
    }
    for (const button of list.querySelectorAll('[data-preset-id]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.presetId) === active?.id));
    }
    $('quick-save').title = (presetsView ? msg('保存预设') : msg('保存项目 JSON')) + ' · Ctrl+S';
    $('preset-name').disabled = $('preset-group').disabled = !active;
    $('preset-export').disabled = !active;
    setVal('preset-name', active?.name ?? '');
    setVal('preset-group', active ? presetGroup(active) : '');
  }

  /* 预设分组名（旧数据没有 group 字段时视为未分组） */
  function presetGroup(preset) {
    return (preset.group || '').trim();
  }

  /* 删除预设：删的是当前预设时切换到剩余第一个（没有则新建一个空预设） */
  function deletePreset(id) {
    const preset = presetLibrary.find((item) => item.id === id);
    if (!preset) return;
    const label = preset.name.trim() || msg('预设 #') + preset.id;
    const localIds = new Set(preset.bones.map((bone) => bone.id));
    const instances = [...objectTemplates(sceneState.bones)].filter(bone => bone.kind === 'presetInstance' && bone.presetId === id);
    if (instances.length) {
      alert(msg('此预设仍被场景中的预设对象引用。请先删除这些实例。'));
      return;
    }
    const outside = [sceneState, ...presetLibrary].filter(workspace => workspace !== preset).flatMap(workspace => workspace.bones);
    const refs = [...objectTemplates(outside)].filter(emitter => isEmitter(emitter) &&
      (presetTargetId(emitter.emitTarget) === id || localIds.has(emitterTargetId(emitter.emitTarget))));
    if (refs.length) {
      alert(msg('此预设仍被 ') + refs.map(emitterLabel).join('、') + msg(' 引用。请先更改它们的发射对象。'));
      return;
    }
    if (!confirm(msg('删除预设「{name}」？').replace('{name}', () => label))) return;
    if (playing) setPlaying(false);
    pushUndo();
    presetLibrary = presetLibrary.filter((item) => item.id !== id);
    if (presetsView && state === preset) {
      selectPreset(presetLibrary[0]?.id);
      curTime = 0;
    }
    renderAll();
    save();
  }

  /* 重命名预设 */
  function renamePreset(id) {
    const preset = presetLibrary.find((item) => item.id === id);
    if (!preset) return;
    const name = prompt(msg('重命名预设'), preset.name);
    if (name == null) return;
    pushUndo();
    preset.name = name.trim();
    renderAll();
    save();
  }

  /* 重命名分组：把该分组下所有预设的 group 改成新名字（改成已有分组名即为合并） */
  function renamePresetGroup(group) {
    const name = prompt(msg('重命名分组「{name}」').replace('{name}', () => group), group);
    if (name == null) return;
    const next = name.trim();
    pushUndo();
    for (const preset of presetLibrary) {
      if (presetGroup(preset) === group) preset.group = next;
    }
    renderAll();
    save();
  }

  /* 预设管理弹窗：按分组列出预设，支持选择、重命名、删除和分组重命名 */
  function renderPresetManager() {
    const list = $('preset-manager-list');
    list.replaceChildren();
    if (!presetLibrary.length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = msg('尚无预设。');
      list.appendChild(empty);
      return;
    }
    const groups = new Map();
    for (const preset of presetLibrary) {
      const group = presetGroup(preset);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(preset);
    }
    for (const group of [''].concat([...groups.keys()].filter((key) => key))) {
      const items = groups.get(group);
      if (!items) continue;
      const head = document.createElement('div');
      head.className = 'preset-group-head';
      const title = document.createElement('span');
      title.textContent = group || msg('未分组');
      head.appendChild(title);
      if (group) {
        const rename = document.createElement('button');
        rename.type = 'button';
        rename.dataset.group = group;
        rename.textContent = msg('重命名分组');
        head.appendChild(rename);
      }
      list.appendChild(head);
      for (const preset of items) {
        const row = document.createElement('div');
        row.className = 'preset-row';
        const pick = document.createElement('button');
        pick.type = 'button';
        pick.dataset.pickPreset = preset.id;
        pick.textContent = preset.name.trim() || msg('预设 #') + preset.id;
        const rename = document.createElement('button');
        rename.type = 'button';
        rename.dataset.renamePreset = preset.id;
        rename.title = msg('重命名预设');
        rename.textContent = '✎';
        const del = document.createElement('button');
        del.type = 'button';
        del.dataset.delPreset = preset.id;
        del.title = msg('删除预设');
        del.textContent = '×';
        row.append(pick, rename, del);
        list.appendChild(row);
      }
    }
  }

  const presetContextMenu = $('preset-context-menu');
  let presetContextSource = null;

  function closePresetContextMenu(restoreFocus = false) {
    presetContextMenu.hidden = true;
    if (restoreFocus) presetContextSource?.focus({ preventScroll: true });
    presetContextSource = null;
  }

  function openPresetContextMenu(source, x, y) {
    presetContextSource = source;
    presetContextMenu.hidden = false;
    presetContextMenu.style.left = clamp(x, 4, window.innerWidth - presetContextMenu.offsetWidth - 4) + 'px';
    presetContextMenu.style.top = clamp(y, 4, window.innerHeight - presetContextMenu.offsetHeight - 4) + 'px';
    $('preset-context-edit').focus({ preventScroll: true });
  }

  $('preset-list').addEventListener('contextmenu', (e) => {
    const item = e.target.closest('[data-preset-id]');
    if (presetsView || !item) return;
    e.preventDefault();
    openPresetContextMenu(item, e.clientX, e.clientY);
  });
  $('preset-list').addEventListener('keydown', (e) => {
    const item = e.target.closest('[data-preset-id]');
    if (presetsView || !item || !(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) return;
    e.preventDefault();
    const rect = item.getBoundingClientRect();
    openPresetContextMenu(item, rect.left, rect.bottom);
  });
  function editPreset(id) {
    if (!presetById(id)) return;
    choosePreset(id);
    if (presetsView) renderAll();
    else switchWorkspace(true);
    $('tab-presets').focus({ preventScroll: true });
  }

  $('preset-context-edit').addEventListener('click', () => {
    const id = Number(presetContextSource?.dataset.presetId);
    closePresetContextMenu();
    editPreset(id);
  });
  presetContextMenu.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    closePresetContextMenu(true);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!presetContextMenu.hidden && !presetContextMenu.contains(e.target)) closePresetContextMenu();
  });
  window.addEventListener('resize', () => closePresetContextMenu());
  $('tab-scene').addEventListener('click', () => switchWorkspace(false));
  $('tab-presets').addEventListener('click', () => switchWorkspace(true));
  $('preset-list').addEventListener('click', function (e) {
    const item = e.target.closest('[data-preset-id]');
    if (!item) return;
    choosePreset(Number(item.dataset.presetId));
    renderAll();
    this.querySelector('[aria-pressed="true"]')?.focus();
  });
  $('preset-list').addEventListener('dblclick', (e) => {
    const item = e.target.closest('[data-preset-id]');
    if (item) editPreset(Number(item.dataset.presetId));
  });
  $('preset-list').addEventListener('dragstart', function (e) {
    const item = e.target.closest('[data-preset-id]');
    if (!item || !e.dataTransfer) return;
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData(presetDragType, item.dataset.presetId);
  });
  function addPreset() {
    pushUndo();
    const preset = newPresetData();
    choosePreset(preset.id);
    if (!presetsView) switchWorkspace(true);
    renderAll();
    save();
  }
  $('preset-add').addEventListener('click', addPreset);
  $('preset-manage').addEventListener('click', function () {
    renderPresetManager();
    $('preset-manager').showModal();
  });

  $('preset-manager-list').addEventListener('click', function (e) {
    const groupButton = e.target.closest('[data-group]');
    if (groupButton) {
      renamePresetGroup(groupButton.dataset.group);
      renderPresetManager();
      return;
    }
    const delButton = e.target.closest('[data-del-preset]');
    if (delButton) {
      deletePreset(Number(delButton.dataset.delPreset));
      renderPresetManager();
      return;
    }
    const renameButton = e.target.closest('[data-rename-preset]');
    if (renameButton) {
      renamePreset(Number(renameButton.dataset.renamePreset));
      renderPresetManager();
      return;
    }
    const pick = e.target.closest('[data-pick-preset]');
    if (!pick) return;
    choosePreset(Number(pick.dataset.pickPreset));
    renderAll();
    save();
    $('preset-manager').close();
  });

  function translateWorkspaceBone(bone, x, y) {
    bone.x += x;
    bone.y += y;
    if (bone.follow && !bone.follow_board && !bone.follow_target) {
      bone.follow_x = (bone.follow_x || 0) + x;
      bone.follow_y = (bone.follow_y || 0) + y;
    }
    shiftTw(bone, 'x', x);
    shiftTw(bone, 'y', y);
    if (bone.emitAnchor) {
      bone.emitAnchor.x += x;
      bone.emitAnchor.y += y;
    }
    for (const override of Object.values(bone.emitOverrides || {})) {
      if (override.local || override.kind === 'emitter') continue;
      shiftTw(override, 'x', x);
      shiftTw(override, 'y', y);
    }
  }

  function placePresetInstance(preset, position, time = Math.round(curTime)) {
    if (!preset?.bones.length) return;
    if (presetsView) return;
    try {
      presetParameters.resolve(preset);
    } catch (error) { $('preset-message').textContent = error.message; return; }
    $('preset-message').textContent = '';
    pushUndo();
    if (playing) setPlaying(false);
    const instance = makeBone(position.x, position.y, 'presetInstance', nextId++);
    instance.presetId = preset.id;
    instance.angle = normAngle($('preset-place-angle').valueAsNumber || 0);
    instance.mirrorX = +$('preset-place-mirror-x').checked;
    instance.mirrorY = +$('preset-place-mirror-y').checked;
    instance.time = clamp(time, 0, timelineTotal());
    state.bones.push(instance);
    selected = new Set([instance.id]);
    boardSelected = false;
    curTime = instance.time;
    openInspector('properties');
    renderAll();
    save();
  }

  function registerPresetInstanceDrop(zone, placement) {
    zone.addEventListener('dragover', (e) => {
      if (presetsView || !e.dataTransfer?.types.includes(presetDragType)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      zone.classList.add('resource-drop');
    });
    zone.addEventListener('drop', (e) => {
      if (presetsView || !e.dataTransfer?.types.includes(presetDragType)) return;
      e.preventDefault();
      const preset = presetById(Number(e.dataTransfer.getData(presetDragType)));
      const { position, time } = placement(e);
      canvasSnap = zone === cv && e.ctrlKey;
      try { placePresetInstance(preset, position, time); }
      finally { canvasSnap = false; }
    });
  }
  registerPresetInstanceDrop(cv, (e) => ({ position: toGame(e) }));
  registerPresetInstanceDrop($('tl-scroll'), (e) => ({ position: state.board, time: tlTimeAt(tlPoint(e).x, tlMetrics()) }));
  $('preset-name').addEventListener('focus', pushUndo);
  $('preset-name').addEventListener('input', function () {
    const preset = presetById(presetId) || presetLibrary[0];
    if (!preset) return;
    preset.name = this.value;
    renderAll();
    save();
  });

  /* 所属分组：获得焦点时显示当前预设的分组，输入即写入预设对象 */
  $('preset-group').addEventListener('focus', function () {
    const preset = presetById(presetId) || presetLibrary[0];
    if (!preset) return;
    pushUndo();
    this.value = presetGroup(preset);
  });
  $('preset-group').addEventListener('input', function () {
    const preset = presetById(presetId) || presetLibrary[0];
    if (!preset) return;
    preset.group = this.value;
    save();
  });
  $('preset-group').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); this.blur(); }
  });

  const presetFileFormat = 'animora-emitter-preset';

  function presetChain(root, findEmitter) {
    const chain = [];
    const seen = new Set();
    let emitter = root;
    while (emitter && isEmitter(emitter) && !seen.has(emitter.id)) {
      chain.push(emitter);
      seen.add(emitter.id);
      const targetId = emitterTargetId(emitter.emitTarget);
      if (targetId === null && Object.hasOwn(BONE_MODES, emitter.emitTarget)) return chain;
      emitter = findEmitter(targetId);
    }
    throw new Error(msg('发射对象有缺失或循环引用。'));
  }

  function parsePresetFile(data, project = false) {
    readBoardSchema(data);
    const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
    const isIntegerIn = (value, min, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(value) && value >= min && value <= max;
    const invalid = () => { throw new Error(project ? msg('项目包含无效的战斗框、对象、缓动或引用。') : msg('预设文件格式无效。')); };
    function readObjectMetadata(bone, entry) {
      if (entry.presetValues !== undefined) {
        if (bone.kind !== 'presetInstance' || !isObject(entry.presetValues) ||
            Object.keys(entry.presetValues).length > 64 || !Object.entries(entry.presetValues).every(([key, value]) =>
              /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key) && Number.isFinite(value))) invalid();
        bone.presetValues = { ...entry.presetValues };
      }
      if (bone.kind === 'attack') {
        if (!project || entry.parentBinding || entry.repeatEffect || entry.timelineCut != null) invalid();
        bone.attack = readAttack(entry.attack);
        attackPlan(bone);
      }
      if (typeof entry.name === 'string') bone.name = entry.name;
      if (entry.parentBinding !== undefined) {
        const binding = entry.parentBinding;
        if (!isObject(binding) || (!isSceneParent(binding.id) && !isIntegerIn(binding.id, 1)) || !isIntegerIn(binding.at, 0) ||
            !isObject(binding.pose) || !['x', 'y', 'angle'].every(key => Number.isFinite(binding.pose[key])) ||
            !Number.isSafeInteger(binding.offset)) invalid();
        bone.parentBinding = structuredClone(binding);
      }
      if (entry.repeatEffect !== undefined) {
        const effect = entry.repeatEffect;
        if (effect?.sequence) {
          if (!sequenceKinds.includes(bone.kind) || entry.parentBinding || entry.follow_target > 0) invalid();
          const sequence = effect.sequence;
          compileSequence(bone, sequence, sequenceApi);
          bone.repeatEffect = { sequence: structuredClone(sequence), loopCount: sequence.count * sequence.waves };
        } else {
          if (!canRepeatObject(bone) || !isObject(effect) || !isIntegerIn(effect.loopCount, 1, EMISSION_LIMIT)) invalid();
          try {
            const loopExpr = readLoopExpressions(effect.loopExpr);
            bone.repeatEffect = { loopCount: effect.loopCount, loopExpr, loopPattern: loopPatternData(effect.loopPattern) };
            validateLoop({ ...bone.repeatEffect, loopTemplate: bone });
          } catch { invalid(); }
        }
      }
      if (bone.kind === 'loop') {
        try { bone.loopPattern = loopPatternData(entry.loopPattern); } catch { invalid(); }
      }
      if (bone.kind === 'loop' && entry.loopTemplate !== undefined) {
        if (!isObject(entry.loopTemplate) || !isIntegerIn(entry.loopCount, 1, EMISSION_LIMIT)) invalid();
        const template = readBone({ ...entry.loopTemplate, id: 1 });
        delete template.id;
        bone.loopTemplate = template;
        bone.loopCount = entry.loopCount;
        bone.loopExpr = readLoopExpressions(entry.loopExpr);
        try { validateLoop(bone); } catch { invalid(); }
      }
      for (const flag of ['hidden', 'solo']) {
        if (typeof entry[flag] === 'boolean') bone[flag] = entry[flag];
      }
      if (entry.timelineCut !== undefined) {
        if (!isIntegerIn(entry.timelineCut, 1)) invalid();
        bone.timelineCut = entry.timelineCut;
      }
      if (entry.soulCueOffsets !== undefined) {
        if (!isObject(entry.soulCueOffsets) || !Object.entries(entry.soulCueOffsets).every(([path, offset]) =>
          /^\d+(\.\d+)*$/.test(path) && Number.isSafeInteger(offset))) invalid();
        bone.soulCueOffsets = { ...entry.soulCueOffsets };
      }
      if (entry.suppressedSoulCues !== undefined) {
        const paths = entry.suppressedSoulCues;
        if (!Array.isArray(paths) || !paths.every(path => typeof path === 'string' && /^\d+(\.\d+)*$/.test(path))) invalid();
        bone.suppressedSoulCues = [...new Set(paths)];
      }
      if (bone.kind === 'audio' && entry.audioIn !== undefined) {
        if (!isIntegerIn(entry.audioIn, 0)) invalid();
        bone.audioIn = entry.audioIn;
      }
      if (bone.kind === 'bullet' || isMediaObject(bone)) {
        for (const key of ['assetId', 'assetName', 'gmlAsset']) {
          if (typeof entry[key] === 'string') bone[key] = entry[key];
        }
      }
      if (Number.isFinite(entry.direction)) bone.direction = normAngle(entry.direction);
      if (typeof entry.path_function === 'string' && supportsPath(bone)) bone.path_function = entry.path_function;
      if (isIntegerIn(entry.track, 0)) bone.track = entry.track;
      return bone;
    }
    if (data?.format !== presetFileFormat || ![1, 2].includes(data.version)) invalid();

    function readTweens(tweens, props) {
      if (!Array.isArray(tweens)) invalid();
      return tweens.map((t) => {
        if (!isObject(t) || !props.includes(t.prop) || !Number.isFinite(t.to) ||
          (t.from !== undefined && !Number.isFinite(t.from)) || !isIntegerIn(t.dur, 1) ||
          !isIntegerIn(t.delay, 0) || !TWQ_TYPES.includes(t.type) || !TWQ_EASES.includes(t.ease)) invalid();
        const { prop, from, to, dur, delay, type, ease } = t;
        const tween = { prop, from, to, dur, delay, type, ease };
        if (type === 'POINTS' && (!validPoints(t.points) || t.smooth !== undefined && typeof t.smooth !== 'boolean')) invalid();
        return Object.assign(tween, curveData(t));
      });
    }

    const importedParameterProps = entry => presetAnimation.props(entry, data.workspaces?.find(w => w.id === entry.presetId)?.customParameters || [])
      .map(([key]) => key);
    const emitterProps = boneTweenProps({ kind: 'emitter' }).map(([key]) => key);
    function readBone(entry) {
      if (!isObject(entry) || !isIntegerIn(entry.id, 1) ||
        !['x', 'y', 'angle', 'rotate', 'hspeed', 'vspeed'].every((key) => Number.isFinite(entry[key])) ||
        !isIntegerIn(entry.time, 0) || !isIntegerIn(entry.duration, Number.MIN_SAFE_INTEGER)) invalid();
      if (entry.emitTarget === 'attack' || entry.loopTemplate?.kind === 'attack' || entry.loopTemplate?.repeatEffect?.sequence) invalid();
      if (entry.kind !== 'emitter') {
        if (!Object.hasOwn(BONE_MODES, entry.kind)) invalid();
        const bone = makeBone(entry.x, entry.y, entry.kind, entry.id);
        if (entry.kind === 'presetInstance' && !isIntegerIn(entry.presetId, 1)) invalid();
        const { definition } = boneMode(bone);
        if (entry.kind === 'camera') Object.assign(bone, cameraPoseData(entry));
        for (const key of [...Object.keys(definition.parameters), 'gapCenterOffset']) {
          const value = entry[key];
          if (value === undefined) continue;
          if (!Number.isFinite(value) && typeof value !== 'boolean') invalid();
          bone[key] = value;
        }
        if (entry.kind === 'presetInstance' && ['mirrorX', 'mirrorY'].some(key =>
          entry[key] !== undefined && ![0, 1, false, true].includes(entry[key]))) invalid();
        Object.assign(bone, { x: entry.x, y: entry.y, time: entry.time, duration: entry.duration });
        if (isBoardLayer(bone) && (!isIntegerIn(bone.boardShape,0,layerShapes.length-1) ||
            !isIntegerIn(bone.sides,3,32) || !Number.isFinite(bone.boardDepth) || bone.duration < -1 ||
            ['radiusX','radiusY','corner'].some(k=>!Number.isFinite(bone[k]) || bone[k]<1))) invalid();
        if (isBoardLayer(bone) && entry.polygonPoints !== undefined) {
          if (layerShape(bone) !== 'polygon' || !validPolygon(entry.polygonPoints, bone.sides)) invalid();
          bone.polygonPoints = entry.polygonPoints;
        }
        const props = entry.kind === 'presetInstance' ? importedParameterProps(entry) : definition.tweenable;
        bone.tws = readTweens(entry.tws, props).map(t => entry.kind === 'presetInstance' ? t : normalizeCustom(bone, t));
        if (entry.mods) bone.mods = normalizedMods(entry, [...modHostProps(bone), ...(entry.kind === 'presetInstance' ? props : [])]);
        for (const [key, props] of [['savedLengthTweens', PAIR_LENGTH_KEYS], ['savedGapTweens', ['gapPosition']]]) {
          if (entry[key] !== undefined) bone[key] = readTweens(entry[key], props);
        }
        return readObjectMetadata(bone, entry);
      }
      if (!isIntegerIn(entry.duration, -1) || !isIntegerIn(entry.emitInterval, 1) ||
        (entry.emitCount !== -1 && !isIntegerIn(entry.emitCount, 1, EMISSION_LIMIT)) || !isIntegerIn(entry.emitOffset, 0) ||
        (entry.emitPhase !== undefined && !isIntegerIn(entry.emitPhase, 0, entry.emitInterval - 1)) ||
        typeof entry.emitTarget !== 'string') invalid();
      const emitter = makeBone(entry.x, entry.y, 'emitter', entry.id);
      for (const key of ['x', 'y', 'time', 'emitTarget', ...emitterOverrideKeys]) emitter[key] = entry[key];
      if (typeof entry.emitName === 'string') emitter.emitName = entry.emitName.slice(0, 60);
      const anchor = entry.emitAnchor;
      if (isObject(anchor) && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) {
        emitter.emitAnchor = { x: anchor.x, y: anchor.y };
      } else if (entry.emitTemplate) {
        emitter.emitAnchor = { x: entry.x, y: entry.y };
      }
      emitter.emitTemplate = entry.emitTemplate === true;
      emitter.tws = readTweens(entry.tws, emitterProps).map(t => normalizeCustom(emitter, t));
      if (entry.mods) emitter.mods = normalizedMods(entry, modHostProps(emitter));
      if (entry.emitOverrides !== undefined) {
        if (!isObject(entry.emitOverrides)) invalid();
        emitter.emitOverrides = Object.fromEntries(Object.entries(entry.emitOverrides).map(([path, override]) => {
          if (!/^\d+(\.\d+)*$/.test(path) || !isObject(override) || !isObject(override.values)) invalid();
          const { kind, values } = override;
          const mode = Object.hasOwn(BONE_MODES, kind) ? BONE_MODES[kind] : null;
          if (kind !== 'emitter' && !mode) invalid();
          const allowedKeys = kind === 'emitter' ? ['x', 'y', ...emitterOverrideKeys] : Object.keys(mode.definition.parameters);
          if (!Object.entries(values).every(([key, value]) =>
            allowedKeys.includes(key) && (Number.isFinite(value) || typeof value === 'boolean'))) invalid();
          if (kind === 'emitter') {
            for (const [key, min, max] of [['duration', -1], ['emitInterval', 1], ['emitCount', 1, EMISSION_LIMIT],
              ['emitOffset', 0], ['emitPhase', 0]]) {
              if (key === 'emitCount' && values[key] === -1) continue;
              if (values[key] !== undefined && !isIntegerIn(values[key], min, max)) invalid();
            }
          }
          const props = kind === 'emitter' ? emitterProps : mode.definition.tweenable;
          return [path, { kind, values, tws: readTweens(override.tws ?? [], props), local: override.local === true }];
        }));
      }
      return readObjectMetadata(emitter, entry);
    }

    const boardDefault = defaultWorkspaceBoard(true);
    if (data.version === 1) {
      if (!Array.isArray(data.emitters) || !data.emitters.length) invalid();
      const emitters = data.emitters.map(readBone);
      const byId = new Map(emitters.map((emitter) => [emitter.id, emitter]));
      if (byId.size !== emitters.length) invalid();
      const chain = presetChain(emitters[0], (id) => byId.get(id));
      if (chain.length !== emitters.length) invalid();
      chain.forEach((emitter, index) => {
        emitter.emitTemplate = index !== 0;
        translateWorkspaceBone(emitter, -DEFAULT_BOARD.x, -DEFAULT_BOARD.y);
      });
      return [{ id: 0, name: chain[0].emitName || msg('发射器预设'), board: boardDefault,
        camera: defaultCamera(), bones: chain }];
    }

    if (!Array.isArray(data.workspaces) || !data.workspaces.length ||
      !Array.isArray(data.dependencies)) invalid();
    const workspaces = data.workspaces.map((entry, index) => {
      if (index && Array.isArray(entry?.bones) && entry.bones.some(b => b?.kind === 'attack')) invalid();
      if (!isObject(entry) || !isIntegerIn(entry.id, project ? 0 : 1) || typeof entry.name !== 'string' ||
        !Array.isArray(entry.bones) || !isObject(entry.board)) invalid();
      const board = { ...boardDefault };
      for (const key of BOARD_PROPS) {
        const value = key === 'angle' ? entry.board.angle ?? 0 : entry.board[key];
        if (!Number.isFinite(value) || (!['x', 'y', 'angle'].includes(key) && value < 10)) invalid();
        board[key] = value;
      }
      Object.assign(board, readShapes(entry.board, invalid));
      board.tws = readTweens(entry.board.tws, BOARD_PROPS).map(t => normalizeCustom(board, t, true));
      if (entry.board.mods) board.mods = normalizedMods(entry.board, [...BOARD_PROPS, 'corner', 'sides']);
      if (entry.total !== undefined && !isIntegerIn(entry.total, 10, 60000)) invalid();
      const workspace = { id: entry.id, name: entry.name.slice(0, 60), board,
        bones: entry.bones.map(readBone), total: entry.total ?? DEFAULT_TIMELINE_TOTAL,
        soulHidden: entry.soulHidden === true, trackNames: readTrackNames(entry.trackNames), ...timelineAnnotations(entry) };
      if (entry.customParameters !== undefined || entry.parameterBindings !== undefined) {
        workspace.customParameters = presetParameters.definitions(entry.customParameters);
        workspace.parameterBindings = presetParameters.bindingData({ parameterBindings: entry.parameterBindings });
        // Keep invalidated associations editable when reopening a project or a saved preset.
      }
      let camera = null;
      if (entry.camera !== undefined) {
        if (!isObject(entry.camera)) invalid();
        camera = defaultCamera();
        Object.assign(camera, cameraPoseData(entry.camera));
        camera.target = entry.camera.target;
        camera.movable = entry.camera.movable !== false;
        if (entry.camera.tws !== undefined && !Array.isArray(entry.camera.tws)) invalid();
        camera.tws = readTweens(cameraTracks(entry.camera.tws), boneDefinitions.camera.tweenable);
        if (entry.camera.mods) camera.mods = normalizedMods({ mods: cameraTracks(entry.camera.mods) }, modHostProps(camera));
        if (Array.isArray(entry.camera.cues)) {
          camera.cues = entry.camera.cues.map(cue => {
            if (!isObject(cue) || !isIntegerIn(cue.time, 0)) invalid();
            return { kind: 'camera', time: cue.time, ...cameraPoseData(cue) };
          });
        }
      }
      initializeCamera(workspace, camera);
      if (typeof entry.group === 'string') workspace.group = entry.group;
      if (typeof entry.diskSourceKey === 'string') workspace.diskSourceKey = entry.diskSourceKey;
      return workspace;
    });
    workspaces[0].bones.push(...data.dependencies.map((entry) => {
      const emitter = readBone(entry);
      if (!isEmitter(emitter)) invalid();
      emitter.emitTemplate = true;
      return emitter;
    }));
    const ids = new Set(workspaces.map((workspace) => workspace.id));
    const allBones = workspaces.flatMap((workspace) => workspace.bones);
    const boneIds = new Set(allBones.map((bone) => bone.id));
    if (ids.size !== workspaces.length || boneIds.size !== allBones.length) invalid();
    const emitters = new Map(allBones.filter(isEmitter).map((bone) => [bone.id, bone]));
    const byWorkspace = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
    for (const workspace of workspaces) {
      const objects = new Map(workspace.bones.map(bone => [bone.id, bone]));
      for (const bone of workspace.bones) {
        if (bone.parentBinding) {
          if (!canBindObject(bone) || (bone.kind === 'audio' && isSceneParent(bone.parentBinding.id))) invalid();
          const path = new Set([bone.id]);
          for (let relation = bone.parentBinding; relation; ) {
            if (isSceneParent(relation.id)) break;
            const parent = objects.get(relation.id);
            if (!canBindObject(bone) || !canBindObject(parent) || path.has(parent.id)) invalid();
            path.add(parent.id);
            relation = parent.parentBinding;
          }
        }
        if (bone.kind === 'presetInstance' && (!project || workspace.id !== 0 || !byWorkspace.has(bone.presetId))) invalid();
      }
    }
    for (const bone of objectTemplates(allBones)) {
      if (bone.kind === 'presetInstance' && !byWorkspace.has(bone.presetId)) invalid();
      if (!isEmitter(bone)) continue;
      const emitter = bone;
      const target = emitter.emitTarget;
      if (!Object.hasOwn(BONE_MODES, target) &&
        !emitters.has(emitterTargetId(target)) && !byWorkspace.has(presetTargetId(target))) invalid();
      if (wouldCycle(emitter, target, emitters, (id) => byWorkspace.get(id))) invalid();
    }
    return workspaces;
  }

  function presetFileData(preset) {
    const workspaces = new Set([preset]);
    const dependencies = new Set();
    const owners = new Map(presetLibrary.flatMap((preset) => preset.bones
      .filter(isEmitter).map((emitter) => [emitter.id, preset])));
    const project = new Map(projectEmitters().map((emitter) => [emitter.id, emitter]));
    const pending = [...objectTemplates(preset.bones)].filter(isEmitter);
    const checked = new Set();
    while (pending.length) {
      const emitter = pending.pop();
      if (checked.has(emitter)) continue;
      checked.add(emitter);
      const target = emitter.emitTarget;
      if (wouldCycle(emitter, target, project)) throw new Error(msg('发射对象存在循环引用。'));
      if (Object.hasOwn(BONE_MODES, target)) continue;
      const child = project.get(emitterTargetId(target));
      const preset = presetById(presetTargetId(target)) || owners.get(child?.id);
      if (preset) {
        if (workspaces.has(preset)) continue;
        workspaces.add(preset);
        pending.push(...[...objectTemplates(preset.bones)].filter(isEmitter));
      } else if (child) {
        dependencies.add(child);
        pending.push(child);
      } else {
        throw new Error(msg('发射对象已删除，无法打包预设。'));
      }
    }
    return { format: presetFileFormat, version: 2, workspaces: [...workspaces], dependencies: [...dependencies] };
  }

  function presetFilename(preset) {
    const name = preset.name.trim().replace(/[\\/:*?"<>|]/g, '') || msg('预设');
    return name.toLowerCase().endsWith('.json') ? name : name + '.json';
  }

  async function savePreset() {
    const preset = presetById(presetId) || presetLibrary[0];
    if (!preset) return;
    const message = $('preset-message');
    try {
      const data = presetFileData(preset);
      message.textContent = await saveLibraryFile('presets', presetFilename(preset), data);
      notify(message.textContent);
      flashStage('save');
      playEditorSound('snd_save.wav');
    } catch (error) {
      message.textContent = error.message;
      notify(error.message, true);
    }
  }
  async function exportPreset() {
    const preset = presetById(presetId) || presetLibrary[0];
    if (!preset) return;
    const message = $('preset-message');
    try {
      const data = presetFileData(preset), name = presetFilename(preset);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      if (desktop.available) {
        if (!await desktop.exportFile(name, blob)) return;
      } else {
        await downloadFile(blob, name);
      }
      message.textContent = msg('已导出 ') + name;
      notify(message.textContent);
    } catch (error) {
      message.textContent = msg('导出失败 · ') + error.message;
      notify(message.textContent, true);
    }
  }

  function addImportedPresets(workspaces) {
    const workspaceIds = new Map(workspaces.map((workspace) => [workspace.id, nextId++]));
    const bones = workspaces.flatMap((workspace) => workspace.bones);
    const newIds = new Map(bones.map((bone) => [bone.id, nextId++]));
    for (const bone of bones) {
      bone.id = newIds.get(bone.id);
      if (bone.follow_target > 0) bone.follow_target = newIds.get(bone.follow_target) ?? 0;
      if (bone.parentBinding && !isSceneParent(bone.parentBinding.id)) {
        bone.parentBinding.id = newIds.get(bone.parentBinding.id);
      }
    }
    for (const bone of objectTemplates(bones)) {
      if (bone.kind === 'presetInstance') bone.presetId = workspaceIds.get(bone.presetId);
      if (!isEmitter(bone)) continue;
      const target = emitterTargetId(bone.emitTarget);
      const preset = presetTargetId(bone.emitTarget);
      if (target !== null) bone.emitTarget = 'emitter:' + newIds.get(target);
      if (preset !== null) bone.emitTarget = 'preset:' + workspaceIds.get(preset);
    }
    for (const workspace of workspaces) {
      workspace.id = workspaceIds.get(workspace.id);
      for (const binding of workspace.parameterBindings || []) {
        if (binding.objectId !== '*') binding.objectId = newIds.get(binding.objectId);
        binding.expr = binding.expr.replace(/\bb(\d+)\./g, (ref, id) =>
          newIds.has(Number(id)) ? 'b' + newIds.get(Number(id)) + '.' : ref);
      }
      if (Number.isSafeInteger(workspace.camera?.target)) workspace.camera.target = newIds.get(workspace.camera.target) ?? '';
      for (const host of [workspace.board, ...workspace.bones]) {
        for (const mod of host.mods || []) {
          if (mod.kind !== 'formula') continue;
          mod.expr = mod.expr.replace(/\bb(\d+)\./g, (ref, id) =>
            newIds.has(Number(id)) ? 'b' + newIds.get(Number(id)) + '.' : ref);
        }
      }
    }
    presetLibrary.push(...workspaces);
    return workspaces[0].id;
  }
  $('preset-open').addEventListener('click', () => $('preset-file').click());
  $('preset-export').addEventListener('click', exportPreset);
  $('preset-file').addEventListener('change', async function () {
    const file = this.files[0];
    this.value = '';
    if (!file) return;
    const message = $('preset-message');
    try {
      const workspaces = parsePresetFile(JSON.parse(await file.text()));
      pushUndo();
      const importedId = addImportedPresets(workspaces);
      choosePreset(importedId);

      renderAll();
      save();
      message.textContent = msg('已载入预设。');
    } catch (error) {
      message.textContent = error instanceof SyntaxError ? msg('无法读取预设 JSON。') : error.message;
    }
  });

  const propsEl = $('props');
  const inputs = {
    time: $('i-time'), x: $('i-x'), y: $('i-y'), length: $('i-length'),
    angle: $('i-angle'), rotate: $('i-rotate'), duration: $('i-duration'),
    hspeed: $('i-hspeed'), vspeed: $('i-vspeed'),
    type: $('i-type'), out: $('i-out'), auto: $('i-auto')
  };

  function syncEmitterFields(b) {
    const show = !!b && isEmitter(b);
    $('emitter-fields').hidden = !show;
    propsEl.classList.toggle('emitter-inspector', show);
    if (!show) { setEmitterGridOpen(false); return; }
    const interval = $('emitter-interval');
    const phase = $('emitter-phase');
    configureTimeInput(interval, b.emitInterval, b.time, 1);
    configureTimeInput(phase, emissionPhase(b), b.time, 0, b.emitInterval - 1);
    interval.parentElement.firstChild.nodeValue = msg('周期 a（') + timeUnitLabel() + '）';
    phase.parentElement.firstChild.nodeValue = msg('余数 b（') + timeUnitLabel() + '）';
    setVal('emitter-count', b.emitCount);
    $('emitter-unlimited').checked = b.emitCount === -1;
    $('emitter-to-end').checked = b.duration === -1;
    const target = $('emitter-target');
    const items = Object.entries(OBJECT_LABELS).filter(([kind]) =>
      !['emitter', 'texture', 'audio', 'camera', 'presetInstance', 'loop', 'parent', 'attack','boardAdd','boardCut'].includes(kind));
    const project = new Map(projectEmitters().map((emitter) => [emitter.id, emitter]));
    for (const other of state.bones) {
      if (!isEmitter(other) || other === b || wouldCycle(b, 'emitter:' + other.id, project)) continue;
      items.push(['emitter:' + other.id, emitterLabel(other)]);
    }
    for (const preset of presetLibrary) {
      const value = 'preset:' + preset.id;
      if (!preset.bones.length || wouldCycle(b, value, project)) continue;
      items.push([value, msg('预设 · ') + (preset.name || '#' + preset.id)]);
    }
    if (!items.some(([value]) => value === b.emitTarget)) {
      const child = project.get(emitterTargetId(b.emitTarget));
      items.push([b.emitTarget, child && !wouldCycle(b, b.emitTarget, project) ? emitterLabel(child) : msg('目标不可用')]);
    }
    const emitterTracks = new Map(objectTrackGroups(isEmitter).flatMap(([lane, bones]) =>
      bones.map(other => ['emitter:' + other.id, lane])));
    const signature = JSON.stringify([items, [...emitterTracks].map(([value, lane]) => [value, lane, trackLabel(lane)])]);
    if (target.dataset.options !== signature) {
      target.replaceChildren(...items.map(([value, label]) => new Option(label, value)));
      const folders = [msg('骨头'), msg('发射器'), msg('灵魂'), msg('预设弹幕')].map(label => {
        const folder = document.createElement('details');
        const title = document.createElement('summary');
        title.textContent = label;
        const choices = document.createElement('div');
        choices.className = 'emitter-folder-items';
        folder.append(title, choices);
        return { folder, choices };
      });
      const trackChoices = new Map();
      for (const [value, label] of items) {
        const index = value.startsWith('emitter:') ? 1 : isSoul({ kind: value }) ? 2 : value.startsWith('preset:') ? 3 : 0;
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.target = value;
        button.textContent = label;
        const lane = emitterTracks.get(value);
        if (lane === undefined) folders[index].choices.append(button);
        else {
          if (!trackChoices.has(lane)) {
            const track = document.createElement('details');
            track.className = 'object-track';
            const heading = document.createElement('summary');
            heading.textContent = trackLabel(lane);
            track.append(heading);
            folders[index].choices.append(track);
            trackChoices.set(lane, track);
          }
          const track = trackChoices.get(lane);
          track.append(button);
          if (value === b.emitTarget) track.open = true;
        }
      }
      for (const { folder, choices } of folders) {
        folder.open = Array.from(choices.querySelectorAll('[data-target]')).some(button => button.dataset.target === b.emitTarget);
        if (!choices.childElementCount) {
          const empty = document.createElement('span');
          empty.textContent = msg('暂无可选对象');
          choices.append(empty);
        }
      }
      $('emitter-target-grid').replaceChildren(...folders.map(({ folder }) => folder));
      target.dataset.options = signature;
    }
    target.value = b.emitTarget;
    $('emitter-target-button').textContent = (target.selectedOptions[0]?.textContent ?? msg('选择发射对象')) + ' ▾';
    for (const button of $('emitter-target-grid').querySelectorAll('[data-target]')) {
      button.setAttribute('aria-pressed', String(button.dataset.target === b.emitTarget));
    }
    const first = firstEmissionFrame(b);
    const count = scheduledEmissionCount(b, first);
    const last = first + (count - 1) * b.emitInterval;
    const schedule = emissionSchedule();
    const timing = count === 0 ? msg('首发帧已达到持续时间，实际发射 0 次。') :
      msg('首发 +') + timeText(first, b.time) + msg(' · 末次 +') + timeText(last, b.time) + msg(' · 实际发射 ') + count + msg(' 次');
    $('emitter-status').textContent = schedule.errors.get(b.id) || (b.emitCount === -1 ? '∞ · ' + msg('本回合') + ' ' : '') + timing;
    $('edit-emissions').disabled = !schedule.periodic.some(plan => plan.emitter === b) && !editableEmissionShots(b).length;
  }

  const previousLimits = new WeakMap();
  for (const [id, key, fallback] of [['emitter-unlimited', 'emitCount', 10], ['emitter-to-end', 'duration', 60]]) {
    $(id).addEventListener('change', function () {
      const b = primaryBone();
      if (!b || !isEmitter(b)) return;
      pushUndo();
      const limits = previousLimits.get(b) || {};
      if (this.checked) limits[key] = b[key];
      previousLimits.set(b, limits);
      b[key] = this.checked ? -1 : limits[key] ?? fallback;
      renderAll();
      save();
    });
  }

  for (const [id, key] of [['emitter-interval', 'emitInterval'], ['emitter-count', 'emitCount'], ['emitter-phase', 'emitPhase']]) {
    $(id).addEventListener('focus', pushUndo);
    $(id).addEventListener('input', function () {
      const b = primaryBone();
      if (!b || !isEmitter(b)) return;
      const value = key === 'emitCount' ? this.valueAsNumber : readTimeValue(this.value, b.time);
      const max = key === 'emitPhase' ? b.emitInterval - 1 : Infinity;
      if (!this.checkValidity() || !Number.isSafeInteger(value) || value > max ||
          (value < (key === 'emitPhase' ? 0 : 1) && !(key === 'emitCount' && value === -1))) return;
      const updated = { ...b, [key]: value };
      if (key === 'emitInterval') updated.emitPhase = Math.min(emissionPhase(b), value - 1);
      const last = firstEmissionFrame(updated) + Math.max(0, updated.emitCount - 1) * updated.emitInterval;
      if (!Number.isSafeInteger(last + 1)) return;
      Object.assign(b, updated);
      renderAll();
      save();
    });
    $(id).addEventListener('blur', function () {
      const b = primaryBone();
      if (b && isEmitter(b)) this.value = key === 'emitCount' ? b[key] : timeInputValue(key === 'emitPhase' ? emissionPhase(b) : b[key], b.time);
    });
  }
  function setEmitterTarget(target) {
    const b = primaryBone();
    if (!b || !isEmitter(b) || b.emitTarget === target || wouldCycle(b, target)) return;
    if (['texture', 'audio', 'camera', 'presetInstance','boardAdd','boardCut'].includes(target)) return;
    pushUndo();
    if (target === 'emitter') {
      const child = makeBone(b.x, b.y, 'emitter', nextId++);
      child.emitTemplate = true;
      child.emitAnchor = { x: child.x, y: child.y };
      state.bones.push(child);
      target = 'emitter:' + child.id;
    }
    b.emitTarget = target;
    renderAll();
    save();
  }
  function setEmitterGridOpen(open) {
    $('emitter-target-grid').hidden = !open;
    $('emitter-target-button').setAttribute('aria-expanded', String(open));
  }

  $('emitter-target-button').addEventListener('click', () => setEmitterGridOpen($('emitter-target-grid').hidden));
  $('emitter-target-grid').addEventListener('click', (e) => {
    const button = e.target.closest('[data-target]');
    if (!button) return;
    setEmitterTarget(button.dataset.target);
    setEmitterGridOpen(false);
    $('emitter-target-button').focus();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!$('emitter-target-drop').contains(e.target)) setEmitterGridOpen(false);
  });
  $('emitter-target-drop').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || $('emitter-target-grid').hidden) return;
    e.stopPropagation();
    setEmitterGridOpen(false);
    $('emitter-target-button').focus();
  });
  $('emitter-target').addEventListener('change', function () {
    setEmitterTarget(this.value);
  });
  const emitterDrop = $('emitter-target-drop');
  function setEmitterObject(source) {
    const emitter = primaryBone();
    if (!source || !emitter || !isEmitter(emitter) || isSoul(source) || isBoardLayer(source) || source.kind === 'camera') return;
    if (isEmitter(source)) { setEmitterTarget('emitter:' + source.id); return; }
    if (source.kind === 'presetInstance') { setEmitterTarget('preset:' + source.presetId); return; }
    const copy = structuredClone(source);
    translateWorkspaceBone(copy, -copy.x, -copy.y);
    pushUndo();
    copy.id = nextId++;
    copy.time = 0;
    delete copy.track;
    delete copy.hidden;
    delete copy.solo;
    const preset = newPresetData(source.name || OBJECT_LABELS[source.kind]);
    preset.bones.push(copy);
    emitter.emitTarget = 'preset:' + preset.id;
    renderAll();
    save();
  }
  registerResourceDrop(emitterDrop, (kind, e, asset) => {
    if (!asset) { setEmitterTarget(kind); return; }
    const source = makeBone(0, 0, kind, 0);
    if (kind === 'bullet') assignBulletImage(source, asset);
    else Object.assign(source, { assetId: asset.id, assetName: asset.name, gmlAsset: asset.name.replace(/\.[^.]+$/, ''), name: asset.name });
    setEmitterObject(source);
  }, true);
  emitterDrop.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.some((type) => type === presetDragType || type === objectDragType)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    emitterDrop.classList.add('resource-drop');
  });
  emitterDrop.addEventListener('drop', (e) => {
    if (e.dataTransfer.types.includes(presetDragType)) {
      e.preventDefault();
      const preset = presetById(Number(e.dataTransfer.getData(presetDragType)));
      if (preset?.bones.length) setEmitterTarget('preset:' + preset.id);
    } else if (e.dataTransfer.types.includes(objectDragType)) {
      e.preventDefault();
      setEmitterObject(boneById(Number(e.dataTransfer.getData(objectDragType))));
    }
    setEmitterGridOpen(false);
  });
  const emissionDialog = $('emission-dialog');
  let emissionEditor = null;

  function editableEmissionShots(emitter) {
    return emissionSchedule().shots.filter((shot) => emitter.emitTemplate
      ? shot.emissionSource === emitter.id
      : shot.emissionRoot === emitter.id);
  }

  function emissionOptionValue(shot) {
    return emissionEditor.template ? shot.emissionRoot + ':' + shot.emissionPath : shot.emissionPath;
  }

  function emissionEditFields(shot) {
    if (isEmitter(shot)) {
      const base = shot.emissionBase;
      return [
        ['x', { label: msg('X 偏移'), type: 'number', default: 0 }],
        ['y', { label: msg('Y 偏移'), type: 'number', default: 0 }],
        ['angle', { label: msg('角度'), type: 'number', default: base.angle }],
        ['rotate', { label: msg('角速度（°/帧）'), type: 'number', default: base.rotate }],
        ['hspeed', { label: msg('水平速度'), type: 'number', default: base.hspeed }],
        ['vspeed', { label: msg('垂直速度'), type: 'number', default: base.vspeed }],
        ['duration', { label: msg('持续帧数（-1 为不限）'), type: 'integer', default: base.duration, minimum: -1 }],
        ['emitInterval', { label: msg('周期 a（帧）'), type: 'integer', default: base.emitInterval, minimum: 1 }],
        ['emitPhase', { label: msg('余数 b'), type: 'integer', default: emissionPhase(base), minimum: 0 }],
        ['emitCount', { label: msg('发射次数（-1 为不限）'), type: 'integer', default: base.emitCount, minimum: -1, maximum: EMISSION_LIMIT }],
      ];
    }
    const mode = boneMode(shot);
    const fields = [];
    for (const [key, field] of Object.entries(mode.definition.parameters)) {
      if (key === 'time' || key === 'follow_target' && shot.emissionBase.follow_target > 0) continue;
      if (key === 'angle' && (mode.edge || mode.pair)) {
        fields.push([key, { label: msg('角度偏移'), type: 'number', default: 0 }]);
      } else if (field.editable !== false) {
        const name = key === 'x' || key === 'y' ? key.toUpperCase() + msg(' 偏移') : field.label;
        const value = key === 'x' || key === 'y' ? 0 :
          (shot.useBaseValues ? shot.emissionBase[key] : field.default);
        fields.push([key, { ...field, label: name, default: value }]);
      }
    }
    return fields;
  }

  function selectedEmission() {
    return emissionEditor?.shots.find((shot) => emissionOptionValue(shot) === $('emission-shot').value);
  }

  function updateEmissionFieldVisibility() {
    const area = $('emission-fields');
    const locked = area.querySelector('[data-emission-key="gapLocked"]')?.checked;
    for (const label of area.querySelectorAll('[data-gap-locked]')) {
      label.hidden = label.dataset.gapLocked !== String(locked);
      label.lastElementChild.disabled = label.hidden;
    }
  }

  function syncEmissionPhaseLimit() {
    const area = $('emission-fields');
    const phase = area.querySelector('[data-emission-key="emitPhase"]');
    if (!phase) return;
    const interval = area.querySelector('[data-emission-key="emitInterval"]');
    if (!interval.checkValidity() || !interval.value) return;
    const start = selectedEmission().time;
    const max = Math.max(0, readTimeValue(interval.value, start, 1) - 1);
    phase.max = timeInputValue(max, start);
    if (readTimeValue(phase.value, start, 0) > max) phase.value = phase.max;
  }

  function renderEmissionEditor() {
    const shot = selectedEmission();
    const root = boneById(shot.emissionRoot);
    const stored = root.emitOverrides?.[shot.emissionPath];
    const values = stored?.kind === shot.kind ? stored.values : {};
    emissionEditor.legacyOffset = values.emitOffset;
    emissionEditor.originalInterval = values.emitInterval ?? shot.emissionBase.emitInterval;
    emissionEditor.tws = stored?.kind === shot.kind ? (stored.tws || []).map((t) => ({ ...t })) : [];
    if (stored?.local) shiftEmissionTweenCoordinates(shot, emissionEditor.tws, 1);
    const controls = $('emission-fields');
    controls.replaceChildren();
    for (const [key, field] of emissionEditFields(shot)) {
      const label = document.createElement('label');
      const input = document.createElement(field.options ? 'select' : 'input');
      input.dataset.emissionKey = key;
      if (field.editableWhen) label.dataset.gapLocked = String(field.editableWhen.gapLocked);
      const value = key === 'emitPhase'
        ? emissionPhase(emissionHost(shot, values))
        : values[key] ?? field.default;
      if (field.options) {
        input.append(...Object.entries(field.options).map(([id, name]) => new Option(name, id)));
        input.value = value;
      } else if (field.type === 'boolean') {
        input.type = 'checkbox';
        input.checked = !!value;
      } else {
        configureNumberInput(input, field);
        if (timedObjectFields.has(key)) configureTimeInput(input, value, shot.time, field.minimum ?? 0);
        else input.value = value ?? '';
        if (value === undefined && PAIR_LENGTH_KEYS.includes(key)) {
          input.placeholder = fmt(twBase(emissionHost(shot, values), key));
        }
      }
      const labelText = timedObjectFields.has(key)
        ? field.label.replace(/（帧）|帧数/g, '') + '（' + timeUnitLabel() + '）' : field.label;
      if (input.type === 'checkbox') label.append(input, labelText);
      else label.append(labelText, input);
      controls.append(label);
    }
    updateEmissionFieldVisibility();
    syncEmissionPhaseLimit();
    $('emission-tween-hint').textContent = msg('延迟从生成帧起算，起点留空取生成值。') +
      (isEmitter(shot) ? msg(' X / Y 使用发射偏移。') : msg(' X / Y 使用画布坐标。'));
    renderEmissionTweens();
  }

  $('edit-emissions').addEventListener('click', function () {
    const root = primaryBone();
    if (!root || !isEmitter(root)) return;
    const rules = emissionSchedule().periodic.filter(p => p.emitter === root);
    const explicit = editableEmissionShots(root);
    if (!rules.length && !explicit.length) return;
    if (playing) setPlaying(false);
    const size = Math.max(1, Math.floor(250 / Math.max(1, rules.length)));
    const count = rules[0]?.count ?? 0;
    const pages = Math.max(1, Math.ceil(count / size));
    const page = $('emission-page');
    $('emission-page-label').hidden = pages === 1;
    page.replaceChildren(...Array.from({ length: pages }, (_, i) =>
      new Option((i * size + 1) + ' – ' + Math.min(count, (i + 1) * size), i)));
    page.value = String(rules.length ? clamp(Math.floor((curTime - rules[0].start) / (size * root.emitInterval)), 0, pages - 1) : 0);
    emissionEditor = { template: !!root.emitTemplate, explicit, rules, size };
    renderEmissionPage();
    emissionDialog.showModal();
  });

  function renderEmissionPage() {
    const { rules, size, explicit } = emissionEditor;
    const first = Number($('emission-page').value) * size;
    const shots = explicit.filter(shot => {
      const index = Number(shot.emissionPath.split('.')[0]);
      return !rules.length || (index >= first && index < first + size);
    });
    for (const plan of rules) {
      for (let i = first; i < Math.min(plan.count, first + size); i++) {
        if (!plan.skip.has(i)) shots.push(plan.make(i).shot);
      }
    }
    emissionEditor.shots = shots.sort((a, b) => a.time - b.time);
    $('emission-shot').replaceChildren(...shots.map((shot, i) =>
      new Option('#' + (first * rules.length + i + 1) + ' · ' + timeText(shot.time) + ' · ' + OBJECT_LABELS[shot.kind] +
        (emissionEditor.template ? msg(' · 来自发射器 #') + shot.emissionRoot : ''), emissionOptionValue(shot))));
    const current = shots.find((shot) => shot.time >= curTime);
    $('emission-shot').value = emissionOptionValue(current || shots[shots.length - 1]);
    renderEmissionEditor();
  }
  $('emission-page').addEventListener('change', renderEmissionPage);
  $('emission-shot').addEventListener('change', renderEmissionEditor);
  $('emission-fields').addEventListener('change', function (e) {
    if (e.target.dataset.emissionKey === 'gapLocked') {
      updateEmissionFieldVisibility();
      renderEmissionTweens();
    }
  });
  $('emission-fields').addEventListener('input', function (e) {
    if (e.target.dataset.emissionKey === 'emitInterval') syncEmissionPhaseLimit();
    const host = emissionHost(selectedEmission(), readEmissionValues());
    for (const input of $('emission-twq-list').querySelectorAll('.twq-from')) {
      const t = emissionEditor.tws[Number(input.closest('.twq-row').dataset.i)];
      input.placeholder = fmt(twBase(host, t.prop));
    }
  });
  $('emission-cancel').addEventListener('click', function () { emissionDialog.close(); });
  emissionDialog.addEventListener('close', function () { emissionEditor = null; });

  function saveEmissionOverride(values, tws = []) {
    const shot = selectedEmission();
    const root = boneById(shot.emissionRoot);
    pushUndo();
    if (Object.keys(values).length || tws.length) {
      root.emitOverrides ||= {};
      if (presetsView) shiftEmissionTweenCoordinates(shot, tws, -1);
      root.emitOverrides[shot.emissionPath] = { kind: shot.kind, values, tws, local: presetsView };
    } else if (root.emitOverrides) {
      delete root.emitOverrides[shot.emissionPath];
    }
    emissionDialog.close();
    curTime = shot.time;
    renderAll();
    save();
  }

  function shiftEmissionTweenCoordinates(shot, tws, direction) {
    if (isEmitter(shot)) return;
    const host = { tws };
    shiftTw(host, 'x', direction * shot.emissionBase.x);
    shiftTw(host, 'y', direction * shot.emissionBase.y);
    shiftTw(host, 'angle', direction * shot.emissionAngle);
    shiftTw(host, 'angleZ', direction * shot.emissionAngle);
  }

  $('emission-reset').addEventListener('click', function () { saveEmissionOverride({}); });
  function readEmissionValues() {
    const values = {};
    const fields = new Map(emissionEditFields(selectedEmission()));
    for (const input of $('emission-fields').querySelectorAll('[data-emission-key]:not(:disabled)')) {
      const key = input.dataset.emissionKey;
      const field = fields.get(key);
      const value = input.type === 'checkbox' ? input.checked : input.value === '' ? undefined :
        timedObjectFields.has(key) ? readTimeValue(input.value, selectedEmission().time) : Number(input.value);
      if (value !== undefined && value !== field.default) values[key] = value;
    }
    if (emissionEditor.legacyOffset !== undefined) {
      const interval = values.emitInterval ?? selectedEmission().emissionBase.emitInterval;
      const phase = values.emitPhase ?? fields.get('emitPhase').default;
      if (interval === emissionEditor.originalInterval && phase === emissionEditor.legacyOffset % interval) {
        delete values.emitPhase;
        values.emitOffset = emissionEditor.legacyOffset;
      }
    }
    if (values.emitInterval !== undefined && values.emitPhase === undefined && values.emitOffset === undefined) {
      values.emitPhase = fields.get('emitPhase').default;
    }
    return values;
  }

  function renderEmissionTweens() {
    const host = emissionHost(selectedEmission(), readEmissionValues());
    const props = boneTweenProps(host);
    $('emission-twq-add').disabled = !props.length;
    $('emission-twq-list').innerHTML = emissionEditor.tws.map((t, i) =>
      props.some(([key]) => key === t.prop) ? tweenRow(host, props, t, i) : '').join('');
  }

  $('emission-twq-add').addEventListener('click', function () {
    const host = emissionHost(selectedEmission(), readEmissionValues());
    const prop = boneTweenProps(host)[0]?.[0];
    if (!prop) return;
    emissionEditor.tws.push(twqDefault(host, prop));
    renderEmissionTweens();
    $('emission-twq-list').lastElementChild?.querySelector('select').focus();
  });
  $('emission-twq-list').addEventListener('change', function (e) {
    const row = e.target.closest('.twq-row');
    if (!row) return;
    const host = emissionHost(selectedEmission(), readEmissionValues());
    const tw = emissionEditor.tws[Number(row.dataset.i)];
    updateTweenFromInput(tw, host, e.target);
    normalizeCustom(host, tw);
    if (e.target.matches('select')) renderEmissionTweens();
  });
  $('emission-twq-list').addEventListener('click', function (e) {
    const row = e.target.closest('.twq-row');
    if (!row) return;
    const index = Number(row.dataset.i);
    if (e.target.closest('.curve-edit')) {
      const host = emissionHost(selectedEmission(), readEmissionValues());
      const tw = emissionEditor.tws[index];
      editCurve(tw, {
        title: propertyName(host, tw.prop), canCustomize: () => customAllowed(host, tw.prop),
        apply(data) { Object.assign(tw, data); renderEmissionTweens(); }
      });
      return;
    }
    if (!e.target.classList.contains('twq-del')) return;
    emissionEditor.tws.splice(index, 1);
    renderEmissionTweens();
  });
  $('emission-form').addEventListener('submit', function (e) {
    e.preventDefault();
    const values = readEmissionValues();
    if (values.emitCount === 0) {
      notify(msg('发射次数（-1 为不限）'), true);
      return;
    }
    const host = emissionHost(selectedEmission(), values);
    saveEmissionOverride(values, emissionTweens(host, emissionEditor.tws));
  });

  function canFollowTarget(target, child) {
    target = creationHost(target);
    child = creationHost(child);
    return target && !target.repeatEffect && !specialKinds.has(target.kind) && !isEmitter(target) &&
      !boneMode(target).pair && target.time <= child.time && target.time + objectLifespan(target) > child.time;
  }

  function followInstance(b) {
    return b.follow && !b.follow_board && b.follow_target > 0 ? (b.followInstance || boneById(b.follow_target)) : null;
  }

  function bindingWouldCycle(child, parent) {
    const visited = new Set();
    const search = current => {
      if (!current) return false;
      if (current === child || visited.has(current)) return true;
      visited.add(current);
      const cycle = search(boneById(current.parentBinding?.id)) || search(followInstance(current));
      visited.delete(current);
      return cycle;
    };
    return search(parent);
  }

  // The inspector exposes one target. Keep the existing two encodings so old
  // projects and UTEU's runtime follow links round-trip without conversion.
  function supportsNativeFollow(b) {
    return !isEmitter(b) && !!boneMode(b).definition.parameters.follow;
  }

  function followSelection() {
    return state.bones.filter(b => selected.has(b.id) && (canBindObject(b) || supportsNativeFollow(b)));
  }

  function nativeTarget(b) {
    return b.follow_board ? 'board' : b.follow_target === -1 ? 'soul' : String(b.follow_target || 'fixed');
  }

  function followTarget(b) {
    if (b.parentBinding && b.follow) return 'stacked';
    return b.follow ? nativeTarget(b) : String(b.parentBinding?.id ?? '');
  }

  function followOptions(children, target, object = boneById(Number(target))) {
    const scene = isSceneParent(target);
    const relative = children.every(canBindObject) && (scene ? children.every(b => b.kind !== 'audio') :
      object && canBindObject(object));
    const native = children.every(b => supportsNativeFollow(b) && (scene || target === 'fixed' ||
      (!b.repeatEffect?.sequence && canFollowTarget(object, b))));
    return { relative, native };
  }

  function syncTargetPicker(control, special, groups, target) {
    const unavailable = Number(target) > 0 && !groups.some(([, bones]) => bones.some(b => b.id === Number(target)));
    if (unavailable) special.push([msg('跟随目标不可用') + ' #' + target, target]);
    const signature = JSON.stringify([special, groups.map(([lane, bones]) => [trackLabel(lane), bones.map(b => [b.id, objectLabel(b)])])]);
    if (control.dataset.choices !== signature) {
      control.dataset.choices = signature;
      control.replaceChildren(...special.map(([label, id]) => {
        const option = new Option(label, id);
        option.disabled = id === 'mixed' || id === 'stacked' || (unavailable && id === target);
        return option;
      }), ...objectTrackOptions(groups));
      renderGroupedObjectPicker(control);
    }
    control.value = target;
    syncGroupedObjectPicker(control);
    return unavailable;
  }

  $('camera-target').addEventListener('change', ({ target }) => {
    const id = isSceneParent(target.value) ? target.value : Number(target.value) || '';
    if (id === state.camera.target) return;
    pushUndo();
    state.camera.target = id;
    renderAll(); save();
  });

  function syncParentControls() {
    const children = followSelection();
    $('parent-binding-panel').hidden = !children.length;
    const host = selectedLoopHost();
    $('loop-tab').disabled = !host;
    if (inspectorView === 'loop') {
      if (!host) openInspector(boardSelected ? 'board' : 'properties');
      else if (host !== editedLoop) loadLoopInspector();
    } else if (host !== editedLoop) {
      editedLoop = null;
    }
    if (!children.length) return;
    const control = $('parent-binding');
    const first = children[0];
    const target = children.every(b => followTarget(b) === followTarget(first)) ? followTarget(first) : 'mixed';
    const groups = objectTrackGroups(parent => {
      const { relative, native } = followOptions(children, String(parent.id), parent);
      return (relative || native) && children.every(child => !bindingWouldCycle(child, parent));
    });
    const special = [[msg('无'), ''], [msg('多个目标'), 'mixed']];
    if (target === 'stacked') special.push([msg('旧版叠加跟随'), 'stacked']);
    const boardModes = followOptions(children, 'board');
    if (boardModes.relative || boardModes.native) special.push([msg('战斗框'), 'board'], [msg('灵魂'), 'soul']);
    if (followOptions(children, 'fixed').native) special.push([msg('固定中心'), 'fixed']);
    const modes = followOptions(children, target);
    const unavailable = syncTargetPicker(control, special, groups, target);
    const sameMode = children.every(b => !!b.follow === !!first.follow);
    const mode = sameMode ? (first.follow ? 'native' : 'relative') : 'mixed';
    const invalidNative = children.some(b => b.follow) && !modes.native && Number(target) > 0;
    $('follow-mode-row').hidden = !modes.relative || (!modes.native && !invalidNative) || unavailable;
    $('follow-mode').value = mode;
    $('follow-mode').querySelector('[value=native]').disabled = !modes.native;
    $('follow-center').hidden = target !== 'fixed';
    if (target === 'fixed') {
      for (const input of $('follow-center').querySelectorAll('input')) {
        setVal(input, boneParam(first, input.dataset.key));
      }
    }
    let hint = '';
    if (target === 'stacked') {
      const name = id => special.find(([, key]) => key === String(id))?.[0] ||
        (boneById(Number(id)) ? objectLabel(boneById(Number(id))) : '#' + id);
      const pair = children.length === 1 ? name(first.parentBinding.id) + ' + ' + name(nativeTarget(first)) + ' · ' : '';
      hint = pair + msg('重新选择目标会替换两层跟随。');
    } else if (invalidNative || unavailable) hint = msg('跟随目标不可用');
    else if (target === 'soul' && mode !== 'mixed') {
      hint = mode === 'native' ? msg('导出后实时跟随玩家。') : msg('导出后跟随时间轴中的灵魂轨迹。');
    }
    $('follow-hint').hidden = !hint;
    $('follow-hint').textContent = hint;
  }

  $('parent-binding').addEventListener('change', () => setFollowTarget($('parent-binding').value));
  $('follow-mode').addEventListener('change', () => setFollowTarget($('parent-binding').value, $('follow-mode').value));

  function setFollowTarget(target, requestedMode) {
    const children = followSelection();
    if (!children.length || target === 'mixed' || target === 'stacked') return;
    const { relative, native } = followOptions(children, target);
    // Retarget a selection in its current mode when possible. A new soul
    // link should track the player at runtime, not a sampled timeline path.
    const preferNative = children.every(b => b.follow && !b.parentBinding) ||
      (target === 'soul' && !children.every(b => b.parentBinding && !b.follow));
    const mode = requestedMode || (native && (!relative || preferNative) ? 'native' : 'relative');
    const useNative = !!target && mode === 'native';
    if (target && !(useNative ? native : relative)) return;
    const id = isSceneParent(target) ? target : Number(target);
    const sceneParent = isSceneParent(id);
    const parent = id && !sceneParent ? boneById(id) : null;
    if (parent && children.some(child => bindingWouldCycle(child, parent))) return;
    if (children.every(b => followTarget(b) === target && !!b.follow === useNative)) return;
    if (useNative) {
      pushUndo();
      for (const child of children) {
        delete child.parentBinding;
        child.follow = 1;
        child.follow_board = Number(target === 'board');
        child.follow_target = target === 'soul' ? -1 : parent?.id ?? 0;
      }
      renderAll();
      save();
      return;
    }
    const parentStart = parent?.time ?? 0;
    const frame = Math.round(curTime);
    const plans = children.map(child => {
      let pose = worldObjectPose(child, frame);
      const local = localObjectPose(child, Math.max(0, Math.min(frame - child.time, objectLifespan(child))));
      const at = Math.max(child.time, parentStart);
      const anchor = sceneParent ? sceneParentPose(id, at) : parent && worldObjectPose(parent, at);
      const relation = anchor ? { id: sceneParent ? id : parent.id, at, pose: anchor,
        parentStart, offset: child.time - parentStart } : null;
      if (anchor) {
        const transform = bindingTransform({ ...child, parentBinding: relation }, frame);
        if (transform) {
          const point = rotatePoint(pose.x - transform.x, pose.y - transform.y, -transform.angle);
          pose = { ...point, angle: pose.angle + transform.angle };
        }
      }
      return { child, pose, local, relation };
    });
    pushUndo();
    for (const { child, pose, local, relation } of plans) {
      if (child.kind !== 'audio') {
        const dx = pose.x - local.x, dy = pose.y - local.y, da = local.angle - pose.angle;
        shiftBoundPose(child, dx, dy, da);
      }
      if (supportsNativeFollow(child)) {
        child.follow = child.follow_board = child.follow_target = 0;
      }
      if (relation) child.parentBinding = relation;
      else delete child.parentBinding;
      if (child.kind === 'audio') lastBoundAudioTime.set(child, child.time);
    }
    renderAll();
    save();
  }

  const loopForm = $('loop-form');
  let editedLoop = null;
  let editedTemplate = null;

  function copyLoopTemplate(source) {
    const copy = structuredClone(source);
    for (const key of ['id', 'track', 'parentBinding', 'hidden', 'solo', 'loopSpan']) delete copy[key];
    shiftTw(copy, 'x', -copy.x);
    shiftTw(copy, 'y', -copy.y);
    copy.x = copy.y = copy.time = 0;
    return copy;
  }

  function renderLoopTemplateFields() {
    const fields = $('loop-template-fields');
    fields.replaceChildren();
    if (!editedTemplate) return;
    const parameters = isEmitter(editedTemplate) ? {
      angle: numberField(msg('角度'), 0), duration: integerField(msg('持续时间'), -1, -1),
      emitInterval: integerField(msg('发射间隔'), 5, 1), emitCount: integerField(msg('发射次数'), 10, 1)
    } : boneMode(editedTemplate).definition.parameters;
    if (editedTemplate.kind === 'loop' && loopPatternData(editedTemplate.loopPattern).mode === 'formula') {
      for (const [key, title] of [['count', msg('内层次数')], ['x', msg('内层相对 X')], ['y', msg('内层相对 Y')], ['angle', msg('内层相对角度')]]) {
        const label = document.createElement('label');
        label.textContent = title;
        const input = document.createElement('input');
        if (key === 'count') {
          Object.assign(input, { type: 'number', min: 1, max: EMISSION_LIMIT, value: editedTemplate.loopCount, required: true });
          input.onchange = () => { editedTemplate.loopCount = input.valueAsNumber; };
        } else {
          input.type = 'text';
          input.autocomplete = 'off';
          input.value = editedTemplate.loopExpr?.[key] || '';
          input.onchange = () => { (editedTemplate.loopExpr ??= {})[key] = input.value.trim(); };
        }
        label.append(input);
        fields.append(label);
      }
    }
    for (const [key, field] of Object.entries(parameters)) {
      if (['time', 'x', 'y'].includes(key) || field.editable === false) continue;
      const label = document.createElement('label');
      label.textContent = msg('模板') + field.label;
      const input = document.createElement(field.options ? 'select' : 'input');
      if (field.options) input.replaceChildren(...Object.entries(field.options).map(([id, name]) => new Option(name, id)));
      else if (field.type === 'boolean') input.type = 'checkbox';
      else { input.type = 'number'; input.step = field.type === 'integer' ? '1' : 'any'; input.min = field.minimum ?? ''; }
      if (input.type === 'checkbox') input.checked = !!editedTemplate[key];
      else input.value = editedTemplate[key] ?? field.default ?? '';
      input.onchange = () => {
        if (input.type === 'checkbox') editedTemplate[key] = input.checked;
        else if (input.value !== '' && Number.isFinite(Number(input.value))) editedTemplate[key] = Number(input.value);
      };
      label.append(input);
      fields.append(label);
    }
  }

  function renderLoopPatternFields(pattern) {
    const mode = loopForm.elements.mode.value;
    const fields = $('loop-pattern-fields');
    fields.replaceChildren();
    fields.hidden = mode === 'formula';
    $('loop-formula-fields').hidden = mode !== 'formula';
    for (const [key, title, fallback] of LOOP_PATTERN_FIELDS[mode]) {
      const label = document.createElement('label');
      label.textContent = title;
      const input = document.createElement('input');
      input.dataset.patternField = key;
      if (typeof fallback === 'boolean') {
        input.type = 'checkbox';
        input.checked = pattern?.[key] ?? fallback;
      } else {
        input.type = 'number';
        input.required = true;
        input.step = key === 'columns' ? '1' : 'any';
        if (key === 'columns') {
          input.min = 1;
          input.max = EMISSION_LIMIT;
        }
        if (key === 'radius') input.min = 0;
        input.value = pattern?.[key] ?? fallback;
      }
      label.append(input);
      fields.append(label);
    }
  }

  loopForm.elements.mode.onchange = () => renderLoopPatternFields();

  function activeLoopFormulaHost() {
    return editedLoop?.kind === 'loop' ? editedTemplate : editedLoop;
  }

  function loopExtraExpressions() {
    return Object.fromEntries([...$('loop-extra-formulas').querySelectorAll('[data-formula-param]')]
      .map(input => [input.dataset.formulaParam, input.value.trim()]));
  }

  function renderLoopExtraFormulas(expressions) {
    const fields = loopFormulaParameters(activeLoopFormulaHost());
    const rows = $('loop-extra-formulas');
    const picker = $('loop-formula-param');
    rows.replaceChildren();
    const options = [new Option(msg('选择参数'), '')];
    for (const [key, field] of Object.entries(fields)) {
      if (['x', 'y', 'angle'].includes(key) || field.editable === false) continue;
      if (!Object.hasOwn(expressions, key)) {
        options.push(new Option(field.label, key));
        continue;
      }
      const row = document.createElement('div');
      row.className = 'loop-extra-formula';
      const label = document.createElement('label');
      label.textContent = field.label;
      const input = document.createElement('input');
      Object.assign(input, { type: 'text', autocomplete: 'off', value: expressions[key] });
      input.dataset.formulaParam = key;
      label.append(input);
      const remove = document.createElement('button');
      Object.assign(remove, { type: 'button', textContent: '×', title: msg('移除') + field.label + msg('公式') });
      remove.onclick = () => {
        const remaining = loopExtraExpressions();
        delete remaining[key];
        renderLoopExtraFormulas(remaining);
      };
      row.append(label, remove);
      rows.append(row);
    }
    picker.replaceChildren(...options);
    picker.disabled = options.length === 1;
  }

  $('loop-formula-param').onchange = event => {
    const key = event.target.value;
    if (!key) return;
    renderLoopExtraFormulas({ ...loopExtraExpressions(), [key]: '' });
    $('loop-extra-formulas').querySelector('[data-formula-param="' + key + '"]').focus();
  };

  function selectedLoopHost() {
    const host = selected.size === 1 ? primaryBone() : null;
    if (host?.repeatEffect?.sequence) return null;
    return canRepeatObject(host) || host?.kind === 'loop' ? host : null;
  }

  function loadLoopInspector() {
    editedLoop = selectedLoopHost();
    if (!editedLoop) return;
    $('loop-target').textContent = (editedLoop.name || OBJECT_LABELS[editedLoop.kind]) + ' #' + editedLoop.id;
    const legacy = editedLoop.kind === 'loop';
    const settings = legacy ? editedLoop : editedLoop.repeatEffect ?? { loopCount: 8, loopPattern: { mode: 'linear' } };
    $('loop-template-source').hidden = !legacy;
    $('loop-remove').hidden = legacy || !editedLoop.repeatEffect;
    editedTemplate = legacy && editedLoop.loopTemplate ? structuredClone(editedLoop.loopTemplate) : null;
    loopForm.elements.source.replaceChildren(new Option(editedTemplate ? msg('保留当前模板') : msg('选择场景对象'), ''),
      ...objectTrackOptions(objectTrackGroups(b => b !== editedLoop && canBindObject(b) && (b.kind !== 'loop' || b.loopTemplate))));
    renderGroupedObjectPicker(loopForm.elements.source);
    syncGroupedObjectPicker(loopForm.elements.source);
    loopForm.elements.count.value = settings.loopCount;
    const pattern = loopPatternData(settings.loopPattern);
    loopForm.elements.mode.value = pattern.mode;
    renderLoopPatternFields(pattern);
    for (const key of ['x', 'y', 'angle']) loopForm.elements[key].value = settings.loopExpr?.[key] || '';
    $('loop-error').textContent = '';
    renderLoopTemplateFields();
    renderLoopExtraFormulas(settings.loopExpr || {});
  }
  loopForm.elements.source.onchange = () => {
    const source = boneById(Number(loopForm.elements.source.value));
    editedTemplate = loopForm.elements.source.value && source ? copyLoopTemplate(source) :
      editedLoop.loopTemplate ? structuredClone(editedLoop.loopTemplate) : null;
    renderLoopTemplateFields();
    renderLoopExtraFormulas(loopExtraExpressions());
  };
  $('loop-remove').onclick = () => {
    pushUndo();
    delete editedLoop.repeatEffect;
    loadLoopInspector();
    renderAll();
    save();
  };
  $('loop-cancel').onclick = () => { loadLoopInspector(); openInspector('properties'); };
  loopForm.addEventListener('submit', event => {
    event.preventDefault();
    const count = loopForm.elements.count.valueAsNumber;
    const expr = readLoopExpressions({ ...loopExtraExpressions(),
      ...Object.fromEntries(['x', 'y', 'angle'].map(key => [key, loopForm.elements[key].value.trim()])) });
    try {
      const legacy = editedLoop.kind === 'loop';
      if (legacy && !editedTemplate) throw new Error(msg('请选择模板对象。'));
      const values = Object.fromEntries([...loopForm.querySelectorAll('[data-pattern-field]')].map(input =>
        [input.dataset.patternField, input.type === 'checkbox' ? input.checked : input.valueAsNumber]));
      const pattern = loopPatternData({ ...values, mode: loopForm.elements.mode.value });
      const effect = { loopCount: count, loopExpr: expr, loopPattern: pattern };
      const edited = { ...effect, loopTemplate: legacy ? editedTemplate : editedLoop };
      validateLoop(edited);
      if (legacy) for (let loop = editedTemplate; loop?.loopTemplate; loop = loop.loopTemplate) validateLoop(loop);
      pushUndo();
      if (legacy) Object.assign(editedLoop, edited);
      else editedLoop.repeatEffect = effect;
      loadLoopInspector();
      renderAll();
      save();
    } catch (error) { $('loop-error').textContent = error.message; }
  });

  const timedObjectFields = new Set(['pause', 'moveTime', 'releaseStay', 'duration', 'emitInterval', 'emitPhase', 'emitOffset']);

  function syncInputs(invalidateSchedule = true) {
    if (modEditor && (twqHost() !== modEditor.host || !modEditor.host.mods?.includes(modEditor.mod))) {
      closeFormulaInspector();
    }
    if (invalidateSchedule) {
      syncBoundAudioTimes();
      emissionCache = null;
    }
    const a = state.board;
    syncShapePanel();
    setVal('a-x', a.x); setVal('a-y', a.y);
    setVal('a-angle', a.angle);
    setVal('a-up', a.up); setVal('a-down', a.down);
    setVal('a-left', a.left); setVal('a-right', a.right);
    $('a-rect').textContent = shapeAt(a, curTime).shape !== 'rect' ? shapeSizeLabel() : msg('矩形：(') + fmt(a.x - a.left) + ', ' + fmt(a.y - a.up) + ') – (' +
      fmt(a.x + a.right) + ', ' + fmt(a.y + a.down) + msg(')，尺寸 ') +
      fmt(a.left + a.right) + '×' + fmt(a.up + a.down);
    if ((a.tws || []).length) {
      const v = boardView();
      $('a-rect').textContent += ' · t=' + Math.round(curTime) + msg(' 预览 (')
        + fmt(v.x) + ', ' + fmt(v.y) + ') ' + fmt(v.up) + '/' + fmt(v.down) + '/' + fmt(v.left) + '/' + fmt(v.right);
    }

    const b = primaryBone();
    const attack = b?.kind === 'attack' && selected.size === 1;
    presetParameterUI.sync();
    propsEl.classList.toggle('preset-properties', b?.kind === 'presetInstance');
    $('wave-props').hidden = !attack;
    $('seq-edit').hidden = !b?.repeatEffect?.sequence;
    propsEl.classList.toggle('attack-properties', b?.kind === 'attack');
    if (attack) {
      const schedule = emissionSchedule(), plan = schedule.attacks.get(b.id);
      $('wave-description').textContent = schedule.errors.get(b.id) ||
        (b.time + '–' + plan.last + '  ·  ' + plan.frames.length + msg(' 波') + '  ·  ' + plan.size + msg(' 个对象'));
    }
    syncParentControls();
    propsEl.classList.toggle('camera-properties', b === state.camera);
    $('camera-target-row').hidden = b !== state.camera;
    if (b === state.camera) {
      syncTargetPicker($('camera-target'), [[msg('无'), ''], [msg('灵魂'), 'soul'], [msg('战斗框'), 'board']],
        objectTrackGroups(canTargetCameraObject), String(b.target || ''));
    }
    propsEl.classList.toggle('layer-properties', isBoardLayer(b));
    $('layer-mode').hidden = !isBoardLayer(b);
    for (const button of $('layer-mode').children) button.setAttribute('aria-pressed', String(button.dataset.layer === b?.kind));
    if (b) boardSelected = false;

    for (const id of ['i-speed', 'i-direction']) $(id).closest('label').hidden = !hasFreeVelocity(b);
    if (hasFreeVelocity(b)) {
      setVal('i-speed', Math.hypot(b.hspeed, b.vspeed));
      setVal('i-direction', moveDirection(b));
    }
    const bullet = b?.kind === 'bullet';
    syncBulletImage(b);
    $('media-binding').hidden = !b || !(isMediaObject(b) || bullet);
    $('media-binding').firstChild.nodeValue = msg(bullet ? '精灵资源名' : 'GameMaker 资源名');
    if (b && (isMediaObject(b) || bullet)) setVal('media-gml-name', b.gmlAsset ?? (bullet ? 'spr_default' : ''));
    $('path-binding').hidden = !b || !supportsPath(b);
    setVal('path-function', b?.path_function || '');
    $('scene-board').setAttribute('aria-pressed', String(boardSelected));
    $('scene-camera').setAttribute('aria-pressed', String(b === state.camera));
    $('scene-soul').setAttribute('aria-pressed', String(!!b && isSoul(b)));
    propsEl.disabled = !b;
    const colored = b && soulKinds.includes(b.kind);
    propsEl.classList.toggle('soul-properties', !!b && isSoul(b));
    $('soul-choice').hidden = !colored || selected.size !== 1;
    if (colored) {
      const select = $('soul-color');
      if (select.dataset.lang !== document.documentElement.lang) {
        select.dataset.lang = document.documentElement.lang;
        select.replaceChildren(...soulKinds.map(k => new Option(OBJECT_LABELS[k], k)));
      }
      select.value = b.kind;
    }
    syncEmitterFields(b);
    const extra = $('bone-extra');
    const pair = b && boneMode(b).pair;
    const unlocked = pair && b.gapLocked === false;
    $('pair-options').style.display = pair ? '' : 'none';
    $('pair-options').hidden = !pair;
    $('pair-gap-locked').checked = !unlocked;
    const kind = b ? (b.kind || 'normal') + (unlocked ? ':unlocked' : '') : '';
    if (extra.dataset.kind !== kind) {
      extra.dataset.kind = kind;
      extra.replaceChildren();
      const fields = b && !isEmitter(b) ? boneMode(b).extra.filter(([, field]) =>
        !field.editableWhen || (field.editableWhen.gapLocked === !unlocked)) : [];
      if (unlocked) {
        for (const key of PAIR_LENGTH_KEYS) fields.push([key, boneMode(b).definition.parameters[key]]);
      }
      for (const [key, field] of fields) {
        const label = document.createElement('label');
        const offsetLabel = b.kind === 'blaster' && GB_OFFSET_LABELS[key];
        label.textContent = offsetLabel || field.label;
        if (offsetLabel) label.title = msg('起始值 = 目标值 + 入场偏移');
        const input = document.createElement(field.options ? 'select' : 'input');
        input.dataset.key = key;
        if (field.options) {
          input.replaceChildren(...Object.entries(field.options).map(([value, name]) => new Option(name, value)));
        } else {
          configureNumberInput(input, field);
        }
        label.append(input);
        extra.append(label);
      }
    }
    $('props-title').textContent = boardSelected
      ? (b ? msg('骨头 #') + b.id : msg('正在编辑战斗框缓动'))
      : (!b ? msg('未选中') : (selected.size > 1 ? (msg('已选 ') + selected.size + msg(' 个对象')) :
        objectLabel(b)));
    if (!b) {
      Object.values(inputs).forEach(input => { input.closest('label').hidden = false; });
      Object.keys(inputs).forEach(function (k) {
        if (k === 'out' || k === 'auto') inputs[k].checked = false;
        else inputs[k].value = '';
      });
      $('props-hint').textContent = msg('从资源管理器选类型，再新建对象。');
      renderTweenQueue();
      return;
    }

    configureTimeInput(inputs.time, b.time);
    setVal(inputs.x, b.kind === 'blaster' ? b.x + twBase(b, 'targetX') : twBase(b, 'x'));
    setVal(inputs.y, b.kind === 'blaster' ? b.y + twBase(b, 'targetY') : twBase(b, 'y'));
    setVal(inputs.length, b.length);
    setVal(inputs.angle, b.kind === 'blaster' ? twBase(b, 'targetAngle') : twBase(b, 'angle'));
    setVal(inputs.rotate, b.rotate);
    configureTimeInput(inputs.duration, b.duration, b.time, boneMode(b).definition.parameters.duration?.minimum ?? -1);
    setVal(inputs.hspeed, twBase(b, 'hspeed'));
    setVal(inputs.vspeed, twBase(b, 'vspeed'));
    const params = (isEmitter(b) ? boneDefinitions.normal : boneMode(b).definition).parameters;
    const typeOptions = params.type?.options || {};
    const optionsKey = JSON.stringify(typeOptions);
    if (inputs.type.dataset.options !== optionsKey) {
      inputs.type.replaceChildren(...Object.entries(typeOptions).map(([value, label]) => new Option(value + ' ' + label, value)));
      inputs.type.dataset.options = optionsKey;
    }
    inputs.type.value = String(b.type);
    inputs.out.checked = !!b.out;
    inputs.auto.checked = !!b.auto_destroy;

    const unused = unusedBoneFields(b);
    Object.keys(inputs).forEach(function (key) {
      const input = inputs[key];
      const field = isEmitter(b) && key === 'duration'
        ? { label: msg('持续帧数'), type: 'integer', minimum: -1 }
        : params[key === 'auto' ? 'auto_destroy' : key];
      if (field && isNumberControl(input)) configureNumberInput(input, field);
      const label = input.closest('label');
      const text = input.type === 'checkbox' ? input.nextSibling : label.firstChild;
      if (field?.label && text?.nodeType === Node.TEXT_NODE) {
        text.nodeValue = (input.type === 'checkbox' ? ' ' : '') + field.label;
      }
      if (key === 'time') { input.step = timeUnit() === 'frames' ? '1' : 'any'; text.nodeValue = msg('生成时间（') + timeUnitLabel() + '）'; }
      if (key === 'duration') {
        configureTimeInput(input, b.duration, b.time, field?.minimum ?? -1);
        text.nodeValue = (field?.label || msg('持续时间')).replace(/帧数/g, msg('时长')) + '（' + timeUnitLabel() + '）';
      }
      if (b.kind === 'blaster' && GB_TARGET_LABELS[key]) text.nodeValue = GB_TARGET_LABELS[key];
      if (isEmitter(b) && key === 'rotate' && text?.nodeType === Node.TEXT_NODE) text.nodeValue = msg('角速度（°/帧）');
      input.disabled = unused.includes(key) || (b === state.camera && key === 'time');
      label.hidden = b === state.camera && !['x', 'y', 'angle'].includes(key) ||
        (isSoul(b) || ['attack', 'presetInstance'].includes(b.kind) || isBoardLayer(b)) && unused.includes(key);
      label.title = input.disabled ? msg('此骨头类型的生成方式固定了该属性') : '';
      if (isEmitter(b) && key === 'duration') label.title = msg('-1 为不限，发射次数仍有效');
      if (isNumberControl(input)) input.placeholder = input.disabled ? '—' : '';
      if (isNumberControl(input) && input.disabled && boneMode(b).pair) input.value = '';
    });
    extra.querySelectorAll('input, select').forEach(function (input) {
      const key = input.dataset.key;
      const offset = b.kind === 'blaster' && GB_OFFSET_LABELS[key];
      const value = twBase(b, key);
      input.parentElement.hidden = key === 'angle_offset' && !b.point_at;
      if (isBoardLayer(b)) {
        input.parentElement.hidden = (key === 'radiusY' && uniformLayer(b)) ||
          (key === 'sides' && layerShape(b) !== 'polygon') || (key === 'corner' && layerShape(b) !== 'round');
        if (key === 'radiusX') input.parentElement.firstChild.nodeValue = msg(uniformLayer(b) ? '半径' : '横向半径');
      }
      input.disabled = (key === 'point_at' || key === 'angle_offset') && !!b.follow ||
        key === 'point' && !!pair && pairUsesAnchors({ ...b, point: 0 });
      if (input.disabled && key === 'point') input.value = '1';
      if (key === 'point_at') {
        input.title = input.disabled ? msg('跟随时由目标角度决定朝向。') : '';
        if (input.disabled) input.value = '0';
      }
      if (input.disabled) return;
      if (timedObjectFields.has(key)) {
        const field = boneMode(b).definition.parameters[key];
        configureTimeInput(input, value, b.time, field.minimum ?? 0);
        input.parentElement.firstChild.nodeValue = field.label.replace(/帧数/g, msg('时长')) + '（' + timeUnitLabel() + '）';
      } else setVal(input, offset ? (key === 'targetAngle' ? b.angle - value : -value) : value);
    });
    renderTweenQueue();

    let hint = isSoul(b) ? msg('播放时用方向键移动，按住 X 或 Shift 慢走。') :
      isMediaObject(b) ? msg('导出时按 GameMaker 资源名引用。') : boneMode(b).fn || '';
    if (b.kind === 'attack') hint = msg('双击时间轴上的攻击段可编辑每波参数。');
    if (isBoardLayer(b)) hint = msg('主框深度 0，数值越小越靠前。持续时长 -1 表示到回合结束。');
    if (isEmitter(b)) hint = msg('周期发射，位置和角度只决定生成时的姿态。');
    if (b.kind === 'bullet') hint = msg('基础弹幕触发受击事件，默认不扣血或回血。自定义精灵和路径请在游戏中确认。');
    if (b.kind === 'guardArrow') hint = msg('切换到绿色灵魂，用护盾挡住箭矢。');
    if (b.kind === 'audio') {
      const end = audioEndFrame(b);
      hint = msg('实际播放 ') + timeText(end - b.time, b.time) + msg(' · 在 ') + timeText(end) + msg(' 停止');
    }
    if (b.kind === 'camera') hint = b.target ? msg('目标存在时镜头跟随目标，否则使用 X、Y。') : msg('摄像机轨道的显隐只控制画布上能否拖动。');
    if (b.kind === 'parent') hint = msg('空父物体的位移和旋转会传给子物体。');
    if (b.kind === 'loop') hint = emissionSchedule().errors.get(b.id) ||
      (b.loopTemplate ? msg('同帧生成 ') + b.loopCount + msg(' 份') : msg('在「重复」中选择模板。'));
    if (b.kind === 'presetInstance') hint = emissionSchedule().errors.get(b.id) ||
      msg('引用预设 · ') + (presetById(b.presetId)?.name || msg('预设不可用'));
    if (soulHints[b.kind]) hint = msg(soulHints[b.kind]);
    if (b.kind === 'soulBlue') hint = msg('播放时沿垂直于重力的方向移动，按反重力方向键跳跃。');
    if (b.kind === 'soulGravity') hint = msg('在生成帧向当前位置施加重力冲击。');
    if (b.repeatEffect?.sequence) hint = emissionSchedule().errors.get(b.id) || msg('批量编排') + ' · ' + b.repeatEffect.sequence.waves + msg(' 波') + ' × ' + b.repeatEffect.sequence.count + msg(' 份');
    else if (b.repeatEffect) hint = emissionSchedule().errors.get(b.id) || msg('重复 · ') + b.repeatEffect.loopCount + msg(' 份');
    if (pair && unlocked) hint += msg(' · 拖动蓝色内端手柄可单独调整长度');
    if (pair && !unlocked) hint += msg(' · 间隙位置偏移：正值向') + (pair[0] === 'x' ? msg('右') : msg('下')) + msg('移动');
    if (b.tws && b.tws.length) {
      hint += msg(' · 队列 ') + boneTweenSummary(b);
    }
    if (presetsView && b.emitAnchor) {
      hint += msg('相对原点偏移 (') + fmt(templateOffset(b, 'x')) + ', ' + fmt(templateOffset(b, 'y')) + ')';
    }
    if (curTime > b.time) {
      const v = boneView(b);
      hint += ' · t=' + Math.round(curTime) + msg(' 时位于 (') + fmt(v.x) + ',' + fmt(v.y) + ')';
    }
    if (settings.showOut && boneOutOfBoard(boneView(b))) hint += msg(' · 已越出战斗框');
    $('props-hint').textContent = hint;
  }

  function configureNumberInput(input, field) {
    input.step = field.type === 'integer' ? '1' : 'any';
    input.min = field.minimum ?? '';
    input.max = field.maximum ?? '';
    installNumberControl(input);
  }

  function isNumberControl(input) {
    return input instanceof HTMLInputElement && (input.classList.contains('number-control') ||
      input.type === 'number' && !input.closest('.curve-coordinates'));
  }

  const numericLiteral = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

  function evaluateNumber(text) {
    text = text.trim().replace(/[×÷−（）]/g, (char) => ({ '×': '*', '÷': '/', '−': '-', '（': '(', '）': ')' })[char]);
    if (!text || text.length > 240) return NaN;
    try {
      const ast = parseFormulaSrc(text);
      validateFormulaAst(ast);
      return evalFormulaAst(ast, { strictDivision: true, var(name) {
        if (name === 'pi') return Math.PI;
        if (name === 'e') return Math.E;
        throw new Error(msg('未知数值变量 ') + name);
      } });
    } catch { return NaN; }
  }

  function numberControlValue(input, value) {
    const min = input.min === '' ? -Infinity : Number(input.min);
    const max = input.max === '' ? Infinity : Number(input.max);
    return clamp(input.step === '1' ? Math.round(value) : Number(value.toFixed(9)), min, max);
  }

  function displayNumber(text, digits) {
    if (!numericLiteral.test(text.trim()) || !Number.isFinite(Number(text))) return text;
    return String(Number(Number(text).toFixed(digits)));
  }

  const nativeInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const sequenceNumberSelector = '#sq-rules .sq-rule > input, #sq-tweens input:is([name=from], [name=to], [name=dur], [name=delay])';
  const isSequenceNumberExpression = input => input.matches(sequenceNumberSelector);
  const numberMeasure = document.createElement('canvas').getContext('2d');

  function sequenceNumberAt(input, clientX) {
    // A cycle stays a list, even when it currently contains only one value.
    const mode = input.closest('#sq-rules > .sq-rule')?.querySelector('select')?.value;
    if (/cycle$/i.test(mode)) return null;
    const text = input.value, trimmed = text.trim();
    if (!trimmed) {
      // Numeric rule modes show zero before a value is entered. Scrub that hint
      // only after dragging; an ordinary click keeps the field uncommitted.
      if (['set', 'step', 'waveStep', 'sourceStep'].includes(mode) && input.placeholder === '0')
        return { value: 0, prefix: '', suffix: '' };
      return null;
    }
    if (text.length > 512) return null;
    const literal = (start, end) => ({
      value: Number(text.slice(start, end)), prefix: text.slice(0, start), suffix: text.slice(end)
    });
    if (numericLiteral.test(trimmed) && Number.isFinite(Number(trimmed))) {
      const start = text.indexOf(trimmed);
      return literal(start, start + trimmed.length);
    }
    // Reject incomplete expressions and lists; never evaluate their variables.
    try { parseFormulaSrc(text); } catch { return null; }
    const style = getComputedStyle(input), rect = input.getBoundingClientRect();
    // Computed font shorthand can be empty when tabular-nums is enabled.
    numberMeasure.font = style.fontStyle + ' ' + style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    const x = clientX - rect.left - parseFloat(style.borderLeftWidth) - parseFloat(style.paddingLeft) + input.scrollLeft;
    // Consume identifiers as whole tokens so digits in names cannot be scrubbed.
    for (const match of text.matchAll(/[A-Za-z_][A-Za-z0-9_.]*|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/gi)) {
      if (/^[A-Za-z_]/.test(match[0])) continue;
      let start = match.index;
      const end = start + match[0].length;
      // Keep binary signs and the unary sign outside a power in the formula.
      if (/[+-]/.test(text[start - 1] || '') && /(?:^|[+\-*/%^,(])\s*$/.test(text.slice(0, start - 1)) &&
          !/^\s*\^/.test(text.slice(end))) start--;
      if (x >= numberMeasure.measureText(text.slice(0, start)).width &&
          x <= numberMeasure.measureText(text.slice(0, end)).width) return literal(start, end);
    }
    return null;
  }

  function installNumberControl(input) {
    if (input.classList.contains('number-control') || input.closest('.curve-coordinates')) return;
    input.type = 'text';
    input.classList.add('number-control');
    input.autocomplete = 'off';
    input.spellcheck = false;
    if (isSequenceNumberExpression(input)) {
      input.title = msg('输入数值或公式 · 上下拖动数字（循环列表除外） · Shift 慢速 · Ctrl 每次 10');
      input.addEventListener('dragstart', e => {
        if (numberDrag?.input === input) e.preventDefault();
      });
      return; // Keep formula text and numeric precision, including an empty base.
    }
    if (!input.title) input.title = msg('输入数值或算式 · 上下拖动 · Shift 慢速 · Ctrl 每次 10');
    let value = input.value, display = value;
    Object.defineProperty(input, 'value', {
      get() {
        const current = nativeInputValue.get.call(this);
        return current === display ? value : current;
      },
      set(next) {
        nativeInputValue.set.call(this, next);
        value = nativeInputValue.get.call(this);
        display = displayNumber(value, 2);
        nativeInputValue.set.call(this, display);
      }
    });
    input.value = value;
    Object.defineProperty(input, 'valueAsNumber', {
      get() { return numericLiteral.test(this.value.trim()) ? Number(this.value) : NaN; },
      set(value) { this.value = Number.isFinite(value) ? String(value) : ''; }
    });
    const nativeValidity = input.checkValidity;
    input.checkValidity = function () {
      const value = this.valueAsNumber;
      return nativeValidity.call(this) && (this.value === '' || Number.isFinite(value) && numberControlValue(this, value) === value);
    };
  }

  const lastNumericValues = new WeakMap();
  let numberDrag = null;
  let floatingNumberSource = null;
  const numberEditor = document.createElement('div');
  numberEditor.id = 'number-editor';
  numberEditor.setAttribute('popover', 'manual');
  const floatingNumber = document.createElement('input');
  floatingNumber.type = 'text';
  floatingNumber.autocomplete = 'off';
  floatingNumber.spellcheck = false;
  floatingNumber.setAttribute('aria-label', msg('编辑数值'));
  numberEditor.append(floatingNumber);
  document.body.append(numberEditor);

  function closeNumberEditor(commit, refocus = false) {
    const source = floatingNumberSource;
    if (!source) return;
    const text = floatingNumber.value.trim();
    const expression = isSequenceNumberExpression(source);
    const previous = expression ? source.value : displayNumber(source.value, 4);
    let next;
    if (commit && source.isConnected && expression) next = floatingNumber.value;
    else if (commit && source.isConnected && text !== previous) {
      const result = text === '' ? null : evaluateNumber(text);
      if (result !== null && !Number.isFinite(result)) {
        numberEditor.setAttribute('aria-invalid', 'true');
        if (refocus) { floatingNumber.focus(); return; }
      } else {
        next = result === null ? '' : displayNumber(String(numberControlValue(source, result)), 4);
      }
    }
    floatingNumberSource = null;
    numberEditor.hidePopover();
    if (next !== undefined) {
      source.value = next;
      source.dispatchEvent(new Event('input', { bubbles: true }));
      source.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (refocus && source.isConnected) source.focus();
  }

  floatingNumber.addEventListener('keydown', event => {
    if (!['Enter', 'Escape', 'Tab'].includes(event.key)) return;
    event.stopPropagation();
    if (event.key !== 'Tab') event.preventDefault();
    closeNumberEditor(event.key !== 'Escape', event.key !== 'Tab');
  });
  floatingNumber.addEventListener('input', () => numberEditor.removeAttribute('aria-invalid'));
  floatingNumber.addEventListener('blur', () => closeNumberEditor(true));
  document.addEventListener('pointerdown', event => {
    if (floatingNumberSource && !numberEditor.contains(event.target)) closeNumberEditor(true);
  }, true);

  function commitNumberExpression(input, restoreInvalid) {
    if (isSequenceNumberExpression(input)) return true;
    const text = input.value.trim();
    if (text === '' || numericLiteral.test(text)) return true;
    const result = evaluateNumber(text);
    if (!Number.isFinite(result)) {
      if (restoreInvalid) {
        input.value = lastNumericValues.get(input) ?? '';
        input.removeAttribute('aria-invalid');
      } else input.setAttribute('aria-invalid', 'true');
      return false;
    }
    input.value = String(numberControlValue(input, result));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  document.addEventListener('focusin', (e) => {
    if (isNumberControl(e.target)) lastNumericValues.set(e.target, e.target.value);
  }, true);
  document.addEventListener('input', (e) => {
    const input = e.target;
    if (!isNumberControl(input) || isSequenceNumberExpression(input)) return;
    input.removeAttribute('aria-invalid');
    const value = input.value.trim();
    if (value && !numericLiteral.test(value)) {
      e.stopImmediatePropagation();
      return;
    }
    lastNumericValues.set(input, input.value);
  }, true);
  function commitNumberEvent(e) {
    if (!isNumberControl(e.target)) return;
    if (!commitNumberExpression(e.target, e.type === 'blur') && e.type !== 'blur') {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }
  document.addEventListener('change', commitNumberEvent, true);
  document.addEventListener('blur', e => {
    commitNumberEvent(e);
    if (isNumberControl(e.target)) e.target.value = e.target.value;
  }, true);
  document.addEventListener('dblclick', (e) => {
    const input = e.target;
    if (!isNumberControl(input) || input.disabled || input.readOnly) return;
    floatingNumberSource = input;
    floatingNumber.value = isSequenceNumberExpression(input) ? input.value : displayNumber(input.value, 4);
    numberEditor.removeAttribute('aria-invalid');
    const rect = input.getBoundingClientRect();
    const host = input.closest('dialog[open]') ?? document.body;
    if (numberEditor.parentElement !== host) host.append(numberEditor);
    numberEditor.showPopover();
    numberEditor.style.left = clamp(rect.left, 8, innerWidth - numberEditor.offsetWidth - 8) + 'px';
    numberEditor.style.top = (rect.bottom + numberEditor.offsetHeight + 12 <= innerHeight
      ? rect.bottom + 4 : Math.max(8, rect.top - numberEditor.offsetHeight - 4)) + 'px';
    floatingNumber.focus();
    floatingNumber.select();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commitNumberEvent(e);
  }, true);

  document.addEventListener('pointerdown', (e) => {
    const input = e.target;
    if (e.button !== 0 || !isNumberControl(input) || input.disabled || input.readOnly) return;
    const literal = isSequenceNumberExpression(input) ? sequenceNumberAt(input, e.clientX) : null;
    if (isSequenceNumberExpression(input) && !literal) return;
    numberDrag = { input, literal, id: e.pointerId, start: e.clientY, y: e.clientY, remainder: 0, mode: '', active: false };
  });
  document.addEventListener('pointermove', (e) => {
    const move = numberDrag;
    if (!move || move.id !== e.pointerId || !e.buttons) return;
    const input = move.input;
    if (!move.active) {
      if (Math.abs(e.clientY - move.start) < 3) return;
      move.active = true;
      input.focus();
      if (move.literal) move.value = move.literal.value;
      else {
        commitNumberExpression(input, true);
        move.value = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : 0;
      }
      document.body.classList.add('number-dragging');
      input.setPointerCapture(e.pointerId);
    }
    e.preventDefault();
    const mode = e.ctrlKey || e.metaKey ? 'ten' : e.shiftKey ? 'slow' : 'normal';
    if (move.mode !== mode) { move.mode = mode; move.remainder = 0; }
    const pixels = mode === 'slow' && input.step === '1' ? 60 : 6;
    const step = mode === 'ten' ? 10 : mode === 'slow' && input.step !== '1' ? 0.1 : 1;
    move.remainder += (move.y - e.clientY) / pixels;
    move.y = e.clientY;
    const ticks = Math.trunc(move.remainder);
    if (!ticks) return;
    move.remainder -= ticks;
    move.value = numberControlValue(input, move.value + ticks * step);
    if (move.literal) {
      const { prefix, suffix } = move.literal;
      const value = move.value < 0 && prefix ? '(' + move.value + ')' : String(move.value);
      input.value = prefix + value + suffix;
      input.setSelectionRange(prefix.length, prefix.length + value.length);
    } else input.value = String(move.value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  function endNumberDrag(e) {
    if (!numberDrag || numberDrag.id !== e.pointerId) return;
    const move = numberDrag;
    numberDrag = null;
    document.body.classList.remove('number-dragging');
    if (move.active) move.input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  document.addEventListener('pointerup', endNumberDrag);
  document.addEventListener('pointercancel', endNumberDrag);

  function installNumberControls(root) {
    const selector = 'input[type="number"], ' + sequenceNumberSelector;
    if (root instanceof HTMLInputElement && root.matches(selector)) installNumberControl(root);
    root.querySelectorAll?.(selector).forEach(installNumberControl);
  }
  installNumberControls(document);
  new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) installNumberControls(node);
  }).observe(document.body, { childList: true, subtree: true });

  $('media-gml-name').addEventListener('focus', pushUndo);
  $('media-gml-name').addEventListener('change', function () {
    const b = primaryBone();
    if (!b || !(isMediaObject(b) || b.kind === 'bullet')) return;
    b.gmlAsset = this.value.trim();
    if (b.kind === 'bullet') {
      if (!b.gmlAsset && b.assetName) {
        const asset = boundImage(b);
        b.gmlAsset = asset ? bulletImageName(asset) : 'spr_uteu_' + suggestName(b.assetName);
        this.value = b.gmlAsset;
      }
      syncBulletImage(b); emissionCache = null; draw();
    }
    save();
  });

  function supportsPath(b) {
    return !!boneMode(b).definition.parameters.disposable && !isEmitter(b);
  }

  $('path-function').addEventListener('focus', pushUndo);
  $('path-function').addEventListener('change', function () {
    const b = primaryBone();
    if (!b || !supportsPath(b)) return;
    b.path_function = this.value.trim();
    save();
  });

  $('pair-gap-locked').addEventListener('change', function () {
    const locked = this.checked;
    pushUndo();
    for (const b of state.bones) {
      if (!selected.has(b.id) || !boneMode(b).pair || (b.gapLocked !== false) === locked) continue;
      if (locked) {
        const [near, far] = pairParts(b);
        const dt = viewDt(b);
        const [firstLength, secondLength] = PAIR_LENGTH_KEYS.map(function (key) {
          return Math.max(0, tweenValue(b, key, dt));
        });
        // 生成函数使用两侧各自扣减的间隙；同时保存偏移以保留不对称开口。
        b.gap = (far.anchor - near.anchor - firstLength - secondLength) / 2;
        b.gapCenterOffset = near.anchor + firstLength + b.gap;
        b.savedLengthTweens = (b.tws || []).filter(function (t) { return PAIR_LENGTH_KEYS.includes(t.prop); });
        replacePresetTracks(b, 'tws', (b.tws || []).filter(function (t) { return !PAIR_LENGTH_KEYS.includes(t.prop); }));
        if (b.savedGapTweens?.length) {
          const shift = tweenValue({ tws: b.savedGapTweens }, 'gapPosition', dt);
          b.tws.push(...b.savedGapTweens.map(function (t) {
            return shift ? Object.assign({}, t, { from: (t.from ?? 0) - shift, to: t.to - shift }) : t;
          }));
          delete b.savedGapTweens;
        }
      } else {
        b.savedGapTweens = (b.tws || []).filter(function (t) { return t.prop === 'gapPosition'; });
        replacePresetTracks(b, 'tws', (b.tws || []).filter(function (t) { return t.prop !== 'gapPosition'; }));
        b.tws = (b.tws || []).concat(b.savedLengthTweens || []);
        delete b.savedLengthTweens;
      }
      b.gapLocked = locked;
    }
    twSel = null;
    renderAll();
    save();
  });

  const GB_TARGET_LABELS = { x: '目标 X', y: '目标 Y', angle: '目标角度' };
  const GB_OFFSET_LABELS = { targetX: '入场 X 偏移', targetY: '入场 Y 偏移', targetAngle: '入场角度偏移' };

  $('follow-center').addEventListener('focusin', pushUndo);
  $('follow-center').addEventListener('input', ({ target }) => {
    if (!Number.isFinite(target.valueAsNumber)) return;
    for (const child of followSelection()) {
      if (followTarget(child) === 'fixed') child[target.dataset.key] = target.valueAsNumber;
    }
    renderAll();
    save();
  });

  $('bone-extra').addEventListener('focusin', pushUndo);
  $('bone-extra').addEventListener('input', function (e) {
    const input = e.target;
    const b = primaryBone();
    const key = input.dataset.key;
    const number = timedObjectFields.has(key) ? readTimeValue(input.value, b.time) :
      input.tagName === 'SELECT' ? Number(input.value) : input.valueAsNumber;
    if (!Number.isFinite(number)) return;
    const value = timedObjectFields.has(key)
      ? clamp(number, boneMode(b).definition.parameters[key]?.minimum ?? 0, Infinity)
      : input.tagName === 'SELECT' ? number : clamp(input.step === '1' ? Math.round(number) : number,
      input.min === '' ? -Infinity : Number(input.min), input.max === '' ? Infinity : Number(input.max));
    for (const other of [...state.bones, state.camera]) {
      if (selected.has(other.id) && (other.kind === b.kind || isBoardLayer(b) && isBoardLayer(other)) &&
          (other.gapLocked === false) === (b.gapLocked === false)) {
        if (isBoardLayer(other) && (key === 'sides' || key === 'boardShape') && other[key] !== value) {
          delete other.polygonPoints;
        }
        if (other.kind === 'blaster' && GB_OFFSET_LABELS[key]) {
          if (key === 'targetAngle') other.angle = twBase(other, key) + value;
          else {
            const axis = key === 'targetX' ? 'x' : 'y';
            other[axis] += twBase(other, key) + value;
            other[key] = -value;
          }
        } else other[key] = value;
      }
    }
    renderAll();
    save();
  });

  /* ---------------- 缓动队列（骨头 / 框，共享一套 UI） ---------------- */
  const TWQ_PROPS_BONE = [['x', '横坐标'], ['y', '纵坐标'], ['angle', '角度'], ['length', '长度'],
    ['hspeed', '水平速度'], ['vspeed', '垂直速度'], ['rotate', '自旋']];
  const TWQ_PROPS_BOARD = [['x', '中心 X'], ['y', '中心 Y'], ['angle', '角度'], ['up', '上边距'], ['down', '下边距'], ['left', '左边距'], ['right', '右边距']];
  function curveName(tween) {
    return curveLabels[tween.type] + (isCustom(tween.type) ? '' : ' · ' + curveLabels[tween.ease]);
  }
  const htmlText = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll(String.fromCharCode(34), '&quot;');
  function propertyName(host, key) {
    const props = host === state.board ? TWQ_PROPS_BOARD : boneTweenProps(host);
    return props.find(([id]) => id === key)?.[1] || modPropertyFields(host)[key]?.label || key;
  }
  function boneTweenProps(b) {
    if (b.kind === 'presetInstance') return presetAnimation.props(b);
    if (isEmitter(b)) return TWQ_PROPS_BONE.filter(([key]) => key !== 'length')
      .map(([key, label]) => [key, key === 'rotate' ? msg('角速度') : label]);
    const { gml, parameters, tweenable } = boneMode(b).definition;
    return tweenable.filter(function (key) {
      if (isBoardLayer(b) && (key === 'radiusY' && uniformLayer(b) || key === 'corner' && layerShape(b) !== 'round')) {
        // Keep dormant tracks editable so switching shape never silently retargets them to X.
        return b.tws?.some(t => t.prop === key) || b.mods?.some(m => m.prop === key);
      }
      const condition = gml.tweenConditions?.[key];
      return !condition || condition.gapLocked === (b.gapLocked !== false);
    }).map((key) => [key, isBoardLayer(b) && key === 'radiusX' && uniformLayer(b) ? msg('半径') : parameters[key].label]);
  }

  function boneTweenSummary(b) {
    const labels = new Map(boneTweenProps(b));
    return b.tws.map(function (t) {
      return (labels.get(t.prop) || t.prop) + '→' + fmt(t.to) + ' ' + timeText(t.dur, b.time + t.delay);
    }).join('，');
  }

  /* 当前队列编辑对象：框优先，否则选中的骨头 */
  function twqHost() { return boardSelected ? state.board : primaryBone(); }
  function twqProps() {
    if (boardSelected) return TWQ_PROPS_BOARD;
    const targets = twqTargets();
    if (!targets.length) return [];
    return boneTweenProps(targets[0]).filter(function ([key]) {
      return targets.every(function (b) {
        return boneTweenProps(b).some(function ([prop]) { return prop === key; });
      });
    });
  }
  function twqTargets() {
    if (boardSelected) return [state.board];
    return [...state.bones, state.camera].filter(bb => selected.has(bb.id));
  }

  function twqDefault(obj, prop) {
    const p = prop || 'x';
    const t = { prop: p, dur: 60, delay: 0, type: 'CIRC', ease: 'OUT' };
    const increments = { x: 120, y: obj === state.board ? 120 : 0, length: 0, angle: 0, alpha: -1,
      hspeed: 2, vspeed: 2, rotate: 90, scale: 0.25, scaleX: 10, scaleY: 10, scaleZ: 10, gapPosition: 20 };
    t.to = twBase(obj, p) + (increments[p] ?? 40);
    return t;
  }

  const openTweenCards = new WeakMap();

  function renderTweenQueue() {
    renderModQueue();
    const listEl = $('twq-list');
    const host = twqHost();
    const badge = $('twq-target');
    const isPresetObject = host?.kind === 'presetInstance';
    const editMods = $('preset-edit-mods');
    const isEmitterObject = Boolean(host && isEmitter(host));
    const isCamera = host === state.camera;
    editMods.hidden = !isPresetObject && !isEmitterObject && !isCamera;
    editMods.textContent = isCamera ? msg('编辑摄像机调制') : isEmitterObject ? msg('编辑发射器调制') : msg('编辑预设对象调制');
    $('twq-heading').hidden = false;
    listEl.hidden = false;
    $('btn-twq-add').disabled = !host || !twqProps().length;
    $('props-stagger').hidden = $('twq-stagger').hidden = !staggerTargets().length;
    if (!host) {
      listEl.innerHTML = '';
      badge.textContent = '';
      $('twq-hint').textContent = msg('选择场景对象或战斗框，然后添加缓动。');
      return;
    }
    const rows = (host.tws || []);
    badge.textContent = boardSelected
      ? msg('战斗框')
      : (selected.size > 1 ? (msg('已选 ') + selected.size + msg(' 根')) : ('#' + host.id));
    $('twq-hint').textContent = isPresetObject ? msg('缓动和调制作用于预设属性；整体调制支持 X、Y 和角度。') : boardSelected
      ? msg('拖块体或两端改时间。起点留空时使用战斗框当前值。')
      : isSoul(host) ? msg('灵魂位置缓动会覆盖坐标，拖动子轨可调整时间。')
      : msg('起点留空时使用生成值。位置缓动结束后恢复原速度。');

    const props = boardSelected ? TWQ_PROPS_BOARD : boneTweenProps(host);
    const qKey = twHostKey(host);
    const opened = openTweenCards.get(host) || new Set(rows.slice(0, 1));
    openTweenCards.set(host, opened);
    listEl.innerHTML = rows.map((t, i) => {
      const picked = tweenIsSelected(qKey, i);
      const { s, e } = twTimes(t, host);
      const label = props.find(([prop]) => prop === t.prop)?.[1] || t.prop;
      return '<details class="twq-fold' + (picked ? ' is-picked' : '') + '" data-card="' + i + '"' +
        (opened.has(t) ? ' open' : '') + '><summary>' + htmlText(label) + ' · ' + timeText(s) + '–' + timeText(e) +
        '<button class="mini twq-del twq-collapsed-delete" type="button" aria-label="' + msg('删除这条缓动') + '">×</button></summary>' +
        tweenRow(host, props, t, i, picked) + '</details>';
    }).join('');
  }

  function tweenFields(host, props, t, popup = false) {
    const opts = function (list, cur) {
      return list.map(function (v) {
        const val = Array.isArray(v) ? v[0] : v;
        const lab = Array.isArray(v) ? v[1] : curveLabels[v] || v;
        return '<option value="' + val + '"' + (val === cur ? ' selected' : '') + '>' + htmlText(lab) + '</option>';
      }).join('');
    };
    const id = name => popup ? ' id="tw-pop-' + name + '"' : '';
    const fields = '<label>' + msg('属性') + '<select class="twq-prop"' + id('prop') + '>' + opts(props, t.prop) + '</select></label>' +
      '<label>' + msg('起点') + '<input class="twq-from"' + id('from') + ' type="number" step="any" title="' + msg('留空取生成值') + '" placeholder="' +
      fmt(twBase(host, t.prop)) + '" value="' + (typeof t.from === 'number' ? t.from : '') + '"></label>' +
      '<label>' + msg('终点') + '<input class="twq-to"' + id('to') + ' type="number" step="any" value="' + Number(t.to) + '"></label>' +
      '<label>' + msg('时长（') + timeUnitLabel() + '）<input class="twq-dur"' + id('dur') +
      ' type="number" min="0" step="any" value="' + timeInputValue(t.dur, twHostStart(host) + t.delay) + '"></label>' +
      '<label><span' + id('delay-label') + '>' + (host === state.board || host === state.camera ? msg('开始时间') : msg('延迟')) + '</span>' +
      '<input class="twq-delay"' + id('delay') + ' type="number" min="0" step="any" value="' +
      timeInputValue(t.delay, twHostStart(host)) + '"></label>';
    if (popup) return fields;
    return fields + '<label class="tween-curve">' + msg('曲线') + '<select class="twq-type">' +
      opts(customAllowed(host, t.prop) ? TWQ_TYPES : nativeCurves, t.type) + '</select></label>' +
      '<label class="tween-ease">' + msg('方向') + '<select class="twq-ease"' + (isCustom(t.type) ? ' disabled' : '') + '>' +
      opts(TWQ_EASES, t.ease) + '</select></label>';
  }

  function tweenRow(host, props, t, i, isSel = false) {
    return '<div class="twq-row' + (isSel ? ' sel' : '') + '" data-i="' + i + '">' +
      tweenFields(host, props, t) +
      '<button class="mini twq-del" type="button" title="' + msg('删除这条') + '">×</button>' +
      curveButton(t) + '</div>';
  }

  function twqForEach(i, fn) {
    twqTargets().forEach(function (bb) {
      if (!Array.isArray(bb.tws)) bb.tws = [];
      while (bb.tws.length <= i) {
        const tween = twqDefault(bb, 'x');
        tween.delay = fitTween(bb, tween, 0);
        bb.tws.push(tween);
      }
      fn(bb.tws[i], bb);
    });
  }

  $('twq-list').addEventListener('change', function (e) {
    const row = e.target.closest('.twq-row');
    if (!row) return;
    const i = Number(row.dataset.i);
    const el = e.target;
    pushUndo();
    twqForEach(i, function (t, bb) {
      updateTweenFromInput(t, bb, el);
      normalizeCustom(bb, t);
      t.delay = fitTween(bb, t, twSpan(t).s);
    });
    renderAll();
    save();
  });

  function updateTweenFromInput(t, host, input) {
    const value = input.value;
    const number = parseFloat(value);
    if (input.classList.contains('twq-prop')) {
      const props = host === state.board ? TWQ_PROPS_BOARD : boneTweenProps(host);
      if (!props.some(([key]) => key === value)) return;
      t.prop = value;
      t.to = twqDefault(host, value).to;
      delete t.from;
      delete t.tx;
      delete t.ty;
    } else if (input.classList.contains('twq-from')) {
      if (isFinite(number)) t.from = number;
      else delete t.from;
    } else if (input.classList.contains('twq-type')) t.type = value;
    else if (input.classList.contains('twq-ease')) t.ease = value;
    else if (isFinite(number)) {
      if (input.classList.contains('twq-to')) t.to = number;
      else if (input.classList.contains('twq-dur')) t.dur = Math.max(1, readTimeValue(number, twHostStart(host) + t.delay));
      else if (input.classList.contains('twq-delay')) t.delay = Math.max(0, readTimeValue(number, twHostStart(host)));
    }
  }

  function modDurationLabel(host, mod) {
    if (spawnMod(host, mod)) return msg('生成时计算');
    const frames = mod.kind === 'shaker' ? shakerFrames(mod) : mod.dur || Infinity;
    return Number.isFinite(frames) ? timeText(frames, twHostStart(host) + mod.delay) : msg('至结束');
  }

  function showShakerInfo(host, mod) {
    const interval = mod.shake_speed ? msg('每 {n} 帧换值').replace('{n}', mod.shake_speed + 1) : msg('每帧换值');
    $('shaker-info').textContent = interval + ' · ' + modDurationLabel(host, mod);
  }

  function modQueueLabel(host, mod) {
    if (spawnMod(host, mod)) return MOD_LABELS[mod.kind] + ' · ' + propertyName(host, mod.prop) + ' · ' + msg('生成时计算');
    return MOD_LABELS[mod.kind] + ' · ' + propertyName(host, mod.prop) + ' · ' + timeText(mod.delay, twHostStart(host)) + ' / ' +
      modDurationLabel(host, mod);
  }

  function renderModQueue() {
    const host = twqHost();
    const section = $('modq-box');
    section.hidden = !modHostProps(host).length;
    $('modq-hint').textContent = section.hidden ? msg('选中支持调制的对象后在这里编辑。') : '';
    $('modq-target').textContent = !host ? '' : host === state.board ? msg('战斗框') : '#' + host.id;
    const list = $('modq-list');
    if (formulaDock.parentElement !== $('inspect-mods')) $('inspect-mods').append(formulaDock);
    list.replaceChildren();
    formulaDock.querySelector('[data-mod-remove]')?.remove();
    for (const [index, mod] of (section.hidden ? [] : host.mods || []).entries()) {
      const card = document.createElement('details');
      const picked = modSel?.key === twHostKey(host) && modSel.id === mod.id;
      card.dataset.modId = mod.id;
      card.className = 'modq-row twq-fold' + (picked ? ' is-picked' : '');
      card.open = modEditor?.mod === mod;
      const summary = document.createElement('summary');
      summary.append(document.createTextNode(modQueueLabel(host, mod)));
      summary.onclick = event => {
        event.preventDefault();
        if (card.open) {
          closeFormulaInspector();
          renderModQueue();
        } else openModPop({ host, index });
      };
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'mini twq-collapsed-delete';
      remove.textContent = '×';
      remove.setAttribute('aria-label', msg('删除这条调制'));
      remove.onclick = event => {
        event.stopPropagation();
        if (modEditor?.mod === mod) closeFormulaInspector();
        deleteMod(host, mod.id);
      };
      summary.append(remove);
      card.append(summary);
      if (card.open) {
        for (const option of modForm.elements.prop.options) option.text = propertyName(host, option.value);
        if (mod.kind === 'shaker') {
          configureTimeInput(modForm.elements.delay, mod.delay, twHostStart(host));
          showShakerInfo(host, mod);
        }
        card.append(formulaDock);
        const expandedRemove = remove.cloneNode(true);
        expandedRemove.className = 'mini';
        expandedRemove.onclick = remove.onclick;
        formulaDock.querySelector('.mod-actions').append(expandedRemove);
        expandedRemove.dataset.modRemove = '';
      }
      list.append(card);
    }
  }

  let modSel = null;

  function replacePresetTracks(host, key, tracks) {
    if (presetsView && state.bones.includes(host)) presetParameters.replaceTracks(state, host, key, tracks);
    host[key] = tracks;
  }

  function deleteMod(host, id) {
    const index = (host?.mods || []).findIndex(mod => mod.id === id);
    if (index < 0) return false;
    pushUndo();
    replacePresetTracks(host, 'mods', host.mods.filter((_, i) => i !== index));
    modSel = null;
    renderAll();
    save();
    return true;
  }

  const modForm = $('mod-form');
  const formulaDock = $('formula-inspector');
  const formulaInput = modForm.elements.expr;
  const formulaHighlight = $('formula-highlight');
  const numberChips = $('formula-numbers');
  const formulaDrafts = new WeakMap();
  let modEditor = null;
  let formulaEditor = null;
  let formulaDrag = null;

  function formulaPieces(text) {
    const pieces = [];
    const pattern = /(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[A-Za-z_][A-Za-z0-9_.]*|[^]/gi;
    for (const match of text.matchAll(pattern)) {
      const value = match[0];
      const start = match.index;
      if (/^[\d.]$/.test(value[0]) && Number.isFinite(Number(value))) {
        const previous = pieces.at(-1);
        const prefix = previous?.text === '-' || previous?.text === '+' ? text.slice(0, previous.start).trimEnd().at(-1) : null;
        if (prefix === undefined || (prefix && '+-*/%^,( '.includes(prefix))) {
          pieces.pop();
          pieces.push({ text: previous.text + value, literal: value, start: previous.start, kind: 'number' });
        } else pieces.push({ text: value, literal: value, start, kind: 'number' });
      } else {
        const kind = /^[A-Za-z_]/.test(value) ? (/^\s*\(/.test(text.slice(start + value.length)) ? 'function' : 'variable') : null;
        pieces.push({ text: value, start, kind });
      }
    }
    return pieces;
  }

  function syncFormulaScroll() {
    formulaHighlight.scrollLeft = formulaInput.scrollLeft;
  }

  function paintFormula(active = null, rebuild = true) {
    const pieces = formulaPieces(formulaInput.value);
    let number = 0;
    formulaHighlight.replaceChildren(...pieces.map(piece => {
      const index = piece.kind === 'number' ? number++ : -1;
      if (!piece.kind) return document.createTextNode(piece.text);
      const span = document.createElement('span');
      span.className = 'formula-' + piece.kind;
      if (index === active) span.classList.add('formula-active');
      span.textContent = piece.text;
      return span;
    }));
    syncFormulaScroll();
    if (!rebuild) return;
    numberChips.replaceChildren(...pieces.filter(piece => piece.kind === 'number').map((piece, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = piece.text;
      button.title = msg('拖动数字 ') + (index + 1) + msg(' · Shift 微调 · Ctrl 加速');
      button.onpointerenter = () => { if (!formulaDrag) paintFormula(index, false); };
      button.onpointerleave = () => { if (!formulaDrag) paintFormula(null, false); };
      button.onpointerdown = event => startFormulaDrag(event, button, piece, index);
      return button;
    }));
  }

  function refreshFormulaPreview() {
    resetCreationValues();
    emissionCache = null;
    draw();
    drawTimeline();
    if (formulaEditor) $('mod-pop-err').textContent = creationErrors.get(formulaEditor.host) || parseFormula(formulaInput.value, formulaEditor.host).err || '';
  }

  function updateFormulaPreview() {
    const edit = formulaEditor;
    if (!edit) return false;
    const text = formulaInput.value;
    const { err } = parseFormula(text, edit.host);
    $('mod-pop-err').textContent = err || '';
    if (err) formulaDrafts.set(edit.mod, text);
    else {
      formulaDrafts.delete(edit.mod);
      if (edit.mod.expr !== text) {
        edit.before ??= historyEntry();
        edit.mod.expr = text;
        refreshFormulaPreview();
      }
    }
    return !err;
  }

  function commitFormulaPreview() {
    const edit = formulaEditor;
    if (!edit?.before) return;
    if (edit.mod.expr !== edit.committed) {
      edits.record(edit.before);
      edit.committed = edit.mod.expr;
      save();
    }
    edit.before = null;
  }

  function closeFormulaInspector() {
    if (!modEditor) return;
    commitFormulaPreview();
    modEditor = formulaEditor = null;
    formulaDock.hidden = true;
    $('inspect-mods').append(formulaDock);
  }

  function startFormulaDrag(event, button, piece, index) {
    if (event.button !== 0 || !formulaEditor || formulaDrag) return;
    if (!updateFormulaPreview()) return;
    event.preventDefault();
    formulaInput.blur();
    commitFormulaPreview();
    const origin = formulaInput.value;
    const [coefficient, exponent = '0'] = piece.literal.toLowerCase().split('e');
    const decimals = Math.min(100, Math.max(0, (coefficient.split('.')[1]?.length || 0) - Number(exponent)));
    const step = 10 ** Math.max(-100, Math.min(100, Number(exponent) - (coefficient.split('.')[1]?.length || 0)));
    const value = Number(piece.text);
    const pointer = event.pointerId;
    let units = 0;
    let remainder = 0;
    let previousY = event.clientY;
    formulaDrag = button;
    button.dataset.active = '';
    button.setPointerCapture(pointer);
    paintFormula(index, false);
    button.onpointermove = move => {
      if (move.pointerId !== pointer) return;
      const multiplier = move.ctrlKey || move.metaKey ? 10 : move.shiftKey ? 0.1 : 1;
      remainder += previousY - move.clientY;
      previousY = move.clientY;
      const steps = Math.trunc(remainder / 4);
      remainder -= steps * 4;
      units += steps * multiplier;
      const delta = Math.round(units * 10) / 10;
      const next = value + delta * step;
      if (!Number.isFinite(next)) return;
      const text = delta ? String(Number(next.toFixed(Math.min(100, decimals + 1)))) : piece.text;
      const literal = text[0] === '-' && piece.text[0] !== '-' ? '(' + text + ')' : text;
      formulaInput.value = origin.slice(0, piece.start) + literal + origin.slice(piece.start + piece.text.length);
      button.textContent = text;
      updateFormulaPreview();
      paintFormula(index, false);
    };
    const end = () => {
      formulaDrag = null;
      button.onpointermove = button.onlostpointercapture = null;
      commitFormulaPreview();
      paintFormula();
    };
    button.onlostpointercapture = end;
  }

  formulaInput.addEventListener('scroll', syncFormulaScroll);
  formulaInput.addEventListener('input', () => {
    if (!formulaEditor) return;
    paintFormula();
    updateFormulaPreview();
  });
  formulaInput.addEventListener('blur', commitFormulaPreview);
  document.addEventListener('pointerdown', event => {
    if (formulaEditor && !formulaDock.contains(event.target)) commitFormulaPreview();
  }, true);
  formulaInput.addEventListener('keydown', event => {
    if (!formulaEditor || event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (updateFormulaPreview()) formulaInput.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      commitFormulaPreview();
      formulaDrafts.delete(formulaEditor.mod);
      formulaInput.value = formulaEditor.mod.expr;
      $('mod-pop-err').textContent = '';
      paintFormula();
      formulaInput.blur();
    }
  });

  function openModPop({ host, index }) {
    const mod = host.mods[index];
    if (!mod) return;
    closeFormulaInspector();
    boardSelected = host === state.board;
    selected = new Set(boardSelected ? [] : [host.id]);
    openInspector('mods');
    twSel = null;
    modSel = { key: twHostKey(host), id: mod.id };
    renderList();
    syncInputs();
    $('mod-pop-title').textContent = mod.kind === 'shaker' ? 'UTEU Shaker' : MOD_LABELS[mod.kind] + msg('调制');
    modForm.classList.toggle('is-shaker', mod.kind === 'shaker');
    const prop = modForm.elements.prop;
    const choices = mod.kind === 'shaker' ? modRuntimeProps(host) : modHostProps(host);
    prop.replaceChildren(...choices.map(name => new Option(propertyName(host, name), name)));
    for (const group of modForm.querySelectorAll('[data-mod-kind]')) {
      group.hidden = !group.dataset.modKind.split(' ').includes(mod.kind);
      for (const field of group.querySelectorAll('[name]')) field.disabled = group.hidden;
    }
    for (const field of modForm.querySelectorAll('[name]:enabled')) {
      const key = field.name;
      if (['delay', 'dur', 'fadein', 'fadeout', 'interval', 'smooth'].includes(key)) {
        configureTimeInput(field, mod[key], twHostStart(host) + (key === 'delay' ? 0 : mod.delay));
      } else field.value = mod[key] ?? '';
    }
    $('mod-pop-err').textContent = '';
    modEditor = { host, mod, committed: mod.expr, before: null };
    syncModSampling();
    formulaDock.append(modForm);
    modForm.hidden = false;
    formulaDock.hidden = false;
    $('modq-box').open = true;
    if (mod.kind === 'formula') {
      formulaEditor = modEditor;
      formulaInput.value = formulaDrafts.get(mod) ?? mod.expr;
      $('mod-pop-err').textContent = parseFormula(formulaInput.value, host).err || '';
      formulaInput.parentElement.classList.add('is-highlighted');
      paintFormula();
    }
    renderModQueue();
    formulaDock.parentElement.scrollIntoView({ block: 'nearest' });
    drawTimeline();
  }

  function syncModSampling() {
    if (!modEditor) return;
    const { host, mod } = modEditor;
    const spawn = spawnMod(host, mod);
    const sample = modForm.elements.sample;
    sample.value = spawn ? 'spawn' : 'frame';
    sample.disabled = mod.kind === 'shaker' || !modRuntimeProps(host).includes(mod.prop);
    sample.closest('label').hidden = mod.kind === 'shaker';
    for (const key of ['delay', 'dur', 'fadein', 'fadeout', 'interval', 'smooth']) {
      const input = modForm.elements[key];
      input.closest('label').hidden = spawn;
      input.disabled = spawn || !!input.closest('[data-mod-kind]')?.hidden;
    }
    $('mod-sampling-hint').textContent = spawn ?
      msg('生成时计算一次并叠加到初始值；t 为 0，time 为原始生成帧。开关按 0/非 0，整数四舍五入，枚举须为有效选项。') :
      msg('每帧叠加到属性的缓动值；base 为初始值。随机初始值请选择生成时计算。');
    $('mod-random-hint').textContent = spawn ? msg('生成时的随机取值在拖动、重载和导出后保持一致。') : msg('随机函数在预览和实机中各自采样。');
  }

  function applyModFields(requireValidFormula) {
    const host = modEditor?.host;
    const index = (host?.mods || []).indexOf(modEditor?.mod);
    if (index < 0) { closeFormulaInspector(); return; }
    const original = host.mods[index];
    const raw = { ...original, ...Object.fromEntries(new FormData(modForm)) };
    for (const key of ['delay', 'dur', 'fadein', 'fadeout', 'interval', 'smooth']) {
      if (modForm.elements[key].disabled) continue;
      raw[key] = readTimeValue(raw[key], twHostStart(host) + (key === 'delay' ? 0 : original.delay), original[key]);
    }
    if (raw.kind === 'formula' && !requireValidFormula) raw.expr = original.expr;
    if (raw.kind === 'formula' && requireValidFormula) {
      const { err } = parseFormula(raw.expr, host);
      $('mod-pop-err').textContent = err || '';
      if (err) return;
    }
    commitFormulaPreview();
    const next = normalizedMods({ mods: [raw] }, modHostProps(host))[0];
    if (JSON.stringify(next) !== JSON.stringify(original)) {
      pushUndo();
      Object.assign(original, next);
      if (!next.sample) delete original.sample;
      syncModSampling();
      if (original.kind === 'shaker') showShakerInfo(host, original);
      const label = formulaDock.parentElement.querySelector('summary')?.firstChild;
      if (label) label.textContent = modQueueLabel(host, original);
      refreshFormulaPreview();
      save();
    }
  }
  modForm.addEventListener('submit', event => {
    event.preventDefault();
    applyModFields(true);
  });
  modForm.addEventListener('change', event => {
    if (event.target === formulaInput || !modForm.checkValidity()) return;
    applyModFields(false);
  });
  $('mod-pop-close').onclick = () => { closeFormulaInspector(); renderModQueue(); };

  for (const button of document.querySelectorAll('[data-mod-add]')) {
    button.onclick = () => {
      const host = twqHost();
      const [prop] = modHostProps(host);
      if (!prop) return;
      const id = (host.mods || []).reduce((max, mod) => Math.max(max, mod.id), 0) + 1;
      pushUndo();
      const kind = button.dataset.modAdd;
      const delay = kind === 'shaker' ? Math.max(0, curTime - twHostStart(host)) : 0;
      host.mods = normalizedMods({ mods: [...(host.mods || []), { id, prop, kind, delay }] }, modHostProps(host));
      twOpenState[twHostKey(host)] = true;
      renderAll();
      save();
      openModPop({ host, index: host.mods.length - 1 });
    };
  }

  $('twq-list').addEventListener('click', function (e) {
    const deleting = e.target.closest('.twq-del');
    const summary = e.target.closest('.twq-fold > summary');
    if (summary && !deleting) {
      e.preventDefault();
      const card = summary.parentElement;
      const host = twqHost();
      const tween = host?.tws[Number(card.dataset.card)];
      const opened = host && openTweenCards.get(host);
      if (!tween || !opened) return;
      card.open = !card.open;
      if (card.open) opened.add(tween);
      else opened.delete(tween);
      return;
    }
    const row = e.target.closest('.twq-row');
    const card = e.target.closest('.twq-fold');
    if (!row && !deleting) return;
    const i = Number(row?.dataset.i ?? card?.dataset.card);
    if (!Number.isInteger(i)) return;
    if (e.target.closest('.curve-edit')) {
      const host = twqHost();
      if (!host) return;
      const targets = twqTargets();
      if (targets.length === 1) openTwPop({ host, key: twHostKey(host), index: i });
      else {
        if (playing) setPlaying(false);
        const matching = targets.filter(b => b.tws?.[i]);
        editCurve(host.tws[i], {
          title: msg('缓动') + ' #' + (i + 1) + ' · ' + matching.length + msg(' 个对象'),
          canCustomize: () => matching.every(b => customAllowed(b, b.tws[i].prop)),
          apply(data) {
            pushUndo();
            for (const b of matching) Object.assign(b.tws[i], structuredClone(data));
            renderAll();
            save();
          }
        });
      }
      return;
    }
    if (deleting) {
      e.preventDefault();
      pushUndo();
      twqTargets().forEach(function (bb) {
        if (Array.isArray(bb.tws)) replacePresetTracks(bb, 'tws', bb.tws.filter((_, j) => i !== j));
      });
      twSel = null;
      renderAll();
      save();
      return;
    }
    /* 点行（非输入控件）→ 在时间轴上选中这条缓动 */
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'BUTTON') return;
    const host = twqHost();
    if (!host) return;
    twSel = { key: twHostKey(host), index: i };
    twOpenState[twHostKey(host)] = true;
    renderTweenQueue();
    drawTimeline();
  });

  $('preset-edit-mods').addEventListener('click', () => {
    if (!modHostProps(twqHost()).length) return;
    openInspector('mods');
    renderTweenQueue();
  });

  $('btn-twq-add').addEventListener('click', function () {
    const prop = twqProps()[0]?.[0];
    const host = twqHost();
    if (!host || !prop) return;
    pushUndo();
    twqTargets().forEach(function (bb) {
      if (!Array.isArray(bb.tws)) bb.tws = [];
      const tween = twqDefault(bb, prop);
      tween.delay = fitTween(bb, tween, 0);
      bb.tws.push(tween);
    });
    const index = host.tws.length - 1;
    selectTw({ host, key: twHostKey(host), index });
    save();
  });

  $('a-tw').addEventListener('click', function () {
    selectBoardInspector('tweens');
  });

  function setVal(el, v) {
    if (typeof el === 'string') el = $(el);
    if (!el) return;
    if (document.activeElement === el) return;
    el.value = v;
  }

  // One velocity vector, two input formats. Keep the heading if the speed is zero.
  function hasFreeVelocity(b) {
    return isBoardLayer(b) || b && ['bullet', 'normal', 'arrow', 'circle', 'solid', 'pairH', 'pairV'].includes(b.kind);
  }
  function moveDirection(b) {
    return b.hspeed || b.vspeed ? normAngle(Math.atan2(-b.vspeed, b.hspeed) * 180 / Math.PI) : b.direction ?? 0;
  }
  for (const key of ['speed', 'direction']) {
    const input = $('i-' + key);
    input.addEventListener('focus', pushUndo);
    input.addEventListener('input', () => {
      const value = input.valueAsNumber;
      if (!Number.isFinite(value)) return;
      for (const b of state.bones) {
        if (!selected.has(b.id) || !hasFreeVelocity(b)) continue;
        const speed = key === 'speed' ? Math.max(0, value) : Math.hypot(b.hspeed, b.vspeed);
        b.direction = key === 'direction' ? normAngle(value) : moveDirection(b);
        const delta = rotatePoint(speed, 0, b.direction);
        b.hspeed = Math.abs(delta.x) < 1e-12 ? 0 : delta.x;
        b.vspeed = Math.abs(delta.y) < 1e-12 ? 0 : delta.y;
      }
      renderAll();
      save();
    });
  }

  function applyField(key, value) {
    [...state.bones, state.camera].forEach(function (b) {
      if (!selected.has(b.id) || (b === state.camera && key === 'time')) return;
      if (unusedBoneFields(b).includes(key === 'auto_destroy' ? 'auto' : key)) return;
      const field = boneMode(b).definition.parameters[key];
      const frames = key === 'time' ? readTimeValue(value) : key === 'duration' ? readTimeValue(value, b.time) : value;
      const number = typeof frames === 'number'
        ? clamp(frames, field?.minimum ?? -Infinity, field?.maximum ?? Infinity) : frames;
      switch (key) {
        case 'x': b.x = number - (b.kind === 'blaster' ? twBase(b, 'targetX') : 0); break;
        case 'y': b.y = number - (b.kind === 'blaster' ? twBase(b, 'targetY') : 0); break;
        case 'length': b.length = number; break;
        case 'angle':
          if (b.kind === 'blaster') {
            b.angle += number - twBase(b, 'targetAngle');
            b.targetAngle = number;
          } else b.angle = normAngle(number);
          break;
        case 'rotate': b.rotate = number; break;
        case 'duration': b.duration = Math.round(isEmitter(b) ? Math.max(-1, number) : number); break;
        case 'hspeed': case 'vspeed':
          if (hasFreeVelocity(b)) b.direction = moveDirection(b);
          b[key] = number;
          break;
        case 'time': b.time = Math.round(number); break;
        case 'type': if (Object.hasOwn(field?.options || {}, number)) b.type = number; break;
        case 'out': b.out = value ? 1 : 0; break;
        case 'auto_destroy': b.auto_destroy = !!value; break;
      }
    });
    renderAll();
    save();
  }

  ['x', 'y', 'length', 'angle', 'rotate', 'duration', 'hspeed', 'vspeed', 'time'].forEach(function (key) {
    const el = inputs[key];
    el.addEventListener('focus', pushUndo);
    el.addEventListener('input', function () {
      const v = parseFloat(el.value);
      if (isNaN(v)) return;
      applyField(key, v);
    });
  });
  inputs.type.addEventListener('change', function () {
    pushUndo();
    applyField('type', parseInt(inputs.type.value, 10));
  });
  inputs.out.addEventListener('change', function () {
    pushUndo();
    applyField('out', inputs.out.checked);
  });
  inputs.auto.addEventListener('change', function () {
    pushUndo();
    applyField('auto_destroy', inputs.auto.checked);
  });

  ['a-x', 'a-y', 'a-angle', 'a-up', 'a-down', 'a-left', 'a-right'].forEach(function (id) {
    const el = $(id);
    el.addEventListener('focus', pushUndo);
    el.addEventListener('input', function () {
      const v = parseFloat(el.value);
      if (isNaN(v)) return;
      const k = id.slice(2);
      state.board[k] = ['up', 'down', 'left', 'right'].includes(k) ? Math.max(10, v) : v;
      renderAll();
      save();
    });
  });

  function shapeSideKeys(shape, side) {
    if (shape === 'rect') return [side];
    if (shape === 'circle' || shape === 'round') return ['left', 'right', 'up', 'down'];
    return ['left', 'right'].includes(side) ? ['left', 'right'] : ['up', 'down'];
  }
  function shapeSizeLabel() {
    const a = boardView();
    return msg(shapes[a.shape]) + ' · ' + fmt(a.left * 2) + ' × ' + fmt(a.up * 2);
  }
  function syncShapePanel() {
    const a = state.board, frame = Math.floor(curTime), value = shapeAt(a, frame);
    const rect = value.shape === 'rect', square = ['circle', 'round'].includes(value.shape);
    const select = $('a-shape');
    if (!rect) $('a-rect').textContent = shapeSizeLabel();
    if (select.dataset.lang !== document.documentElement.lang) {
      select.dataset.lang = document.documentElement.lang;
      select.replaceChildren(...Object.entries(shapes).map(([k, name]) => new Option(msg(name), k)));
    }
    select.value = value.shape;
    $('a-sides').parentElement.hidden = value.shape !== 'polygon';
    $('a-corner').parentElement.hidden = value.shape !== 'round';
    setVal('a-sides', value.sides); setVal('a-corner', value.corner);
    for (const key of ['left', 'right', 'up', 'down']) $('a-' + key).parentElement.hidden = !rect;
    $('shape-radii').hidden = rect;
    $('a-ry').parentElement.hidden = square;
    $('shape-radius-label').textContent = msg(square ? '半径' : '横向半径');
    const rx = (a.left + a.right) / 2, ry = (a.up + a.down) / 2;
    setVal('a-rx', square ? Math.min(rx, ry) : rx); setVal('a-ry', ry);
    const keys = [{ ...shapeAt(a, 0), time: 0 }, ...(a.shapeKeys || [])];
    const current = keys.findLast(key => key.time <= frame);
    $('a-del-shape').hidden = !frame || current.time !== frame;
    const row = $('shape-keys');
    const sig = [select.dataset.lang, current.time, ...keys.map(k => k.time + k.shape)].join('|');
    if (row.dataset.signature === sig) return;
    row.dataset.signature = sig;
    row.replaceChildren(...keys.map(k => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = k.time + ' · ' + msg(shapes[k.shape]);
      button.setAttribute('aria-pressed', String(current === k));
      button.onclick = () => { if (playing) setPlaying(false); seek(k.time); };
      return button;
    }));
  }
  function writeShape(edit) {
    const a = state.board, frame = Math.floor(curTime);
    const current = shapeAt(a, frame);
    const value = { ...current, ...edit };
    if (value.shape !== current.shape || value.sides !== current.sides) delete value.polygonPoints;
    if (!frame) {
      delete a.polygonPoints;
      Object.assign(a, value);
    }
    else {
      a.shapeKeys = (a.shapeKeys || []).filter(k => k.time !== frame);
      if (edit) a.shapeKeys.push({ ...value, time: frame });
      a.shapeKeys.sort((l, r) => l.time - r.time);
    }
  }
  function changeShape(edit) {
    if (playing) setPlaying(false);
    pushUndo();
    writeShape(edit);
    renderAll(); save();
  }
  $('a-shape').onchange = e => changeShape({ shape: e.target.value });
  $('a-del-shape').onclick = () => changeShape(null);
  for (const key of ['sides', 'corner', 'rx', 'ry']) {
    $('a-' + key).onchange = e => {
      const v = e.target.valueAsNumber;
      if (!Number.isFinite(v)) { e.target.blur(); syncShapePanel(); return; }
      if (key === 'sides') return changeShape({ sides: clamp(Math.round(v), 3, 32) });
      if (key === 'corner') return changeShape({ corner: Math.max(1, v) });
      pushUndo();
      for (const side of shapeSideKeys(shapeAt(state.board, curTime).shape, key === 'rx' ? 'left' : 'up')) {
        state.board[side] = Math.max(10, v);
      }
      renderAll(); save();
    };
  }

  $('a-reset').addEventListener('click', function () {
    pushUndo();
    state.board = defaultWorkspaceBoard(presetsView);
    renderAll();
    save();
  });

  /* ---------------- 列表 ---------------- */
  const listEl = $('bone-list');
  const collapsedObjectTracks = new WeakMap();
  const renderedTracks = [];

  function trackLabel(lane) {
    return state.trackNames?.[lane] || { board: msg('战斗框'), camera: msg('摄像机'), soul: msg('灵魂') }[lane] || msg('轨道 ') + (lane + 1);
  }

  function objectLabel(b) {
    if (isBoardLayer(b)) return (b.kind === 'boardCut' ? '− ' : '+ ') + (b.name?.trim() || OBJECT_LABELS[b.kind] + ' · ' + msg(shapes[layerShape(b)]) + ' #' + b.id);
    return b.name?.trim() || (b.kind === 'attack' && msg(attackNames[b.attack?.mode] || '攻击段') + ' #' + b.id) || (b.kind === 'presetInstance' && presetById(b.presetId)?.name) ||
      b.assetName || (OBJECT_LABELS[b.kind] || msg('骨头')) + ' #' + b.id;
  }

  function objectTrackGroups(include = () => true) {
    const order = new Map(state.bones.map((bone, index) => [bone.id, index]));
    return twLanePack(state.bones).flatMap((lane, index) => {
      const bones = lane.items.map(({ b }) => b).filter(include)
        .sort((a, b) => order.get(a.id) - order.get(b.id));
      return bones.length ? [[index, bones]] : [];
    });
  }

  function objectTrackOptions(groups) {
    return groups.map(([lane, bones]) => {
      const group = document.createElement('optgroup');
      group.label = trackLabel(lane);
      group.append(...bones.map(b => new Option(objectLabel(b), b.id)));
      return group;
    });
  }

  function renderGroupedObjectPicker(control) {
    const previous = control.nextElementSibling;
    if (previous?.classList.contains('object-picker')) previous.remove();
    control.hidden = true;
    const picker = document.createElement('details');
    picker.className = 'object-picker';
    const summary = document.createElement('summary');
    const options = document.createElement('div');
    options.className = 'object-picker-options';
    function choice(option) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.value = option.value;
      button.textContent = option.textContent;
      button.disabled = option.value === 'mixed';
      button.onclick = () => {
        picker.open = false;
        control.value = option.value;
        syncGroupedObjectPicker(control);
        control.dispatchEvent(new Event('change', { bubbles: true }));
        if (summary.isConnected) summary.focus();
      };
      return button;
    }
    // The target list changes on selection. Only create its visible controls
    // if the user actually expands the picker, and reuse them on later opens.
    picker.ontoggle = () => {
      if (!picker.open || !picker.isConnected || options.childElementCount) return;
      for (const item of control.children) {
        if (item instanceof HTMLOptionElement) {
          if (!item.disabled && item.value !== 'mixed') options.append(choice(item));
          continue;
        }
        const track = document.createElement('details');
        track.className = 'object-track';
        const heading = document.createElement('summary');
        heading.textContent = item.label;
        track.append(heading, ...Array.from(item.children, choice));
        options.append(track);
      }
      syncGroupedObjectPicker(control);
    };
    picker.append(summary, options);
    control.after(picker);
  }

  function syncGroupedObjectPicker(control) {
    const picker = control.nextElementSibling;
    picker.querySelector('summary').textContent = control.selectedOptions[0]?.textContent || msg('选择对象');
    for (const button of picker.querySelectorAll('[data-value]')) {
      button.setAttribute('aria-pressed', String(button.dataset.value === control.value));
    }
  }

  document.addEventListener('pointerdown', event => {
    for (const picker of document.querySelectorAll('.object-picker[open]')) {
      if (!picker.contains(event.target)) picker.open = false;
    }
  });

  function renameTrack(lane) {
    const name = prompt(msg('重命名轨道'), trackLabel(lane));
    if (name == null) return;
    pushUndo();
    const tracks = state.trackNames ??= {};
    if (name.trim()) tracks[lane] = name.trim().slice(0, 64);
    else delete tracks[lane];
    renderAll();
    save();
  }

  function renameObject(b) {
    const name = prompt(msg('重命名对象'), objectLabel(b));
    if (name == null) return;
    pushUndo();
    b.name = name.trim();
    renderAll();
    save();
  }



  function renderList() {
    $('scene-board').querySelector('span').textContent = state.trackNames?.board || msg('战斗框');
    $('scene-camera').querySelector('span').textContent = trackLabel('camera');
    $('scene-soul').querySelector('span').textContent = trackLabel('soul');
    const soulVisible = !state.soulHidden;
    const soulToggle = $('scene-soul-vis');
    soulToggle.setAttribute('aria-pressed', String(soulVisible));
    $('btn-del').disabled = selected.size > 0 && !state.bones.some(isSelectedForDeletion) &&
      !emissionSchedule().soulCues.some(isSelectedForDeletion);
    const objects = state.bones.filter(b => !isSoul(b) && b.kind !== 'camera');
    $('bone-count').textContent = '(' + objects.length + ')';
    let collapsed = collapsedObjectTracks.get(state);
    if (!collapsed) collapsedObjectTracks.set(state, collapsed = new Set());
    const escape = value => value.replace(/[&<>]/g, character =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]);
    const bounds = settings.showOut ? playableBoard() : null;
    function item(b) {
      const oob = (bounds && boneOutOfBoard(boneView(b), bounds)) ? '<span class="oob" title="' + msg('越出战斗框') + '">⚠</span>' : '';
      return '<li class="row' + (selected.has(b.id) ? ' selected' : '') + (b.hidden ? ' is-hidden' : '') +
        '" data-id="' + b.id + '" draggable="true" title="' + msg('双击重命名') + '">' +
        '<span class="dot" style="background:' + (isEmitter(b) ? '#6caaf2' : (TYPE_COLORS[b.type] || '#fff')) + '"></span>' +
        '<span class="main" title="' + escape(objectLabel(b)).replace(/"/g, '&quot;') + ' · ' + timeText(b.time) + '">' +
        escape(objectLabel(b)) + ' ' + oob + '</span>' +
        '<span class="sub">' + timeText(b.time) + '</span>' +
        '<button class="tag vis' + (b.hidden ? ' off' : '') + '" data-act="vis" title="' + msg('显示/隐藏') + '" aria-label="' + msg('显示对象') + '" aria-pressed="' + !b.hidden + '">' + (b.hidden ? '<svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-eye-off"/></svg>' : '<svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-eye"/></svg>') + '</button>' +
        '<button class="tag solo' + (b.solo ? ' on' : '') + '" data-act="solo" title="' + msg('独奏') + '" aria-label="' + msg('独奏') + '" aria-pressed="' + !!b.solo + '"><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-headphones"/></svg></button>' +
        '<button class="tag" data-act="rename" title="' + msg('重命名对象') + '" aria-label="' + msg('重命名对象') + '"><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-pencil"/></svg></button>' +
        '<button class="del" title="' + msg('删除') + '" aria-label="' + msg('删除') + '"><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-x"/></svg></button>' +
        '</li>';
    }
    // Reuse unchanged track nodes. A nudge or selection change in a large
    // scene should not recreate every button, SVG and details element.
    const groups = objectTrackGroups();
    groups.forEach(([lane, bones], index) => {
      const html = '<details class="object-track" data-lane="' + lane + '"><summary>' + escape(trackLabel(lane)) +
        ' <button type="button" data-rename-track title="' + msg('重命名轨道') + '" aria-label="' + msg('重命名轨道') +
        '"><svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-pencil"/></svg></button></summary><ul>' +
        bones.map(item).join('') + '</ul></details>';
      const row = listEl.children[index] || listEl.appendChild(document.createElement('li'));
      if (renderedTracks[index] !== html) {
        row.innerHTML = html;
        renderedTracks[index] = html;
      }
      const group = row.firstElementChild, open = !collapsed.has(lane);
      if (group.open !== open) group.open = open;
    });
    renderedTracks.length = groups.length;
    while (listEl.childElementCount > groups.length) listEl.lastElementChild.remove();
  }

  listEl.addEventListener('dblclick', function (e) {
    const row = e.target.closest('.row');
    if (!row || e.target.closest('button')) return;
    const b = boneById(parseInt(row.dataset.id, 10));
    if (!b) return;
    renameObject(b);
  });

  listEl.addEventListener('click', function (e) {
    const summary = e.target.closest('.object-track > summary');
    if (summary) {
      e.preventDefault();
      const group = summary.parentElement;
      const lane = Number(group.dataset.lane);
      if (e.target.closest('[data-rename-track]')) renameTrack(lane);
      else {
        group.open = !group.open;
        const collapsed = collapsedObjectTracks.get(state);
        if (group.open) collapsed.delete(lane);
        else collapsed.add(lane);
      }
      return;
    }
    const row = e.target.closest('.row');
    if (!row) return;
    const id = parseInt(row.dataset.id, 10);
    const act = e.target.closest('button')?.dataset.act;
    if (act === 'rename') { renameObject(boneById(id)); return; }
    if (act === 'vis' || act === 'solo') {
      const b = boneById(id);
      if (!b) return;
      pushUndo();
      if (act === 'vis') {
        b.hidden = !b.hidden;
        if (isSoul(b) && b.hidden) stopGameEffect('snd_dong');
      } else b.solo = !b.solo;
      draw();
      drawTimeline();
      renderList();
      save();
      return;
    }
    if (e.target.classList.contains('del')) {
      selected = new Set([id]);
      deleteSelected();
      return;
    }
    if (e.ctrlKey || e.metaKey) selectToggle(id);
    else if (e.shiftKey) selectRange(id);
    else selectSingle(id);
    if (inspectorView === 'board') openInspector('properties');
    twSel = modSel = null;
    const b = boneById(id);
    if (b) curTime = clamp(b.time, 0, timelineTotal());
    tlReveal(id);
    renderAll();
    revealRows();
  });

  listEl.addEventListener('dragstart', function (e) {
    const row = e.target.closest('.row');
    if (!row) return;
    dragRowId = parseInt(row.dataset.id, 10);
    e.dataTransfer.setData('text/plain', String(dragRowId));
    e.dataTransfer.setData(objectDragType, String(dragRowId));
    e.dataTransfer.effectAllowed = 'copyMove';
  });
  listEl.addEventListener('dragover', function (e) {
    const row = e.target.closest('.row');
    if (!row || dragRowId == null) return;
    e.preventDefault();
    listEl.querySelectorAll('.row.dragover').forEach(function (r) { r.classList.remove('dragover'); });
    row.classList.add('dragover');
  });
  listEl.addEventListener('dragleave', function (e) {
    const row = e.target.closest('.row');
    if (row) row.classList.remove('dragover');
  });
  listEl.addEventListener('drop', function (e) {
    const row = e.target.closest('.row');
    if (!row || dragRowId == null) return;
    e.preventDefault();
    const targetId = parseInt(row.dataset.id, 10);
    const from = state.bones.findIndex(function (b) { return b.id === dragRowId; });
    const to = state.bones.findIndex(function (b) { return b.id === targetId; });
    dragRowId = null;
    if (from < 0 || to < 0 || from === to) { renderList(); return; }
    pushUndo();
    const item = state.bones.splice(from, 1)[0];
    state.bones.splice(to, 0, item);
    renderAll();
    save();
  });
  listEl.addEventListener('dragend', function () {
    dragRowId = null;
    listEl.querySelectorAll('.row.dragover').forEach(row => row.classList.remove('dragover'));
    renderList();
  });

  /* ---------------- 时间轴 ---------------- */
  const tlCv = $('tl-cv');
  const tlCtx = tlCv.getContext('2d');
  const tlScroll = $('tl-scroll');
  const tlContent = $('tl-content');
  const tlRuler = $('tl-ruler');
  const tlRulerCtx = tlRuler.getContext('2d');
  let markerLayout = null;
  const tlGrip = $('tl-grip');
  const tlTip = $('tl-tip');

  /* 时间轴高度：拖手柄自由调整，双击恢复默认，记在 localStorage */
  function applyTlHeight(saveIt) {
    const maxH = Math.max(TL_H_MIN, window.innerHeight - 240);
    tlHeight = clamp(Math.round(tlHeight), TL_H_MIN, maxH);
    tlScroll.style.height = tlHeight + 'px';
    if (saveIt) {
      try { localStorage.setItem(TL_H_KEY, String(tlHeight)); } catch (e) { /* ignore */ }
    }
  }

  (function initTlHeight() {
    const v = parseFloat(localStorage.getItem(TL_H_KEY));
    if (isFinite(v) && v > 0) tlHeight = v;
    applyTlHeight(false);
  })();

  /* 总长：读取上次设定值 */
  (function initTlTotal() {
    const v = Math.round(parseFloat(localStorage.getItem(TL_TOTAL_KEY)));
    if (isFinite(v) && v > 0) sceneState.total = clamp(v, 10, 60000);
    $('tl-total').value = String(sceneState.total);
  })();

  let gripDrag = null;
  tlGrip.addEventListener('pointerdown', function (e) {
    if (e.button !== 0) return;
    e.preventDefault();
    try { tlGrip.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    gripDrag = { y: e.clientY, h: tlHeight };
  });
  tlGrip.addEventListener('pointermove', function (e) {
    if (!gripDrag) return;
    tlHeight = gripDrag.h - (e.clientY - gripDrag.y);
    applyTlHeight(false);
    drawTimeline();
  });
  ['pointerup', 'pointercancel'].forEach(function (name) {
    tlGrip.addEventListener(name, function () {
      if (!gripDrag) return;
      gripDrag = null;
      applyTlHeight(true);
      drawTimeline();
    });
  });
  tlGrip.addEventListener('dblclick', function () {
    tlHeight = TL_H_DEFAULT;
    applyTlHeight(true);
    drawTimeline();
  });

  function timelineContentHeight(laneCount) {
    return Math.max(TL_RULER + Math.max(1, laneCount) * TL_LANE + 6, tlHeight);
  }
  function tlMetrics() {
    const total = timelineTotal();
    const w = Math.max(320, tlScroll.clientWidth || 320);
    const h = tlContent.offsetHeight || tlHeight;
    const x0 = clamp(Math.round(w * 0.15), 84, 150), x1 = w - TL_PAD_R;
    const span = Math.max(1, x1 - x0);
    const viewSpan = Math.max(1, Math.round(total / tlZoom));
    tlOffset = clamp(tlOffset, 0, Math.max(0, total - viewSpan));
    return { total: total, w: w, h: h, x0: x0, x1: x1, span: span,
             viewSpan: viewSpan, off: tlOffset, ppf: span / viewSpan };
  }
  function tlX(t, m) { return m.x0 + (t - m.off) * m.ppf; }
  function tlTimeAt(x, m) { return clamp(Math.round(m.off + (x - m.x0) / m.ppf), 0, m.total); }
  function tlTimeAtF(x, m) { return m.off + (x - m.x0) / m.ppf; }

  /* ================= 缓动子轨（原型） ================= */
  const TW_COLORS = {
    x: '#4ea1ff', y: '#38c7a0', angle: '#ffb454', length: '#b58cff',
    hspeed: '#ff7a8a', vspeed: '#ffa06b', rotate: '#d98cff', alpha: '#8fd6ff',
    up: '#6fc3ff', down: '#4fd6b8', left: '#ffd166', right: '#e08cff'
  };
  let twSel = null;        // { key, index }
  let twOpenState = {};    // 每根骨头的显式展开状态
  let tlOpenAll = true;
  const keepTweenSubtracks = $('tl-keep-open');
  const keepTweenSubtracksKey = 'uteu_keep_tween_subtracks';
  try { keepTweenSubtracks.checked = localStorage.getItem(keepTweenSubtracksKey) !== 'false'; } catch {}
  keepTweenSubtracks.addEventListener('change', () => {
    try { localStorage.setItem(keepTweenSubtracksKey, String(keepTweenSubtracks.checked)); } catch {}
    drawTimeline();
  });

  function resetTweenSubtracksOnSelection() {
    if (!keepTweenSubtracks.checked) twOpenState = {};
  }
  let tlOnlySel = false;   // 只展示选中元素的缓动

  function twHostKey(host) { return host === state.board ? 'board' : host === state.camera ? 'camera' : ('b' + host.id); }
  function twHostStart(host) { return host === state.board ? 0 : (creationHost(host).time || 0); }
  function twHostTws(host) { return Array.isArray(host.tws) ? host.tws : []; }
  function twTimes(tw, host) {
    const s = twHostStart(host) + Math.max(0, tw.delay || 0);
    return { s: s, e: s + Math.max(1, tw.dur || 1) };
  }
  function twIsOpen(host) {
    if (!tlOpenAll || !(twHostTws(host).length || host.mods?.length)) return false;
    const on = host === state.board ? boardSelected : selected.has(host.id);
    if (!on && !keepTweenSubtracks.checked) return false;
    const key = twHostKey(host);
    if (twOpenState[key] !== undefined) return twOpenState[key];
    /* 选中后默认收起缓动子轨，双击对象条再展开 */
    return false;
  }
  function twHostByKey(key) {
    if (key === 'board') return state.board;
    if (key === 'camera') return state.camera;
    return boneById(Number(String(key).replace(/^b/, ''))) || null;
  }
  function twCurrent() {
    if (!twSel) return null;
    const host = twHostByKey(twSel.key);
    if (!host) return null;
    const tw = twHostTws(host)[twSel.index];
    if (!tw) return null;
    return { host: host, tw: tw, index: twSel.index, key: twSel.key };
  }
  /* 轨道排版：手动指定的轨道优先落位，其余按开始帧自动装箱；同一轨道内不重叠 */
  function timelineBarDuration(b) {
    b = creationHost(b);
    if (b.kind === 'camera') return 1;
    if (b.repeatEffect?.sequence) {
      const life = objectLifespan(b);
      return Number.isFinite(life) ? life : -1;
    }
    if (Number.isSafeInteger(b.timelineCut)) return b.timelineCut;
    if (b.kind === 'audio') return audioEndFrame(b) - b.time;
    if (b.kind === 'presetInstance' || b.kind === 'loop') {
      const life = objectLifespan(b);
      return Number.isFinite(life) ? life : -1;
    }
    return b.kind === 'blaster' ? blasterLifespan(b) : b.duration;
  }

  let packedTimeline = null;
  function twLanePack(list, override) {
    const meta = list.filter((b) => !isSoul(b)).map(function (b) {
      const ov = override ? override.get(b.id) : null;
      const t = ov ? ov.t : (creationHost(b).time || 0);
      const d = ov ? ov.d : timelineBarDuration(b);
      const tr = ov && ov.track !== undefined ? ov.track : b.track;
      return { b: b, t: t, end: d < 0 ? Infinity : t + d, track: typeof tr === 'number' ? tr : null };
    });
    // Compare the effective timing, including audio and generated lifetimes.
    // A preview has its own temporary layout and must never replace the main one.
    const previous = !override && packedTimeline;
    if (previous && previous.meta.length === meta.length && meta.every((item, i) => {
      const old = previous.meta[i];
      return old.b === item.b && old.t === item.t && old.end === item.end && old.track === item.track;
    })) return previous.lanes;
    const lanes = [];
    if (!override) packedTimeline = { meta: meta.slice(), lanes };
    meta.sort(function (p, q) { return p.t - q.t || p.b.id - q.b.id; });
    function laneAt(i) {
      while (lanes.length <= i) lanes.push({ items: [] });
      return lanes[i];
    }
    const auto = [];
    meta.forEach(function (it) {
      if (it.track == null || it.track < 0) { auto.push(it); return; }
      laneAt(Math.floor(it.track)).items.push(it);
    });
    const overlaps = function (lane, it) {
      return lane.items.some(function (o) { return o.t < it.end && it.t < o.end; });
    };
    auto.forEach(function (it) {
      for (let i = 0; i < lanes.length; i++) {
        if (!overlaps(lanes[i], it)) { lanes[i].items.push(it); return; }
      }
      lanes.push({ items: [it] });
    });
    lanes.forEach(function (lane) {
      lane.items.sort(function (p, q) { return p.t - q.t || p.b.id - q.b.id; });
    });
    return lanes;
  }

  /* 目标轨道上的就地吸附：与已有对象冲突时，取最近的合法开始帧（紧贴对象首或尾） */
  function tlFitTime(desired, d, items, exclude) {
    const endOf = function (o) {
      const duration = timelineBarDuration(o);
      return duration < 0 ? Infinity : o.time + duration;
    };
    const others = items.filter(function (o) { return !exclude.has(o.id); });
    const clash = function (t) {
      const e = d < 0 ? Infinity : t + d;
      return others.some(function (o) { return o.time < e && t < endOf(o); });
    };
    if (!clash(desired)) return Math.round(desired);
    const cands = [];
    others.forEach(function (o) {
      if (Number.isFinite(endOf(o))) cands.push(endOf(o));
      if (d >= 0) cands.push(o.time - d);
    });
    let maxEnd = 0;
    others.forEach(function (o) { maxEnd = Math.max(maxEnd, endOf(o)); });
    cands.push(maxEnd);
    let best = null, bestD = Infinity;
    cands.forEach(function (c) {
      if (!isFinite(c)) return;
      c = Math.round(c);
      if (c < 0 || clash(c)) return;
      const dd = Math.abs(c - desired);
      if (dd < bestD) { bestD = dd; best = c; }
    });
    return best;
  }

  const MOD_COLORS = { formula: '#e7a66b', random: '#c391cf', shaker: '#89dcd1' };

  function pushModRows(rows, host) {
    (host.mods || []).forEach((mod, index) => {
      rows.push({ kind: 'mod', host, key: twHostKey(host), index, mod });
    });
  }

  function modTimes(row) {
    if (spawnMod(row.host, row.mod)) { const s = twHostStart(row.host); return { s, e: s + 1 }; }
    const start = twHostStart(row.host) + row.mod.delay;
    return { s: start, e: Math.max(start, Math.min(timelineTotal(), start + modDuration(row.mod, row.host))) };
  }

  function drawModBar(g, m, row, y, height) {
    const time = modTimes(row);
    const left = tlX(time.s, m);
    const right = tlX(time.e, m);
    const width = Math.max(3, right - left);
    if (row.mod.delay > 0) {
      const origin = tlX(twHostStart(row.host), m);
      g.fillStyle = 'rgba(255,255,255,0.08)';
      g.fillRect(origin, y + height / 2 - 1, left - origin, 2);
    }
    g.fillStyle = MOD_COLORS[row.mod.kind];
    g.globalAlpha = 0.72;
    g.fillRect(left, y + 2, width, height - 4);
    g.globalAlpha = 1;
    if (row.mod.kind === 'random' || row.mod.shake_random) {
      g.save();
      g.beginPath();
      g.rect(left, y + 2, width, height - 4);
      g.clip();
      g.beginPath();
      g.strokeStyle = '#3b2744';
      for (let x = Math.max(m.x0 - height, left - height); x < Math.min(right, m.w + height); x += 6) {
        g.moveTo(x, y + height);
        g.lineTo(x + height, y);
      }
      g.stroke();
      g.restore();
    }
    if (row.host !== state.board && Number.isFinite(objectLifespan(row.host))) {
      const lifetimeEnd = tlX(boneEnd(row.host), m);
      if (lifetimeEnd < right) {
        g.fillStyle = 'rgba(0,0,0,0.45)';
        g.fillRect(Math.max(left, lifetimeEnd), y + 2, right - Math.max(left, lifetimeEnd), height - 4);
      }
    }
    if (modSel?.key === row.key && modSel.id === row.mod.id) {
      g.strokeStyle = '#e4efff';
      g.strokeRect(left, y + 2, width, height - 4);
    }
  }

  function pushTweenRows(rows, host) {
    const grouped = new Map();
    for (const [index, tw] of twHostTws(host).entries()) {
      if (!grouped.has(tw.prop)) grouped.set(tw.prop, []);
      grouped.get(tw.prop).push({ tw, index });
    }
    for (const clips of grouped.values()) {
      const lanes = [];
      clips.sort((a, b) => twSpan(a.tw).s - twSpan(b.tw).s || a.index - b.index);
      for (const clip of clips) {
        const span = twSpan(clip.tw);
        let lane = lanes.find(item => item.end <= span.s);
        if (!lane) {
          lane = { clips: [], end: 0 };
          lanes.push(lane);
        }
        lane.clips.push(clip);
        lane.end = span.e;
      }
      for (const lane of lanes) {
        rows.push({ kind: 'tw', host, key: twHostKey(host), ...lane.clips[0], clips: lane.clips });
      }
    }
  }

  function tweenIsSelected(key, index) {
    return twSel?.key === key && (twSel.indices ? twSel.indices.includes(index) : twSel.index === index);
  }

  function fitTweenGroup(host, group, desired, exclude = null) {
    const blocked = [];
    const candidates = new Set([desired, 0]);
    for (const item of group) {
      const relative = twSpan(item);
      for (const other of twHostTws(host)) {
        if (other === exclude || item.prop !== other.prop) continue;
        const existing = twSpan(other);
        const left = existing.s - relative.e;
        const right = existing.e - relative.s;
        blocked.push([left, right]);
        if (left >= 0) candidates.add(left);
        if (right >= 0) candidates.add(right);
      }
    }
    return [...candidates].filter(start => !blocked.some(([a, b]) => start > a && start < b))
      .sort((a, b) => Math.abs(a - desired) - Math.abs(b - desired) || b - a)[0];
  }

  function fitTween(host, tween, desired) {
    return fitTweenGroup(host, [{ ...tween, delay: 0 }], Math.max(0, desired), tween);
  }

  function twRows(override) {
    const rows = [];
    if (!tlOnlySel || boardSelected) {
      rows.push({ kind: 'bone', host: state.board, key: 'board' });
      if (twIsOpen(state.board)) {
        pushTweenRows(rows, state.board);
        pushModRows(rows, state.board);
      }
    }
    if (!tlOnlySel || selected.has('camera')) {
      rows.push({ kind: 'camera', host: state.camera, key: 'camera' });
      if (twIsOpen(state.camera)) {
        pushTweenRows(rows, state.camera);
        pushModRows(rows, state.camera);
      }
    }
    const souls = effectiveSoulCues(emissionSchedule().soulCues, b => {
      const parent = b.emissionRoot == null ? null : boneById(b.emissionRoot);
      const offset = parent ? (override?.get(parent.id)?.t ?? parent.time) - parent.time : 0;
      return (override?.get(b.id)?.t ?? b.time) + offset;
    });
    if (!souls.length || souls[0].t > 0) souls.unshift({ b: fallbackSoul, t: 0 });
    souls.forEach((item, i) => { item.end = souls[i + 1]?.t ?? Infinity; });
    rows.push({ kind: 'lane', lane: -1, soul: true, items: souls, key: 'soul' });
    /* 灵魂的位置缓动也挂子轨：选中灵魂就展开，和普通对象双击展开等效 */
    souls.forEach(function (item) {
      const b = item.b;
      if (b === fallbackSoul || !twHostTws(b).length) return;
      if (tlOnlySel && !selected.has(b.id)) return;
      if (!tlOpenAll || (!twIsOpen(b) && !selected.has(b.id))) return;
      pushTweenRows(rows, b);
    });
    twLanePack(state.bones, override).forEach(function (lane, i) {
      const items = tlOnlySel ? lane.items.filter(it => selected.has(it.b.id)) : lane.items;
      if (tlOnlySel && !items.length) return;
      rows.push({ kind: 'lane', lane: i, items, key: 'lane' + i });
      items.forEach(function (it) {
        if (!twIsOpen(it.b)) return;
        pushTweenRows(rows, it.b);
        pushModRows(rows, it.b);
      });
    });
    return rows;
  }
  function twPropAllowed(host, prop) {
    if (host === state.board) return BOARD_PROPS.includes(prop);
    return boneTweenProps(host).some(function ([key]) { return key === prop; });
  }
  const BEATS_PER_BAR = 4;

  function beatGridStep(m) {
    const first = tempoCoordinate(m.off);
    const last = tempoCoordinate(m.off + m.viewSpan);
    const pixelsPerBeat = m.span / Math.max(1e-7, last - first);
    const widths = [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64, 128, 256];
    return widths.find(step => step * pixelsPerBeat >= 14) ?? widths.at(-1);
  }

  function beatGridFrame(beat) {
    return Math.max(0, Math.round(tempoCoordinate(beat, true)));
  }

  function timelineRulerTicks(m) {
    const first = timeCoordinate(m.off);
    const last = timeCoordinate(Math.min(m.total, m.off + m.viewSpan));
    const musical = timeUnit() === 'beats';
    const nice = timeUnit() === 'frames'
      ? [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 2400, 6000, 12000]
      : [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 4, 8, 16, 30, 60, 120, 240, 600, 1200];
    const step = musical ? beatGridStep(m) :
      nice.find(value => value * m.span / Math.max(1e-7, last - first) >= Math.max(52, parseFloat(labelFont) * 3)) ?? nice.at(-1);
    const ticks = [];
    const barPixels = BEATS_PER_BAR * m.span / Math.max(1e-7, last - first);
    const barStride = Math.max(1, step / BEATS_PER_BAR);
    const labelEvery = barStride * Math.max(1, Math.ceil(30 / (barPixels * barStride)));
    for (let index = Math.ceil(Math.max(0, first) / step - 1e-7); index * step <= last + 1e-7; index++) {
      const position = index * step;
      const bar = musical && position % BEATS_PER_BAR === 0;
      const level = !musical || bar ? 2 : Number.isInteger(position) ? 1 : 0;
      let label = musical ? null : fmt(position);
      const barIndex = position / BEATS_PER_BAR;
      if (bar && barIndex % labelEvery === 0) label = barIndex + 1;
      const frame = musical ? beatGridFrame(position) : coordinateFrame(position);
      if (frame > m.total) break;
      const lastTick = ticks.at(-1);
      if (lastTick?.frame === frame) {
        if (level > lastTick.level) Object.assign(lastTick, { label, level });
      } else ticks.push({ frame, label, level });
    }
    return ticks;
  }

  // Rows use document coordinates for painting and hit testing. Only the visible
  // slice is painted, clipped below the pinned ruler, into a viewport-sized bitmap.
  function paintTimelineRows(g, m, rows, paint) {
    const first = Math.floor(m.top / TL_LANE);
    const end = Math.min(rows.length, Math.ceil((m.top + m.h - TL_RULER) / TL_LANE));
    g.save();
    g.beginPath();
    g.rect(0, TL_RULER, m.w, m.h - TL_RULER);
    g.clip();
    g.translate(0, -m.top);
    for (let i = first; i < end; i++) paint(rows[i], i);
    g.restore();
  }

  tlScroll.addEventListener('scroll', () => {
    tlTip.style.display = 'none';
    drawTimeline();
  }, { passive: true });

  function drawTimeline() {
    const rows = twRows();
    const pv = tlDrag?.mode === 'bar' && tlDrag.moved ? tlDrag.preview : null;
    const pvRows = pv ? twRows(pv) : null;
    const count = Math.max(rows.length, pvRows?.length || 0);
    tlScroll.style.minHeight = state.markers?.length ? (TL_TICKS + TL_LABEL_HEIGHT + 16) + 'px' : '';
    let metrics = tlMetrics();
    // Adding a second label row can bring up the scrollbar and change the available width.
    for (let pass = 0; pass < 2; pass++) {
      markerLayout = timelineMarkerLayout(metrics);
      TL_RULER = TL_TICKS + markerLayout.rows * TL_LABEL_HEIGHT;
      tlRuler.style.height = TL_RULER + 'px';
      tlRuler.style.marginBottom = -TL_RULER + 'px';
      tlContent.style.height = timelineContentHeight(count) + 'px';
      if (Math.max(320, tlScroll.clientWidth) === metrics.w) break;
      metrics = tlMetrics();
    }
    const m = { ...metrics, h: tlScroll.clientHeight || tlHeight, top: tlScroll.scrollTop };
    const scale = window.devicePixelRatio || 1;
    const pw = Math.max(1, Math.round(m.w * scale));
    const ph = Math.max(1, Math.round(m.h * scale));
    if (tlCv.width !== pw || tlCv.height !== ph) {
      tlCv.width = pw;
      tlCv.height = ph;
      tlCv.style.width = m.w + 'px';
      tlCv.style.height = m.h + 'px';
    }
    const g = tlCtx;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.clearRect(0, 0, m.w, m.h);
    g.fillStyle = '#080808';
    g.fillRect(0, 0, m.w, m.h);

    /* 泳道底纹：骨头轨隔行，缓动子轨另用浅一档 */
    const soloRows = state.bones.some(function (b) { return !!b.solo; });
    paintTimelineRows(g, m, rows, function (row, i) {
      const y = TL_RULER + i * TL_LANE;
      if (row.kind === 'tw') {
        g.fillStyle = 'rgba(255,255,255,0.015)';
        g.fillRect(0, y, m.w, TL_LANE);
      } else if (i % 2 === 1) {
        g.fillStyle = 'rgba(255,255,255,0.025)';
        g.fillRect(0, y, m.w, TL_LANE);
      }
    });

    /* A/B 循环区间底色 */
    if (abA != null && abB != null && abB > abA) {
      const ax = tlX(abA, m), bx = tlX(abB, m);
      g.fillStyle = 'rgba(255,255,255,0.09)';
      g.fillRect(ax, TL_RULER, Math.max(1, bx - ax), m.h - TL_RULER);
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.fillRect(ax, TL_RULER, 1, m.h - TL_RULER);
      g.fillRect(bx - 1, TL_RULER, 1, m.h - TL_RULER);
    }

    /* 刻度：按可见跨度选择步长（缩放后自动加密/变稀） */
    const ticks = timelineRulerTicks(m);
    const musical = timeUnit() === 'beats';
    const opacity = musical ? [0.035, 0.075, 0.19] : [0.09, 0.09, 0.09];
    g.lineWidth = 1;
    for (const level of [0, 1, 2]) {
      g.strokeStyle = 'rgba(255,255,255,' + opacity[level] + ')';
      g.beginPath();
      for (const tick of ticks) {
        if (tick.level !== level) continue;
        const x = Math.round(tlX(tick.frame, m)) + 0.5;
        g.moveTo(x, TL_RULER);
        g.lineTo(x, m.h);
      }
      g.stroke();
    }

    /* 尺子 */
    g.fillStyle = '#191919';
    g.fillRect(0, 0, m.w, TL_RULER);
    g.font = labelFont;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.strokeStyle = 'rgba(255,255,255,0.3)';
    const tickLabels = [];
    for (const tick of ticks) {
      const x = Math.round(tlX(tick.frame, m)) + 0.5;
      const markHeight = musical ? [3, 6, 10][tick.level] : 4;
      g.beginPath(); g.moveTo(x, TL_TICKS - markHeight); g.lineTo(x, TL_TICKS); g.stroke();
      if (tick.label === null) continue;
      const text = String(tick.label);
      const width = Math.ceil(g.measureText(text).width);
      const left = Math.min(Math.floor(x) + 3, m.w - width - 3);
      if (left >= (tickLabels.at(-1)?.right ?? m.x0 - 4) + 4) tickLabels.push({ text, left, right: left + width });
    }
    const px = tlX(clamp(curTime, 0, m.total), m);
    const hx = tlHover && !tlDrag && tlHoverBoneId == null ? tlX(tlHover.f, m) : null;
    const hover = hx != null && hx >= m.x0 - 1 && hx <= m.x1 + 1;
    const crossesText = drawRulerLabels(g, m, tickLabels, musical, px, hover ? hx : null);

    /* 发射器子弹存活到发射结束之后的尾段：按发射器 id 汇总最晚消失帧 */
    const bulletTail = new Map();
    if (state.bones.some(isEmitter)) {
      for (const plan of emissionSchedule().periodic) {
        let i = plan.count - 1;
        while (plan.skip.has(i)) i--;
        if (i < 0) continue;
        const last = plan.last ??= plan.make(i).bone;
        const id = plan.emitter.id;
        bulletTail.set(id, Math.max(bulletTail.get(id) ?? 0, last.time + objectLifespan(last)));
      }
      for (const shot of emissionSchedule().shots) {
        if (shot.lifeEnd === undefined) continue;   // 嵌套发射器实例，不算子弹
        if (shot.emissionRoot !== shot.emissionSource) continue;
        bulletTail.set(shot.emissionSource,
          Math.max(bulletTail.get(shot.emissionSource) ?? 0, shot.lifeEnd));
      }
    }

    /* 骨头轨 + 缓动子轨 */
    paintTimelineRows(g, m, rows, function (row, i) {
      const y = TL_RULER + i * TL_LANE + 1.5;
      const bh = TL_LANE - 3;

      if (row.kind === 'mod') { drawModBar(g, m, row, y, bh); return; }
      if (row.kind === 'camera') {
        const start = tlX(0, m), end = tlX(m.total, m);
        g.fillStyle = selected.has('camera') ? '#ff0' : '#282828';
        g.fillRect(start, y, Math.max(2, end - start), bh);
        return;
      }
      if (row.kind !== 'tw') {
        const host = row.host;
        if (host === state.board) {
          const ax0 = tlX(0, m), ax1 = tlX(m.total, m);
          g.globalAlpha = boardSelected ? 1 : 0.7;
          g.fillStyle = boardSelected ? '#ff0' : '#363636';
          g.fillRect(ax0, y, Math.max(2.5, ax1 - ax0), bh);
          if (hasShapes(host)) {
            const keys = [{ ...shapeAt(host, 0), time: 0 }, ...(host.shapeKeys || [])];
            g.save(); g.globalAlpha = 1;
            g.font = labelFont; g.textAlign = 'left'; g.textBaseline = 'middle';
            keys.forEach((k, i) => {
              const x = tlX(k.time, m), end = tlX(keys[i + 1]?.time ?? m.total, m);
              if (end < m.x0 || x > m.w || end <= x) return;
              const active = curTime >= k.time && curTime < (keys[i + 1]?.time ?? Infinity);
              g.fillStyle = boardSelected ? '#000' : active ? '#ffff00' : '#eee';
              g.fillRect(x, y, 2, bh);
              const label = msg(shapes[k.shape]);
              if (end - x > g.measureText(label).width + 10) g.fillText(label, x + 6, y + bh / 2);
            });
            g.restore();
          }
          g.globalAlpha = 1;
          if (boardSelected) {
            g.strokeStyle = '#ffffff';
            g.strokeRect(ax0 + 0.5, y + 0.5, Math.max(2, ax1 - ax0 - 1), bh - 1);
          }
          return;
        }
        row.items.forEach(function (it) {
          drawBoneBar(g, m, it.b, y, bh, soloRows, bulletTail, row.soul ? it.end : undefined);
        });
        return;
      }

      for (const { tw, index } of row.clips) {
        const host = row.host;
        const tt = twTimes(tw, host);
        const x0 = tlX(tt.s, m);
        const x1 = tlX(tt.e, m);
        const w = Math.max(3, x1 - x0);
        const col = TW_COLORS[tw.prop] || '#9aa1b2';
        const sel = tweenIsSelected(row.key, index);

        /* 延迟段：骨头起点 → 缓动起点 */
        if ((tw.delay || 0) > 0) {
          const dx0 = tlX(twHostStart(host), m);
          const dx1 = x0;
          const dw = Math.max(0, dx1 - dx0);
          g.fillStyle = 'rgba(255,255,255,0.055)';
          g.fillRect(dx0, y + 2, dw, bh - 4);
          g.save();
          g.beginPath();
          g.rect(dx0, y + 2, dw, bh - 4);
          g.clip();
          g.strokeStyle = 'rgba(255,255,255,0.15)';
          g.lineWidth = 1;
          for (let hx = dx0 - bh; hx < dx1; hx += 5) {
            g.beginPath(); g.moveTo(hx, y + bh); g.lineTo(hx + bh, y); g.stroke();
          }
          g.restore();
        }

        g.globalAlpha = sel ? 0.85 : 0.55;
        g.fillStyle = col;
        const lineY = y + bh / 2;
        if (w >= 28 && bh >= 14) {
          g.globalAlpha = sel ? 0.22 : 0.12;
          g.fillRect(x0, y, w, bh);
          g.globalAlpha = 1;
          if (x1 >= m.x0 && x0 <= m.w) drawCurveClip(g, tw, x0, y, w, bh, sel ? '#ff0' : col);
        } else {
          g.fillRect(x0, lineY - 2, w, 4);
          g.globalAlpha = 1;
        }

        /* 超出骨头存活时长的部分：暗色遮罩 */
        if (host !== state.board && host.duration >= 0) {
          const ex = tlX(host.time + host.duration, m);
          if (ex < x1) {
            g.fillStyle = 'rgba(0,0,0,0.5)';
            g.fillRect(Math.max(x0, ex), y, x1 - Math.max(x0, ex), bh);
          }
        }

        if (sel) {
          g.strokeStyle = 'rgba(130,175,230,0.45)';
          g.strokeRect(x0 + 0.5, y + 0.5, Math.max(2, w - 1), bh - 1);
        }
        const keyY = y + bh / 2;
        const radius = Math.max(2.5, Math.min(4.5, bh / 2 - 1));
        g.lineWidth = 1;
        diamond(g, x0, keyY, radius, sel && twSel.index === index && twSel.edge === 'start' ? '#ff0' : '#d9e0ea', '#252930');
        diamond(g, x1, keyY, radius, sel && twSel.index === index && twSel.edge === 'end' ? '#ff0' : '#d9e0ea', '#252930');
      }
    });

    if (!state.bones.length && m.h - TL_RULER - rows.length * TL_LANE >= 28) {
      g.fillStyle = 'rgba(255,255,255,0.52)';
      g.font = labelFont;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(msg('拖动资源到此处添加弹幕'), (m.w + m.x0) / 2, TL_RULER + rows.length * TL_LANE + 18);
    }

    /* 框选区域 */
    if (tlDrag && tlDrag.mode === 'marquee' && tlDrag.moved) {
      const x1 = Math.min(tlDrag.x, tlDrag.curX), x2 = Math.max(tlDrag.x, tlDrag.curX);
      const y1 = Math.min(tlDrag.y, tlDrag.curY) - m.top, y2 = Math.max(tlDrag.y, tlDrag.curY) - m.top;
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(x1, y1, x2 - x1, y2 - y1);
      g.strokeStyle = 'rgba(255,255,255,0.75)';
      g.lineWidth = 1;
      g.strokeRect(x1 + 0.5, y1 + 0.5, Math.max(1, x2 - x1 - 1), Math.max(1, y2 - y1 - 1));
    }

    /* 悬停目标帧辅助线 */
    if (hover) {
      g.strokeStyle = 'rgba(255,255,255,0.28)';
      g.setLineDash([3, 3]);
      g.beginPath();
      g.moveTo(Math.round(hx) + 0.5, TL_TICKS - 6);
      g.lineTo(Math.round(hx) + 0.5, m.h);
      g.stroke();
      g.setLineDash([]);
    }

    /* 播放头 */
    const playheadColor = '#ffffff';
    g.strokeStyle = playheadColor;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(Math.round(px) + 0.5, crossesText ? TL_TICKS - 5 : 0);
    g.lineTo(Math.round(px) + 0.5, m.h);
    g.stroke();
    g.fillStyle = playheadColor;
    g.beginPath();
    g.moveTo(px - 4, 0);
    g.lineTo(px + 4, 0);
    g.lineTo(px, 6);
    g.closePath();
    g.fill();
    /* 拖动对象时：落点虚线占位框 + 参考线 + 跟随鼠标的条与时间标签 */
    if (pvRows) {
      const pa = pv.get(tlDrag.id);
      if (pa) {
        g.save();
        g.strokeStyle = tlDrag.invalid ? 'rgba(255,110,110,0.85)' : 'rgba(255,255,255,0.55)';
        g.lineWidth = 1;
        g.setLineDash([3, 4]);
        const gx0 = tlX(clamp(pa.t, 0, m.total), m);
        const gx1 = tlX(clamp(pa.d < 0 ? m.total : pa.t + pa.d, 0, m.total), m);
        g.beginPath(); g.moveTo(Math.round(gx0) + 0.5, TL_RULER); g.lineTo(Math.round(gx0) + 0.5, m.h); g.stroke();
        g.beginPath(); g.moveTo(Math.round(gx1) + 0.5, TL_RULER); g.lineTo(Math.round(gx1) + 0.5, m.h); g.stroke();
        g.restore();
      }
      paintTimelineRows(g, m, pvRows, function (row, i) {
        if (row.kind !== 'lane') return;
        const yy = TL_RULER + i * TL_LANE + 1.5;
        row.items.forEach(function (it) {
          const p = pv.get(it.b.id);
          if (!p) return;
          const preview = row.soul && Number.isFinite(it.end) ? { ...p, d: it.end - it.t } : p;
          drawBoneGhost(g, m, it.b, yy, TL_LANE - 3, preview, tlDrag.invalid && it.b.id === tlDrag.id);
        });
      });
      if (tlDrag.follow) {
        const fh = TL_LANE - 3;
        const fy = clamp(tlDrag.follow.y - m.top - fh / 2, TL_RULER, Math.max(TL_RULER, m.h - fh));
        tlDrag.items.forEach(function (it) {
          const bb = boneById(it.id);
          if (bb) drawBoneFollow(g, m, bb, fy, fh, it.t + tlDrag.follow.delta, it.d);
        });
        if (pa) {
          const label = tlDrag.targetLane === -1 ? trackLabel('soul') + ' · ' + timeText(pa.t) :
            (tlDrag.invalid ? msg('⚠ 重叠 · ') : '') + trackLabel(tlDrag.targetLane ?? 0) + ' · '
              + timeText(pa.t) + ' → ' + (pa.d < 0 ? '∞' : timeText(pa.t + pa.d)) + '  (' + (pa.d < 0 ? '∞' : timeText(pa.d, pa.t)) + ')';
          g.font = smallCanvasFont;
          const lw = g.measureText(label).width + 12;
          const fx = tlX(clamp(tlDrag.t0 + tlDrag.follow.delta, 0, m.total), m);
          const bx = clamp(fx, m.x0 + 2, Math.max(m.x0 + 2, m.w - lw - 2));
          const labelHeight = smallCanvasSize + 8;
          const by = Math.max(2, fy - labelHeight - 2);
          g.fillStyle = 'rgba(16,18,22,0.92)';
          tlRect(g, bx, by, lw, labelHeight);
          g.fill();
          g.strokeStyle = tlDrag.invalid ? 'rgba(255,120,120,0.8)' : 'rgba(255,255,255,0.55)';
          g.lineWidth = 1;
          tlRect(g, bx + 0.5, by + 0.5, lw - 1, labelHeight - 1);
          g.stroke();
          g.fillStyle = tlDrag.invalid ? '#ffb3b3' : '#dce7f5';
          g.textAlign = 'left';
          g.textBaseline = 'middle';
          g.fillText(label, bx + 6, by + labelHeight / 2);
        }
      }
    }

    if (tlDrag?.mode === 'laneOrder' && tlDrag.moved) {
      const top = tlDrag.followY - m.top - TL_LANE / 2;
      const height = TL_LANE - 3;
      for (const { b } of tlDrag.row.items) drawBoneFollow(g, m, b, top, height, b.time, timelineBarDuration(b));
    }
    drawTrackLabels(g, m, rows);
    drawTimelineAnnotations(g, m);
    if (tlDrag?.mode === 'laneOrder' && tlDrag.moved) {
      const { row, index } = tlDrag.target;
      const after = row.lane > tlDrag.row.lane;
      const y = TL_RULER + (index + Number(after)) * TL_LANE - m.top;
      g.fillStyle = '#ffffff';
      g.fillRect(0, y - 1, m.w, 2);
    }
    const rulerHeight = Math.round(TL_RULER * scale);
    if (tlRuler.width !== pw || tlRuler.height !== rulerHeight) {
      tlRuler.width = pw;
      tlRuler.height = rulerHeight;
      tlRuler.style.width = m.w + 'px';
    }
    tlRulerCtx.drawImage(tlCv, 0, 0, pw, rulerHeight, 0, 0, pw, rulerHeight);
  }

  function tlRect(g, x, y, w, h) {
    g.beginPath();
    g.rect(x, y, w, h);
  }

  function drawAudioWaveform(g, m, bone, x, y, width, height, duration) {
    const data = audioWaveform(bone);
    const left = Math.max(x + 3, m.x0);
    const right = Math.min(x + width - 3, m.w);
    if (right <= left || height < 7) return;
    const center = y + height / 2;
    const usable = Math.max(1, height / 2 - 3);
    g.save();
    tlRect(g, x, y, width, height);
    g.clip();
    g.strokeStyle = '#9bdecc';
    g.lineWidth = 1;
    g.beginPath();
    const sourceStart = audioInFrame(bone);
    for (let px = left; px < right; px += 2) {
      let peak = 0;
      if (data) {
        const factor = data.peaks.length / data.frames;
        const start = clamp(Math.floor((sourceStart + (px - x) / width * duration) * factor), 0, data.peaks.length - 1);
        const stop = clamp(Math.ceil((sourceStart + (px + 2 - x) / width * duration) * factor), start + 1, data.peaks.length);
        for (let i = start; i < stop; i++) peak = Math.max(peak, data.peaks[i]);
      }
      const amplitude = Math.max(0.6, peak * usable);
      g.moveTo(px + 0.5, center - amplitude);
      g.lineTo(px + 0.5, center + amplitude);
    }
    g.stroke();
    g.restore();
  }

  /* 单根骨头的轨道条 */
  function drawBoneBar(g, m, b, y, bh, soloRows, bulletTail, cueEnd) {
    b = creationHost(b);
    if (b.kind === 'blaster' && !b.repeatEffect?.sequence) {
      drawBlasterBar(g, m, b, y, bh, b.hidden || (soloRows && !b.solo));
      return;
    }
    const t0 = clamp(b.time, 0, m.total);
    const t1 = clamp(cueEnd ?? (Number.isFinite(objectLifespan(b)) ? boneEnd(b) : m.total), t0, m.total);
    const x0 = tlX(t0, m);
    const x1 = tlX(t1, m);
    const w = Math.max(2.5, x1 - x0);
    const alive = curTime >= b.time && curTime < (cueEnd ?? b.time + objectLifespan(b));
    const sel = selected.has(b.id);
    if (b.kind === 'camera') {
      diamond(g, x0, y + bh / 2, Math.min(7, bh / 3), '#43b8d0', sel ? '#fff' : '#9deaff');
      return;
    }
    const dimmed = isSoul(b) ? state.soulHidden || !soulIsVisible(b) : b.hidden || (soloRows && !b.solo);
    const dragging = !!tlDrag && tlDrag.mode === 'bar' && tlDrag.moved
      && (tlDrag.items || []).some(function (it) { return it.id === b.id; });
    g.globalAlpha = (sel ? 1 : (alive || isSoul(b) ? 0.8 : 0.4)) * (dimmed ? 0.35 : 1) * (dragging ? 0.35 : 1);
    g.fillStyle = sel ? '#ffff00' : b.kind === 'audio' ? '#444' : b.kind === 'presetInstance' ? '#c8c8c8' :
      b.kind === 'boardAdd' ? '#55eacf' : b.kind === 'boardCut' ? '#ff976d' :
      isEmitter(b) ? '#adadad' : isSoul(b) ? '#424242' : (TYPE_COLORS[b.type] || '#ffffff');
    tlRect(g, x0, y, w, bh);
    g.fill();
    if (b.repeatEffect?.sequence && !emissionSchedule().errors.has(b.id)) {
      const cfg = b.repeatEffect.sequence;
      g.fillStyle = '#000';
      for (let i = 0; i < cfg.waves && b.time + i * cfg.interval < t1; i++) g.fillRect(tlX(b.time + i * cfg.interval, m), y, 2, 5);
    }
    if (b.kind === 'attack') {
      const plan = emissionSchedule().attacks.get(b.id);
      g.fillStyle = plan ? '#000' : '#f00';
      for (const t of plan?.frames || []) if (t < t1) g.fillRect(tlX(t, m), y, 2, 5);
      if (!plan) g.fillRect(x0, y, w, 4);
    }
    if (isSoul(b)) {
      // 用窄色条区分灵魂模式，轨道背景保持灰阶。
      g.fillStyle = soulColors[b.kind];
      g.fillRect(x0, y, Math.min(4, w), bh);
    }
    if (b.kind === 'audio') {
      const label = b.name || b.assetName || msg('音频');
      const header = bh >= smallCanvasSize + 12 ? smallCanvasSize + 4 : 0;
      drawAudioWaveform(g, m, b, x0, y + header, w, bh - header, t1 - t0);
      if (header && w > 16) {
        g.fillStyle = sel ? '#000' : '#fff';
        g.font = smallCanvasFont;
        g.textAlign = 'left';
        g.textBaseline = 'middle';
        g.fillText(label, x0 + 6, y + header / 2, w - 12);
      }
    }
    g.globalAlpha = 1;
    if (tlHoverBoneId === b.id && !dragging) {
      g.fillStyle = 'rgba(255,255,255,0.16)';
      tlRect(g, x0, y, w, bh);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.55)';
      g.lineWidth = 1;
      tlRect(g, x0 + 0.5, y + 0.5, Math.max(2, w - 1), bh - 1);
      g.stroke();
    }
    if (isEmitter(b)) {
      const first = firstEmissionFrame(b), period = b.emitInterval;
      const count = emissionCount(b, first, m.total);
      g.fillStyle = '#111';
      const stride = Math.max(1, Math.ceil(3 / (period * m.ppf)));
      const begin = Math.max(0, Math.ceil((m.off - b.time - first) / period));
      for (let i = begin; i < count; i += stride) {
        const x = tlX(b.time + first + i * period, m);
        if (x > m.x1) break;
        g.fillRect(x, y, 1, 4);
      }
      const tailX = tlX(Math.min(bulletTail.get(b.id) ?? 0, m.total), m);
      if (tailX > x1 + 0.5) {
        g.globalAlpha = 0.18;
        g.fillStyle = '#82b9f5';
        g.fillRect(x1, y, tailX - x1, bh);
        g.globalAlpha = 1;
      }
    }

    if (w > (b.name ? 16 : 64) && b.kind !== 'audio') {
      const n = twHostTws(b).length;
      g.fillStyle = isSoul(b) && !sel ? '#fff' : '#080808';
      g.font = labelFont;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      const duration = timelineBarDuration(b);
      const label = b.name || (b.repeatEffect?.sequence ? objectLabel(b) + ' × ' + b.repeatEffect.loopCount : b.kind === 'attack' ? objectLabel(b) : b.kind === 'presetInstance' ? (presetById(b.presetId)?.name || OBJECT_LABELS[b.kind]) :
        isSoul(b) ? OBJECT_LABELS[b.kind] + (b.emissionRoot == null ? '' : msg(' · 预设/发射器')) : '#' + b.id +
        (duration >= 0 ? ' ' + timeText(duration, b.time) : ' ∞') + (n ? ' ⇢' + n : ''));
      g.fillText(isBoardLayer(b) ? objectLabel(b) : isEmitter(b) && b.emitCount === -1 ? '∞ ' + label : label, x0 + 9, y + bh / 2, w - 14);
    }
    if (presetsView && isEmitter(b)) {
      g.fillStyle = '#26445d';
      for (const shot of emissionSchedule().shots) {
        if (shot.emissionSource === b.id) g.fillRect(tlX(shot.time, m), y + bh - 6, 2, 5);
      }
    }
    if (sel) {
      g.strokeStyle = '#111';
      g.lineWidth = 2;
      tlRect(g, x0 + 1, y + 1, Math.max(2, w - 2), bh - 2);
      g.stroke();
      g.strokeStyle = '#ff0';
      g.lineWidth = 2;
      tlRect(g, x0 - 1.5, y - 1.5, w + 3, bh + 3);
      g.stroke();
    }
    if (tlDrag && tlDrag.dropKey === twHostKey(b)) {
      g.strokeStyle = '#ffffff';
      g.strokeRect(x0 - 1.5, y - 1.5, w + 3, bh + 3);
    }
  }

  /* 松手后的落点占位框：虚线描边 + 很淡的填充 */
  function drawBoneGhost(g, m, b, y, bh, p, invalid) {
    const t0 = clamp(p.t, 0, m.total);
    const t1 = clamp(p.d < 0 ? m.total : p.t + p.d, t0, m.total);
    const x0 = tlX(t0, m), x1 = tlX(t1, m);
    const w = Math.max(2.5, x1 - x0);
    g.fillStyle = invalid ? 'rgba(255,107,107,0.16)'
      : (isEmitter(b) ? 'rgba(130,185,245,0.14)' : 'rgba(255,255,255,0.10)');
    tlRect(g, x0, y, w, bh);
    g.fill();
    g.strokeStyle = invalid ? 'rgba(255,120,120,0.95)' : 'rgba(255,255,255,0.8)';
    g.lineWidth = 1;
    g.setLineDash([4, 3]);
    tlRect(g, x0 + 0.5, y + 0.5, Math.max(2, w - 1), bh - 1);
    g.stroke();
    g.setLineDash([]);
  }

  /* 跟随鼠标的拖动条 */
  function drawBoneFollow(g, m, b, y, bh, t, d) {
    const t0 = clamp(t, 0, m.total);
    const t1 = clamp(d < 0 ? m.total : t + d, t0, m.total);
    const x0 = tlX(t0, m), x1 = tlX(t1, m);
    const w = Math.max(3, x1 - x0);
    g.globalAlpha = 0.9;
    g.fillStyle = isEmitter(b) ? '#82b9f5' : (TYPE_COLORS[b.type] || '#ffffff');
    tlRect(g, x0, y, w, bh);
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 1;
    tlRect(g, x0 + 0.5, y + 0.5, Math.max(2, w - 1), bh - 1);
    g.stroke();
    if (w > 40) {
      g.fillStyle = 'rgba(0,0,0,0.66)';
      g.font = smallCanvasFont;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText('#' + b.id, x0 + 4, y + bh / 2 + 0.5);
    }
  }

  // 时间轴与对象列表共用 Lucide 图形，预先缓存 Canvas 路径。
  const gutterIcons = new Map();
  for (const name of ['eye', 'eye-off', 'headphones']) {
    const path = new Path2D();
    for (const shape of $('ui-' + name).children) {
      if (shape.localName === 'path') path.addPath(new Path2D(shape.getAttribute('d')));
      if (shape.localName === 'circle') {
        const x = shape.cx.baseVal.value, y = shape.cy.baseVal.value, radius = shape.r.baseVal.value;
        path.moveTo(x + radius, y);
        path.arc(x, y, radius, 0, 2 * Math.PI);
      }
    }
    gutterIcons.set(name, path);
  }

  function drawGutterChip(g, x, y, name, on) {
    g.save();
    g.translate(x + 3, y + 1);
    g.scale(14 / 24, 14 / 24);
    g.lineCap = g.lineJoin = 'round';
    g.lineWidth = 2;
    g.strokeStyle = on ? (name === 'headphones' ? '#ffd166' : '#c5d9ef') : '#7f8da0';
    g.stroke(gutterIcons.get(name));
    g.restore();
  }

  function drawTrackLabels(g, m, rows) {
    g.fillStyle = '#101010';
    g.fillRect(0, 0, m.x0, m.h);
    g.fillStyle = '#191919';
    g.fillRect(0, 0, m.x0, TL_RULER);
    g.font = labelFont;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = '#a9afb9';
    g.fillText(msg('轨道'), 9, TL_TICKS / 2);
    paintTimelineRows(g, m, rows, function (row, i) {
      const y = TL_RULER + i * TL_LANE;
      if (row.kind === 'mod') {
        g.fillStyle = MOD_COLORS[row.mod.kind];
        g.fillText(MOD_LABELS[row.mod.kind] + ' · ' + propertyName(row.host, row.mod.prop), 22, y + TL_LANE / 2, m.x0 - 28);
        return;
      }
      if (row.kind === 'camera') {
        if (selected.has('camera')) {
          g.fillStyle = '#383838'; g.fillRect(0, y, m.x0, TL_LANE);
        }
        g.fillStyle = selected.has('camera') ? '#ff0' : '#fff';
        g.font = labelFont;
        g.fillText(trackLabel('camera'), 9, y + TL_LANE / 2, m.x0 - 38);
        drawGutterChip(g, m.x0 - 25, y + TL_LANE / 2 - 8, row.host.movable ? 'eye' : 'eye-off', row.host.movable);
        return;
      }
      const isTween = row.kind === 'tw';
      const isBoard = !isTween && row.host === state.board;
      const bones = row.items ? row.items.map(function (it) { return it.b; }) : null;
      const active = isTween ? row.clips.some(clip => tweenIsSelected(row.key, clip.index)) :
        isBoard ? boardSelected : bones ? bones.some(function (b) { return selected.has(b.id); }) : false;
      if (active) {
        g.fillStyle = '#191900';
        g.fillRect(0, y, m.x0, TL_LANE);
      }
      let label;
      if (isTween) {
        const props = row.host === state.board ? TWQ_PROPS_BOARD : boneTweenProps(row.host);
        label = props.find(function ([key]) { return key === row.tw.prop; })?.[1] || row.tw.prop;
      } else if (isBoard) {
        label = trackLabel('board');
      } else if (row.soul) {
        label = trackLabel('soul');
      } else {
        label = trackLabel(row.lane);
      }
      const allHidden = bones?.length && bones.every(function (b) { return b.hidden; });
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.font = labelFont;
      g.fillStyle = active ? '#ff0' : isTween ? '#b0b8c4' : (allHidden ? '#7b828d' : '#e0e5ec');
      g.fillText(label, isTween ? 22 : 9, y + TL_LANE / 2, m.x0 - (isTween ? 28 : 54));
      /* 轨道级「显 / 独」：控制该轨道上全部对象 */
      if (bones && !isBoard && !row.soul) {
        drawGutterChip(g, m.x0 - 46, y + TL_LANE / 2 - 8, allHidden ? 'eye-off' : 'eye', !allHidden);
        drawGutterChip(g, m.x0 - 22, y + TL_LANE / 2 - 8, 'headphones', bones.some(b => b.solo));
      }
      g.fillStyle = '#303030';
      g.fillRect(0, y + TL_LANE - 1, m.x0, 1);
    });
    g.fillStyle = '#494949';
    g.fillRect(m.x0 - 1, 0, 1, m.h);
  }

  function drawRulerLabels(g, m, ticks, musical, px, hx) {
    const badges = [];
    const overlaps = (a, b) => a.left < b.right + 2 && a.right + 2 > b.left;
    g.font = smallCanvasFont;
    function badge(x, text, hover) {
      if (x < m.x0 - 1 || x > m.x1 + 1) return;
      const width = Math.ceil(g.measureText(text).width) + 6;
      const sides = [Math.round(x) + 2, Math.round(x) - width - 2]
        .map(left => ({ left, right: left + width, text, hover }))
        .filter(box => box.left >= m.x0 && box.right <= m.w - 2 && !badges.some(b => overlaps(box, b)));
      const box = sides.find(side => !ticks.some(tick => overlaps(side, tick))) || sides[0];
      if (box) badges.push(box);
      if (!hover) {
        g.fillStyle = '#fff';
        g.beginPath();
        g.moveTo(x, TL_TICKS - 1);
        g.lineTo(x + 4, TL_TICKS - 6);
        g.lineTo(x - 4, TL_TICKS - 6);
        g.fill();
      }
    }
    if (hx != null) badge(hx, String(tlHover.f), true);
    if (abA != null) badge(tlX(abA, m), 'A', false);
    if (abB != null) badge(tlX(abB, m), 'B', false);
    const crosses = box => px >= box.left - 1 && px <= box.right + 1;
    for (const box of badges) {
      if (box.hover) {
        g.fillStyle = '#343d4c';
        g.fillRect(box.left, 3, box.right - box.left, TL_TICKS - 8);
      }
      g.fillStyle = '#fff';
      g.fillText(box.text, box.left + 3, TL_TICKS / 2);
    }
    g.font = labelFont;
    g.fillStyle = musical ? '#d9e1ee' : '#c8c8c8';
    for (const tick of ticks) {
      if (!badges.some(box => overlaps(tick, box))) g.fillText(tick.text, tick.left, TL_TICKS / 2 - (musical ? 2 : 0));
    }
    return ticks.some(crosses) || badges.some(crosses);
  }

  /* ---------------- 时间轴交互 ---------------- */
  const TL_EDGE = 5;

  function fitMarkerText(label, room) {
    if (room <= 0) return '';
    const letters = Array.from(label);
    let lo = 0, hi = letters.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (tlCtx.measureText(letters.slice(0, mid).join('') + '…').width <= room) lo = mid;
      else hi = mid - 1;
    }
    return lo ? letters.slice(0, lo).join('') + '…' : '';
  }

  function timelineMarkerLayout(m) {
    const markers = state.markers;
    const maxRows = tlHeight >= TL_TICKS + 2 * TL_LABEL_HEIGHT + TL_LANE ? 2 : 1;
    // Editing a marker replaces the sorted array. Reuse measured boxes during playback and hit testing.
    if (markerLayout && markerLayout.markers === markers && markerLayout.font === smallCanvasFont &&
        markerLayout.w === m.w && markerLayout.off === m.off && markerLayout.span === m.viewSpan &&
        markerLayout.total === m.total && markerLayout.maxRows === maxRows) return markerLayout;
    const layout = { markers, font: smallCanvasFont, w: m.w, off: m.off, span: m.viewSpan,
      total: m.total, maxRows, rows: markers?.length ? 1 : 0, entries: [] };
    if (!markers?.length) return layout;
    const visible = markers.filter(({ frame }) => frame >= m.off && frame <= m.off + m.viewSpan && frame <= m.total);
    const edges = Array(maxRows).fill(m.w - 2);
    tlCtx.save();
    tlCtx.font = smallCanvasFont;
    // Work back from the right edge. Keep each diamond at its exact frame and reserve
    // the preceding diamond in the first row even when the text has to change sides.
    for (let i = visible.length - 1; i >= 0; i--) {
      const marker = visible[i], x = tlX(marker.frame, m);
      const needed = Math.ceil(tlCtx.measureText(marker.label).width);
      let best = null;
      for (let row = 0; row < maxRows; row++) {
        if (row && edges[row] < x + 4) continue;
        const start = !row && i ? tlX(visible[i - 1].frame, m) + 7 : m.x0;
        const right = edges[row] - x - 10, left = x - start - 10;
        const before = right < needed && left > right;
        const room = before ? left : right;
        if (!best || room > best.room) best = { row, before, room };
        if (room >= needed) break;
      }
      const { row, before, room } = best;
      const label = room >= needed ? marker.label : fitMarkerText(marker.label, room);
      const width = label === marker.label ? needed : Math.ceil(tlCtx.measureText(label).width);
      const textX = Math.round(before ? x - 6 - width : x + 6);
      const left = before && label ? textX - 3 : x - 4;
      const right = !before && label ? textX + width + 3 : x + 4;
      layout.entries.push({ marker, x, left, right, textX, label, row });
      layout.rows = Math.max(layout.rows, row + 1);
      edges[row] = left - 3;
    }
    tlCtx.restore();
    return layout;
  }

  function drawTimelineAnnotations(g, m) {
    if (!markerLayout.rows) return;
    const height = TL_RULER - TL_TICKS;
    g.fillStyle = '#252a34';
    g.fillRect(0, TL_TICKS, m.w, height);
    g.font = smallCanvasFont;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillStyle = '#b8bfce';
    g.fillText(msg('标签'), 9, TL_TICKS + height / 2);
    const playheadX = tlX(curTime, m);
    if (playheadX >= m.x0 && playheadX <= m.x1) {
      g.fillStyle = '#f2f6ff';
      g.fillRect(Math.round(playheadX), TL_TICKS, 1, height);
    }
    for (const { x, left, right, textX, label, row } of markerLayout.entries) {
      const y = TL_TICKS + row * TL_LABEL_HEIGHT;
      g.fillStyle = '#46402e';
      g.fillRect(left, y + 1, right - left, TL_LABEL_HEIGHT - 2);
      g.fillStyle = '#ffda8a';
      diamond(g, x, y + TL_LABEL_HEIGHT / 2, 3, '#ffda8a', '#ffda8a');
      if (label) g.fillText(label, textX, y + TL_LABEL_HEIGHT / 2);
    }
  }

  const markerDialog = $('timeline-marker-dialog');
  const markerForm = $('timeline-marker-form');
  let editingMarker = null;

  function openTimelineMarker(marker = null) {
    editingMarker = marker;
    const fields = markerForm.elements;
    configureTimeInput(fields.frame, marker?.frame ?? Math.round(curTime), 0, 0, timelineTotal());
    fields.label.value = marker?.label ?? '';
    $('timeline-marker-delete').hidden = !marker;
    markerDialog.showModal();
    fields.label.focus();
  }

  function saveTimelineAnnotations() {
    renderTimelineMarkerList();
    drawTimeline();
    save();
  }

  function renderTimelineMarkerList() {
    const list = $('tl-marker-list');
    if (!$('tl-marker-jump').open) return;
    const markers = (state.markers || []).filter(marker => marker.frame <= timelineTotal());
    list.replaceChildren();
    if (!markers.length) {
      const empty = document.createElement('div');
      empty.className = 'hint';
      empty.textContent = msg('当前时间轴没有可跳转的标签');
      list.append(empty);
      return;
    }
    for (const marker of markers) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = timeText(marker.frame) + '  ' + marker.label;
      button.onclick = () => {
        const menu = $('tl-marker-jump');
        menu.open = false;
        menu.querySelector('summary').focus();
        setPlaying(false);
        const m = tlMetrics();
        if (marker.frame < m.off || marker.frame > m.off + m.viewSpan) {
          tlOffset = marker.frame - m.viewSpan / 2;
        }
        seek(marker.frame);
      };
      list.append(button);
    }
  }

  $('tl-marker-jump').addEventListener('toggle', renderTimelineMarkerList);
  $('tl-add-marker').onclick = () => {
    $('tl-marker-jump').open = false;
    $('tl-marker-jump').querySelector('summary').focus();
    openTimelineMarker();
  };
  $('timeline-marker-cancel').onclick = () => markerDialog.close();
  $('timeline-marker-delete').onclick = () => {
    if (!editingMarker) return;
    pushUndo();
    state.markers = state.markers.filter(marker => marker !== editingMarker);
    markerDialog.close();
    saveTimelineAnnotations();
  };
  markerForm.addEventListener('submit', event => {
    event.preventDefault();
    const frame = readTimeValue(markerForm.elements.frame.value);
    const label = markerForm.elements.label.value.trim();
    if (!label || !Number.isSafeInteger(frame) || frame < 0 || frame > timelineTotal()) return;
    pushUndo();
    state.markers = [...(state.markers || []).filter(marker => marker !== editingMarker && marker.frame !== frame),
      { frame, label }].sort((a, b) => a.frame - b.frame);
    markerDialog.close();
    saveTimelineAnnotations();
  });

  const beatDialog = $('timeline-beat-dialog');
  const beatForm = $('timeline-beat-form');
  const beatError = $('timeline-beat-error');

  $('tl-beats').onclick = () => {
    $('timeline-beat-help').textContent = msg('每行输入「开始时间（') + timeUnitLabel() +
      msg('） BPM」。第一行也可只填 BPM，从 0 开始。清空列表恢复 120 BPM。');
    const list = beatForm.elements.tempos;
    list.placeholder = '0 120' + String.fromCharCode(10) + timeInputValue(480) + ' 150';
    list.value = (state.tempos || []).map(tempo => timeInputValue(tempo.frame) + ' ' + tempo.bpm).join(String.fromCharCode(10));
    beatError.textContent = '';
    beatDialog.showModal();
  };
  $('timeline-beat-cancel').onclick = () => beatDialog.close();
  beatForm.addEventListener('submit', event => {
    event.preventDefault();
    const tempos = [];
    const lines = beatForm.elements.tempos.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    for (const [index, line] of lines.entries()) {
      const values = line.split(/[\s,，]+/).map(Number);
      const [position, bpm] = index === 0 && values.length === 1 ? [0, values[0]] : values;
      const frame = timeUnit() === 'beats' ? Math.round(tempoCoordinate(position, true, tempos)) : readTimeValue(position);
      if (values.length > 2 || !Number.isSafeInteger(frame) || frame < 0 || frame > timelineTotal() ||
          !Number.isFinite(bpm) || bpm < 1 || bpm > 600 || (index && frame <= tempos[index - 1].frame)) {
        beatError.textContent = msg('第 ') + (index + 1) + msg(' 行无效。开始时间需递增，BPM 范围为 1–600。');
        return;
      }
      tempos.push({ frame, bpm });
    }
    pushUndo();
    state.tempos = tempos;
    beatDialog.close();
    saveTimelineAnnotations();
  });

  const timelineSnapPreference = 'uteu_timeline_snap';
  const timelineSnapToggle = $('tl-snap');
  try { timelineSnapToggle.checked = localStorage.getItem(timelineSnapPreference) !== 'false'; } catch {}
  timelineSnapToggle.addEventListener('change', () => {
    try { localStorage.setItem(timelineSnapPreference, String(timelineSnapToggle.checked)); } catch {}
  });

  const snapTargetControls = [...document.querySelectorAll('[data-snap-target]')];
  const snapTargetPreference = 'uteu_timeline_snap_targets';
  const snapTargets = {};
  try { Object.assign(snapTargets, JSON.parse(localStorage.getItem(snapTargetPreference)) || {}); } catch {}
  for (const input of snapTargetControls) {
    const key = input.dataset.snapTarget;
    input.checked = snapTargets[key] !== false;
    input.addEventListener('change', () => {
      snapTargets[key] = input.checked;
      try { localStorage.setItem(snapTargetPreference, JSON.stringify(snapTargets)); } catch {}
    });
  }
  document.addEventListener('pointerdown', event => {
    const menu = $('tl-snap-menu');
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  });

  function timelineElementEdges(exclude, clip) {
    const points = new Set();
    for (const row of twRows()) {
      if (row.kind === 'lane') {
        for (const item of row.items) {
          if (exclude.has(item.b.id) || exclude.has(item.b.emissionRoot)) continue;
          points.add(item.t);
          if (Number.isFinite(item.end)) points.add(item.end);
        }
      } else if (row.kind === 'tw' && !exclude.has(row.host.id)) {
        for (const item of row.clips) {
          if (item.tw === clip) continue;
          const { s, e } = twTimes(item.tw, row.host);
          points.add(s);
          points.add(e);
        }
      } else if (row.kind === 'mod' && !exclude.has(row.host.id) && row.mod !== clip) {
        const { s, e } = modTimes(row);
        points.add(s);
        points.add(e);
      }
    }
    return points;
  }

  function tlSnap(t, excludeId, m, off, edges = [0], clip = null) {
    if (off || !timelineSnapToggle.checked) return Math.round(t);
    const excluded = excludeId instanceof Set ? excludeId : new Set(excludeId == null ? [] : [excludeId]);
    const limit = 6 / m.ppf;
    function closest(points) {
      const sorted = [...points].sort((a, b) => a - b);
      let best = null, distance = limit + Number.EPSILON;
      for (const offset of edges) {
        const edge = t + offset;
        let lo = 0, hi = sorted.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (sorted[mid] < edge) lo = mid + 1;
          else hi = mid;
        }
        for (const target of [sorted[lo - 1], sorted[lo]]) {
          const delta = Math.abs(target - edge);
          if (delta < distance) { best = target - offset; distance = delta; }
        }
      }
      return best;
    }
    const points = snapTargets.elements !== false ? timelineElementEdges(excluded, clip) : new Set();
    if (snapTargets.markers !== false) {
      for (const marker of state.markers || []) if (marker.frame <= m.total) points.add(marker.frame);
    }
    const aligned = closest(points);
    if (aligned !== null) return Math.round(aligned);
    const guides = [];
    if (snapTargets.playhead !== false) guides.push(curTime);
    if (snapTargets.loop !== false) {
      if (abA != null) guides.push(abA);
      if (abB != null) guides.push(abB);
    }
    if (timeUnit() !== 'beats' && snapTargets.grid !== false) {
      guides.push(0, m.total);
      for (const offset of edges) guides.push(Math.round((t + offset) / 60) * 60);
    }
    const guide = closest(guides);
    if (guide !== null) return Math.round(guide);
    if (timeUnit() === 'beats' && snapTargets.beatGrid !== false) {
      const step = beatGridStep(m);
      let best = t, distance = Infinity;
      for (const offset of edges) {
        const edge = t + offset;
        const beat = Math.round(tempoCoordinate(edge) / step) * step;
        const frame = beatGridFrame(beat);
        const delta = Math.abs(frame - edge);
        if (delta < distance) { best = frame - offset; distance = delta; }
      }
      return Math.round(best);
    }
    return Math.round(t);
  }

  function blasterMarkers(b, m) {
    const { squeeze, retreat, fade } = blasterAlarms(b);
    const phases = [
      ['time', 0, msg('生'), msg('生成帧'), '#e2e8f0'],
      ['moveTime', twBase(b, 'moveTime'), msg('移'), msg('移动帧数'), '#86d3ff'],
      ['pause', squeeze, msg('等'), msg('移动完成后的等待帧数'), '#c3a9ff'],
      ['releaseStay', retreat, msg('留'), msg('开火后停留帧数'), '#ffce78'],
      ['duration', fade, msg('淡'), msg('光束维持帧数'), '#fc9da9']
    ];
    let last = -Infinity;
    const markers = phases.sort((a, b) => a[1] - b[1]).map(([key, offset, icon, label, color]) => {
      const frame = b.time + offset;
      const anchor = tlX(frame, m);
      return { key, frame, anchor, icon, label, color };
    }).filter((marker) => marker.anchor >= m.x0 - 0.5 && marker.anchor <= m.x1 + 0.5);
    const right = m.x1 - 7;
    return markers.map((marker, i) => {
      const x = clamp(marker.anchor, Math.max(last + 15, m.x0 + 7), right - 15 * (markers.length - i - 1));
      last = x;
      return { ...marker, x };
    });
  }

  function drawBlasterBar(g, m, b, y, h, dimmed) {
    const x = tlX(b.time, m);
    const end = tlX(boneEnd(b), m);
    const fade = Math.min(end, tlX(b.time + blasterAlarms(b).fade, m));
    const fire = tlX(b.time + blasterAlarms(b).fire, m);
    const picked = selected.has(b.id);
    const center = y + h / 2;
    g.save();
    g.globalAlpha = dimmed ? 0.3 : 1;
    g.fillStyle = picked ? '#345a77' : '#26394b';
    g.fillRect(x, y, fade - x, h);
    if (end > fade) {
      const tail = g.createLinearGradient(fade, 0, end, 0);
      tail.addColorStop(0, 'rgba(143,164,195,0.50)');
      tail.addColorStop(1, 'rgba(143,164,195,0.07)');
      g.fillStyle = tail;
      g.fillRect(fade, y, end - fade, h);
      g.strokeStyle = 'rgba(170,193,224,0.55)';
      g.setLineDash([3, 3]);
      g.strokeRect(fade, y + 0.5, end - fade, Math.max(0, h - 1));
      g.setLineDash([]);
    }
    if (picked) {
      g.strokeStyle = '#7fd4ff';
      g.strokeRect(x, y + 0.5, fade - x, Math.max(0, h - 1));
    }
    g.fillStyle = '#ffce78';
    if (fire < end) g.fillRect(fire, y, 2, h);
    for (const marker of blasterMarkers(b, m)) {
      if (marker.anchor > end) continue;
      g.strokeStyle = marker.color;
      g.beginPath();
      g.moveTo(marker.anchor, y + h);
      g.lineTo(marker.x, y + h);
      g.stroke();
      g.fillStyle = marker.color;
      tlRect(g, marker.x - 6, y, 12, h);
      g.fill();
      if (h >= 9) {
        g.font = '9px ' + canvasFamily;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#111923';
        g.fillText(marker.icon, marker.x, center);
      }
    }
    g.restore();
  }

  function tlHit(p, m) {
    const tf = tlTimeAtF(p.x, m);
    const phX = tlX(curTime, m);
    const lane = Math.floor((p.y - TL_RULER) / TL_LANE);
    if (p.x < m.x0 - 4) {
      const row = twRows()[lane];
      if (!row) return { type: 'gutter' };
      if (row.kind === 'mod') return { type: 'modLabel', row };
      if (row.kind === 'tw') return { type: 'twLabel', row: row };
      if (row.kind === 'camera') return { type: p.x >= m.x0 - 26 ? 'cameraVis' : 'cameraBar', row };
      if (row.host === state.board) return { type: 'boardBar', row: row };
      const cy = TL_RULER + lane * TL_LANE + TL_LANE / 2;
      if (!row.soul && Math.abs(p.y - cy) <= 8) {
        if (p.x >= m.x0 - 22 && p.x <= m.x0 - 2) return { type: 'laneSolo', row: row };
        if (p.x >= m.x0 - 46 && p.x <= m.x0 - 26) return { type: 'laneVis', row: row };
      }
      return { type: 'laneLabel', row: row };
    }
    if (p.y >= TL_TICKS && p.y < TL_RULER && p.x >= m.x0 - 4) {
      const row = Math.floor((p.y - TL_TICKS) / TL_LABEL_HEIGHT);
      // Adjacent diamonds can share a few pixels when the timeline is zoomed out.
      let entry;
      for (const box of markerLayout.entries) {
        if (box.row !== row || p.x < box.left || p.x > box.right) continue;
        if (!entry || Math.abs(p.x - box.x) < Math.abs(p.x - entry.x)) entry = box;
      }
      if (entry) return { type: 'timelineMarker', marker: entry.marker };
    }
    /* 尺子区域：播放头优先，其余定位 */
    if (p.y < TL_RULER) {
      if (Math.abs(p.x - phX) <= 4) return { type: 'playhead' };
      return { type: 'ruler', t: clamp(Math.round(tf), 0, m.total) };
    }
    const rows = twRows();
    if (lane >= 0 && lane < rows.length) {
      const row = rows[lane];
      if (row.kind === 'mod') {
        const time = modTimes(row);
        const left = tlX(time.s, m), right = tlX(time.e, m);
        const reach = Math.min(TL_EDGE, Math.max(2, (right - left) / 3));
        const start = Math.abs(p.x - left), end = Math.abs(p.x - right);
        // The decay and wait determine a shaker's length. Both ends move the clip.
        if (row.mod.kind === 'shaker' && p.x >= left - reach && p.x <= right + reach) return { type: 'modBar', row };
        if (Math.min(start, end) <= reach) return { type: start < end ? 'modL' : 'modR', row };
        if (p.x >= left && p.x <= right) return { type: 'modBar', row };
        return { type: 'empty', t: clamp(Math.round(tf), 0, m.total) };
      }
      /* 缓动子轨：块体 / 两端 */
      if (row.kind === 'tw') {
        let nearest = null;
        for (const clip of row.clips) {
          const time = twTimes(clip.tw, row.host);
          const x0 = tlX(time.s, m), x1 = tlX(time.e, m);
          const start = Math.abs(p.x - x0), end = Math.abs(p.x - x1);
          const reach = Math.min(TL_EDGE, Math.max(2, (x1 - x0) / 3));
          const target = { ...row, ...clip };
          const distance = Math.min(start, end);
          if (distance <= reach && (!nearest || distance < nearest.distance)) {
            nearest = { type: start < end ? 'twL' : 'twR', row: target, distance };
          }
          if (p.x > x0 + reach && p.x < x1 - reach) return { type: 'twBar', row: target };
        }
        return nearest || { type: 'empty', t: clamp(Math.round(tf), 0, m.total), row };
      }
      if (row.kind === 'bone') {
        return { type: 'boardBar', row: row };
      }
      if (row.kind === 'camera') return { type: 'cameraBar', row };
      for (let k = row.items.length - 1; k >= 0; k--) {
        const b = row.items[k].b;
        if (b.kind === 'camera') {
          if (Math.abs(p.x - tlX(b.time, m)) <= 7) return { type: 'bar', bone: b };
          continue;
        }
        if (b.kind === 'blaster' && !b.repeatEffect?.sequence) {
          const y = TL_RULER + lane * TL_LANE + 1.5;
          const marker = blasterMarkers(b, m).find((mark) => mark.anchor <= tlX(boneEnd(b), m) && Math.abs(p.x - mark.x) <= 6 &&
            p.y >= y && p.y <= y + TL_LANE - 3);
          if (marker) return { type: 'blasterMarker', bone: b, marker };
          if (tf >= b.time && tf <= boneEnd(b)) return { type: 'bar', bone: b };
          continue;
        }
        const duration = timelineBarDuration(b);
        const end = row.soul ? row.items[k].end : duration >= 0 ? b.time + duration : m.total;
        if (tf >= b.time && tf <= end) {
          if (row.soul) {
            const start = tlX(b.time, m);
            const atStart = k > 0 && p.x - start <= TL_EDGE;
            const index = k + (!atStart && k + 1 < row.items.length ? 1 : 0);
            if (index === 0) return { type: 'fixedSoul', bone: b, t: tlTimeAt(p.x, m) };
            const boundary = row.items[index];
            if (b.emissionRoot != null || boundary.b.emissionRoot != null) {
              return { type: 'fixedSoul', bone: b, t: tlTimeAt(p.x, m) };
            }
            return { type: 'soulBoundary', bone: b, boundary: boundary.b,
              min: row.items[index - 1].t + 1, max: Math.min(m.total, row.items[index + 1]?.t ?? m.total) - 1 };
          }
          const x0 = tlX(b.time, m), x1 = tlX(end, m);
          if (!row.soul && !isEmitter(b) && !b.repeatEffect?.sequence && b.kind !== 'presetInstance' && (x1 - x0 >= 14 || b.kind === 'audio' && duration >= 0)) {
            const edge = Math.min(TL_EDGE, (x1 - x0) / 3);
            if (p.x - x0 <= edge) return { type: 'trimL', bone: b };
            if (x1 - p.x <= edge && (b.kind !== 'audio' || duration >= 0)) return { type: 'trimR', bone: b };
          }
          return { type: 'bar', bone: b };
        }
      }
    }
    if (Math.abs(p.x - phX) <= 4) return { type: 'playhead' };
    return { type: 'empty', t: clamp(Math.round(tf), 0, m.total) };
  }

  function tlCursor(p, m) {
    const hit = tlHit(p, m);
    let c = 'default';
    if (['bar', 'ruler', 'boardBar', 'twBar', 'modBar'].includes(hit.type)) c = 'grab';
    if (hit.type === 'modL' || hit.type === 'modR') c = 'ew-resize';
    else if (hit.type === 'soulBoundary' || hit.type === 'blasterMarker' || hit.type === 'trimL' || hit.type === 'trimR' ||
      hit.type === 'playhead' || hit.type === 'twL' || hit.type === 'twR') c = 'ew-resize';
    else if (hit.type === 'laneLabel') c = hit.row.soul ? 'pointer' : 'grab';
    else if (gutterTips[hit.type]) c = 'pointer';
    if (tlDrag && tlDrag.mode === 'twBody') c = 'grabbing';
    if (tlDrag && tlDrag.mode === 'bar') c = 'grabbing';
    if (tlDrag && tlDrag.mode === 'blasterMarker') c = 'ew-resize';
    if (tlDrag && tlDrag.mode === 'soulBoundary') c = 'ew-resize';
    tlCv.style.cursor = tlRuler.style.cursor = tlDrag ? (tlDrag.dropKey ? 'copy' : c) : c;
  }

  /* 悬停色条时显示骨头信息 */
  const gutterTips = { laneVis: '显示或隐藏整条轨道', laneSolo: '独奏整条轨道', cameraVis: '允许或禁止拖动摄像机' };
  function showTlTip(p, m) {
    const hit = tlHit(p, m);
    tlTip.classList.toggle('marker-tip', hit.type === 'timelineMarker');
    if (gutterTips[hit.type] || hit.type === 'timelineMarker') {
      const rect = (hit.type === 'timelineMarker' ? tlRuler : tlContent).getBoundingClientRect();
      tlTip.textContent = hit.type === 'timelineMarker' ? hit.marker.label + ' · ' + timeText(hit.marker.frame) : gutterTips[hit.type];
      tlTip.style.display = 'block';
      tlTip.style.left = Math.max(4, Math.min(rect.left + p.x + 14, innerWidth - tlTip.offsetWidth - 8)) + 'px';
      tlTip.style.top = Math.max(4, rect.top + p.y - tlTip.offsetHeight - 8) + 'px';
      return;
    }
    if (hit.type === 'twBar' || hit.type === 'twL' || hit.type === 'twR') {
      const row = hit.row;
      const tt = twTimes(row.tw, row.host);
      const lines = [];
      lines.push((row.host === state.board ? msg('战斗框') : '#' + row.host.id) + ' · ' + propertyName(row.host, row.tw.prop) + ' → ' + fmt(row.tw.to));
      const startLabel = row.host === state.board ? msg('开始时间') : msg('延迟');
      lines.push(timeText(tt.s) + '–' + timeText(tt.e) + '（' + timeText(row.tw.dur, tt.s) +
        (row.tw.delay ? '，' + startLabel + ' ' + timeText(row.tw.delay, twHostStart(row.host)) : '') + '）');
      lines.push(curveName(row.tw) + msg(' · 点菱形跳帧 · 拖菱形改起止帧 · 双击编辑'));
      tlTip.innerHTML = lines.join('<br>');
      tlTip.style.display = 'block';
      const cr = tlContent.getBoundingClientRect();
      const tw2 = tlTip.offsetWidth, th2 = tlTip.offsetHeight;
      let x = cr.left + p.x + 14;
      let y = cr.top + p.y + 16;
      if (x + tw2 > window.innerWidth - 8) x = cr.left + p.x - tw2 - 10;
      if (y + th2 > window.innerHeight - 8) y = cr.top + p.y - th2 - 10;
      tlTip.style.left = Math.max(4, x) + 'px';
      tlTip.style.top = Math.max(4, y) + 'px';
      return;
    }
    if (!['bar', 'trimL', 'trimR', 'blasterMarker', 'soulBoundary', 'fixedSoul'].includes(hit.type)) {
      tlTip.style.display = 'none';
      return;
    }
    const b = hit.bone;
    const rows = [];
    const duration = timelineBarDuration(b);
    rows.push('#' + b.id + msg(' · 类型 ') + b.type + ' · ' +
      (duration >= 0 ? timeText(b.time) + '–' + timeText(boneEnd(b)) + '（' + timeText(duration, b.time) + '）' : timeText(b.time) + '–∞'));
    if (b.kind === 'blaster') {
      rows.push(msg('目标 (') + fmt(b.x + twBase(b, 'targetX')) + ', ' + fmt(b.y + twBase(b, 'targetY')) +
        ') · ' + fmt(twBase(b, 'targetAngle')) + '°');
    } else rows.push('(' + fmt(b.x) + ', ' + fmt(b.y) + msg(') · 长度 ') + fmt(b.length) + ' · ' + fmt(b.angle) + '°');
    const xt = xTw(b), yt = yTw(b);
    if (xt) {
      rows.push(msg('x 缓动 ') + curveName(xt) + ' · ' + timeText(xt.dur, b.time + xt.delay) + ' · → ' +
        fmt(xt.to) + (xt.delay ? msg(' · 延迟 ') + timeText(xt.delay, b.time) : ''));
    }
    if (yt) {
      rows.push(msg('y 缓动 ') + curveName(yt) + ' · ' + timeText(yt.dur, b.time + yt.delay) + ' · → ' +
        fmt(yt.to) + (yt.delay ? msg(' · 延迟 ') + timeText(yt.delay, b.time) : ''));
    }
    const hsT = twBase(b, 'hspeed'), vsT = twBase(b, 'vspeed');
    if (hsT || vsT) rows.push(msg('速度 (') + fmt(hsT) + ', ' + fmt(vsT) + msg(') px/帧'));
    if (b.auto_destroy) rows.push(msg('离开房间后销毁'));
    if (b.disposable) rows.push(msg('碰撞后销毁'));
    if (b.tws && b.tws.length) {
      rows.push(msg('队列 ') + boneTweenSummary(b));
    }
    if (hit.marker) {
      rows.splice(0, rows.length, hit.marker.label + ' ' + timeText(twBase(b, hit.marker.key), hit.marker.key === 'time' ? 0 : b.time),
        msg('拖动调整 · 点击跳到 ') + timeText(hit.marker.frame));
    }
    if (isSoul(b)) {
      rows.splice(0, rows.length, OBJECT_LABELS[b.kind]);
      if (hit.boundary) rows.push(msg('拖动调整切换时间（') + timeText(hit.boundary.time) + '）');
    }
    tlTip.innerHTML = rows.join('<br>');
    tlTip.style.display = 'block';
    const cr = tlContent.getBoundingClientRect();
    const tw = tlTip.offsetWidth, th = tlTip.offsetHeight;
    let x = cr.left + p.x + 14;
    let y = cr.top + p.y + 16;
    if (x + tw > window.innerWidth - 8) x = cr.left + p.x - tw - 10;
    if (y + th > window.innerHeight - 8) y = cr.top + p.y - th - 10;
    tlTip.style.left = Math.max(4, x) + 'px';
    tlTip.style.top = Math.max(4, y) + 'px';
  }

  function tlClampTime(t, lo, hi) { return clamp(Math.round(t), Math.floor(lo), Math.ceil(hi)); }

  function updateTimeUI() {
    if (boardSelected && playing) syncShapePanel();
    $('tl-unit').value = timeUnit();
    $('tl-snap-beat-grid').hidden = timeUnit() !== 'beats';
    $('tl-snap-second-grid').hidden = timeUnit() === 'beats';
    $('tl-zoom-v').textContent = timeText(tlMetrics().viewSpan, tlOffset);
    $('tl-time').textContent = 't = ' + (timeUnit() === 'frames' ? Math.round(curTime) : timeText(Math.round(curTime)));
    configureTimeInput($('tl-total'), timelineTotal(), 0, 10, 60000);
    configureTimeInput($('tl-goto'), Math.round(curTime), 0, 0, timelineTotal());
  }

  function clampTimelineToWorkspace() {
    const total = timelineTotal();
    tlZoom = Math.min(tlZoom, total);
    curTime = clamp(curTime, 0, total);
    if (abA != null) abA = Math.min(abA, total);
    if (abB != null) abB = Math.min(abB, total);
    if (abA != null && abB != null && abB <= abA) abB = null;
    tlMetrics();
    syncZoomUI();
    refreshAbUI();
  }

  function applyTlTotal(value) {
    const parsed = readTimeValue(value);
    const total = Number.isFinite(parsed) ? clamp(parsed, 10, 60000) : DEFAULT_TIMELINE_TOTAL;
    $('tl-total').value = timeInputValue(total);
    if (total === timelineTotal()) return;
    pushUndo();
    state.total = total;
    clampTimelineToWorkspace();
    renderAll();
    save();
  }

  function seek(t) {
    if (pausedOnHit) setPlaying(false);
    resetHitFeedback();
    curTime = clamp(Math.round(t), 0, timelineTotal());
    updateTimeUI();
    syncInputs(false);
    draw();
    drawTimeline();
  }

  function syncZoomUI() {
    const { total, viewSpan } = tlMetrics();
    const zoom = Math.log(tlZoom * 2) / Math.log(total * 2);
    $('tl-zoom').value = String(Math.round(zoom * 1000));
    $('tl-zoom-v').textContent = timeText(viewSpan, tlOffset);
  }

  function zoomTimeline(value, x, m) {
    const frame = tlTimeAtF(x, m);
    tlZoom = clamp(value, 0.5, m.total);
    const ppf = m.span / Math.max(1, Math.round(m.total / tlZoom));
    tlOffset = frame - (x - m.x0) / ppf;
    syncZoomUI();
    drawTimeline();
  }

  function refreshAbUI() {
    $('tl-set-a').textContent = abA == null ? 'A: –' : 'A: ' + timeText(abA);
    $('tl-set-b').textContent = abB == null ? 'B: –' : 'B: ' + timeText(abB);
    $('tl-clear-ab').disabled = !(abA != null && abB != null && abB > abA);
  }

  function playRange() {
    const total = timelineTotal();
    if (abA != null && abB != null && abB > abA) return { a: clamp(abA, 0, total), b: clamp(abB, 0, total) };
    return { a: 0, b: total };
  }

  let soulPreview = null;
  const soulKeys = new Set(), soulPressed = new Set();
  let soulShots = [], aimTarget = null;
  function clearSoulPreview() {
    soulPreview = null; soulPressed.clear(); soulShots = []; aimTarget = null;
  }
  const playingAudio = new Map();
  const gmSoundFiles = {
    snd_shoot: 'snd_shoot.wav', snd_ding: 'snd_ding.wav',
    snd_exclamation: 'snd_exclamation.wav', snd_bone_out: 'snd_bone_out.wav',
    snd_gb_charge: 'snd_gb_charge.wav', snd_gb_release: 'snd_gb_release.wav', snd_dong: 'snd_dong.ogg'
  };
  const effectVoices = new Map();
  let lastEffectFrame = null;

  function stopGameEffect(name) {
    const voices = effectVoices.get(name);
    if (!voices) return;
    for (const audio of voices) audio.pause();
    effectVoices.delete(name);
  }

  function playGameEffect(name, restart = false) {
    if (restart) stopGameEffect(name);
    if (!effectVoices.has(name)) effectVoices.set(name, new Set());
    const voices = effectVoices.get(name);
    const audio = new Audio(gmAssetRoot + gmSoundFiles[name]);
    audio.playbackRate = playSpeed;
    voices.add(audio);
    const done = () => {
      voices.delete(audio);
      if (!voices.size && effectVoices.get(name) === voices) effectVoices.delete(name);
    };
    audio.addEventListener('ended', done, { once: true });
    audio.addEventListener('error', done, { once: true });
    audio.play().catch(done);
  }

  function resetGameEffects() {
    for (const name of effectVoices.keys()) stopGameEffect(name);
    lastEffectFrame = null;
  }

  function syncGameEffects(objects) {
    const previous = lastEffectFrame ?? curTime - 0.001;
    const cues = [];
    const cue = (time, name, restart) => {
      if (time > previous && time <= curTime) cues.push({ time, name, restart });
    };
    for (const b of objects) {
      if (b.kind === 'boneWall' || b.kind === 'roundWall') {
        cue(b.time, 'snd_exclamation', true);
        cue(b.time + b.pause, 'snd_bone_out');
      } else if (b.kind === 'blaster') {
        const { charge, fire } = blasterAlarms(b);
        cue(b.time + charge, 'snd_gb_charge', true);
        cue(b.time + fire, 'snd_gb_release', true);
      }
    }
    cues.sort((a, b) => a.time - b.time);
    for (const item of cues) playGameEffect(item.name, item.restart);
    lastEffectFrame = curTime;
  }

  function stopPreviewAudio(id) {
    const voice = playingAudio.get(id);
    voice.audio.pause();
    URL.revokeObjectURL(voice.url);
    playingAudio.delete(id);
  }

  function syncPreviewAudio(objects) {
    const active = new Set();
    for (const b of objects) {
      if (b.kind !== 'audio') continue;
      const asset = findMediaAsset(b);
      if (!asset) continue;
      active.add(b.id);
      let voice = playingAudio.get(b.id);
      if (!voice) {
        const url = URL.createObjectURL(typedMediaBlob(asset));
        voice = { url, audio: new Audio(url), waiting: false, started: false };
        playingAudio.set(b.id, voice);
      }
      const audio = voice.audio;
      const elapsed = (curTime - b.time + audioInFrame(b)) / 60;
      if (audio.readyState < 1) continue;
      if (elapsed >= audio.duration) {
        audio.pause();
        continue;
      }
      if (!voice.started || Math.abs(audio.currentTime - elapsed) > 0.15) audio.currentTime = elapsed;
      voice.started = true;
      audio.playbackRate = playSpeed;
      if (audio.paused && !voice.waiting && !voice.failed) {
        voice.waiting = true;
        audio.play().catch(() => { voice.failed = true; }).finally(() => { voice.waiting = false; });
      }
    }
    for (const id of playingAudio.keys()) if (!active.has(id)) stopPreviewAudio(id);
  }

  // 参照 battle_soul_red/blue 的 Step 事件和 Player_CustomInitialData 的初始速度。
  const soulGravity = {
    0: { x: 1, y: 0, jump: 'ArrowLeft' }, 90: { x: 0, y: -1, jump: 'ArrowDown' },
    180: { x: -1, y: 0, jump: 'ArrowRight' }, 270: { x: 0, y: 1, jump: 'ArrowUp' }
  };

  const polygonInsets = new WeakMap();
  function confineSoul(point, board) {
    if (board.region) return confineToRegion(point,board.region);
    if (board.vertices) {
      if (!polygonInsets.has(board)) polygonInsets.set(board, polygonForSoul(board));
      const vertices = polygonInsets.get(board);
      if (!vertices) return { x: board.x, y: board.y };
      const p = boardLocal(board, point.x, point.y);
      const q = limitLocal({ vertices }, p.x, p.y);
      return q ? boardWorld(board, q.x, q.y) : { x: point.x, y: point.y };
    }
    if (board.shape && board.shape !== 'rect') {
      // Resolve all four probes against curved boundaries.
      let x = point.x, y = point.y;
      for (let i = 0; i < 12; i++) {
        let max = 0, target;
        for (const [dx, dy] of [[-8, 0], [8, 0], [0, -8], [0, 8]]) {
          const p = boardLocal(board, x + dx, y + dy);
          const q = limitLocal(board, p.x, p.y);
          if (!q) continue;
          const dist = Math.hypot(q.x - p.x, q.y - p.y);
          if (dist > max) {
            const w = boardWorld(board, q.x, q.y);
            max = dist; target = { x: w.x - dx, y: w.y - dy };
          }
        }
        if (max < 1e-6) break;
        ({ x, y } = target);
      }
      return { x, y };
    }
    const local = boardLocal(board, point.x, point.y);
    const unit = rotatePoint(1, 0, board.angle);
    // 工程用精灵四个轴向边缘点测战斗框，精灵宽高均为 16。
    const inset = 8 * Math.max(Math.abs(unit.x), Math.abs(unit.y));
    return boardWorld(board, clamp(local.x, -board.left + inset, board.right - inset),
      clamp(local.y, -board.up + inset, board.down - inset));
  }

  function firstPlatformContact(start, travel, platforms) {
    let first = null;
    for (const platform of platforms) {
      const pose = platform.view;
      const angle = -pose.angle;
      const local = rotatePoint(start.x - pose.x, start.y - pose.y, -angle);
      const velocity = rotatePoint(travel.x, travel.y, -angle);
      const limits = { x: pose.length / 2 + 5, y: 8 };
      let entry = -Infinity, exit = Infinity;
      for (const axis of ['x', 'y']) {
        const speed = velocity[axis];
        if (Math.abs(speed) < 1e-8) {
          if (Math.abs(local[axis]) > limits[axis]) entry = Infinity;
          continue;
        }
        const min = (-limits[axis] - local[axis]) / speed;
        const max = (limits[axis] - local[axis]) / speed;
        entry = Math.max(entry, Math.min(min, max));
        exit = Math.min(exit, Math.max(min, max));
      }
      if (entry >= -1e-6 && entry <= 1 && entry <= exit && (!first || entry < first.t)) {
        first = { t: Math.max(0, entry), platform };
      }
    }
    return first;
  }

  function aquaNearBullet(point, objects) {
    for (const b of objects) {
      if (previewRemoved.has(b.id) || specialKinds.has(b.kind) && !['guardArrow', 'roundWall', 'boneWall'].includes(b.kind)) continue;
      const v = boneView(b);
      for (const part of boneMode(b).pair ? pairViews(v) : [v]) {
        const c = boneCenter(part), q = rotatePoint(point.x - c.x, point.y - c.y, c.angle);
        const rect = b.kind === 'bullet' ? bulletBounds(part, true) : { x: 0, y: 0, w: Math.max(5, part.length / 2), h: 5 };
        if (Math.hypot(Math.max(0, Math.abs(q.x - rect.x) - rect.w), Math.max(0, Math.abs(q.y - rect.y) - rect.h)) <= 30) return true;
      }
    }
    return false;
  }
  function stepSoul(point, actor, board, platforms, objects) {
    if (actor.followBoard && point.board) {
      point.x += board.x - point.board.x;
      point.y += board.y - point.board.y;
      if (point.cursor) {
        point.cursor.x += board.x - point.board.x;
        point.cursor.y += board.y - point.board.y;
      }
    }
    point.board = board;
    const horizontal = Number(soulKeys.has('ArrowRight')) - Number(soulKeys.has('ArrowLeft'));
    const vertical = Number(soulKeys.has('ArrowDown')) - Number(soulKeys.has('ArrowUp'));
    const speed = soulKeys.has('x') || soulKeys.has('Shift') ? 1 : 2;
    point.light = clamp(point.light + (speed === 1 ? 0.2 : -0.2), 0, 1);
    const input = { horizontal, vertical, speed, held: soulKeys, pressed: soulPressed };
    const free = { x: point.x + horizontal * speed, y: point.y + vertical * speed };
    for (const shot of soulShots) { shot.x += shot.vx; shot.y += shot.vy; }
    soulShots = soulShots.filter(s => s.x >= -8 && s.x <= GAME_W + 8 && s.y >= -8 && s.y <= GAME_H + 8);
    switch (actor.kind) {
      case 'soulBlue': case 'soulGravity': break;
      case 'soulGreen':
        stepShield(point, actor, input);
        break;
      case 'soulPurple':
        stepRails(point, actor, input, p => {
          if (board.region) return board.region.contains(p.x,p.y);
          const q = boardLocal(board, p.x, p.y);
          return !limitLocal(board, q.x, q.y);
        });
        break;
      case 'soulAqua':
        if (actor.aquaMode === 0) {
          if (aquaNearBullet(point, objects)) Object.assign(point, free);
        } else {
          const cursor = point.cursor || point;
          point.cursor = confineSoul({ x: cursor.x + horizontal * speed, y: cursor.y + vertical * speed }, board);
          if (![...soulKeys].some(k => k.startsWith('Arrow'))) Object.assign(point, point.cursor);
        }
        break;
      case 'soulOrange': {
        point.dir ??= actor.orangeDir ?? 0;
        if (horizontal || vertical) point.dir = Math.atan2(-vertical, horizontal) * 180 / Math.PI;
        const delta = rotatePoint(1.5 * speed, 0, point.dir);
        point.x += delta.x; point.y += delta.y;
        point.trail = (point.trail || []).filter(t => --t.life > 0);
        if (++point.ticks % 3 === 0) point.trail.push({ x: point.x, y: point.y, life: 20 });
        break;
      }
      case 'soulYellow': {
        Object.assign(point, free);
        const dir = actor.aimMode && aimTarget ? Math.atan2(aimTarget.y - point.y, aimTarget.x - point.x) : -Math.PI / 2;
        point.angle = dir * 180 / Math.PI - 90;
        if (soulPressed.has('fire') && !state.soulHidden && soulIsVisible(actor)) {
          soulShots.push({ x: point.x, y: point.y, vx: Math.cos(dir) * 8, vy: Math.sin(dir) * 8, angle: dir + Math.PI / 2 });
          playGameEffect('snd_shoot');
        }
        break;
      }
      default: Object.assign(point, free);
    }
    soulPressed.clear();
    if (!['soulBlue', 'soulGravity'].includes(actor.kind)) {
      Object.assign(point, confineSoul(point, board));
      return;
    }

    const gravity = soulGravity[actor.gravityDir] || soulGravity[270];
    const oldPlatform = point.platform;
    const support = platforms.find((platform) => platform.b.id === oldPlatform?.id);
    if (point.jumpState === 0 && support?.b.sticky) {
      point.x += support.view.x - oldPlatform.x;
      point.y += support.view.y - oldPlatform.y;
    }
    // Step_0：先处理方向键及上升速度，然后沿重力方向移动。
    if (point.move < 0) point.move += actor.jumpGravity ?? 0.15;
    if (point.jumpState === 0 && soulKeys.has(gravity.jump)) {
      point.jumpState = 1;
      point.move = -(actor.jumpSpeed ?? 4.8);
    }
    const start = confineSoul({ x: point.x + (gravity.y ? horizontal * speed : 0),
      y: point.y + (gravity.x ? vertical * speed : 0) }, board);
    const travel = { x: gravity.x * point.move, y: gravity.y * point.move };
    const contact = point.move >= 0 ? firstPlatformContact(start, {
      x: travel.x + gravity.x, y: travel.y + gravity.y
    }, platforms) : null;
    const distance = contact ? Math.min(point.move, contact.t * (point.move + 1)) : point.move;
    const wanted = { x: start.x + gravity.x * distance, y: start.y + gravity.y * distance };
    const bounded = confineSoul(wanted, board);
    Object.assign(point, bounded);
    const clipped = (wanted.x - bounded.x) * gravity.x + (wanted.y - bounded.y) * gravity.y;
    const test = { x: bounded.x + gravity.x, y: bounded.y + gravity.y };
    const testBound = confineSoul(test, board);
    const onBoard = (test.x - testBound.x) * gravity.x + (test.y - testBound.y) * gravity.y > 1e-6;
    // Step_2：支撑检测、松键短跳、下落加速度和落地状态。
    if (point.jumpState === 1) {
      if (clipped < -1e-6) {
        point.move = 0;
        point.jumpState = 2;
      } else if (!soulKeys.has(gravity.jump)) {
        point.move = -1;
        point.jumpState = 2;
      } else if (point.move >= 0) {
        point.jumpState = 2;
      }
    }
    const onPlatform = point.move >= 0 && clipped <= 1e-6 && contact?.platform;
    if (point.move >= 0 && (onBoard || onPlatform)) {
      if (point.impact) {
        if (!state.soulHidden && soulIsVisible(actor)) playGameEffect('snd_dong');
        point.impact = false;
      }
      point.jumpState = 0;
      point.move = onPlatform ? 0 : 1;
    } else if (point.jumpState !== 1) {
      point.jumpState = 2;
      const max = actor.maxFall ?? 20;
      point.move = point.move <= max ? point.move + (actor.fallGravity ?? 0.15) : max;
    }
    point.platform = onPlatform ? { id: onPlatform.b.id, x: onPlatform.view.x, y: onPlatform.view.y } : null;
  }

  function advanceSoulPreview(objects, dt) {
    const actor = soulAtTime(curTime);
    if (soulPreview?.id !== actor.id) {
      const control = actor.kind === 'soulGravity';
      const impact = control || (actor.kind === 'soulBlue' && actor.impactSpeed > 0);
      const position = control || actor === fallbackSoul ? soulPreview || sceneParentPose('soul', curTime) :
        soulPreview && !actor.resetPosition ? soulPreview : localObjectPose(actor, Math.max(0, curTime - actor.time));
      soulPreview = { id: actor.id, x: position.x, y: position.y, move: impact ? (actor.impactSpeed ?? 10) : 0,
        jumpState: impact ? 2 : 0, impact, frames: 0, ticks: 0, light: 0, platform: null };
    }
    const point = soulPreview;
    if (!point.origin) point.origin = { x: point.x, y: point.y };
    if (actor.kind === 'soulGreen') point.shield ??= actor.shieldAngle ?? 90;
    point.frames += dt;
    if (point.frames < 1) return;
    /* 缓动区间内由缓动接管位置，并把模拟位置同步到缓动值，结束后从那里继续受玩家控制 */
    const soulDt = Math.max(0, curTime - (actor.time || 0));
    const pinned = (actor.tws || []).filter(t => {
      if (!t || (t.prop !== 'x' && t.prop !== 'y')) return false;
      const span = twSpan(t);
      return soulDt >= span.s && soulDt <= span.e;
    });
    const board = playableBoard(curTime,objects);
    const platforms = ['soulBlue', 'soulGravity'].includes(actor.kind) ? objects.filter((b) => b.kind === 'platform')
      .map((b) => ({ b, view: boneView(b) })) : [];
    while (point.frames >= 1) {
      stepSoul(point, actor, board, platforms, objects);
      point.frames--;
    }
    /* 走完这一步再钉一次，保证缓动区间内玩家的位移不会叠加到缓动结果上 */
    if (pinned.length) {
      for (const t of pinned) {
        const start = t.from ?? point.origin[t.prop];
        point[t.prop] = start + (t.to - start) * twEaseValue(t, tweenProgress(t, soulDt));
      }
      Object.assign(point, confineSoul(point, board));
      point.platform = null;
    }
  }

  // UTEU preview masks in room space. The HUD, ghosts, warning outlines,
  // platforms and GB heads are intentionally absent from this list.
  function hasProjectileMask(b) {
    return !isEmitter(b) && (!specialKinds.has(b.kind) || b.kind === 'roundWall' || b.kind === 'boneWall' ||
      b.kind === 'blaster' || b.kind === 'guardArrow');
  }

  function forEachMask(v, visit) {
    const b = v.src;
    if (b.kind === 'blaster') {
      const { fire, fade } = blasterAlarms(b);
      const beam = beamAt(Math.floor(v.dt), fire, fade, twBase(b, 'scaleX'), twBase(b, 'scaleY'));
      if (beam?.active) visit(maskBox(v, beam.width / 2, 7 * beam.height, beam.start + beam.width / 2), b.id);
    } else if (b.kind === 'guardArrow') {
      visit(maskBox(v, 12.5, 6.5, 12.5), b.id);
    } else if (b.kind === 'bullet') {
      const { x, y, w, h } = bulletBounds(v, true);
      const delta = rotatePoint(x, y, -v.angle);
      visit(maskBox({ x: v.x + delta.x, y: v.y + delta.y, angle: v.angle }, w, h), b.id);
    } else {
      forEachBonePart(v, part => visit(boneMask(part), part.key ? b.id + ':' + part.key : b.id));
    }
  }

  const hitStatus = $('hit-status');
  let pausedOnHit = false;
  let hitCount = 0, lastHit = null, touching = false, lastHurtSound = -Infinity, healFrame = -Infinity;
  function resetHitFeedback() {
    hitCount = 0;
    lastHit = null;
    touching = false;
    lastHurtSound = healFrame = -Infinity;
    hitStatus.hidden = true;
    hitStatus.textContent = '';
  }

  function reportContact(hit) {
    const started = hit && !touching;
    touching = !!hit;
    hitStatus.toggleAttribute('data-contact', touching);
    if (!started) return false;
    lastHit = { frame: curTime, x: soulPreview.x, y: soulPreview.y, box: hit.box, name: objectLabel(hit.b),
      wall: hit.b.kind === 'boneWall' || hit.b.kind === 'roundWall', inside: insideBoardOnly(hit.b) };
    hitCount++;
    hitStatus.textContent = msg('受击') + ' × ' + hitCount + '   ·   ' + curTime + msg('帧') + '   ·   ' + lastHit.name;
    hitStatus.hidden = false;
    if (curTime - lastHurtSound >= 10) {
      playEditorSound('snd_hurt.wav');
      lastHurtSound = curTime;
    }
    return $('opt-hit-pause').checked;
  }

  function outlineMask(box, color, clipped = false, width = 1) {
    if (!box.halfWidth || !box.halfHeight) return;
    ctx.save();
    if (clipped) clipToBoard(drawingBoard || playableBoard());
    ctx.transform(box.c, box.s, -box.s, box.c, box.x, box.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = S(width);
    ctx.strokeRect(-box.halfWidth, -box.halfHeight, 2 * box.halfWidth, 2 * box.halfHeight);
    ctx.restore();
  }

  function drawContactPreview(masks, point) {
    const maskBoard = boardMask.checked;
    if (masks) {
      for (const v of masks) {
        const b = v.src;
        const clipped = b.kind === 'boneWall' || b.kind === 'roundWall' || (maskBoard && insideBoardOnly(b));
        if (clipped) { ctx.save(); clipToBoard(drawingBoard || playableBoard()); }
        forEachMask(v, box => outlineMask(box, b.type === 3 ? '#47ffae' : '#ff4785'));
        if (clipped) ctx.restore();
      }
      if (point) outlineMask(maskBox({ x: point.x, y: point.y, angle: 0 }, soulHalfSize, soulHalfSize), '#38ffea');
    }
    if (!point || !(playing || pausedOnHit) || !$('opt-hits').checked) return;
    if (pausedOnHit && lastHit) outlineMask(lastHit.box, '#ff3858', lastHit.wall || (maskBoard && lastHit.inside), 2);
    const hurt = touching || (lastHit && curTime - lastHit.frame < 12);
    if (!hurt && curTime - healFrame >= 10) return;
    const marker = hurt && !touching ? lastHit : point;
    ctx.save();
    ctx.translate(marker.x, marker.y);
    const size = 11 + S(2);
    ctx.beginPath();
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      ctx.moveTo(sx * size, sy * (size - 6));
      ctx.lineTo(sx * size, sy * size);
      ctx.lineTo(sx * (size - 6), sy * size);
    }
    ctx.lineWidth = S(4); ctx.strokeStyle = '#000'; ctx.stroke();
    ctx.lineWidth = S(2); ctx.strokeStyle = hurt ? '#ff424d' : '#36ff87'; ctx.stroke();
    ctx.restore();
  }

  function previewBulletEvents(objects, moving) {
    const actor = soulAtTime(curTime);
    const point = !state.soulHidden && soulIsVisible(actor) ? soulPreview : null;
    const green = point && actor.kind === 'soulGreen';
    if (green) point.frontArrow = null;
    const feedback = point && $('opt-hits').checked;
    let hit = null;
    const outside = box => box.x + box.dx < 0 || box.x - box.dx >= GAME_W ||
      box.y + box.dy < 0 || box.y - box.dy >= GAME_H;
    for (const b of objects) {
      if (previewRemoved.has(b.id)) continue;
      if (b.kind === 'platform') {
        if (b.auto_destroy) {
          const v = boneView(b);
          if (outside(maskBox(v, v.length / 2, 0))) previewRemoved.add(b.id);
        }
        continue;
      }
      if (!hasProjectileMask(b)) continue;
      const arrow = b.kind === 'guardArrow';
      const yellow = !arrow && b.type === 4;
      if (!feedback && !arrow && !b.auto_destroy && !b.disposable && !yellow) continue;
      const v = boneView(b);
      if (arrow && green && arrowBlocked(point, v)) {
        previewRemoved.add(b.id); point.flash = 4;
        playGameEffect('snd_ding');
        continue;
      }
      // Composite objects leave the room as a unit, never on the exit of one edge.
      const composite = ['circle', 'solid', 'arrow'].includes(b.kind);
      if (composite && b.auto_destroy && outside(maskBox(v, 0, 0))) {
        previewRemoved.add(b.id);
        continue;
      }
      forEachMask(v, (box, id) => {
        if (previewRemoved.has(id)) return;
        if (yellow && soulShots.length) {
          const index = soulShots.findIndex(shot => {
            const dx = shot.x - box.x, dy = shot.y - box.y;
            return Math.abs(dx * box.c + dy * box.s) <= box.halfWidth + 4 &&
              Math.abs(dy * box.c - dx * box.s) <= box.halfHeight + 6;
          });
          if (index >= 0) { soulShots.splice(index, 1); previewRemoved.add(id); return; }
        }
        if (!composite && b.auto_destroy && outside(box)) { previewRemoved.add(id); return; }
        if (!point || !touchesSoul(box, point)) return;
        if (feedback) {
          if (arrow || harmful(b.type, moving)) hit ??= { b, box };
          else if (b.type === 3) healFrame = curTime;
        }
        if (arrow || b.disposable || (yellow && (b.kind === 'bullet' || b.kind === 'blaster'))) previewRemoved.add(id);
      });
      if (arrow && green && !b.type && !previewRemoved.has(b.id)) point.frontArrow ??= b.id;
      if (boneMode(b).pair && PAIR_LENGTH_KEYS.every(key => previewRemoved.has(b.id + ':' + key))) previewRemoved.add(b.id);
    }
    return reportContact(hit);
  }


  const liveAims = new Map();
  function lockShots(objects, frame) {
    for (const b of objects) {
      if (!b.aimAxis || b.time !== frame || !soulPreview) continue;
      const point = { x: soulPreview.x, y: soulPreview.y };
      liveAims.set(b.id, point);
      captureAim(b, point);
    }
  }
  function resetAims() {
    if (liveAims.size) emissionCache = null;
    liveAims.clear();
  }
  function resetPreviewRun() {
    resetAims();
    previewRemoved.clear();
    clearSoulPreview();
    for (const id of playingAudio.keys()) stopPreviewAudio(id);
    resetGameEffects();
  }
  function setPlaying(v, freeze = false) {
    const resume = v && pausedOnHit;
    if (playRequest) cancelAnimationFrame(playRequest);
    playRequest = 0;
    playing = !!v;
    pausedOnHit = freeze;
    $('tl-play').setAttribute('aria-pressed', String(playing));
    $('tl-play').querySelector('span').textContent = playing ? msg('暂停') : msg('播放');
    playLast = 0;
    if (!playing) {
      soulKeys.clear();
      if (freeze) {
        for (const id of playingAudio.keys()) stopPreviewAudio(id);
        resetGameEffects();
        lastEffectFrame = curTime;
      } else resetPreviewRun();
      return;
    }
    const r = playRange();
    const resetTime = curTime < r.a || curTime >= r.b;
    if (resetTime) curTime = r.a;
    if (!resume || resetTime) {
      resetPreviewRun();
      resetHitFeedback();
    }
    playRequest = requestAnimationFrame(playStep);
  }

  function playStep(ts) {
    if (!playing) return;
    playRequest = 0;
    if (!playLast) playLast = ts;
    const ms = Math.min(100, ts - playLast);
    playLast = ts;
    const r = playRange();
    const previous = curTime;
    const target = previous + ms * 60 / 1000 * playSpeed;
    const previewOn = previewVisibility();
    const objectsBetween = (from, to) => state.bones.map(creationHost).filter(b => b.kind !== 'attack' && !b.repeatEffect && !isEmitter(b))
      .concat(previewEmissions(from, to)).filter(b => previewOn(boneById(b.loopRoot ?? b.emissionRoot) || b) && !b.hidden);
    let visible = objectsBetween(Math.floor(previous), Math.min(target, r.b - 1));
    const active = t => visible.filter(b => t >= b.time && t - b.time < objectLifespan(b));
    // Include the first frame and every crossed integer, even on a slow render
    // or just before the end of an A–B loop. A hit freezes the actual player pose.
    const step = (frame, dt) => {
      curTime = frame;
      const objects = active(frame);
      const x = soulPreview?.x, y = soulPreview?.y;
      advanceSoulPreview(objects, dt);
      lockShots(objects, frame);
      const moved = dt > 0 && Math.hypot(soulPreview.x - x, soulPreview.y - y) > 1e-7;
      if (previewBulletEvents(objects, moved)) setPlaying(false, true);
    };
    if (!soulPreview) step(Math.floor(previous), 0);
    for (let frame = Math.floor(previous) + 1; playing && frame <= target && frame < r.b; frame++) step(frame, 1);
    if (playing) {
      if (target < r.b) curTime = target;
      else if ($('tl-loop').checked) {
        resetPreviewRun();
        resetHitFeedback();
        visible = objectsBetween(r.a, r.a);
        step(r.a, 0);
      } else {
        curTime = r.b;
        setPlaying(false);
      }
    }
    if (playing) {
      syncPreviewAudio(active(curTime));
      syncGameEffects(visible);
    }
    updateTimeUI();
    draw();
    drawTimeline();
    if (playing) playRequest = requestAnimationFrame(playStep);
  }


  function tlPoint(e) {
    const r = (e.target === tlRuler ? tlRuler : tlContent).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function seekNearTimelineEdge(drag, x) {
    drag.pointerX = x;
    const m = tlMetrics();
    seek(tlTimeAt(clamp(x, m.x0, m.x1), m));
    if (!drag.scrollFrame) {
      drag.scrollAt = performance.now();
      drag.scrollFrame = requestAnimationFrame(function tick(now) {
        drag.scrollFrame = 0;
        if (tlDrag !== drag) return;
        const metrics = tlMetrics();
        const edge = Math.min(32, metrics.span / 4);
        const pointer = drag.pointerX;
        const pressure = pointer < metrics.x0 + edge
          ? -clamp((metrics.x0 + edge - pointer) / edge, 0, 1)
          : clamp((pointer - metrics.x1 + edge) / edge, 0, 1);
        const dt = clamp((now - drag.scrollAt) / 1000, 0, 0.05);
        drag.scrollAt = now;
        const next = clamp(metrics.off + pressure * metrics.viewSpan * dt,
          0, Math.max(0, metrics.total - metrics.viewSpan));
        if (next !== metrics.off) {
          tlOffset = next;
          seek(tlTimeAt(clamp(pointer, metrics.x0, metrics.x1), tlMetrics()));
        }
        if (pressure && (next !== metrics.off || dt === 0)) drag.scrollFrame = requestAnimationFrame(tick);
      });
    }
  }

  function scrollTimelineWhileDragging(drag, pointer) {
    drag.pointer = { clientX: pointer.clientX, clientY: pointer.clientY, altKey: pointer.altKey };
    if (drag.scrollFrame) return;
    drag.scrollAt = performance.now();
    drag.scrollFrame = requestAnimationFrame(function tick(now) {
      drag.scrollFrame = 0;
      if (tlDrag !== drag) return;
      const m = tlMetrics();
      const p = tlPoint(drag.pointer);
      const viewport = tlScroll.getBoundingClientRect();
      const edge = Math.min(28, viewport.height / 4);
      const pressure = (position, lo, hi) =>
        clamp((position - hi + edge) / edge, 0, 1) - clamp((lo + edge - position) / edge, 0, 1);
      const x = drag.mode === 'laneOrder' ? 0 : pressure(p.x, m.x0, m.x1);
      const y = pressure(drag.pointer.clientY, viewport.top, viewport.bottom);
      const dt = clamp((now - drag.scrollAt) / 1000, 0.001, 0.05);
      drag.scrollAt = now;
      const oldTop = tlScroll.scrollTop;
      tlOffset = clamp(m.off + x * m.viewSpan * dt, 0, Math.max(0, m.total - m.viewSpan));
      if (y) tlScroll.scrollTop += y * 480 * dt;
      if (m.off === tlOffset && oldTop === tlScroll.scrollTop) return;
      moveTimelinePointer(drag.pointer, true);
      if (tlDrag === drag) drag.scrollFrame = requestAnimationFrame(tick);
    });
  }

  let tlAnchorId = null;

  function selectSingle(id) {
    selected = new Set([id]);
    tlAnchorId = id;
    resetTweenSubtracksOnSelection();
  }
  function selectToggle(id) {
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    tlAnchorId = id;
    if (!keepTweenSubtracks.checked) delete twOpenState['b' + id];
  }
  function selectRange(id) {
    const a = state.bones.findIndex(function (x) { return x.id === tlAnchorId; });
    const c = state.bones.findIndex(function (x) { return x.id === id; });
    if (a < 0 || c < 0) { selectSingle(id); return; }
    const lo = Math.min(a, c), hi = Math.max(a, c);
    selected = new Set(state.bones.slice(lo, hi + 1).map(function (x) { return x.id; }));
    resetTweenSubtracksOnSelection();
  }

  function tlSelect(b, mode) {
    twSel = modSel = null;
    if (inspectorView === 'board') openInspector('properties');
    if (mode === 'toggle') selectToggle(b.id);
    else if (mode === 'range') selectRange(b.id);
    else if (!selected.has(b.id)) selectSingle(b.id);
    renderList();
    syncInputs();
    revealRows();
  }

  function revealRows() {
    const row = listEl.querySelector('.row.selected');
    if (row) row.scrollIntoView({ block: 'nearest' });
  }

  /* 把某根骨头的时间区间滚动到时间轴可见范围 */
  function tlReveal(id) {
    const b = boneById(id);
    if (!b) return;
    const m = tlMetrics();
    const pad = m.viewSpan * 0.05;
    const t0 = b.time;
    const duration = timelineBarDuration(b);
    const t1 = b.time + (duration >= 0 ? duration : 1);
    if (t0 < m.off + pad) tlOffset = Math.max(0, t0 - pad);
    else if (t1 > m.off + m.viewSpan - pad) tlOffset = t1 - m.viewSpan + pad;
    tlMetrics();
  }

  /* 在时间轴上选中一条缓动，同时把左侧面板切到对应宿主 */
  function selectTw(row, edge, indices) {
    modSel = null;
    openInspector('tweens');
    twSel = { key: row.key, index: row.index, edge, indices };
    twOpenState[row.key] = true;
    $('twq-heading').open = true;
    const cards = openTweenCards.get(row.host) || new Set();
    for (const index of indices || [row.index]) cards.add(row.host.tws[index]);
    openTweenCards.set(row.host, cards);
    if (row.host === state.board) {
      boardSelected = true;
      selected.clear();
    } else {
      boardSelected = false;
      selected = new Set([row.host.id]);
      tlAnchorId = row.host.id;
    }
    renderList();
    syncInputs();
    $('twq-list').querySelector('[data-card="' + row.index + '"]')?.scrollIntoView({ block: 'nearest' });
    draw();
    drawTimeline();
  }

  function deleteTwSel() {
    const cur = twCurrent();
    if (!cur) { twSel = null; return; }
    pushUndo();
    const indices = new Set(twSel.indices || [cur.index]);
    replacePresetTracks(cur.host, 'tws', cur.host.tws.filter((_, index) => !indices.has(index)));
    twSel = null;
    renderAll();
    save();
  }

  function openTwPop(row) {
    const { host, index } = row;
    const tw = twHostTws(host)[index];
    if (!tw) return;
    if (playing) setPlaying(false);
    selectTw(row);
    const title = host === state.board ? msg('战斗框') : host === state.camera ? msg('摄像机') : '#' + host.id;
    const props = host === state.board ? TWQ_PROPS_BOARD : boneTweenProps(host);
    const start = twHostStart(host);
    function readFields() {
      const prop = $('tw-pop-prop').value;
      const from = $('tw-pop-from').valueAsNumber, to = $('tw-pop-to').valueAsNumber;
      const delay = Math.max(0, readTimeValue($('tw-pop-delay').value, start, tw.delay));
      const dur = Math.max(1, readTimeValue($('tw-pop-dur').value, start + delay, tw.dur));
      return { prop, from: Number.isFinite(from) ? from : undefined, to: Number.isFinite(to) ? to : tw.to, delay, dur };
    }
    editCurve(tw, {
      title, fields: tweenFields(host, props, tw, true),
      canCustomize: prop => customAllowed(host, prop),
      updateFields() { $('tw-pop-from').placeholder = fmt(twBase(host, $('tw-pop-prop').value)); },
      duration: () => readFields().dur / 60,
      sample(t, value) {
        const draft = readFields();
        const from = twStart(host, draft);
        return timeText(t * draft.dur, start + draft.delay) + ' → ' + fmt(from + (draft.to - from) * value);
      },
      apply(data) {
        pushUndo();
        Object.assign(tw, readFields(), data);
        if (tw.from === undefined) delete tw.from;
        tw.delay = fitTween(host, tw, tw.delay);
        renderAll();
        save();
      },
      remove: deleteTwSel
    });
  }

  tlScroll.addEventListener('pointerdown', beginTimelinePointer);

  function beginTimelinePointer(e) {
    if (e.target !== tlCv && e.target !== tlRuler) return;
    tlCv.focus({ preventScroll: true });
    if (e.button !== 0 && e.button !== 1) return;
    if (playing) setPlaying(false);
    tlTip.style.display = 'none';
    tlHover = null;
    tlHoverBoneId = null;
    try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const p = tlPoint(e), m = tlMetrics();

    if (e.button === 1) {
      e.preventDefault();
      tlDrag = { mode: 'pan', x: p.x, y: p.y, off: m.off, moved: true,
        lane0: TL_LANE, clientY: e.clientY, scrollTop0: tlScroll.scrollTop };
      tlCv.style.cursor = 'grabbing';
      return;
    }
    const hit = tlHit(p, m);
    if (hit.type.startsWith('mod')) {
      const { host, mod } = hit.row;
      twSel = null;
      modSel = { key: hit.row.key, id: mod.id };
      if (inspectorView === 'mods') {
        for (const card of $('modq-list').children) {
          card.classList.toggle('is-picked', twqHost() === host && card.dataset.modId === String(mod.id));
        }
      }
      if (hit.type !== 'modLabel') {
        tlDrag = { mode: hit.type, host, mod, delay: mod.delay,
          duration: Math.max(1, modTimes(hit.row).e - modTimes(hit.row).s),
          x: p.x, y: p.y, baseOff: m.off, moved: false };
      }
      drawTimeline();
      return;
    }
    modSel = null;
    if (hit.type === 'timelineMarker') { seek(hit.marker.frame); return; }
    if (hit.type === 'playhead') {
      tlDrag = { mode: 'seek', moved: false, x: p.x, y: p.y };
      return;
    }
    if (hit.type === 'cameraVis') {
      pushUndo();
      state.camera.movable = !state.camera.movable;
      renderAll();
      save();
      return;
    }
    if (hit.type === 'cameraBar') {
      selectCameraInspector();
      return;
    }
    if (hit.type === 'boardBar') {
      if (p.x >= m.x0 && hasShapes(state.board)) seek(tlTimeAt(p.x, m));
      selectBoardInspector('board');
      return;
    }
    if (hit.type === 'gutter') return;
    if (hit.type === 'fixedSoul' || hit.type === 'soulBoundary') {
      if (hit.bone === fallbackSoul) {
        /* 没有灵魂时点灵魂轨就是点默认红色灵魂：落成一条 0 帧的红灵魂再选中 */
        if (ensureDefaultSoul()) { save(); renderAll(); }
        const first = state.bones.find(function (x) { return soulKinds.includes(x.kind); });
        if (first) tlSelect(first, '');
      } else {
        tlSelect(hit.bone, '');
      }
      if (hit.type === 'fixedSoul') { seek(hit.t); return; }
      tlDrag = { mode: 'soulBoundary', id: hit.boundary.id, keyTime: hit.boundary.time, min: hit.min, max: hit.max,
        x: p.x, y: p.y, baseOff: m.off, moved: false };
      tlCv.style.cursor = 'ew-resize';
      return;
    }
    if (hit.type === 'laneVis' || hit.type === 'laneSolo') {
      const bones = hit.row.items.map(function (it) { return it.b; });
      if (bones.length) {
        pushUndo();
        if (hit.type === 'laneVis') {
          const allHidden = bones.every(function (b) { return b.hidden; });
          bones.forEach(function (b) { b.hidden = !allHidden; });
        } else {
          const anySolo = bones.some(function (b) { return b.solo; });
          bones.forEach(function (b) { b.solo = !anySolo; });
        }
        renderAll();
        save();
      }
      return;
    }
    if (hit.type === 'twLabel') { selectTw(hit.row); return; }
    if (hit.type === 'laneLabel') {
      tlDrag = { mode: 'laneOrder', row: hit.row, x: p.x, y: p.y, baseOff: m.off, moved: false };
      return;
    }
    if (hit.type === 'twBar' || hit.type === 'twL' || hit.type === 'twR') {
      const row = hit.row;
      const edge = hit.type === 'twL' ? 'start' : hit.type === 'twR' ? 'end' : undefined;
      selectTw(row, edge);
      if ((e.ctrlKey || e.metaKey) && hit.type === 'twBar') {
        tlDrag = { mode: 'marquee', x: p.x, y: p.y, curX: p.x, curY: p.y, tweenHost: row.host, moved: false };
        return;
      }
      const index = row.index;
      const tw = twHostTws(row.host)[index];
      tlDrag = {
        mode: hit.type === 'twBar' ? 'twBody' : hit.type,
        key: row.key, index: index, host: row.host,
        x: p.x, y: p.y, baseOff: m.off, alt: !!e.altKey, moved: false,
        delay0: tw.delay || 0, dur0: tw.dur,
        abs0: twHostStart(row.host) + Math.max(0, tw.delay || 0),
        dropKey: null,
        keyTime: edge ? twTimes(tw, row.host)[edge === 'start' ? 's' : 'e'] : null
      };
      tlCv.style.cursor = hit.type === 'twBar' ? 'grabbing' : 'ew-resize';
      return;
    }
    if (hit.type === 'blasterMarker') {
      const { bone, marker } = hit;
      tlSelect(bone, '');
      tlDrag = { mode: 'blasterMarker', id: bone.id, key: marker.key, value: twBase(bone, marker.key),
        keyTime: marker.frame, x: p.x, y: p.y, baseOff: m.off, moved: false };
      tlTip.style.display = 'none';
      tlCv.style.cursor = 'ew-resize';
      return;
    }
    if (hit.type === 'bar' || hit.type === 'trimL' || hit.type === 'trimR') {
      const b = hit.bone;
      const selMode = (e.ctrlKey || e.metaKey) ? 'toggle' : (e.shiftKey ? 'range' : '');
      tlSelect(b, selMode);
      const ids = selected.has(b.id) ? [...selected].filter((id) => !isSoul(boneById(id))) : [b.id];
      /* 拖动对象时收起它自己的缓动子轨（只删它自己的，避免其它行整体位移） */
      if (!keepTweenSubtracks.checked) ids.forEach(id => { delete twOpenState['b' + id]; });
      tlDrag = {
        mode: hit.type, id: b.id, x: p.x, y: p.y, baseOff: m.off, alt: !!e.altKey, moved: false,
        singleOnClick: !selMode && selected.size > 1,
        t0: b.time, end0: boneEnd(b),
        grabF: tlTimeAtF(p.x, m) - b.time, follow: null,
        items: ids.map(function (id) {
          const bb = boneById(id);
          const duration = hit.type === 'bar' || bb.kind === 'audio' ? timelineBarDuration(bb) : bb.duration;
          return { id: id, t: bb.time, end: boneEnd(bb), d: duration,
            originalDuration: bb.duration, audioIn: bb.kind === 'audio' ? audioInFrame(bb) : null };
        })
      };
      tlCv.style.cursor = hit.type === 'bar' ? 'grab' : 'ew-resize';
      renderAll();
      return;
    }
    if (hit.type === 'ruler') {
      /* 尺子：按/拖 = 精确定位；Shift+拖 = 平移视图 */
      if (e.shiftKey) tlDrag = { mode: 'ruler', x: p.x, off: m.off, t: hit.t, moved: false };
      else {
        tlDrag = { mode: 'seek', moved: false, x: p.x, y: p.y };
        seek(hit.t);
      }
      return;
    }
    /* 空白处：拖动框选（Ctrl/Shift 追加），单击定位 */
    twSel = null;
    tlDrag = {
      mode: 'marquee', x: p.x, y: p.y, curX: p.x, curY: p.y,
      add: e.ctrlKey || e.metaKey || e.shiftKey, moved: false
    };
    tlDrag.tweenHost = hit.row?.kind === 'tw' ? hit.row.host : null;
    if (!tlDrag.tweenHost && !tlDrag.add && selected.size) {
      selected.clear();
      renderAll();
    } else {
      renderTweenQueue();
      drawTimeline();
    }
    seek(hit.t);
  }

  function moveTimelinePointer(e, auto = false) {
    const p = tlPoint(e), m = tlMetrics();
    if (!tlDrag) {
      const f = tlTimeAt(p.x, m);
      const hb = tlHit(p, m);
      const hid = (hb.type === 'bar' || hb.type === 'trimL' || hb.type === 'trimR') && hb.bone ? hb.bone.id : null;
      tlCursor(p, m);
      showTlTip(p, m);
      if (!tlHover || tlHover.f !== f || tlHoverBoneId !== hid) {
        tlHover = { f: f };
        tlHoverBoneId = hid;
        drawTimeline();
      }
      return;
    }
    const dx = p.x - tlDrag.x;
    const dy = p.y - tlDrag.y;
    const dcy = tlDrag.clientY !== undefined ? e.clientY - tlDrag.clientY : 0;
    if (!tlDrag.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3 && Math.abs(dcy) < 3) return;
    const dF = dx / m.ppf + (m.off - (tlDrag.baseOff ?? m.off));
    if (!auto && tlDrag.baseOff != null) scrollTimelineWhileDragging(tlDrag, e);

    if (tlDrag.mode === 'pan' || tlDrag.mode === 'ruler') {
      if (!tlDrag.moved) {
        /* 尺子拖动：切换为平移 */
        tlDrag.mode = 'pan';
        tlDrag.x = p.x;
        tlDrag.off = m.off;
        tlDrag.clientY = e.clientY;
        tlDrag.scrollTop0 = tlScroll.scrollTop;
      }
      tlDrag.moved = true;
      if (tlDrag.lane0 !== undefined) {
        const resize = e.ctrlKey || e.metaKey;
        if (resize) TL_LANE = clamp(tlDrag.lane0 * Math.exp((tlDrag.clientY - e.clientY) / 200), 8, 40);
        else if (tlDrag.scrollTop0 !== undefined) tlScroll.scrollTop = tlDrag.scrollTop0 - dcy;
        tlCv.style.cursor = resize ? 'ns-resize' : 'grabbing';
      }
      tlOffset = tlDrag.off - (p.x - tlDrag.x) / m.ppf;
      drawTimeline();
      return;
    }

    if (tlDrag.mode === 'marquee') {
      tlDrag.moved = true;
      tlDrag.curX = p.x;
      tlDrag.curY = p.y;
      drawTimeline();
      return;
    }

    tlDrag.alt = !!e.altKey;
    if (tlDrag.mode === 'seek') {
      tlDrag.moved = true;
      seekNearTimelineEdge(tlDrag, p.x);
      return;
    }

    if (tlDrag.mode === 'laneOrder') {
      if (Math.abs(dy) < 3 && !tlDrag.moved) return;
      if (tlDrag.row.soul || !tlDrag.row.items.length) return;
      const rows = twRows().map((row, index) => ({ row, index })).filter(({ row }) => row.lane >= 0);
      const nearest = rows.reduce((best, item) =>
        Math.abs(p.y - (TL_RULER + (item.index + 0.5) * TL_LANE)) <
        Math.abs(p.y - (TL_RULER + (best.index + 0.5) * TL_LANE)) ? item : best);
      tlDrag.target = nearest;
      tlDrag.followY = p.y;
      tlDrag.moved = true;
      drawTimeline();
      return;
    }

    if (tlDrag.mode.startsWith('mod')) {
      const { host, mod, mode, delay, duration } = tlDrag;
      const end = delay + duration;
      const original = mode === 'modR' ? end : delay;
      const start = twHostStart(host);
      const edges = mode === 'modBar' ? [0, duration] : [0];
      const snapped = Math.round(tlSnap(start + original + dF, null, m, e.altKey, edges, mod) - start);
      if (!tlDrag.moved) pushUndo();
      tlDrag.moved = true;
      if (mode === 'modBar') mod.delay = clamp(snapped, 0, 60000);
      if (mode === 'modL') {
        mod.delay = clamp(snapped, 0, end - 1);
        mod.dur = end - mod.delay;
      }
      if (mode === 'modR') mod.dur = Math.max(1, snapped - delay);
      emissionCache = null;
      draw();
      drawTimeline();
      return;
    }
    if (tlDrag.mode === 'blasterMarker') {
      const b = boneById(tlDrag.id);
      if (!b) return;
      const target = tlSnap(tlDrag.keyTime + dF, b.id, m, tlDrag.alt);
      const max = tlDrag.key === 'time' ? m.total : Infinity;
      const value = clamp(tlDrag.value + Math.round(target - tlDrag.keyTime), 0, max);
      if (value === twBase(b, tlDrag.key)) return;
      if (!tlDrag.moved) pushUndo();
      tlDrag.moved = true;
      b[tlDrag.key] = value;
      syncInputs();
      draw();
      drawTimeline();
      return;
    }

    if (tlDrag.mode === 'soulBoundary') {
      const b = boneById(tlDrag.id);
      if (!b || tlDrag.min > tlDrag.max) return;
      const target = clamp(tlSnap(tlDrag.keyTime + dF, b.id, m, tlDrag.alt), tlDrag.min, tlDrag.max);
      if (target === b.time) return;
      if (!tlDrag.moved) pushUndo();
      tlDrag.moved = true;
      b.time = target;
      syncInputs();
      draw();
      drawTimeline();
      return;
    }

    /* ---- 缓动块拖动 / 拉伸 ---- */
    if (tlDrag.mode === 'twBody' || tlDrag.mode === 'twL' || tlDrag.mode === 'twR') {
      if (!tlDrag.moved) { pushUndo(); tlDrag.moved = true; }
      const host = twHostByKey(tlDrag.key);
      const tw = host && twHostTws(host)[tlDrag.index];
      if (!tw) { tlDrag = null; return; }
      const hostT = twHostStart(host);
      if (tlDrag.mode === 'twBody') {
        const target = tlSnap(tlDrag.abs0 + dF, null, m, tlDrag.alt, [0, tw.dur], tw);
        tw.delay = fitTween(host, tw, Math.round(target - hostT));
        /* 纵向拖到别的骨头轨：标记投放目标 */
        const rows = twRows();
        const lane = Math.floor((p.y - TL_RULER) / TL_LANE);
        const r = rows[lane];
        let targetHost = null;
        if (r && r.kind === 'bone' && r.host !== state.board) targetHost = r.host;
        else if (r && r.kind === 'lane') {
          const tf2 = tlTimeAtF(p.x, m);
          const item = r.items.find(function (it) {
            const end2 = it.b.duration >= 0 ? it.b.time + it.b.duration : m.total;
            return tf2 >= it.b.time && tf2 <= end2;
          });
          if (item) targetHost = item.b;
        }
        tlDrag.dropKey = targetHost && targetHost !== host && twPropAllowed(targetHost, tw.prop) &&
          (!isCustom(tw.type) || customAllowed(targetHost, tw.prop)) ? twHostKey(targetHost) : null;
      } else if (tlDrag.mode === 'twL') {
        const target = tlSnap(hostT + tlDrag.delay0 + dF, null, m, tlDrag.alt, [0], tw);
        let nd = Math.round(target - hostT);
        const floor = Math.max(0, ...twHostTws(host).filter(other => other !== tw && other.prop === tw.prop &&
          twSpan(other).e <= tlDrag.delay0).map(other => twSpan(other).e));
        nd = clamp(nd, floor, tlDrag.delay0 + tlDrag.dur0 - 1);
        tw.delay = nd;
        tw.dur = Math.max(1, Math.round(tlDrag.dur0 - (nd - tlDrag.delay0)));
      } else {
        const end0 = hostT + tlDrag.delay0 + tlDrag.dur0;
        const target = tlSnap(end0 + dF, null, m, tlDrag.alt, [0], tw);
        const ceiling = Math.min(Infinity, ...twHostTws(host).filter(other => other !== tw && other.prop === tw.prop &&
          twSpan(other).s >= tlDrag.delay0 + tlDrag.dur0).map(other => twSpan(other).s - tw.delay));
        tw.dur = clamp(Math.round(target - hostT - tw.delay), 1, ceiling);
      }
      syncInputs();
      renderTweenQueue();
      draw();
      drawTimeline();
      tlCursor(p, m);
      return;
    }

    const b = boneById(tlDrag.id);
    if (!b) { tlDrag = null; return; }
    if (!tlDrag.moved) {
      if (tlDrag.mode !== 'bar') pushUndo();
      tlDrag.moved = true;
    }

    if (tlDrag.mode === 'bar') {
      const moving = new Set(tlDrag.items.map(item => item.id));
      const edges = tlDrag.items.flatMap(item => item.d < 0 ? [item.t - tlDrag.t0] :
        [item.t - tlDrag.t0, item.t + item.d - tlDrag.t0]);
      let delta = tlSnap(tlDrag.t0 + dF, moving, m, tlDrag.alt, edges) - tlDrag.t0;
      let minT = Infinity;
      tlDrag.items.forEach(function (it) { minT = Math.min(minT, it.t); });
      delta = Math.max(delta, -minT);
      const pvMap = new Map();
      tlDrag.items.forEach(function (it) {
        pvMap.set(it.id, { t: Math.max(0, Math.round(it.t + delta)), d: it.d });
      });
      tlDrag.preview = pvMap;
      const rowsNow = twRows();
      const rowIdx = Math.floor((p.y - TL_RULER) / TL_LANE);
      let maxLane = -1;
      rowsNow.forEach(function (r) { if (r.kind === 'lane') maxLane = Math.max(maxLane, r.lane); });
      let targetLane = null;
      if (rowIdx >= 0 && rowIdx < rowsNow.length && rowsNow[rowIdx].kind === 'lane' && !rowsNow[rowIdx].soul) {
        targetLane = rowsNow[rowIdx].lane;
      } else if (rowIdx >= rowsNow.length) {
        targetLane = maxLane + 1;
      } else {
        let best = null, bestD = Infinity;
        rowsNow.forEach(function (r, k) {
          if (r.kind !== 'lane' || r.soul) return;
          const dd = Math.abs(TL_RULER + k * TL_LANE + TL_LANE / 2 - p.y);
          if (dd < bestD) { bestD = dd; best = r; }
        });
        targetLane = best ? best.lane : 0;
      }
      if (targetLane < 0) targetLane = 0;
      tlDrag.targetLane = targetLane;
      tlDrag.invalid = false;
      if (tlDrag.items.length === 1) {
        const mv = pvMap.get(tlDrag.id);
        const end = mv.d < 0 ? Infinity : mv.t + mv.d;
        const laneRow = rowsNow.find(function (r) { return r.kind === 'lane' && r.lane === targetLane; });
        if (laneRow) {
          tlDrag.invalid = laneRow.items.some(function (o) {
            if (o.b.id === tlDrag.id) return false;
            return o.b.time < end && mv.t < o.end;
          });
        }
        mv.track = targetLane;
        if (tlDrag.invalid) {
          const laneBones = laneRow ? laneRow.items.map(function (o) { return o.b; }) : [];
          const fixed = tlFitTime(mv.t, mv.d, laneBones, new Set([tlDrag.id]));
          if (fixed != null) { mv.t = fixed; tlDrag.invalid = false; }
        }
      } else {
        // Each interval contains the whole-frame offsets that overlap a stationary clip.
        const blocked = [];
        const itemsById = new Map(tlDrag.items.map(item => [item.id, item]));
        for (const row of rowsNow) {
          if (row.kind !== 'lane' || row.soul) continue;
          const stationary = row.items.filter(({ b }) => !moving.has(b.id));
          for (const { b } of row.items) {
            const item = itemsById.get(b.id);
            if (!item) continue;
            for (const other of stationary) {
              const start = item.d < 0 ? -minT : Math.max(-minT, Math.floor(other.t - item.t - item.d) + 1);
              const end = Math.ceil(other.end - item.t) - 1;
              if (start <= end) blocked.push({ start, end });
            }
          }
        }
        blocked.sort((a, b) => a.start - b.start);
        let start = Infinity, end = -Infinity;
        // Merge adjacent blocked offsets before looking for the nearest free frame.
        for (const interval of blocked) {
          if (interval.start > end + 1) {
            if (delta <= end) break;
            start = interval.start;
            end = interval.end;
          } else {
            end = Math.max(end, interval.end);
          }
        }
        if (delta >= start && delta <= end) {
          const left = start - 1, right = end + 1;
          if (left >= -minT && delta - left <= right - delta) delta = left;
          else if (Number.isFinite(right)) delta = right;
          else tlDrag.invalid = true;
          tlDrag.items.forEach(it => { pvMap.get(it.id).t = it.t + delta; });
        }
      }
      tlDrag.follow = {
        delta: pvMap.get(tlDrag.id).t - tlDrag.t0,
        y: p.y,
        lane: clamp(Math.floor((p.y - TL_RULER) / TL_LANE), 0, Math.max(0, rowsNow.length - 1))
      };
      tlHoverBoneId = null;
    } else if (tlDrag.mode === 'trimL') {
      const moving = new Set(tlDrag.items.map(item => item.id));
      const edges = tlDrag.items.map(item => item.t - tlDrag.t0);
      let delta = tlSnap(tlDrag.t0 + dF, moving, m, tlDrag.alt, edges) - tlDrag.t0;
      let lo = -Infinity, hi = Infinity;
      tlDrag.items.forEach(function (it) {
        lo = Math.max(lo, -it.t, it.audioIn === null ? 0 : -it.audioIn);
        if (it.d >= 0) hi = Math.min(hi, it.d - 1);
      });
      delta = clamp(delta, lo, isFinite(hi) ? hi : 1e9);
      tlDrag.items.forEach(function (it) {
        const bb = boneById(it.id);
        if (!bb) return;
        bb.time = Math.max(0, Math.round(it.t + delta));
        if (it.audioIn !== null) {
          bb.audioIn = Math.max(0, Math.round(it.audioIn + delta));
          bb.duration = delta === 0 ? it.originalDuration : Math.max(1, Math.round(it.d - delta));
        } else if (it.d >= 0) bb.duration = Math.max(1, Math.round(it.d - delta));
      });
    } else if (tlDrag.mode === 'trimR') {
      const moving = new Set(tlDrag.items.map(item => item.id));
      const edges = tlDrag.items.map(item => item.end - tlDrag.end0);
      let delta = tlSnap(tlDrag.end0 + dF, moving, m, tlDrag.alt, edges) - tlDrag.end0;
      let maxNeg = Infinity;
      tlDrag.items.forEach(function (it) {
        if (it.d >= 0) maxNeg = Math.min(maxNeg, it.d - 1);
      });
      if (isFinite(maxNeg)) delta = Math.max(delta, -maxNeg);
      tlDrag.items.forEach(function (it) {
        const bb = boneById(it.id);
        if (!bb) return;
        const base = it.d >= 0 ? it.d : (it.end - bb.time);
        const natural = bb.kind === 'audio' ? audioAvailableFrames(bb) : null;
        const max = bb.kind === 'audio' ? Math.min(natural ?? Infinity, m.total - bb.time) : Infinity;
        if (max < 1) return;
        const duration = clamp(Math.round(base + delta), 1, max);
        bb.duration = bb.kind !== 'audio' ? duration : duration === base ? it.originalDuration :
          duration === natural ? -1 : duration;
      });
    }
    syncInputs();
    draw();
    drawTimeline();
    tlCursor(p, m);
  }
  tlScroll.addEventListener('pointermove', moveTimelinePointer);

  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (name) {
    tlScroll.addEventListener(name, function (event) {

      const d = tlDrag;
      tlDrag = null;
      tlCv.style.cursor = 'default';
      if (!d) return;
      if (d.scrollFrame) cancelAnimationFrame(d.scrollFrame);
      if (d.mode === 'laneOrder') {
        const from = d.row.lane;
        const to = d.target?.row.lane;
        if (d.moved && name === 'pointerup' && from !== to) {
          pushUndo();
          const lanes = twLanePack(state.bones).slice();
          const indices = lanes.map((_, index) => index);
          indices.splice(to, 0, indices.splice(from, 1)[0]);
          const names = { ...state.trackNames };
          const collapsed = collapsedObjectTracks.get(state);
          const nextCollapsed = new Set(collapsed);
          indices.forEach((oldIndex, index) => {
            if (state.trackNames?.[oldIndex]) names[index] = state.trackNames[oldIndex];
            else delete names[index];
            if (collapsed?.has(oldIndex)) nextCollapsed.add(index);
            else nextCollapsed.delete(index);
          });
          state.trackNames = names;
          collapsedObjectTracks.set(state, nextCollapsed);
          lanes.splice(to, 0, lanes.splice(from, 1)[0]);
          lanes.forEach((lane, track) => lane.items.forEach(({ b }) => { b.track = track; }));
          renderAll();
          save();
        } else if (!d.moved && name === 'pointerup') {
          boardSelected = false;
          twSel = null;
          const bones = d.row.soul
            ? state.bones.filter(isSoul).concat(emissionSchedule().soulCues)
            : d.row.items.map(({ b }) => b);
          selected = new Set(bones.map(b => b.id));
          resetTweenSubtracksOnSelection();
          if (selected.size === 1) tlAnchorId = [...selected][0];
          renderAll();
          revealRows();
        } else drawTimeline();
        return;
      }
      if (d.mode === 'pan') return;
      if (!d.moved && d.singleOnClick && name === 'pointerup') {
        selectSingle(d.id);
        renderAll();
        revealRows();
        return;
      }
      if (d.mode === 'ruler' && !d.moved) { seek(d.t); return; }
      if (d.mode === 'marquee') {
        if (d.moved) {
          const m = tlMetrics();
          const ta = tlTimeAtF(Math.min(d.x, d.curX), m);
          const tb = tlTimeAtF(Math.max(d.x, d.curX), m);
          const ya = Math.min(d.y, d.curY), yb = Math.max(d.y, d.curY);
          if (d.tweenHost) {
            const indices = [];
            for (const [i, row] of twRows().entries()) {
              const top = TL_RULER + i * TL_LANE;
              if (row.kind !== 'tw' || row.host !== d.tweenHost || top + TL_LANE < ya || top > yb) continue;
              for (const { tw, index } of row.clips) {
                const { s, e } = twTimes(tw, row.host);
                if (e >= ta && s <= tb) indices.push(index);
              }
            }
            if (indices.length) selectTw({ host: d.tweenHost, key: twHostKey(d.tweenHost), index: indices[0] }, undefined, indices);
            else drawTimeline();
            return;
          }
          const set = d.add ? new Set(selected) : new Set();
          twRows().forEach(function (row, i) {
            if (row.kind !== 'lane') return;
            const yc = TL_RULER + i * TL_LANE + TL_LANE / 2;
            if (yc < ya - 4 || yc > yb + 4) return;
            row.items.forEach(function (it) {
              const b = it.b;
              const e0 = b.time;
              const e1 = Math.min(it.end, m.total);
              if (e1 >= ta && e0 <= tb) set.add(b.id);
            });
          });
          selected = set;
          resetTweenSubtracksOnSelection();
          twSel = null;
        }
        renderList();
        syncInputs();
        draw();
        drawTimeline();
        return;
      }
      if (!d.moved && d.keyTime !== undefined && d.keyTime !== null) {
        seek(d.keyTime);
        return;
      }
      if (d.mode === 'bar') {
        if (name === 'pointerup' && d.moved && d.preview && !d.invalid) {
          pushUndo();
          d.preview.forEach(function (v, id) {
            const bb = boneById(id);
            if (!bb) return;
            bb.time = v.t;
            if (v.track !== undefined && d.items.length === 1) bb.track = v.track;
          });
          renderList();
          syncInputs();
          draw();
          save();
        }
        drawTimeline();
        return;
      }
      if (d.moved && d.mode.startsWith('mod')) {
        renderAll();
        save();
        return;
      }
      if (d.moved && (d.mode === 'twBody' || d.mode === 'twL' || d.mode === 'twR')) {
        /* 拖到别的骨头轨上 → 把这条缓动移过去 */
        if (d.mode === 'twBody' && d.dropKey && d.dropKey !== d.key) {
          const from = twHostByKey(d.key);
          const to = twHostByKey(d.dropKey);
          if (from && to && twPropAllowed(to, twHostTws(from)[d.index] ? twHostTws(from)[d.index].prop : '')) {
            const arr = twHostTws(from);
            const tw = arr[d.index];
            if (tw) {
              const abs = twHostStart(from) + Math.max(0, tw.delay || 0);
              arr.splice(d.index, 1);
              if (!Array.isArray(to.tws)) to.tws = [];
              tw.delay = fitTween(to, tw, Math.round(abs - twHostStart(to)));
              to.tws.push(tw);
              twSel = { key: twHostKey(to), index: to.tws.length - 1 };
              twOpenState[twHostKey(to)] = true;
              if (to === state.board) { boardSelected = true; selected.clear(); }
              else { boardSelected = false; selected = new Set([to.id]); }
            }
          }
        }
        renderAll();
        save();
        drawTimeline();
        return;
      }
      if (d.moved) { renderList(); syncInputs(); draw(); drawTimeline(); save(); }
    });
  });

  for (const event of ['mousedown', 'auxclick']) {
    tlScroll.addEventListener(event, function (e) {
      if (e.button === 1) e.preventDefault();
    });
  }

  tlScroll.addEventListener('pointerleave', function () {
    if (!tlDrag) {
      tlTip.style.display = 'none';
      if (tlHover || tlHoverBoneId != null) { tlHover = null; tlHoverBoneId = null; drawTimeline(); }
    }
  });

  /* 双击：缓动块 → 就地编辑；骨头条/战斗框 → 展开或收起缓动子轨 */
  tlScroll.addEventListener('dblclick', function (e) {

    const p = tlPoint(e), m = tlMetrics();
    const hit = tlHit(p, m);
    if (hit.type === 'timelineMarker') { openTimelineMarker(hit.marker); return; }
    if (hit.type === 'laneLabel') { renameTrack(hit.row.soul ? 'soul' : hit.row.lane); return; }
    if (p.x < m.x0 - 4 && (hit.type === 'boardBar' || hit.type === 'cameraBar')) {
      renameTrack(hit.type === 'boardBar' ? 'board' : 'camera');
      return;
    }
    if (['fixedSoul', 'soulBoundary'].includes(hit.type) && state.bones.includes(hit.bone)) {
      renameObject(hit.bone);
      return;
    }
    if (hit.type.startsWith('mod')) {
      openModPop(hit.row);
      return;
    }
    if (['twLabel', 'twBar', 'twL', 'twR'].includes(hit.type)) {
      openTwPop(hit.row);
      return;
    }
    if (hit.type === 'bar' && hit.bone) {
      if (hit.bone.repeatEffect?.sequence) { selectSingle(hit.bone.id); renderAll(); openComposer(); return; }
      if (hit.bone.kind === 'attack') {
        selectSingle(hit.bone.id); renderAll(); openAttackEditor(); return;
      }
      if (!selected.has(hit.bone.id)) tlSelect(hit.bone, '');
      const key = twHostKey(hit.bone);
      twOpenState[key] = !twIsOpen(hit.bone);
      renderAll();
    } else if (hit.type === 'cameraBar') {
      const key = 'camera';
      twOpenState[key] = !twIsOpen(state.camera);
      if (twOpenState[key]) openInspector('tweens');
      renderAll();
    } else if (hit.type === 'boardBar' && hit.row) {
      boardSelected = true;
      selected = new Set();
      twSel = null;
      const key = hit.row.key;
      twOpenState[key] = !twIsOpen(state.board);
      renderAll();
    }
  });

  $('tl-tw-all').addEventListener('change', function () {
    tlOpenAll = this.checked;
    drawTimeline();
  });
  $('tl-only-sel').addEventListener('change', function () {
    tlOnlySel = this.checked;
    drawTimeline();
  });

  /* 滚轮：上下滚动；Ctrl+滚轮缩放时间比例；Shift+滚轮横移 */
  tlScroll.addEventListener('wheel', function (e) {
    e.preventDefault();
    tlTip.style.display = 'none';
    const p = tlPoint(e);
    const m = tlMetrics();
    if (e.ctrlKey || e.metaKey) {
      /* Ctrl+滚轮：横向缩放时间比例 */
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      zoomTimeline(tlZoom * factor, clamp(p.x, m.x0, m.x1), m);
    } else if (e.shiftKey) {
      /* Shift+滚轮：横移 */
      const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      tlOffset += d / m.ppf;
      drawTimeline();
    } else {
      /* 普通滚轮：上下滚动轨道区 */
      const sc = $('tl-scroll');
      sc.scrollTop += e.deltaY;
    }
    tlCursor(p, tlMetrics());
  }, { passive: false });

  window.addEventListener('resize', function () { applyTlHeight(false); drawTimeline(); });

  $('tl-play').addEventListener('click', function () { setPlaying(!playing); });
  const boardMask = $('tl-board-mask'), boardFade = $('tl-board-fade');
  const boardFadeKey = 'uteu_board_fade';
  try { boardFade.checked = localStorage.getItem(boardFadeKey) === 'true'; } catch {}
  for (const [option, other] of [[boardMask, boardFade], [boardFade, boardMask]]) {
    option.addEventListener('change', () => {
      if (option.checked) other.checked = false;
      try { localStorage.setItem(boardFadeKey, String(boardFade.checked)); } catch {}
      draw();
    });
  }
  const timelineGhosts = $('tl-ghosts');
  const timelineGhostsKey = 'uteu_timeline_ghosts';
  try { timelineGhosts.checked = localStorage.getItem(timelineGhostsKey) !== 'false'; } catch {}
  timelineGhosts.addEventListener('change', () => {
    try { localStorage.setItem(timelineGhostsKey, String(timelineGhosts.checked)); } catch {}
    draw();
  });
  $('tl-zero').addEventListener('click', function () { setPlaying(false); seek(0); });

  /* 精确跳帧：输入帧号回车 */
  $('tl-unit').addEventListener('change', function () {
    if (this.value === timeUnit()) return;
    pushUndo();
    sceneState.timeUnit = this.value;
    renderAll();
    save();
  });
  const gotoTl = $('tl-goto');
  gotoTl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      setPlaying(false);
      seek(readTimeValue(this.value, 0, 0));
      this.blur();
    }
  });
  gotoTl.addEventListener('change', function () {
    setPlaying(false);
    seek(readTimeValue(this.value, 0, 0));
  });
  $('tl-speed').addEventListener('change', function () { playSpeed = parseFloat(this.value) || 1; });
  /* 总长设定：回车或失焦生效 */
  const totalTl = $('tl-total');
  totalTl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); applyTlTotal(this.value); this.blur(); }
  });
  totalTl.addEventListener('change', function () { applyTlTotal(this.value); });
  $('tl-zoom').addEventListener('input', function () {
    const m = tlMetrics();
    zoomTimeline(0.5 * Math.pow(2 * m.total, Number(this.value) / 1000), (m.x0 + m.x1) / 2, m);
  });
  function setAbPoint(which) {
    if (which === 'a') {
      abA = Math.round(curTime);
      if (abB != null && abB <= abA) abB = null;
    } else {
      abB = Math.round(curTime);
      if (abA != null && abA >= abB) abA = null;
    }
    refreshAbUI();
    drawTimeline();
  }

  $('tl-set-a').addEventListener('click', function () { setAbPoint('a'); });
  $('tl-set-b').addEventListener('click', function () { setAbPoint('b'); });
  $('tl-clear-ab').addEventListener('click', function () {
    abA = null;
    abB = null;
    refreshAbUI();
    drawTimeline();
  });

  /* ---------------- 导出 ---------------- */
  // The native Begin Step integrates local coordinates before rotating them.
  function instanceField(b, prop) {
    if (b.follow && !presetAnimation.has(b) && ['x', 'y', 'angle', 'hspeed', 'vspeed'].includes(prop)) return '_' + prop;
    return boneMode(b).definition.parameters[prop]?.gmlInstanceProperty || prop;
  }

  function boneCall(b, number = gmlNumber) {
    if (b.kind === 'bullet') return 'instance_create_depth(' + number(b.x) + ', ' + number(b.y) + ', 0, battle_bullet)';
    const mode = boneMode(b);
    const { gml } = mode.definition;
    const args = gml.arguments.slice(0, gml.editorExportCount).map(function (argument) {
      // Bind instances after all spawns for this frame, including forward references.
      if (argument === 'follow_target') return 'noone';
      if (argument === 'follow' && presetAnimation.has(b)) return 0;
      if (argument === 'follow_board') return b.follow && b.follow_board && !presetAnimation.has(b) ? 1 : 0;
      if (argument === 'point' && mode.pair && pairUsesAnchors(b)) return 1;
      if (argument === 'point_at' && (b.follow || presetAnimation.has(b))) return 0;
      if (['follow_angle', 'follow_x', 'follow_y'].includes(argument) && (!b.follow || b.follow_board || b.follow_target)) {
        return b.kind === 'arrow' ? 0 : 'noone';
      }
      const mapping = mode.argumentFields.get(argument);
      if (!mapping) throw new Error(mode.definition.name + msg(' 缺少 GML 参数 ') + argument);
      const [key, field] = mapping;
      const value = key !== 'ringRotate' && zeroExportSpeed(b, key) ? 0 : twBase(b, key);
      if (field.gmlEncoding === '0/1') return value ? 1 : 0;
      if (field.type === 'boolean') return !!value;
      if (mode.pair?.[0] === key) return value + (b.gapCenterOffset ?? 0);
      return value;
    });
    return mode.fn + '(' + args.map(function (value) {
      return typeof value === 'number' ? number(value) : String(value);
    }).join(', ') + ')';
  }

  // A turn can reference the same curve from multiple spawns, batches and modifiers.
  // Collect only curves actually emitted, and construct each struct once at time zero.
  const exportedBeziers = new Map();
  function exportBezier(tw) {
    const coords = twBez(tw).map(gmlNumber);
    const key = coords.join(',');
    if (!exportedBeziers.has(key)) {
      exportedBeziers.set(key, { name: '_uteu_bezier_' + exportedBeziers.size, coords });
    }
    return exportedBeziers.get(key).name;
  }

  function bezierInit() {
    let code = '';
    for (const { name, coords } of exportedBeziers.values()) {
      code += '\t' + name + ' = Bezier_CreateStruct(0, 0, 1, 1);\n';
      for (let i = 0; i < coords.length; i += 2) {
        code += '\tBezier_AddPoint(' + name + ', ' + coords[i] + ', ' + coords[i + 1] + ');\n';
      }
    }
    return code;
  }

  const exportedCurves = new Map();
  let exportedCurvePrefix;
  function exportCurve(tw) {
    const data = curveData(tw), key = JSON.stringify(data);
    if (!exportedCurves.has(key)) {
      exportedCurves.set(key, { name: exportedCurvePrefix + '_' + exportedCurves.size, ...data });
    }
    return '[' + exportedCurves.get(key).name + ', 0]';
  }

  // UTEU's ELASTIC.IN_OUT tests the wrong half after shifting t. Its separate
  // IN and OUT curves are valid. Two half-duration animations also work for odd lengths.
  function nativeTween(target, prop, start, change, t, number = gmlNumber) {
    const curve = ease => t.type === 'POINTS' ? 'ANIM_TWEEN.CUSTOM, ' + exportCurve(t) :
      t.type === 'CUSTOM' ? 'ANIM_TWEEN.BEZIER, ' + exportBezier(t) :
      'ANIM_TWEEN.' + t.type + ', ANIM_EASE.' + ease;
    const call = (ease, from, delta, duration, delay) => 'Anim_Create(' + target + ', "' + prop + '", ' +
      curve(ease) + ', ' + from + ', ' + delta + ', ' + number(duration) + ', ' + number(delay) + ');';
    if (t.type !== 'ELASTIC' || t.ease !== 'IN_OUT') return call(t.ease, start, change, t.dur, t.delay);
    const half = Math.max(1, t.dur) / 2, delta = '((' + change + ') / 2)';
    return call('IN', start, delta, half, t.delay) + ' ' +
      call('OUT', '(' + start + ' + ' + delta + ')', delta, half, (t.delay || 0) + half);
  }

  function exportBoneAnimations(b, name, number = gmlNumber) {
    const mode = boneMode(b);
    const exclusive = exclusiveProps(b);
    // A rotating preset can pass through zero on either axis. Keep the same
    // assignment slots for every firing so the Step rule can vary their values.
    const periodic = number !== gmlNumber && b.emissionRoot != null;
    let code = '';
    const write = function (target, prop, start, change, t) {
      code += '\t' + nativeTween(target, prop, start, change, t, number) + '\n';
    };
    if (b.kind === 'circle') {
      code += '\t' + name + '.duration = ' + number(b.duration) + ';\n';
      code += '\t' + name + '.rott = ' + number(boneParam(b, 'phase')) + ';\n';
      for (const prop of ['hspeed', 'vspeed']) {
        if ((periodic || b[prop]) && !zeroExportSpeed(b, prop)) code += '\t' + name + '.' + prop + ' = ' + number(b[prop]) + ' * global.delta_time_factor;\n';
      }
    }
    if (b.kind === 'bullet') {
      const sprite = b.gmlAsset || 'spr_default';
      if (!/^[A-Za-z_]\w*$/.test(sprite)) throw new Error(msg('精灵或函数名无效') + ' #' + b.id);
      const fields = { sprite_index: 'asset_get_index("' + sprite + '")', type: b.type, out: +b.out,
        angle: b.angle, _angle: b.angle, rotate: zeroExportSpeed(b, 'rotate') ? 0 : b.rotate,
        auto_destroy: +b.auto_destroy, duration: b.duration, follow: +(b.follow && !presetAnimation.has(b)), follow_board: +(b.follow_board && !presetAnimation.has(b)),
        follow_x: b.follow_x, follow_y: b.follow_y, follow_angle: b.follow_angle, point_at: b.follow || presetAnimation.has(b) ? 0 : b.point_at,
        image_xscale: twBase(b, 'scaleX'), image_yscale: twBase(b, 'scaleY'),
        image_index: twBase(b, 'spriteFrame'), image_speed: twBase(b, 'spriteSpeed') };
      for (const [key, value] of Object.entries(fields)) {
        code += '\t' + name + '.' + key + ' = ' + (key === 'sprite_index' ? value : number(Number(value))) + ';\n';
      }
      for (const prop of ['hspeed','vspeed']) {
        if (!zeroExportSpeed(b, prop)) code += '\t' + name + '.' + prop + ' = ' + number(b[prop]) + ' * global.delta_time_factor;\n';
      }
    }
    if (['circle', 'solid'].includes(b.kind) && b.auto_destroy) code += '\t' + name + '.auto_destroy = true;\n';
    if (b.kind === 'arrow') {
      // bone_arrow overrides Draw, so the base bullet's angle code never runs.
      if (!boneParam(b, 'point')) code += '\twith (' + name + ') { for (var _i = 0; _i < 3; _i++) b[_i].point = 0; }\n';
      if (!presetAnimation.has(b) && (b.follow || b.point_at || b.rotate || b.tws?.some(t => t.prop === 'rotate') || b.mods?.some(m => m.prop === 'rotate'))) {
        code += '\t' + name + '._last_x = ' + name + '.x; ' + name + '._last_y = ' + name + '.y;\n' +
          '\t' + name + '.path_function = method(' + name + ', function() {\n' +
          '\t\tif (follow) { _angle += rotate; angle = _angle + follow_angle; } else {\n' +
          '\t\t\tif (point_at && (x != _last_x || y != _last_y)) angle = point_direction(_last_x, _last_y, x, y) + angle_offset; _last_x = x; _last_y = y;\n' +
          '\t\t\tangle += rotate;\n\t\t}\n\t});\n';
      }
    }
    const supported = new Set(boneTweenProps(b).map(function ([key]) { return key; }));
    const targets = mode.pair ? [name + '[0]', name + '[1]'] : [name];
    for (const [index, target] of targets.entries()) {
      if (b.alpha !== undefined && b.alpha !== 1 && mode.definition.parameters.alpha) {
        code += '\t' + target + '.image_alpha = ' + number(clamp(b.alpha, 0, 1)) + ';\n';
      }
      if (b.angle_offset !== undefined && b.angle_offset !== 180) {
        code += '\t' + target + '.angle_offset = ' + number(b.angle_offset) + ';\n';
      }
      if (b.path_function && supportsPath(b)) {
        if (!/^[A-Za-z_]\w*$/.test(b.path_function)) throw new Error(msg('精灵或函数名无效') + ' #' + b.id);
        code += '\t' + target + '.path_function = method(' + target + ', ' + b.path_function + ');\n';
      }
      if (b.disposable && mode.definition.parameters.disposable) code += '\t' + target + '.disposable = true;\n';
      if ((mode.edge || mode.pair) && (b.emissionAngle || periodic)) {
        code += '\t' + target + '.' + instanceField(b, 'angle') + ' += ' + number(b.emissionAngle ?? 0) + ';\n';
      }
      if (mode.pair) {
        const [axis] = mode.pair;
        const prop = axis === 'x' ? 'hspeed' : 'vspeed';
        if ((periodic || b[prop]) && !zeroExportSpeed(b, prop)) code += '\t' + target + '.' + prop + ' = ' + number(b[prop]) + ' * global.delta_time_factor;\n';
        if (pairUsesAnchors(b)) {
          // Both edge constructors already place point=1 at the board boundary.
          if (b.gapLocked === false) {
            const key = PAIR_LENGTH_KEYS[index];
            const length = b[key] === undefined ? 'max(0, ' + target + '.length)' : number(twBase(b, key));
            code += '\t' + target + '.length = ' + length + ';\n';
          }
        }
      }
      if (b.follow) {
        for (const prop of ['hspeed', 'vspeed']) {
          // Create ran before the constructor assigned speed. Seed the local accumulator explicitly.
          code += '\t' + target + '._' + prop + ' = ' + number(zeroExportSpeed(b, prop) ? 0 : twBase(b, prop)) + ';\n';
          code += '\t' + target + '.' + prop + ' = 0;\n';
        }
      }
      for (const t of b.tws || []) {
        if (!t || !supported.has(t.prop) || exclusive.has(t.prop) || zeroExportSpeed(b, t.prop)) continue;
        if (b.kind === 'texture' && t.prop === 'scale') {
          const start = twStart(b, t);
          write(target, 'image_xscale', number(start), number(t.to - start), t);
          write(target, 'image_yscale', number(start * (b.presetImageY ?? 1)), number((t.to - start) * (b.presetImageY ?? 1)), t);
          continue;
        }
        if (t.prop === 'gapPosition') {
          const direction = index === 0 ? 1 : -1;
          const start = twStart(b, t);
          const initial = target + '.length + (' + number(direction * start) + ')';
          write(target, 'length', '(' + initial + ')', number(direction * (t.to - start)), t);
          continue;
        }
        if (PAIR_LENGTH_KEYS.includes(t.prop)) {
          if (t.prop !== PAIR_LENGTH_KEYS[index]) continue;
          const start = twStart(b, t);
          if (typeof t.from !== 'number' && b[t.prop] === undefined) {
            const initial = target + '.length';
            write(target, 'length', initial, '(' + number(t.to) + ' - ' + initial + ')', t);
          } else {
            write(target, 'length', number(start), number(t.to - start), t);
          }
          continue;
        }
        const prop = instanceField(b, t.prop);
        const start = twStart(b, t);
        if (mode.pair && ['x', 'y', 'angle'].includes(t.prop)) {
          const shift = start - twBase(b, t.prop);
          write(target, prop, '(' + target + '.' + prop + ' + (' + number(shift) + '))', number(t.to - start), t);
        } else if (mode.edge?.[0] === t.prop && typeof t.from !== 'number') {
          const initial = target + '.' + prop;
          write(target, prop, initial, '(' + number(t.to) + ' - ' + initial + ')', t);
        } else {
          write(target, prop, number(start), number(t.to - start), t);
        }
      }
    }
    return code;
  }

  function emitTemplateMotion(init, frames, bone) {
    const motion = bone.templateMotion;
    const motionEnd = motion.host.mods?.some(m => isMotionProperty(m.prop)) ? timelineTotal() - bone.time :
      Math.max(...motion.host.tws.map(t => twSpan(t).e));
    const duration = Math.min(bone.duration >= 0 ? Math.max(1, bone.duration) : Infinity,
      Math.max(1, motionEnd));
    const steps = Math.min(600, duration);
    const prefix = '_motion_' + bone.id;
    const pair = boneMode(bone).pair;
    const targets = modulationHandles(bone);
    const name = '_bone_' + bone.id;
    init.push(prefix + '_path = [' + Array.from({ length: steps + 1 }, (_, i) =>
      '[' + ['x', 'y', 'hspeed', 'vspeed'].map(prop => gmlNumber(templateMotionValue(motion, prop, i * duration / steps))).join(', ') + ']'
    ).join(', ') + '];');
    const age = prefix + '_age', index = prefix + '_index';
    const exists = pair ? 'is_array(' + name + ')' :
      (bone.kind === 'texture' ? '!is_undefined(' + targets[0] + ') && ' : '') + 'instance_exists(' + targets[0] + ')';
    frames.push('if (time >= ' + bone.time + ' && time <= ' + (bone.time + duration) + ' && ' + exists + ') {',
      'var ' + age + ' = time - ' + bone.time + ';',
      'var ' + index + ' = ' + age + ' * ' + steps + ' / ' + duration + ';');
    const sample = i => 'lerp(' + prefix + '_path[floor(' + index + ')][' + i + '], ' +
      prefix + '_path[ceil(' + index + ')][' + i + '], frac(' + index + '))';
    for (const [i, target] of targets.entries()) {
      frames.push('if (instance_exists(' + target + ')) {');
      for (const [axis, prop] of ['x', 'y'].entries()) {
        const offset = prefix + '_' + prop + i;
        if (pair) {
          init.push(offset + ' = 0;');
          frames.push('if (' + age + ' == 0) ' + offset + ' = ' + target + '.' + prop + ' - ' + gmlNumber(twBase(bone, prop)) + ';');
        }
        if (exclusiveProps(bone).has(prop)) continue;
        frames.push(target + '.' + instanceField(bone, prop) + ' = ' + sample(axis) + (pair ? ' + ' + offset : '') + ';');
      }
      ['hspeed', 'vspeed'].forEach((prop, axis) => {
        if (zeroExportSpeed(bone, prop)) return;
        frames.push(target + '.' + instanceField(bone, prop) + ' = (' + age + ' == ' + duration + ' ? ' +
          sample(axis + 2) + (bone.follow ? '' : ' * global.delta_time_factor') + ' : 0);');
      });
      frames.push('}');
    }
    frames.push('}');
  }

  // UTEU resets alarm[0] every Begin Step for non-following bullets. Keep a
  // handle in the turn and expire it on the same timeline as the preview.
  // GB manages its own charge, fire and retreat unless explicitly trimmed.
  function bulletEndFrame(b) {
    if (specialKinds.has(b.kind) && !isBoardLayer(b) && !['platform', 'boneWall', 'roundWall', 'guardArrow'].includes(b.kind) &&
        !(b.kind === 'blaster' && b.timelineCut)) return null;
    const life = objectLifespan(b);
    return Number.isFinite(life) ? b.time + Math.max(1, life) : null;
  }

  function copyChildAlpha(b) {
    return ['arrow', 'solid', 'circle'].includes(b.kind) &&
      ((b.alpha ?? 1) !== 1 || b.tws?.some(t => t.prop === 'alpha') || b.mods?.some(m => m.prop === 'alpha'));
  }

  function exportChildUpdates(b, frames) {
    const name = '_bone_' + b.id;
    if (b.kind === 'guardArrow') frames.push('if (time >= ' + b.time + ' && instance_exists(' + name + ')) ' + name + '.image_angle = ' + name + '._direction;');
    if (!copyChildAlpha(b)) return;
    const [count, child] = {
      circle: ['enable ? array_length(bone) : 0', 'bone[_i]'],
      arrow: ['array_length(b)', 'b[_i]'],
      solid: ['array_length(edge_list)', 'edge_list[_i][2]']
    }[b.kind];
    frames.push('if (time >= ' + b.time + ' && instance_exists(' + name + ')) with (' + name + ') {',
      '  for (var _i = 0; _i < (' + count + '); _i++) {',
      '    var _child = ' + child + ';',
      '    if (instance_exists(_child)) _child.image_alpha = image_alpha;', '  }', '}');
  }

  function needsBulletHandle(b) {
    return b.id === state.camera.target || isBoardLayer(b) || bulletEndFrame(b) !== null || exclusiveProps(b).size || b.templateMotion || hasPoseParent(b) ||
      copyChildAlpha(b) || b.kind === 'guardArrow' || !!b.follow;
  }

  function blasterCall(b, number = gmlNumber) {
    const value = key => twBase(b, key);
    return 'Battle_MakeGB(' + [b.x, b.y, b.x + value('targetX'), b.y + value('targetY'), b.angle,
      value('targetAngle'), value('scaleX'), value('scaleY'), b.type, value('pause'), b.duration, value('moveTime')]
      .map(number).join(', ') + ')';
  }

  function renderPeriodicShot(b, name, number) {
    if (b.kind === 'blaster') {
      const stay = twBase(b, 'releaseStay');
      const call = blasterCall(b, number);
      return stay ? 'var ' + name + ' = ' + call + ';\n' + name + '.time_stay = ' + number(stay) + ';' : call + ';';
    }
    if (['platform', 'boneWall', 'roundWall'].includes(b.kind)) {
      const code = exportSpecialObject({ ...b, id: name }, name, false, null, number);
      return needsBulletHandle(b) ? 'var ' + name + ';\n' + code : code;
    }
    return 'var ' + name + ' = ' + boneCall(b, number) + ';\n' + exportBoneAnimations(b, name, number);
  }

  function exportSpecialObject(b, name, firstSoul, textureObject, number = gmlNumber) {
    const { x, y, kind } = b;
    const args = (values) => values.map((value) => typeof value === 'number' ? number(value) : String(value)).join(', ');
    if (kind === 'camera') {
      const pose = cameraPoseData(creationHost(b));
      const target = state.camera.target === 'soul' ? 'battle_soul' : state.camera.target === 'board' ? 'battle_board' : 'noone';
      const centerOffset = (1 - 1 / pose.scale) / 2;
      const assignments = [
        'camera.x = ' + gmlNumber(pose.x + GAME_W * centerOffset) + ';',
        'camera.y = ' + gmlNumber(pose.y + GAME_H * centerOffset) + ';',
        'camera.angle = ' + gmlNumber(pose.angle) + ';'
      ];
      assignments.push('camera.width = 640;', 'camera.height = 480;',
        'camera.scale_x = ' + gmlNumber(pose.scale) + ';', 'camera.scale_y = camera.scale_x;', 'camera.target = ' + target + ';');
      return '\tif (instance_exists(camera)) {\n' + assignments.map(line => '\t\t' + line + '\n').join('') + '\t}\n';
    }
    if (kind === 'soulGravity') {
      const direction = { 0: 'RIGHT', 90: 'UP', 180: 'LEFT', 270: 'DOWN' }[b.gravityDir] || 'DOWN';
      return '\tBlueSoulControl(DIR.' + direction + ', ' + gmlNumber(b.impactSpeed ?? 10) + ');\n' +
        '\twith (battle_soul_blue) { ' + setupSoul(b, gmlNumber) + '}\n';
    }
    if (isSoul(b)) {
      const object = 'battle_soul_' + kind.slice(4).toLowerCase();
      const posTws = (b.tws || []).filter(t => t && (t.prop === 'x' || t.prop === 'y'));
      /* 只有第一条灵魂或勾选「切换时定位」才写死坐标；否则沿用运行时位置，接上一段继续走 */
      const pinPosition = firstSoul || Boolean(b.resetPosition);
      const position = pinPosition ? 'x = ' + gmlNumber(x) + '; y = ' + gmlNumber(y) + '; ' : '';
      const setup = position + (b.followBoard ? 'follow_board = true; ' : '') + setupSoul(b, gmlNumber);
      const anims = posTws.map(function (t) {
        const explicit = typeof t.from === 'number';
        const start = explicit ? gmlNumber(t.from)
          : pinPosition ? gmlNumber(twStart(b, t)) : t.prop;
        const change = explicit ? gmlNumber(t.to - t.from)
          : pinPosition ? gmlNumber(t.to - twStart(b, t)) : '(' + gmlNumber(t.to) + ' - ' + t.prop + ')';
        return nativeTween('id', t.prop, start, change, t);
      }).join(' ');
      if (kind === 'soulBlue') {
        const direction = b.gravityDir ?? 270;
        if (b.impactSpeed > 0) {
          let code = '\tBlueSoulControl(' + args([direction, b.impactSpeed]) + ');\n';
          if (setup) code += '\twith (battle_soul_blue) { ' + setup + '}\n';
          if (anims) code += '\twith (battle_soul_blue) { ' + anims + ' }\n';
          return code;
        }
        if (!anims) {
          return '\tif (Battle_SetSoul(' + object + ')) { with (battle_soul_blue) { ' + setup +
            'dir = ' + gmlNumber(direction) + '; } }\n';
        }
        return '\tif (Battle_SetSoul(' + object + ')) {\n' +
          '\t\twith (battle_soul_blue) { ' + setup + 'dir = ' + gmlNumber(direction) + '; }\n' +
          '\t\twith (battle_soul_blue) { ' + anims + ' }\n' +
          '\t}\n';
      }
      if (!anims) {
        return setup ? '\tif (Battle_SetSoul(' + object + ')) { with (battle_soul) { ' + setup + '} }\n' :
          '\tBattle_SetSoul(' + object + ');\n';
      }
      return '\tif (Battle_SetSoul(' + object + ')) {\n' +
        (setup ? '\t\twith (battle_soul) { ' + setup + '}\n' : '') +
        '\t\twith (battle_soul) { ' + anims + ' }\n' +
        '\t}\n';
    }
    if (kind === 'roundWall') {
      const call = 'Battle_MakeBoneWallRound(' + args([b.rotate, b.radius, b.type, b.pause, b.duration]) + ')';
      return '\t' + (needsBulletHandle(b) ? name + ' = ' : '') + call + ';\n';
    }
    if (kind === 'guardArrow') {
      return '\t' + (needsBulletHandle(b) ? '' : 'var ') + name + ' = instance_create_depth(battle_soul.x, battle_soul.y, 0, battle_bullet_arrow);\n' +
        '\twith (' + name + ') {\n\t\t_distance = ' + gmlNumber(b.distance) + '; range = ' + gmlNumber(b.range) + ';\n' +
        '\t\t_speed = ' + gmlNumber(b.arrowSpeed) + '; _direction = ' + gmlNumber(b.approach) + '; _dir = _direction;\n' +
        '\t\ttype = ' + gmlNumber(b.type) + '; image_index = type ? 2 : 0; image_speed = 0; duration = ' + gmlNumber(b.duration) + '; processed = true;\n' +
        '\t\tx += lengthdir_x(_distance, _direction); y += lengthdir_y(_distance, _direction); image_angle = _direction;\n\t}\n';
    }
    if (kind === 'boneWall') {
      const side = ['Bottom', 'Left', 'Right', 'Top'][b.side] || 'Bottom';
      const call = 'Battle_MakeBoneWall' + side + '(' + args([b.pause, b.length, b.duration, b.type, b.followBoard]) + ')';
      // The four wall helpers fill the caller's b[1..n]. Isolate each wall
      // so that simultaneous walls never overwrite one another's handles.
      return '\tvar _saved_b_' + b.id + ' = variable_instance_get(id, "b");\n\tb = [];\n' +
        '\t' + (needsBulletHandle(b) ? name + ' = ' : '') + call + ';\n\tb = _saved_b_' + b.id + ';\n';
    }
    if (kind === 'blaster') {
      const call = blasterCall(b);
      const stay = twBase(b, 'releaseStay');
      const keep = b.id === state.camera.target || b.timelineCut || hasPoseParent(b);
      if (!stay && !keep) return '\t' + call + ';\n';
      return '\t' + (keep ? '' : 'var ') + name + ' = ' + call + ';\n' +
        (stay ? '\t' + name + '.time_stay = ' + gmlNumber(stay) + ';\n' : '');
    }
    if (kind === 'platform') {
      return '\t' + (needsBulletHandle(b) ? '' : 'var ') + name + ' = Battle_MakePlatform(' +
        args([x, y, b.length, b.angle, zeroExportSpeed(b, 'hspeed') ? 0 : b.hspeed,
        zeroExportSpeed(b, 'vspeed') ? 0 : b.vspeed, b.sticky, b.bounce, b.duration, !!b.auto_destroy]) + ');\n' + exportBoneAnimations(b, name, number);
    }
    const asset = name + '_asset';
    const handle = '__animora_media[$ "' + b.id + '"]';
    const assetName = JSON.stringify(b.gmlAsset || b.assetName?.replace(/\.[^.]+$/, '') || '');
    let code = '\tvar ' + asset + ' = asset_get_index(' + assetName + ');\n';
    if (kind === 'audio') {
      const play = handle + ' = audio_play_sound(' + asset + ', 0, false);';
      const offset = audioInFrame(b);
      if (!offset) return code + '\tif (audio_exists(' + asset + ')) ' + play + '\n';
      return code + '\tif (audio_exists(' + asset + ')) { ' + play + ' audio_sound_set_track_position(' +
        handle + ', ' + gmlNumber(offset / 60) + '); }\n';
    }
    const helper = name + '_helper';
    code += '\tvar ' + helper + ' = asset_get_index("' + textureObject + '");\n';
    code += '\tif (sprite_exists(' + asset + ') && object_exists(' + helper + ')) {\n';
    code += '\t\tvar ' + name + ' = instance_create_depth(' + args([x, y, 0, helper]) + ');\n';
    code += '\t\t' + name + '.sprite_index = ' + asset + ';\n';
    code += '\t\t' + name + '.image_xscale = ' + gmlNumber(b.scale) + ';\n';
    code += '\t\t' + name + '.image_yscale = ' + gmlNumber(b.scale * (b.presetImageY ?? 1)) + ';\n';
    code += '\t\t' + name + '.image_angle = ' + gmlNumber(b.angle) + ';\n';
    code += '\t\t' + handle + ' = ' + name + ';\n';
    if (b.hspeed && !zeroExportSpeed(b, 'hspeed')) code += '\t\t' + name + '.hspeed = ' + gmlNumber(b.hspeed) + ' * global.delta_time_factor;\n';
    if (b.vspeed && !zeroExportSpeed(b, 'vspeed')) code += '\t\t' + name + '.vspeed = ' + gmlNumber(b.vspeed) + ' * global.delta_time_factor;\n';
    code += exportBoneAnimations(b, name);
    return code + '\t}\n';
  }

  function hasPoseParent(host) {
    return host.kind !== 'audio' && Boolean(host.parentBinding || host.parentFollower || host.outerBindingHost || host.presetBlasterMotion);
  }

  function exclusiveProps(host) {
    const props = new Set((host.mods || []).filter(mod => !spawnMod(host, mod)).map(mod => mod.prop));
    if (boneMode(host).pair && props.size) {
      for (const prop of ['x', 'y', 'angle', ...boneMode(host).definition.tweenable]) props.add(prop);
    }
    if (presetAnimation.has(host)) {
      for (const prop of boneMode(host).definition.tweenable) props.add(prop);
      for (const prop of ['x','y', host.kind === 'solid' ? 'angleZ' : 'angle']) props.add(prop);
    }
    // Board structs have no built-in motion or instance animation events.
    if (isBoardLayer(host)) {
      for (const tw of host.tws || []) props.add(tw.prop);
      for (const [prop, speed] of Object.entries(MOD_SPEED)) {
        if (host[speed] || props.has(speed)) props.add(prop);
      }
      if (host.templateMotion) { props.add('x'); props.add('y'); }
    }
    if (host.kind === 'circle' && (host.ringRotate || props.has('ringRotate') || host.tws?.some(t => t.prop === 'ringRotate'))) props.add('angle');
    if (host.loopEdgeOffset) props.add(boneMode(host).edge[0]);
    if (hasPoseParent(host) && supportsPresetPose(host)) {
      for (const key of ['x', 'y', host.kind === 'solid' ? 'angleZ' : 'angle']) props.add(key);
    }
    if (host === state.camera) {
      if (host.tws.some(tw => tw.prop === 'scale')) props.add('scale');
      // Native tracking writes back camera.x/y. Restore the authored position
      // when a tracked instance disappears, including mid-tween destruction.
      if (Number.isSafeInteger(host.target) || props.has('scale') || ((host.scale !== 1 || host.cues?.some(cue => cue.scale !== 1)) &&
          host.tws.some(tw => tw.prop === 'x' || tw.prop === 'y'))) {
        props.add('x');
        props.add('y');
      }
    }
    for (const mod of host.presetModHost?.mods || []) {
      if (!['x','y','angle'].includes(mod.prop)) continue;
      props.add(mod.prop);
      if (mod.prop === 'angle') { props.add('x'); props.add('y'); }
    }
    return props;
  }

  function exportSpeed(host, prop) {
    if (host.kind === 'solid' && ['angleX', 'angleY', 'angleZ'].includes(prop)) return 'rotate' + prop.at(-1);
    if (host.kind === 'circle' && prop === 'phase') return 'rotate';
    if (host.kind === 'circle' && prop === 'angle') return 'ringRotate';
    if (host === state.board || host.kind === 'camera') return null;
    return Object.hasOwn(MOD_SPEED, prop) ? MOD_SPEED[prop] : null;
  }

  function zeroExportSpeed(host, prop) {
    return [...exclusiveProps(host)].some(key => exportSpeed(host, key) === prop);
  }

  function gmlNumber(value) {
    return String(Number.isFinite(value) ? value : 0).replace(/e\+/, 'e');
  }

  function emitTweenBase(lines, host, prop, dt, tag, baseOnly = false) {
    const value = tag + '_value';
    const end = tag + '_end';
    const active = tag + '_active';
    const tweens = (host.tws || []).filter(t => t.prop === prop);
    lines.push('var ' + value + ' = ' + gmlNumber(twBase(host, prop, baseOnly)) + ', ' + end + ' = 0, ' + active + ' = false;');
    for (const tw of tweens) {
      const span = twSpan(tw);
      lines.push('if (' + dt + ' > ' + span.e + ' && ' + span.e + ' >= ' + end + ') { ' +
        value + ' = ' + gmlNumber(tw.to) + '; ' + end + ' = ' + span.e + '; }');
    }
    for (const tw of tweens) {
      const span = twSpan(tw);
      const p = tag + '_p';
      lines.push('if (' + dt + ' >= ' + span.s + ' && ' + dt + ' <= ' + span.e + ') {',
        '  ' + active + ' = true;', '  var ' + p + ' = clamp((' + dt + ' - ' + span.s + ') / ' + tw.dur + ', 0, 1);');
      if (tw.type === 'POINTS') {
        lines.push('  ' + p + ' = Anim_GetValue(ANIM_TWEEN.CUSTOM, ' + exportCurve(tw) + ', ' + p + ');');
      } else if (tw.type === 'CUSTOM') {
        lines.push('  ' + p + ' = Anim_GetValue(ANIM_TWEEN.BEZIER, ' + exportBezier(tw) + ', ' + p + ');');
      } else {
        const type = TWQ_TYPES.includes(tw.type) ? tw.type : 'LINEAR';
        const ease = TWQ_EASES.includes(tw.ease) ? tw.ease : 'IN';
        if (type === 'ELASTIC' && ease === 'IN_OUT') {
          lines.push('  ' + p + ' = ' + p + ' < 0.5 ? Anim_GetValue(ANIM_TWEEN.ELASTIC, ANIM_EASE.IN, 2 * ' + p + ') / 2' +
            ' : 0.5 + Anim_GetValue(ANIM_TWEEN.ELASTIC, ANIM_EASE.OUT, 2 * ' + p + ' - 1) / 2;');
        } else lines.push('  ' + p + ' = Anim_GetValue(ANIM_TWEEN.' + type + ', ANIM_EASE.' + ease + ', ' + p + ');');
      }
      const start = twStart(host, tw, baseOnly);
      lines.push('  ' + value + ' = ' + gmlNumber(start) + ' + (' + gmlNumber(tw.to - start) + ') * ' + p + ';', '}');
    }
    return { value, end, active, tweens };
  }

  function emitFormulaReference(lines, host, prop, dt, tag) {
    const base = emitTweenBase(lines, host, prop, dt, tag, true);
    const speed = exportSpeed(host, prop);
    if (!speed) return base.value;
    if (!(host.tws || []).some(t => t.prop === speed)) {
      lines.push('if (!' + base.active + ') ' + base.value + ' += (' + dt + ' - ' + base.end + ') * ' +
        gmlNumber(twBase(host, speed)) + ';');
      return base.value;
    }
    const span = tag + '_span', steps = tag + '_steps', step = tag + '_step', frame = tag + '_f', sample = tag + '_sample';
    lines.push('if (!' + base.active + ' && ' + dt + ' > ' + base.end + ') {',
      '  var ' + span + ' = ' + dt + ' - ' + base.end + ';',
      '  var ' + steps + ' = min(600, ceil(' + span + ')), ' + step + ' = ' + span + ' / min(600, ceil(' + span + '));',
      '  for (var ' + frame + ' = 0; ' + frame + ' < ' + steps + '; ' + frame + '++) {',
      '    var ' + sample + ' = ' + base.end + ' + (' + frame + ' + 0.5) * ' + step + ';');
    const speedValue = emitTweenBase(lines, host, speed, sample, tag + '_speed').value;
    lines.push('    ' + base.value + ' += ' + speedValue + ' * ' + step + ';', '  }', '}');
    return base.value;
  }

  function gmlFormula(node, variable, temporary) {
    if (node.t === 'num') return gmlNumber(node.v);
    if (node.t === 'var') return variable(node.name);
    if (node.t === 'neg') return '(-' + gmlFormula(node.a, variable, temporary) + ')';
    if (node.t === 'op') {
      const a = gmlFormula(node.a, variable, temporary), b = gmlFormula(node.b, variable, temporary);
      if (node.op === '^') return 'power(' + a + ', ' + b + ')';
      if (node.op === '/' || node.op === '%') {
        const op = node.op === '%' ? ' mod ' : ' / ';
        const divisor = temporary(b);
        return '(' + divisor + ' == 0 ? 0 : (' + a + op + divisor + '))';
      }
      return '(' + a + ' ' + node.op + ' ' + b + ')';
    }
    const args = node.args.map(child => gmlFormula(child, variable, temporary));
    if (node.name === 'sqrt') return 'sqrt(max(0, ' + args[0] + '))';
    if (node.name === 'round') return 'floor(' + args[0] + ' + 0.5)';
    if (node.name === 'random') return 'random(' + (args[0] ?? '1') + ')';
    return (node.name === 'pow' ? 'power' : node.name) + '(' + args.join(', ') + ')';
  }

  function modExportTag(host, mod) {
    return '_r' + (host === state.board ? 'ar' : 'b' + host.id) + '_' + mod.id;
  }

  function emitMods(lines, host, prop, dt, dest) {
    for (const mod of host.mods || []) {
      if (mod.prop !== prop || spawnMod(host, mod)) continue;
      const tag = modExportTag(host, mod);
      if (mod.kind === 'shaker') {
        if (mod.mirrorSign === -1) {
          const offset = tag + '_mirror';
          lines.push('var ' + offset + ' = 0;', ...shakerGml(mod, tag, dt, offset, gmlNumber), dest + ' -= ' + offset + ';');
        } else lines.push(...shakerGml(mod, tag, dt, dest, gmlNumber));
        continue;
      }
      const duration = modDuration(mod, host);
      const t = tag + '_local';
      lines.push('var ' + t + ' = ' + dt + ' - ' + mod.delay + ';',
        'if (' + t + ' >= 0' + (Number.isFinite(duration) ? ' && ' + t + ' <= ' + duration : '') + ') {');
      let raw;
      if (mod.kind === 'formula') {
        const references = new Map();
        let temporaryCount = 0;
        raw = gmlFormula(parseFormula(mod.expr, host).ast, name => {
          if (name === 't') return t;
          if (name === 'time') return host === state.board ? dt : '(' + dt + ' + ' + host.time + ')';
          if (name === 'base') return gmlNumber(twBase(host, mod.prop));
          if (name === 'pi') return 'pi';
          if (name === 'e') return gmlNumber(Math.E);
          const parameter = presetAnimation.key(host, name);
          if (parameter) return gmlNumber(presetParameters.values(presetAnimation.preset(host))[parameter]);
          if (references.has(name)) return references.get(name);
          if (Object.hasOwn(BOARD_ALIAS, name)) {
            const value = emitTweenBase(lines, state.board, BOARD_ALIAS[name],
              host === state.board ? dt : '(' + dt + ' + ' + host.time + ')', tag + '_ref' + references.size).value;
            references.set(name, value);
            return value;
          }
          const ref = BONE_REF_RE.exec(name);
          if (!ref) return gmlNumber(finiteModNumber(host[name], 0));
          const other = boneById(Number(ref[1]));
          if (!other) return '0';
          const prefix = tag + '_ref' + references.size;
          const age = prefix + '_age', value = prefix + '_result';
          lines.push('var ' + value + ' = 0, ' + age + ' = ' + dt + ' + ' + twHostStart(host) + ' - ' + other.time + ';');
          const life = other.kind === 'presetInstance' ? Infinity : objectLifespan(other);
          lines.push('if (' + age + ' >= 0' + (Number.isFinite(life) ? ' && ' + age + ' < ' + life : '') + ') {');
          const refValue = emitFormulaReference(lines, other, ref[2], age, prefix);
          lines.push(value + ' = ' + refValue + ';', '}');
          references.set(name, value);
          return value;
        }, expression => {
          const variable = tag + '_arg' + temporaryCount++;
          lines.push('var ' + variable + ' = ' + expression + ';');
          return variable;
        });
        if (mod.min !== null) raw = 'max(' + gmlNumber(mod.min) + ', ' + raw + ')';
        if (mod.max !== null) raw = 'min(' + gmlNumber(mod.max) + ', ' + raw + ')';
      } else {
        const sample = 'random_range(-' + gmlNumber(mod.dist) + ', ' + gmlNumber(mod.dist) + ')';
        const index = tag + '_index';
        const interval = mod.smooth ? mod.interval : 1;
        lines.push('var ' + index + ' = floor(' + t + ' / ' + interval + ');',
          'if (' + index + ' != ' + tag + '_i) {',
          '  ' + tag + '_p = ' + tag + '_i < 0 ? ' + sample + ' : ' + tag + '_t;',
          '  ' + tag + '_t = ' + sample + ';',
          '  ' + tag + '_i = ' + index + ';', '}');
        raw = mod.smooth ? 'lerp(' + tag + '_p, ' + tag + '_t, min(1, (' + t + ' - ' + index + ' * ' +
          interval + ') / ' + mod.smooth + '))' : tag + '_t';
      }
      const fadeIn = mod.fadein ? ' * min(1, ' + t + ' / ' + mod.fadein + ')' : '';
      const fadeOut = mod.fadeout && Number.isFinite(duration) ?
        ' * min(1, (' + duration + ' - ' + t + ') / ' + mod.fadeout + ')' : '';
      lines.push(dest + ' += (' + gmlNumber(mod.weight * (mod.mirrorSign ?? 1)) + ') * (' + raw + ')' + fadeIn + fadeOut + ';', '}');
    }
  }

  function modulationHandles(host) {
    if (host === state.board) return ['battle_board'];
    if (host === state.camera) return ['camera'];
    if (host.kind === 'texture') return ['__animora_media[$ "' + host.id + '"]'];
    const name = '_bone_' + host.id;
    return boneMode(host).pair ? [name + '[0]', name + '[1]'] : [name];
  }

  function presetExportPose(parent, prop) {
    return '_mod_preset_' + parent.id + '_' + prop;
  }

  function initRandomMods(init, host) {
    for (const mod of host.mods || []) {
      if (spawnMod(host, mod)) continue;
      if (mod.kind !== 'random' && !mod.shake_random) continue;
      const tag = modExportTag(host, mod);
      init.push(tag + '_i = -1; ' + tag + '_t = 0;' + (mod.kind === 'random' ? ' ' + tag + '_p = 0;' : ''));
    }
  }

  function emitPresetMods(init, frames, parent) {
    if (presetAnimation.definitions(parent).length) {
      const table = '__preset_pose_' + parent.id;
      const last = Math.max(parent.time, Math.min(timelineTotal(), parent.time + objectLifespan(parent)));
      const samples = [];
      for (let time = parent.time; time <= last; time++) samples.push('[' + presetPoseAt(parent, time).map(gmlNumber).join(', ') + ']');
      while (samples.length > 1 && samples.at(-1) === samples.at(-2)) samples.pop();
      init.push(table + ' = [' + samples.join(', ') + '];');
      for (const [i, prop] of ['x','y','angle'].entries()) frames.push('var ' + presetExportPose(parent, prop) + ' = time < ' + parent.time + ' ? 0 : ' +
        table + '[min(' + (samples.length - 1) + ', max(0, time - ' + parent.time + '))][' + i + '];');
      return;
    }
    initRandomMods(init, parent);
    const dt = '_mod_preset_dt_' + parent.id;
    for (const prop of ['x', 'y', 'angle']) frames.push('var ' + presetExportPose(parent, prop) + ' = 0;');
    frames.push('if (time >= ' + parent.time + ') {', 'var ' + dt + ' = time - ' + parent.time + ';');
    for (const prop of ['x', 'y', 'angle']) emitMods(frames, parent, prop, dt, presetExportPose(parent, prop));
    frames.push('}');
  }

  function emitPresetPoseWrites(init, frames, host, handles, dt, values) {
    const parent = host.presetModHost;
    const angle = parent ? presetExportPose(parent, 'angle') : '0';
    const px = gmlNumber(parent?.x), py = gmlNumber(parent?.y);
    const transform = hasPoseParent(host) ? '_binding_at_' + host.id : null;
    const cos = 'dcos(' + angle + ')', sin = 'dsin(' + angle + ')';
    for (const [index, handle] of handles.entries()) {
      frames.push('if (' + (isBoardLayer(host) ? 'is_struct' : 'instance_exists') + '(' + handle + ')) {');
      const result = {};
      for (const [prop, entry] of Object.entries(values)) {
        const { field, value } = entry;
        if (handles.length === 2 && ['x', 'y', 'angle'].includes(prop)) {
          const offset = '_mod_spawn_' + host.id + '_' + prop + index;
          init.push(offset + ' = 0;');
          frames.push('if (' + dt + ' == 0) ' + offset + ' = ' + handle + '.' + field +
            ' - (' + gmlNumber(twBase(host, prop)) + ');');
          result[prop] = '(' + value + ' + ' + offset + ')';
        } else result[prop] = value;
      }
      if (result.angle && result.x && result.y && parent?.mods.some(mod => mod.prop === 'angle')) {
        const x = '(' + result.x + ' - (' + px + '))', y = '(' + result.y + ' - (' + py + '))';
        result.x = px + ' + ' + x + ' * ' + cos + ' + ' + y + ' * ' + sin;
        result.y = py + ' - ' + x + ' * ' + sin + ' + ' + y + ' * ' + cos;
      }
      if (parent) for (const prop of ['x', 'y', 'angle']) {
        if (result[prop]) result[prop] = '(' + result[prop] + ' + ' + presetExportPose(parent, prop) + ')';
      }
      if (transform) {
        const { x, y } = result;
        result.x = x + ' * ' + transform + '[0] + ' + y + ' * ' + transform + '[1] + ' + transform + '[2]';
        result.y = y + ' * ' + transform + '[0] - ' + x + ' * ' + transform + '[1] + ' + transform + '[3]';
        if (host.kind === 'solid') result.angleZ = result.angleZ + ' - ' + transform + '[4]';
        else result.angle = result.angle + ' + ' + transform + '[4]';
      }
      for (const [prop, entry] of Object.entries(values)) {
        frames.push(handle + '.' + entry.field + ' = ' + result[prop] + ';');
      }
      frames.push('}');
    }
  }

  function exportBinding(init, frames, host, tables) {
    const first = host.time;
    const last = Math.max(first, Math.min(timelineTotal(), first + objectLifespan(host)));
    const samples = [];
    for (let frame = first; frame <= last; frame++) {
      let pose = bindingTransform(host, frame);
      if (host.loopWallTransform) {
        const initial = host.loopWallTransform;
        const combined = transformObjectPose({ x: initial.x, y: initial.y, angle: -initial.angle }, pose);
        pose = { x: combined.x, y: combined.y, angle: -combined.angle };
      }
      const { x, y, angle } = pose || { x: 0, y: 0, angle: 0 };
      const rad = angle * Math.PI / 180;
      samples.push('[' + [Math.cos(rad), Math.sin(rad), x, y, angle].map(gmlNumber).join(', ') + ']');
    }
    while (samples.length > 1 && samples.at(-1) === samples.at(-2)) samples.pop();
    const key = samples.join(', ');
    if (!tables.has(key)) {
      const name = '__binding_' + tables.size;
      tables.set(key, name);
      init.push(name + ' = [' + key + '];');
    }
    frames.push('var _binding_at_' + host.id + ' = ' + tables.get(key) +
      '[min(' + (samples.length - 1) + ', time - ' + first + ')];');
  }

  function exportSpecialBinding(init, frames, host, bindings) {
    const name = '_bone_' + host.id;
    const transform = '_binding_at_' + host.id;
    init.push(name + ' = noone;');
    if (host.kind === 'blaster') {
      const first = host.time;
      const last = Math.max(first, Math.min(timelineTotal(), first + objectLifespan(host)));
      const poses = [];
      for (let time = first; time <= last; time++) {
        const pose = worldObjectPose(host, time);
        poses.push('[' + [pose.x, pose.y, -pose.angle].map(gmlNumber).join(', ') + ']');
      }
      const table = '__gb_pose_' + host.id;
      init.push(table + ' = [' + poses.join(', ') + '];');
      frames.push('if (time >= ' + first + ' && instance_exists(' + name + ')) {',
        'var _gb_pose = ' + table + '[min(' + (poses.length - 1) + ', time - ' + first + ')];',
        name + '.blaster.x = _gb_pose[0]; ' + name + '.blaster.y = _gb_pose[1]; ' + name + '.blaster.image_angle = _gb_pose[2];', '}');
      return;
    }
    frames.push('if (time >= ' + host.time + ' && is_array(' + name + ')) {');
    exportBinding(init, frames, host, bindings);
    const previous = '__wall_binding_' + host.id;
    init.push(previous + ' = [1, 0, 0, 0, 0];');
    frames.push('for (var _wall_i = 1; _wall_i < array_length(' + name + '); _wall_i++) {',
      'var _wall = ' + name + '[_wall_i];',
      'if (!instance_exists(_wall)) continue;',
      'var _wall_x = _wall.x - ' + previous + '[2], _wall_y = _wall.y - ' + previous + '[3];',
      'var _wall_base_x = _wall_x * ' + previous + '[0] - _wall_y * ' + previous + '[1];',
      'var _wall_base_y = _wall_x * ' + previous + '[1] + _wall_y * ' + previous + '[0];',
      '_wall.x = _wall_base_x * ' + transform + '[0] + _wall_base_y * ' + transform + '[1] + ' + transform + '[2];',
      '_wall.y = _wall_base_y * ' + transform + '[0] - _wall_base_x * ' + transform + '[1] + ' + transform + '[3];',
      '_wall.angle += ' + transform + '[4] - ' + previous + '[4];',
      '}', previous + ' = ' + transform + ';', '}');
  }

  // UTEU's shaker captures a fixed base and leaves its last sample in place.
  // Only use it directly for a single static field that ends at zero offset.
  function nativeShaker(host, prop) {
    if (!['normal', 'bullet', 'top', 'bottom', 'left', 'right'].includes(host.kind) ||
        !['x', 'y', 'angle', 'length'].includes(prop) || host.templateMotion || host.presetModHost ||
        hasPoseParent(host) || host.path_function || host.point_at || host.loopEdgeOffset) return null;
    const speed = exportSpeed(host, prop);
    if ((speed && host[speed]) || host.tws?.some(t => t.prop === prop || t.prop === speed)) return null;
    const related = host.mods?.filter(m => m.prop === prop || m.prop === speed);
    if (related?.length !== 1 || related[0].kind !== 'shaker') return null;
    const mod = related[0];
    if (mod.mirrorSign === -1 || !mod.shake_distance || mod.shake_random || (mod.shake_decrease &&
        (!Number.isSafeInteger(mod.shake_distance) || !Number.isSafeInteger(mod.shake_decrease) ||
          mod.shake_distance % mod.shake_decrease !== 0))) return null;
    if (prop === 'length' && host.length - mod.shake_distance < 1) return null;
    return mod;
  }

  function exportParameterAnimation(init, frames, host) {
    if (!supportsPresetPose(host)) throw Error(msg('此对象暂不支持预设属性动画：') + objectLabel(host));
    const first = host.time;
    const last = Math.max(first, Math.min(timelineTotal(), first + objectLifespan(host)));
    const handles = modulationHandles(host);
    const pair = Boolean(boneMode(host).pair);
    const angleKey = host.kind === 'solid' ? 'angleZ' : 'angle';
    const skip = new Set(['x','y',angleKey,'hspeed','vspeed','rotate','rotateZ','ringRotate',
      'gap','gapPosition','firstLength','secondLength']);
    const props = [...new Set(['x','y',angleKey, ...(pair ? ['length'] : []),
      ...boneTweenProps(host).map(([prop]) => prop).filter(prop => !skip.has(prop) && !zeroExportSpeed(host, prop))])];
    const rows = handles.map(() => []);
    for (let time = first; time <= last; time++) {
      const view = boneViewAt(host, time);
      const parts = pair ? pairViews(view) : [view];
      for (const [index] of handles.entries()) {
        const part = pair ? parts.find(p => p.key === PAIR_LENGTH_KEYS[index]) : parts[0];
        const values = props.map(prop => {
          if (prop === 'x' || prop === 'y') return part?.pivot?.[prop] ?? part?.[prop] ?? view[prop];
          if (prop === angleKey) return host.kind === 'solid' ? view.angle : -(part?.angle ?? view.angle);
          if (prop === 'length') return Math.max(0, part?.length ?? 0);
          if (prop === 'alpha') return view.alpha;
          return tweenValue(host, prop, time - first, exportSpeed(host, prop)) + modOffset(host, prop, time - first);
        });
        if (values.some(value => !Number.isFinite(value))) throw Error(msg('自定义属性值无效。'));
        rows[index].push('[' + values.map(gmlNumber).join(', ') + ']');
      }
    }
    if (host.kind !== 'texture') init.push('_bone_' + host.id + ' = noone;');
    for (const [index, handle] of handles.entries()) {
      const samples = rows[index];
      while (samples.length > 1 && samples.at(-1) === samples.at(-2)) samples.pop();
      const table = '__preset_anim_' + host.id + '_' + index, value = '_preset_sample';
      init.push(table + ' = [' + samples.join(', ') + '];');
      const exists = isBoardLayer(host) ? 'is_struct(' + handle + ')' :
        (pair ? 'is_array(_bone_' + host.id + ') && ' : '') +
        (host.kind === 'texture' ? '!is_undefined(' + handle + ') && ' : '') + 'instance_exists(' + handle + ')';
      frames.push('if (time >= ' + first + ' && time <= ' + last + ' && ' + exists + ') {',
        'var ' + value + ' = ' + table + '[min(' + (samples.length - 1) + ', time - ' + first + ')];');
      for (const [column, prop] of props.entries()) {
        const field = instanceField(host, prop);
        frames.push(handle + '.' + field + ' = ' + value + '[' + column + '];');
        if (host.kind === 'texture' && prop === 'scale') frames.push(handle + '.image_yscale = ' + value + '[' + column + '] * ' + (host.presetImageY ?? 1) + ';');
      }
      frames.push('}');
    }
  }

  function exportModulation(objects) {
    const init = [], frames = [];
    const bindings = new Map();
    const parents = new Set(objects.map(b => b.presetModHost).filter(Boolean));
    for (const parent of parents) emitPresetMods(init, frames, parent);
    for (const host of [state.board, state.camera, ...objects]) {
      if (presetAnimation.has(host) || boneMode(host).pair && (host.mods || []).some(mod => !spawnMod(host, mod))) {
        exportParameterAnimation(init, frames, host);
        continue;
      }
      if (hasPoseParent(host) && ['boneWall', 'blaster'].includes(host.kind)) {
        exportSpecialBinding(init, frames, host, bindings);
        continue;
      }
      const props = exclusiveProps(host);
      if (host.templateMotion && !isBoardLayer(host)) emitTemplateMotion(init, frames, host);
      if (!props.size && !host.templateMotion) continue;
      const isBoard = host === state.board;
      const key = isBoard ? 'ar' : 'b' + host.id;
      const dt = '_mod_dt_' + key;
      const handles = modulationHandles(host);
      const pair = handles.length === 2;
      if (!isBoard && host !== state.camera && host.kind !== 'texture') init.push('_bone_' + host.id + ' = noone;');
      if (!props.size) continue;
      initRandomMods(init, host);
      const poseWrites = {};
      const exists = pair ? 'is_array(_bone_' + host.id + ')' :
        isBoardLayer(host) ? 'is_struct(' + handles[0] + ')' :
        (host.kind === 'texture' ? '!is_undefined(' + handles[0] + ') && ' : '') + 'instance_exists(' + handles[0] + ')';
      frames.push('if (' + (isBoard ? 'instance_exists(battle_board)' : 'time >= ' + host.time + ' && ' + exists) + ') {',
        'var ' + dt + ' = time - ' + twHostStart(host) + ';');
      if (hasPoseParent(host)) exportBinding(init, frames, host, bindings);
      for (const prop of props) {
        if (zeroExportSpeed(host, prop)) continue;
        const shake = nativeShaker(host, prop);
        if (shake) {
          const args = [handles[0], '"' + instanceField(host, prop) + '"', gmlNumber(shake.shake_distance),
            shake.shake_speed, 'false', gmlNumber(shake.shake_decrease), shake.delay];
          // An instance created in Step first receives its normal Step next frame.
          frames.push('if (' + dt + ' == 0) with (Shake_Create(' + args.join(', ') + ')) event_perform(ev_step, ev_step_normal);');
          continue;
        }
        const tag = '_mod_' + key + '_' + prop;
        const base = emitTweenBase(frames, host, prop, dt, tag);
        const speed = exportSpeed(host, prop);
        if (host.templateMotion && ['x', 'y'].includes(prop)) {
          const motion = host.templateMotion;
          const x = emitFormulaReference(frames, motion.host, 'x', dt, tag + '_local_x');
          const y = emitFormulaReference(frames, motion.host, 'y', dt, tag + '_local_y');
          const rad = -motion.angle * Math.PI / 180;
          const rotated = prop === 'x'
            ? x + ' * (' + gmlNumber(Math.cos(rad)) + ') - ' + y + ' * (' + gmlNumber(Math.sin(rad)) + ')'
            : x + ' * (' + gmlNumber(Math.sin(rad)) + ') + ' + y + ' * (' + gmlNumber(Math.cos(rad)) + ')';
          frames.push(base.value + ' = ' + gmlNumber(motion.origin[prop]) + ' + ' + rotated + ';');
        } else if (speed) {
          const acc = tag + '_acc', sample = tag + '_sample';
          init.push(acc + ' = 0;');
          frames.push('if (' + dt + ' > 0) {', 'var ' + sample + ' = ' + dt + ' - 1;');
          const step = emitTweenBase(frames, host, speed, sample, tag + '_speed').value;
          emitMods(frames, host, speed, sample, step);
          frames.push(acc + ' += ' + step + ';', '}');
          const ends = [...new Set(base.tweens.map(t => twSpan(t).e))];
          const atEnd = tag + '_at_end';
          frames.push('var ' + atEnd + ' = 0;');
          for (const end of ends) {
            const checkpoint = tag + '_end_' + end;
            init.push(checkpoint + ' = 0;');
            frames.push('if (' + dt + ' == ' + end + ') ' + checkpoint + ' = ' + acc + ';',
              'if (' + base.end + ' == ' + end + ') ' + atEnd + ' = ' + checkpoint + ';');
          }
          frames.push('if (!' + base.active + ') ' + base.value + ' += ' + acc + ' - ' + atEnd + ';');
        }
        emitMods(frames, host, prop, dt, base.value);
        const field = isBoard ? prop : instanceField(host, prop);
        if (!isBoard && boneMode(host).edge?.[0] === prop) {
          const offset = tag + '_spawn_offset';
          init.push(offset + ' = 0;');
          frames.push('if (' + dt + ' == 0) ' + offset + ' = ' + handles[0] + '.' + field + ' - (' +
            gmlNumber(twBase(host, prop) - (host.loopEdgeOffset ?? 0)) + ');', base.value + ' += ' + offset + ';');
        }
        const value = prop === 'length' ? 'max(1, ' + base.value + ')' :
          prop === 'alpha' ? 'clamp(' + base.value + ', 0, 1)' :
          !host.follow && ['hspeed', 'vspeed'].includes(prop) ? base.value + ' * global.delta_time_factor' : base.value;
        if (host.kind === 'texture' && prop === 'scale') {
          frames.push(handles[0] + '.image_xscale = ' + value + ';', handles[0] + '.image_yscale = (' + value + ') * ' + (host.presetImageY ?? 1) + ';');
          continue;
        }
        if (host === state.camera || host.presetModHost || hasPoseParent(host)) poseWrites[prop] = { field, value };
        else for (const handle of handles) {
          frames.push((pair ? 'if (instance_exists(' + handle + ')) ' : '') + handle + '.' + field + ' = ' + value + ';');
        }
      }
      if (host === state.camera) {
        if (poseWrites.scale) frames.push('camera.scale_x = max(0.01, ' + poseWrites.scale.value + ');',
          'camera.scale_y = camera.scale_x;');
        for (const prop of ['x', 'y']) {
          if (!poseWrites[prop]) continue;
          const half = prop === 'x' ? GAME_W / 2 : GAME_H / 2;
          frames.push('camera.' + prop + ' = ' + poseWrites[prop].value + ' + ' + half + ' * (1 - 1 / camera.scale_x);');
        }
        if (poseWrites.angle) frames.push('camera.angle = ' + poseWrites.angle.value + ';');
      } else if (host.presetModHost || hasPoseParent(host)) emitPresetPoseWrites(init, frames, host, handles, dt, poseWrites);
      frames.push('}');
    }
    return { init, frames };
  }

  function validateMods(objects) {
    for (const host of [state.board, state.camera, ...objects]) {
      for (const mod of host.mods || []) {
        if (mod.kind !== 'formula') continue;
        const { err } = parseFormula(mod.expr, host);
        if (err) throw new Error((host === state.board ? msg('战斗框') : msg('骨头 #') + host.id) + ' · ' + propertyName(host, mod.prop) + '：' + err);
      }
    }
    if (creationErrors.size) throw Error([...creationErrors.values()][0]);
  }

  function projectStem() { return suggestName($('export-name').value); }

  function buildScene(stem) {
    resetCreationValues();
    exportedBeziers.clear();
    exportedCurves.clear();
    const { name, texture } = resourceNames(stem);
    exportedCurvePrefix = 'acrv_' + name;
    syncBoundAudioTimes();
    emissionCache = null;
    const schedule = emissionSchedule();
    if (schedule.errors.size) {
      const [id, error] = schedule.errors.entries().next().value;
      throw new Error((OBJECT_LABELS[boneById(id)?.kind] || msg('对象')) + ' #' + id + '：' + error);
    }
    const a = creationHost(state.board);
    const embedded = new Map(schedule.soulCues.map(cue => [cue.time, cue]));
    const allObjects = state.bones.map(creationHost).filter(b =>
      !b.repeatEffect && !isEmitter(b) && !['presetInstance', 'parent', 'loop', 'attack'].includes(b.kind) && (!isSoul(b) || !embedded.has(b.time)))
      .concat(schedule.bones.filter(b => !isSoul(b) && b.attackRoot == null), [...embedded.values()], state.camera.cues || []);
    const compact = new Map(), batches = new Map();
    for (const b of schedule.bones) {
      if (b.loopRoot == null || !String(b.id).startsWith('sq_') || b.emissionRoot != null) continue;
      if (!batches.has(b.loopRoot)) batches.set(b.loopRoot, []);
      batches.get(b.loopRoot).push(b);
    }
    for (const [id, children] of batches) {
      // Other kinds can involve linked handles, compound geometry or per-frame writes.
      if (!Number.isSafeInteger(id) || children.length < 2 || children.some(b =>
        !['normal', 'bullet', 'top', 'bottom', 'left', 'right'].includes(b.kind) || b.follow || b.timelineCut != null ||
        b.path_function || b.mods?.length || b.templateMotion || hasPoseParent(b) || exclusiveProps(b).size)) continue;
      const code = sequenceGml(id, children, (b, number) =>
        '    var _shot = ' + boneCall(b, number) + ';\n' + exportBoneAnimations(b, '_shot', number).trimEnd(), gmlNumber);
      if (code) compact.set(id, code);
    }
    const objects = allObjects.filter(b => !compact.has(b.loopRoot) && (!isBoardLayer(b) || objectLifespan(b) > 0));
    const layers = objects.filter(isBoardLayer);
    const emitterIds = new Set(schedule.shots.map(shot => shot.emissionSource));
    for (const plan of schedule.periodic) emitterIds.add(plan.emitter.id);
    validateMods(objects.concat(state.bones.filter(b => b.kind === 'presetInstance'),
      projectEmitters().filter(emitter => emitterIds.has(emitter.id))));
    const byId = new Map(objects.map(b => [b.id, b]));
    const links = new Map();
    const persistent = new Set();
    for (const b of objects) {
      if (!b.follow || b.follow_board || !b.follow_target) continue;
      const target = byId.get(followInstance(b)?.id);
      if (b.follow_target !== -1) {
        if (!canFollowTarget(target, b)) throw new Error(msg('跟随目标不可用') + ' #' + b.id);
        if (bindingWouldCycle(b, target)) throw new Error(msg('跟随目标形成循环') + ' #' + b.id);
        persistent.add(target);
      }
      if (!links.has(b.time)) links.set(b.time, []);
      const reference = target ? '_bone_' + target.id : 'battle_soul';
      for (const handle of modulationHandles(b)) links.get(b.time).push(handle + '.follow_target = ' + reference + ';');
    }
    const modulation = exportModulation(objects);
    if (schedule.errors.size) throw Error([...schedule.errors.values()][0]);
    const tracked = byId.get(state.camera.target);
    if (canTargetCameraObject(tracked)) {
      const handle = '_bone_' + tracked.id;
      modulation.frames.push('if (instance_exists(camera)) camera.target = instance_exists(' + handle + ') ? ' + handle + ' : noone;');
    }
    for (const b of objects) exportChildUpdates(b, modulation.frames);
    const media = objects.filter(isMediaObject).map(b => ({ id: b.id, kind: b.kind,
      name: b.gmlAsset || b.assetName?.replace(/\.[^.]+$/, '') || '' }));
    let out = '';
    if (objects.some(isMediaObject)) out += '\t__animora_media = {};\n';
    for (const line of modulation.init) out += '\t' + line + '\n';
    for (const b of objects) {
      if ((needsBulletHandle(b) || persistent.has(b)) && !exclusiveProps(b).size && !b.templateMotion && !hasPoseParent(b)) {
        out += '\t_bone_' + b.id + ' = noone;\n';
      }
    }
    out += '\t// —— ' + msg('战斗框初始化') + ' ——\n';
    out += '\t// ' + msg('中心 ({x}, {y})，半宽 {left}/{right}，半高 {up}/{down}', {
      x: gmlNumber(a.x), y: gmlNumber(a.y), left: gmlNumber(a.left), right: gmlNumber(a.right),
      up: gmlNumber(a.up), down: gmlNumber(a.down) }) + '\n';
    out += '\tbattle_board.x = ' + gmlNumber(a.x) + ';\n';
    out += '\tbattle_board.y = ' + gmlNumber(a.y) + ';\n';
    out += '\tbattle_board.angle = ' + gmlNumber(a.angle) + ';\n';
    out += exportSpecialObject(state.camera, '', false);
    const cameraExclusive = exclusiveProps(state.camera);
    for (const tw of state.camera.tws) {
      if (cameraExclusive.has(tw.prop)) continue;
      const from = twStart(state.camera, tw);
      out += '\t' + nativeTween('camera', tw.prop, gmlNumber(from), gmlNumber(tw.to - from), tw) + '\n';
    }
    out += '\tBattle_SetBoardSize(' + gmlNumber(a.up) + ', ' + gmlNumber(a.down) + ', ' + gmlNumber(a.left) + ', ' + gmlNumber(a.right) + ', 0);\n';
    const boardExclusive = exclusiveProps(state.board);
    (a.tws || []).forEach(function (tq) {
      if (boardExclusive.has(tq.prop)) return;
      const st = twStart(a, tq);
      out += '\t' + nativeTween('battle_board', tq.prop, gmlNumber(st), gmlNumber(tq.to - st), tq) + '\n';
    });
    if (!objects.some(b => isSoul(b) && b.time === 0)) {
      out += exportSpecialObject({ ...fallbackSoul, x: a.x, y: a.y }, '', true);
    }
    out += '}\n';

    const frames = new Map();
    const endings = new Map();
    for (const bone of objects) {
      const audioEnd = bone.kind === 'audio' ? audioEndFrame(bone) : null;
      if (audioEnd !== null && audioEnd <= bone.time) continue;
      if (!frames.has(bone.time)) frames.set(bone.time, []);
      frames.get(bone.time).push(bone);
      const end = audioEnd ?? (bone.kind === 'texture' && bone.duration >= 0
        ? bone.time + Math.max(1, bone.duration) : bulletEndFrame(bone));
      if (end !== null) {
        if (!endings.has(end)) endings.set(end, []);
        endings.get(end).push(bone);
      }
    }
    let firstSoul = objects.some(b => isSoul(b) && b.time === 0);
    for (const t of [...new Set([...frames.keys(), ...endings.keys()])].sort((x, y) => x - y)) {
      out += '\nif (time == ' + t + ')\n{\n';
      for (const b of endings.get(t) || []) {
        if (isBoardLayer(b)) {
          out += '\t' + removeLayerGml(b) + '\n';
          continue;
        }
        if (!isMediaObject(b)) {
          const handle = '_bone_' + b.id;
          if (b.kind === 'boneWall' || boneMode(b).pair) {
            const first = b.kind === 'boneWall' ? 1 : 0;
            out += '\tif (is_array(' + handle + ')) {\n' +
              '\t\tfor (var _cut_i = ' + first + '; _cut_i < array_length(' + handle + '); _cut_i++) {\n' +
              '\t\t\tif (instance_exists(' + handle + '[_cut_i])) instance_destroy(' + handle + '[_cut_i]);\n\t\t}\n\t}\n';
          } else out += '\tif (instance_exists(' + handle + ')) instance_destroy(' + handle + ');\n';
          continue;
        }
        const handle = '__animora_media[$ "' + b.id + '"]';
        out += '\tif (!is_undefined(' + handle + ')) ';
        out += b.kind === 'audio' ? 'audio_stop_sound(' + handle + ');\n' :
          '{ if (instance_exists(' + handle + ')) instance_destroy(' + handle + '); }\n';
      }
      const groups = new Map();
      function spawn(b) {
        const name = '_bone_' + b.id;
        if (isBoardLayer(b)) return '\t' + layerStateGml(b, gmlNumber) + '\n';
        if (specialKinds.has(b.kind)) {
          const code = exportSpecialObject(b, name, firstSoul, texture);
          if (isSoul(b)) firstSoul = false;
          return code;
        }
        return '\t' + (needsBulletHandle(b) || persistent.has(b) ? '' : 'var ') + name + ' = ' + boneCall(b) + ';\n' +
          exportBoneAnimations(b, name);
      }
      for (const b of frames.get(t) || []) {
        if (b.loopRoot == null) out += spawn(b);
        else {
          if (!groups.has(b.loopRoot)) groups.set(b.loopRoot, []);
          groups.get(b.loopRoot).push(b);
        }
      }
      for (const group of groups.values()) {
        out += '\tfor (var _loop_i = 0; _loop_i < ' + group.length + '; _loop_i++) {\n\t\tswitch (_loop_i) {\n';
        group.forEach((bone, index) => {
          out += '\t\tcase ' + index + ':\n' + spawn(bone).replace(/^\t/gm, '\t\t\t') + '\t\t\tbreak;\n';
        });
        out += '\t\t}\n\t}\n';
      }
      for (const line of links.get(t) || []) out += '\t' + line + '\n';
      out += '}\n';
    }

    if (modulation.frames.length) {
      out += '\n// —— ' + msg('逐帧独占写入') + ' ——\n';
      out += '// ' + msg('随机调制与随机函数在预览和实机中各自采样。') + '\n';
      out += modulation.frames.join('\n') + '\n';
    }
    if (objects.some(b => b.kind === 'soulYellow' && b.aimMode)) out += aimedShot;
    out += boardGml(a, gmlNumber);
    if (layers.length) {
      // Register after the main board, including on shape-change frames.
      const starts = new Set((a.shapeKeys || []).map(key => key.time));
      for (const b of layers) {
        starts.add(b.time);
        out += '\n' + layerGml(b, exclusiveProps(b), gmlNumber) + '\n';
      }
      out += 'if (' + [...starts].map(t => 'time == ' + t).join(' || ') +
        ') array_sort(global.boards_array, battle_board.func_boardsort);\n';
    }
    for (const plan of schedule.periodic) out += '\n' + periodicGml(plan, renderPeriodicShot, gmlNumber, timelineTotal());
    for (const code of compact.values()) out += '\n' + code;
    for (const host of state.bones) {
      if (host.kind === 'attack') out += '\n' + attackGml(creationHost(host), schedule.attacks.get(host.id));
    }
    const dependencies = new Set(), sprites = new Map();
    for (const b of allObjects.concat(schedule.periodic.map(plan => plan.sample))) {
      if (b.kind === 'bullet' && (b.assetId || b.assetName)) {
        const name = b.gmlAsset || 'spr_default';
        const key = name + ':' + (b.assetId || b.assetName);
        if (!sprites.has(key)) {
          const asset = boundImage(b);
          sprites.set(key, { name, asset, entry: asset && imageEntry(asset) });
        }
      } else if (b.kind === 'bullet' && b.gmlAsset && b.gmlAsset !== 'spr_default') {
        dependencies.add(msg('精灵资源名') + ' ' + b.gmlAsset);
      }
      if (b.path_function && supportsPath(b)) dependencies.add(msg('路径函数') + ' ' + b.path_function);
    }
    const body = 'if (time == 0)\n{\n' + bezierInit() + out;
    return { body, total: timelineTotal(), board: a, boardCleanup: layers.map(b => removeLayerGml(b, true)),
      media, sprites: [...sprites.values()], dependencies: [...dependencies], curves: [...exportedCurves.values()] };
  }

  function buildExport() {
    const stem = projectStem();
    const scene = buildScene(stem);
    const helper = scene.media.some(m => m.kind === 'texture')
      ? '/// ' + msg('贴图需要先从 .yymps 导入 {name}。', { name: resourceNames(stem).texture }) + '\n' : '';
    const body = scene.body;
    return '/// ' + msg('UTEU-Bullet Editor · 640×480 · Step 片段') + '\n' +
      '/// ' + msg('替换 battle_turn 子对象 Step 中原有的 event_inherited()，按 global.delta_time_factor 推进逻辑帧。') + '\n' +
      (scene.sprites.length ? '/// ' + msg('请先导入同名精灵 {names}（中心原点），或使用 YYMPS。',
        { names: scene.sprites.map(s => s.name).join(', ') }) + '\n' : '') +
      (scene.curves.length ? '/// ' + msg('请先从同名 YYMPS 导入动画曲线资产：{names}。',
        { names: scene.curves.map(curve => curve.name).join(', ') }) + '\n' : '') +
      helper +
      'if (!variable_instance_exists(id, "_uteu_time_accum")) _uteu_time_accum = 0;\n' +
      '_uteu_time_accum += max(0, global.delta_time_factor);\n' +
      'var _uteu_steps = floor(_uteu_time_accum);\n' +
      '_uteu_time_accum -= _uteu_steps;\n' +
      'for (var _uteu_step = 0; _uteu_step < _uteu_steps; _uteu_step++) {\n' +
      '    if (!start || time >= ' + scene.total + ') break;\n' +
      body +
      '    event_inherited();\n' +
      '}\n' +
      (scene.boardCleanup.length ? 'if (time >= ' + scene.total + ') {\n    ' + scene.boardCleanup.join('\n    ') + '\n}\n' : '') +
      (hasShapes(scene.board) ? 'if (time >= ' + scene.total + ') { ' + restoreBoard + ' }\n' : '');
  }

  const packageDialog = $('package-dialog');
  const stemInput = $('package-name');
  const turnOption = $('package-turn');
  const imageOption = $('package-images');
  let packageScene;
  function updatePackageSummary() {
    const valid = stemInput.checkValidity();
    const hasTextures = packageScene.media.some(m => m.kind === 'texture');
    const sprites = packageScene.sprites.map(s => s.name);
    $('package-images-label').hidden = !sprites.length;
    $('package-script').disabled = !valid || hasTextures;
    $('package-save').disabled = !valid;
    if (!valid) {
      $('package-files').textContent = msg('名称无效');
      $('package-usage').textContent = msg('请输入 1 到 48 个英文字母、数字或下划线。');
      return;
    }
    const { name, script, turn, texture } = resourceNames(stemInput.value);
    const files = [msg('脚本  ') + script + '  ·  ' + packageScene.total + msg(' 帧')];
    if (turnOption.checked) files.push(msg('对象  ') + turn + '  →  battle_turn');
    if (hasTextures) files.push(msg('贴图对象  ') + texture);
    if (packageScene.curves.length) files.push(msg('动画曲线') + ' · ' +
      packageScene.curves.map((_, index) => 'acrv_' + name + '_' + index).join('、'),
      msg('请先从同名 YYMPS 导入动画曲线资产：{names}。',
        { names: packageScene.curves.map((_, index) => 'acrv_' + name + '_' + index).join(', ') }));
    if (sprites.length && imageOption.checked) {
      files.push(msg('弹幕精灵') + ' · ' + sprites.join('、'), msg('仅导出 GML 时，请将同名精灵放入目标工程。'));
    }
    $('package-files').textContent = files.join('\n');
    $('package-usage').textContent = turnOption.checked
      ? msg('导入后，替换敌人的用户事件 8（回合准备）中创建回合的语句。\ninstance_create_depth(0, 0, 0, ') + turn + ');'
      : msg('将回合对象步事件（Step）中的 event_inherited() 替换为脚本文件头中的时间倍率循环。');
    const assets = [...new Set(packageScene.media.map(m => (m.kind === 'texture' ? msg('贴图 ') : msg('声音 ')) + (m.name || msg('未命名'))))];
    assets.push(...packageScene.dependencies);
    if (!imageOption.checked) for (const name of sprites) assets.push(msg('精灵资源名') + ' ' + name);
    $('package-media').hidden = !assets.length;
    $('package-media').textContent = msg('以下素材按名称引用，请确保工程内已有同名资源。\n') + assets.join('、') +
      (hasTextures ? msg('\n贴图需要辅助对象，请使用资源包导出。') : '');
  }
  $('quick-package').onclick = () => {
    if (presetsView) { notify(msg('请先将预设放入场景，再导出回合。'), true); return; }
    stemInput.value = projectStem();
    try { packageScene = buildScene(stemInput.value); }
    catch (error) { notify(error.message, true); return; }
    updatePackageSummary();
    packageDialog.showModal();
    stemInput.select();
  };
  stemInput.oninput = turnOption.onchange = imageOption.onchange = updatePackageSummary;
  $('package-cancel').onclick = () => packageDialog.close();
  packageDialog.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    if (!stemInput.reportValidity()) return;
    try {
      const stem = stemInput.value;
      const scriptOnly = event.submitter?.value === 'script';
      const scene = buildScene(stem);
      const sprites = !scriptOnly && imageOption.checked ? await packageSprites(scene.sprites) : [];
      const pkg = createPackage(stem, scene, turnOption.checked, sprites);
      const filename = scriptOnly ? pkg.script + '.gml' : pkg.name + '.yymps';
      const saved = scriptOnly
        ? await desktop.exportFile(filename, new Blob([pkg.source], { type: 'text/plain;charset=utf-8' }))
        : await desktop.exportPackage(pkg.name, pkg.files);
      if (saved) { packageDialog.close(); notify(msg('已导出 ') + filename); }
    } catch (error) { $('package-usage').textContent = msg('导出失败 · ') + error.message; }
  };

  function downloadGml() {
    let text;
    try { text = buildExport(); }
    catch (error) { alert(error.message); return; }
    let name = ($('export-name').value || 'bone_layout').trim().replace(/[\\/:*?"<>|]/g, '');
    if (!name) name = 'bone_layout';
    if (!/\.gml$/i.test(name)) name += '.gml';
    downloadFile(new Blob([text], { type: 'text/plain;charset=utf-8' }), name);
  }

  async function downloadFile(blob, name) {
    if (desktop.available) {
      try {
        if (await desktop.exportFile(name, blob)) notify(msg('已导出 ') + name);
      } catch (error) { notify(msg('导出失败 · ') + error.message, true); }
      return;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function savedFileMessage(folder, name) {
    return desktop.available ? msg('已保存到 ') + folder + '/' + name : msg('已开始下载 ') + name;
  }
  async function saveLibraryFile(folder, name, data) {
    if (!desktop.available) {
      await downloadFile(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), name);
    } else await desktop.saveJson(folder, name, data);
    return savedFileMessage(folder, name);
  }

  async function loadDiskLibrary(legacy) {
    if (!desktop.available) return;
    const bootFile = projectFile;
    const initial = bootFile.clean ?? snapshot(), initialName = bootFile.name;
    const unchanged = () => bootFile === projectFile && initialName === $('export-name').value && snapshot() === initial;
    // A recovered document already includes the user's presets and unsaved
    // deletions. Keep the saved version available through Undo, if it exists.
    if (bootFile.clean === null) {
      try {
        const disk = await desktop.readProject(projectFilename());
        if (!unchanged()) return;
        bootFile.clean = readProjectJson(disk);
        if (bootFile.clean !== initial) edits.record({ file: bootFile, json: bootFile.clean });
        else {
          const filename = projectFilename();
          bootFile.status = () => msg('已打开 ') + filename;
          renderProjectStatus();
          setDirty(false);
          save();
        }
      } catch { /* A new or externally opened project may have no disk copy yet. */ }
      return;
    }
    let library;
    try { library = await desktop.listLibrary(); }
    catch (error) {
      notify(msg('项目库读取失败 · ') + error.message, true);
      return;
    }

    const invalidFiles = [];
    let projectName;
    for (const file of library.projects) {
      try {
        const data = await desktop.readProject(file.name);
        if (!unchanged()) return;
        openProjectJson(data, { recordUndo: false });
        projectName = file.name;
        $('export-name').value = file.name.replace(/\.json$/i, '');
        break;
      } catch {
        invalidFiles.push(file.name);
      }
    }
    if (!projectName && !unchanged()) return;
    // Older builds stored the entire scene without a file name or dirty flag.
    // Keep a recoverable copy before a different library file takes its place.
    if (legacy && projectName && initial !== snapshot()) {
      archiveDraft({ file: { name: 'recovered_' + Date.now(), clean: null }, json: initial });
    }
    const presetKey = (preset) => preset.diskSourceKey ?? preset.id + ':' + preset.name;
    const savedPresets = new Set(presetLibrary.map(presetKey));
    for (const file of library.presets) {
      try {
        const workspaces = parsePresetFile(file.data);
        const root = workspaces[0];
        const key = presetKey(root);
        if (savedPresets.has(key)) continue;
        for (const preset of workspaces) preset.diskSourceKey = presetKey(preset);
        addImportedPresets(workspaces);
        for (const preset of workspaces) savedPresets.add(presetKey(preset));
      } catch {
        invalidFiles.push(file.name);
      }
    }
    renderAll();
    beginProject($('export-name').value, snapshot(), () => [
      projectName ? msg('已打开 ') + projectName : '',
      invalidFiles.length ? msg('跳过无效文件：') + invalidFiles.join('、') : ''
    ].filter(Boolean).join('。'));
    save();
  }

  /* ---------------- 本地快照 ---------------- */
  const SNAP_KEY = 'uteu_snaps';
  const SNAP_LIMIT = 10;
  const drafts = projectDrafts(localStorage);
  let draftNames = [];

  async function refreshDrafts() {
    draftNames = await drafts.names();
    renderSnapList($('snap-list').value);
  }

  async function archiveDraft({ file, json }, version) {
    if (!isDirty(file, json)) return;
    const id = file.name;
    file.archived = { id, json };
    try {
      await drafts.write(file.archived);
      if (version === recoveryVersion && projectFile === file) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({ _workspace: { name: id, dirty: true, draft: true } }));
        } catch { /* Still accessible via the snapshot menu. */ }
      }
      await refreshDrafts();
    } catch { notify(msg('自动保存失败，请按 Ctrl+S 保存项目。'), true); }
  }

  function removeDraft(id, savedJson, archived) {
    // Do not discard a different draft if a save completes after switching files.
    return drafts.remove(id, json => savedJson === undefined || json === savedJson ||
      (archived?.id === id && json === archived.json)).then(refreshDrafts).catch(error => notify(error.message, true));
  }

  function readSnaps() {
    try {
      const list = JSON.parse(localStorage.getItem(SNAP_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch (error) { return []; }
  }

  function writeSnaps(list) {
    try {
      localStorage.setItem(SNAP_KEY, JSON.stringify(list));
      return true;
    } catch (error) {
      alert(msg('快照保存失败（本地存储空间不足）：') + error.message);
      return false;
    }
  }

  function snapLabel(snap) {
    return (snap.projectName ? snap.projectName + ' · ' : '') + snap.name + '（' + snap.bones + msg(' 骨头）');
  }

  function renderSnapList(selectId) {
    const sel = $('snap-list');
    const snaps = readSnaps();
    sel.replaceChildren();
    snaps.forEach(function (snap) {
      const opt = document.createElement('option');
      opt.value = String(snap.id);
      opt.textContent = snapLabel(snap);
      sel.appendChild(opt);
    });
    for (const name of draftNames) sel.add(new Option(msg('草稿 · {name}', { name }), 'draft:' + name));
    if (selectId != null) sel.value = String(selectId);
    if (sel.selectedIndex < 0 && sel.options.length) sel.selectedIndex = 0;
    const empty = !sel.options.length;
    $('btn-snap-restore').disabled = empty;
    $('btn-snap-del').disabled = empty;
    sel.title = empty ? msg('暂无快照') : msg('本地快照（最多保留 10 个）');
  }

  function saveSnapshot() {
    const list = readSnaps();
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const name = (d.getMonth() + 1) + '-' + pad(d.getDate()) + ' '
      + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    list.unshift({
      id: Date.now(),
      name,
      projectName: $('export-name').value,
      bones: sceneState.bones.length,
      data: projectObject()
    });
    if (list.length > SNAP_LIMIT) list.length = SNAP_LIMIT;
    if (!writeSnaps(list)) return;
    renderSnapList(list[0].id);
  }

  async function restoreSnapshot() {
    const value = $('snap-list').value;
    if (value.startsWith('draft:')) {
      const name = value.slice(6);
      if (!confirm(msg('恢复到快照「{name}」？当前场景可以用撤销回退。', { name }))) return;
      try {
        const previous = historyEntry();
        const draft = await drafts.read(name);
        if (previous.file !== projectFile || previous.file.name !== $('export-name').value || previous.json !== snapshot()) return;
        if (!draft) { await refreshDrafts(); return; }
        edits.record(previous);
        archiveDraft(previous);
        restore(draft.json);
        beginProject(name, null, recoveryMessage(name));
        projectFile.archived = draft;
        flashStage('undo');
      } catch (error) { notify(msg('快照恢复失败：') + error.message, true); }
      return;
    }
    const id = Number(value);
    const snap = readSnaps().find((s) => s.id === id);
    if (!snap) return;
    if (!confirm(msg('恢复到快照「{name}」？当前场景可以用撤销回退。').replace('{name}', () => snap.name))) return;
    try {
      const other = typeof snap.projectName === 'string' && snap.projectName !== $('export-name').value;
      openProjectJson(snap.data, other ? { name: snap.projectName, asDraft: true } : {});
      flashStage('undo');
    } catch (error) {
      alert(msg('快照恢复失败：') + error.message);
    }
  }

  function deleteSnapshot() {
    const value = $('snap-list').value;
    if (value.startsWith('draft:')) {
      const name = value.slice(6);
      if (confirm(msg('删除快照「{name}」？', { name }))) removeDraft(name);
      return;
    }
    const id = Number(value);
    const snaps = readSnaps();
    const snap = snaps.find((s) => s.id === id);
    if (!snap) return;
    if (!confirm(msg('删除快照「{name}」？').replace('{name}', () => snap.name))) return;
    writeSnaps(snaps.filter((s) => s.id !== id));
    renderSnapList();
  }

  /* ---------------- 项目 JSON 存取 ---------------- */
  function projectObject(scene = sceneState, presets = presetLibrary, next = nextId) {
    return {
      editor: 'BoneEditor_Animora',
      version: 1,
      board: scene.board,
      camera: scene.camera,
      soulHidden: !!scene.soulHidden,
      timeUnit: Object.hasOwn(timeUnitLabels, scene.timeUnit) ? scene.timeUnit : 'frames',
      markers: scene.markers || [],
      tempos: scene.tempos || [],
      trackNames: scene.trackNames || {},
      bones: scene.bones,
      presets,
      nextId: next,
      total: scene.total
    };
  }

  const stageFlashClasses = ['save-flash', 'undo-flash'];

  function flashStage(action) {
    const stage = $('stage');
    stage.classList.remove(...stageFlashClasses);
    void stage.offsetWidth;
    stage.classList.add(action + '-flash');
  }

  function playEditorSound(file) {
    new Audio(gmAssetRoot + file).play().catch(() => {});
  }

  function saveWorkspace() {
    return presetsView ? savePreset() : saveProjectJson();
  }

  function projectFilename() {
    let name = ($('export-name').value || 'bone_project').trim().replace(/[\\/:*?"<>|]/g, '');
    if (!name) name = 'bone_project';
    return /\.json$/i.test(name) ? name : name + '.json';
  }

  let projectWrite = Promise.resolve();
  async function saveProjectJson() {
    const name = projectFilename();
    const { file, json } = historyEntry();
    const submittedName = file.name, archived = file.archived;
    try {
      // Keep successive Ctrl+S writes ordered. A slow save must never mark
      // newer edits or a newly opened project as saved.
      const write = projectWrite.then(() => saveLibraryFile('projects', name, JSON.parse(json)));
      projectWrite = write.catch(() => {});
      await write;
      file.status = () => savedFileMessage('projects', name);
      file.clean = json;
      file.cleanName = submittedName;
      if (archived?.id === submittedName || draftNames.includes(submittedName)) {
        removeDraft(submittedName, json, archived);
        if (file.archived === archived) delete file.archived;
      }
      if (projectFile !== file) return;
      renderProjectStatus();
      notify(file.status());
      save();
      flushScene();
      flashStage('save');
      playEditorSound('snd_save.wav');
    } catch (error) {
      file.status = () => error.message;
      if (projectFile === file) renderProjectStatus();
      notify(error.message, true);
    }
  }

  function readProjectJson(data) {
    readBoardSchema(data);
    if (!data || typeof data !== 'object' || !data.board || !Array.isArray(data.bones) ||
      (data.presets !== undefined && !Array.isArray(data.presets)) ||
      (data.total !== undefined && (!Number.isSafeInteger(data.total) || data.total < 10 || data.total > 60000))) {
      throw new Error(msg('不是有效的项目文件。'));
    }
    const [scene, ...presets] = parsePresetFile({
      format: presetFileFormat, version: 2, dependencies: [],
      workspaces: [{ id: 0, name: '', board: data.board, camera: data.camera, soulHidden: data.soulHidden, bones: data.bones,
        markers: data.markers, tempos: data.tempos, trackNames: data.trackNames, total: data.total }, ...(data.presets || [])]
    }, true);
    const maxId = [scene, ...presets].reduce((max, workspace) =>
      workspace.bones.reduce((value, bone) => Math.max(value, bone.id), Math.max(max, workspace.id)), 0);
    if (maxId >= Number.MAX_SAFE_INTEGER - 1) throw new Error(msg('项目对象编号超出范围。'));
    scene.timeUnit = data.timeUnit;
    const next = Number.isSafeInteger(data.nextId) && data.nextId < Number.MAX_SAFE_INTEGER
      ? Math.max(data.nextId, maxId + 1) : maxId + 1;
    return JSON.stringify(projectObject(scene, presets, next));
  }

  function openProjectJson(data, { recordUndo = true, name, asDraft = false } = {}) {
    const json = readProjectJson(data);
    if (recordUndo) {
      const previous = historyEntry();
      edits.record(previous);
      if (name !== undefined) archiveDraft(previous);
    }
    restore(json);
    if (name !== undefined) {
      beginProject(name, asDraft ? null : snapshot(), asDraft ? recoveryMessage(name) : () => msg('已打开 ') + name + '.json');
    }
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      (document.querySelector('dialog[open]') || document.body).appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove();
      return ok;
    }
  }

  /* ---------------- 汇总刷新 ---------------- */
  function renderAll() {
    if (pausedOnHit) setPlaying(false);
    if (!playing) resetHitFeedback();
    indexedBones = null;
    presetAnimation.reset();
    syncBoundAudioTimes();
    emissionCache = null;
    renderPresets();
    renderTimelineMarkerList();
    curTime = clamp(curTime, 0, timelineTotal());
    renderList();
    syncInputs(false);
    draw();
    updateTimeUI();
    refreshAbUI();
    drawTimeline();
  }

  /* ---------------- 工具栏事件 ---------------- */
  const batchDialog = $('batch-dialog');
  const batchForm = $('batch-form');
  let batchSource = [];
  function batchPlan() {
    const count = $('batch-count').valueAsNumber;
    const at = Math.min(...batchSource.map(b => b.time));
    const interval = readTimeValue($('batch-interval').value, at);
    const offset = $('batch-offset').value === '' ? interval : readTimeValue($('batch-offset').value, at);
    if (!Number.isSafeInteger(count) || count < 1 ||
        !Number.isSafeInteger(interval) || interval < 1 ||
        !Number.isSafeInteger(offset) || offset < 0) {
      return { error: msg('请输入有效的整数帧数和组数。') };
    }
    const size = count * batchSource.length;
    if (size > 2000) return { error: msg('单次最多生成 2000 个对象，以保持时间轴可操作。') };
    const lastOffset = offset + (count - 1) * interval;
    const start = Math.min(...batchSource.map(function (b) { return b.time; })) + offset;
    const end = Math.max(...batchSource.map(function (b) { return b.time; })) + lastOffset;
    if (!Number.isSafeInteger(end)) return { error: msg('最后生成帧超出了整数范围。') };
    return { count, interval, offset, size, start, end };
  }

  function updateBatchPreview() {
    const plan = batchPlan();
    const preview = $('batch-preview');
    preview.classList.toggle('warn', !!plan.error);
    preview.textContent = plan.error || (msg('新增 ') + plan.size + msg(' 个对象 · 生成帧 ') +
      timeText(plan.start) + (plan.start === plan.end ? '' : '–' + timeText(plan.end)));
    $('batch-generate').disabled = !!plan.error;
  }

  function repeatByFrame() {
    batchSource = state.bones.filter(function (b) { return selected.has(b.id); });
    if (!batchSource.length) return;
    if (playing) setPlaying(false);
    const at = Math.min(...batchSource.map(b => b.time));
    configureTimeInput($('batch-interval'), 60, at, 1);
    configureTimeInput($('batch-offset'), NaN, at);
    updateBatchPreview();
    batchDialog.showModal();
  }
  function staggerTargets() {
    if (boardSelected || selected.size < 2) return [];
    const selectedObjects = new Map(state.bones.map(b => [b.id, b]));
    const targets = [...selected].map(id => selectedObjects.get(id));
    return targets.every(b => b && (!specialKinds.has(b.kind) || b.kind === 'platform') && !isEmitter(b)) &&
      targets.some(b => b.tws?.length) ? targets : [];
  }
  const showStagger = staggerEditor({
    base: twBase, label: objectLabel, life: objectLifespan,
    accepts: (b, t) => twPropAllowed(b, t.prop) && (!isCustom(t.type) || customAllowed(b, t.prop)),
    apply(edits) {
      pushUndo();
      for (const { b, tws, end, extend } of edits) {
        replacePresetTracks(b, 'tws', tws);
        if (extend) setTimelineCut(b, end);
      }
      twSel = modSel = null;
      openInspector('tweens'); renderAll(); save();
    }
  });
  function openStagger() {
    const targets = staggerTargets();
    if (!targets.length) return;
    if (playing) setPlaying(false);
    showStagger(targets);
  }
  $('props-stagger').onclick = $('twq-stagger').onclick = openStagger;
  const attackApi = {
    board: boardView, playableBoard, soul: t => sceneParentPose('soul', t),
    make: (kind, id) => makeBone(0, 0, kind, id),
    curves: curveLabels, copy: copyText, repeat: repeatByFrame, end: boneEnd, stagger: openStagger,
    draw(target, bullets, frame, soul, board, clipPreview = false) {
      const canvasContext = ctx;
      const previousBoard = drawingBoard;
      drawingBoard = board;
      ctx = target;
      try {
        ctx.imageSmoothingEnabled = false;
        // In the wave preview the soul stays clipped even when bullets extend outside.
        if (clipPreview && !boardFade.checked) clipToBoard(board);
        drawBattleLayers([bullets], frame, drawBoneGroup, () => {
          const actor = soulAtTime(frame), color = soulColors[actor.kind] || '#ff0000';
          ctx.save();
          if (clipPreview && boardFade.checked) clipToBoard(board);
          drawSoulExtras(soul, actor, color, frame);
          ctx.translate(soul.x, soul.y); ctx.rotate(soulAngle(actor) * Math.PI / 180);
          drawGmSprite('spr_battle_soul', 0, 1, 1, color); ctx.restore();
        });
      } finally { ctx = canvasContext; drawingBoard = previousBoard; }
    },
    apply(host, clip, bullets, total) {
      pushUndo();
      if (bullets) {
        const items = bullets.map(({ attackRoot, emissionRoot, aimAxis, aimShift, ...bone }) => ({
          ...bone, id: nextId++, hidden: host?.hidden ?? false, solo: host?.solo ?? false
        }));
        if (host) state.bones.splice(state.bones.indexOf(host), 1, ...items);
        else state.bones.push(...items);
        selected = new Set(items.map(b => b.id));
      } else {
        if (host) Object.assign(host, { time: clip.time, duration: clip.duration, attack: clip.attack });
        else state.bones.push({ ...clip, id: nextId++ });
        selectSingle(host?.id ?? clip.id);
      }
      state.total = total;
      boardSelected = false; twSel = modSel = null;
      curTime = attackPlan(clip).first;
      openInspector('properties');
      renderAll(); save();
    }
  };
  const wavePanel = waveEditor(attackApi);
  function openAttackEditor() {
    if (playing) setPlaying(false);
    finishPlacement(null);
    const hasSelection = state.bones.some(b => selected.has(b.id));
    if (presetsView) {
      if (hasSelection) repeatByFrame();
      else notify(msg('请在场景时间轴上编辑攻击段。'), true);
      return;
    }
    wavePanel.open({ frame: Math.round(curTime), total: timelineTotal(), nextId, hasSelection, canStagger: !!staggerTargets().length,
      host: selected.size === 1 && primaryBone()?.kind === 'attack' ? primaryBone() : null,
      ab: abA != null && abB > abA ? { a: abA, b: abB } : null });
  }
  const sequenceKinds = Object.keys(boneDefinitions).filter(k => !specialKinds.has(k) || ['platform','blaster','guardArrow','boneWall','roundWall'].includes(k));
  function canSequence(b) {
    return sequenceKinds.includes(b.kind) && b.id !== state.camera.target && !b.parentBinding && !(b.follow_target > 0) &&
      (!b.repeatEffect || b.repeatEffect.sequence) && !state.bones.some(child => child.parentBinding?.id === b.id || followInstance(child) === b);
  }
  const sequenceApi = {
    pattern: loopPatternData, place: loopPlacement, customAllowed,
    canAnimateSequence: supportsPresetPose,
    ...attackApi, label: objectLabel, life: objectLifespan, props: boneTweenProps, shift: shiftTw,
    base: twBase, random: loopFormulaRandom, evaluate: evalFormulaAst, examples: openAttackEditor,
    sequenceChild(host, make, index, onError = error => { throw error; }) {
      const child = make(index);
      if (make.animated) {
        presetAnimation.register(child, time => {
          const current = presetAnimation.has(host)
            ? compileSequence(presetAnimation.at(host, time), host.repeatEffect.sequence, sequenceApi) : make;
          return current(index, time);
        }, onError);
      } else presetAnimation.transform(child, host, sampled => compileSequence(sampled, host.repeatEffect.sequence, sequenceApi)(index));
      return child;
    },
    fields(b) {
      return Object.fromEntries(Object.entries(boneMode(b).definition.parameters).filter(([k, field]) =>
        k !== 'time' && k !== 'follow_target' && field.editable !== false));
    },
    parse(expr, variables) {
      if (typeof expr !== 'string' || !expr.trim() || expr.length > 512) throw Error(msg('请输入有效的公式。'));
      const ast = parseFormulaSrc(expr);
      validateFormulaAst(ast, variables);
      function check(node) {
        if (node.t === 'var' && !variables.includes(node.name)) throw Error(msg('未知变量 ') + node.name);
        node.args?.forEach(check);
        if (node.a) check(node.a);
        if (node.b) check(node.b);
      }
      check(ast); return ast;
    },
    create(kind, time, id) {
      const board = boardView(time);
      const b = makeBone(board.x - 40, board.y, kind, id);
      b.time = time;
      if (!specialKinds.has(kind)) b.duration = 60;
      return b;
    },
    remove(hosts) {
      pushUndo();
      for (const host of hosts) delete host.repeatEffect;
      renderAll(); save();
    },
    commit({ hosts, children, existing, start, total }, bake) {
      pushUndo();
      const ids = new Set();
      for (const [index, h] of hosts.entries()) {
        const count = h.repeatEffect.loopCount;
        const items = bake ? children.slice(index * count, (index + 1) * count) : [h];
        const group = items.map((item, i) => {
          const b = structuredClone(item);
          if (i || !existing) b.id = nextId++;
          if (i) delete b.track;
          ids.add(b.id);
          return b;
        });
        if (existing) state.bones.splice(state.bones.findIndex(b => b.id === h.id), 1, ...group);
        else state.bones.push(...group);
      }
      selected = ids; twSel = modSel = null; boardSelected = false;
      state.total = total; curTime = start;
      openInspector('properties'); renderAll(); save();
    }
  };
  const presetParameters = presetParameterTools({
    builtin: name => ['t','time','pi','e', ...MOD_BONE_PROPS, ...BOARD_PROPS].includes(name) || Object.hasOwn(BOARD_ALIAS, name),
    fields: loopFormulaParameters, parse: (expr, variables) => sequenceApi.parse(expr, variables),
    parseModifier(expr, variables) {
      if (!expr.trim() || expr.length > 512) throw Error(msg('请输入有效的公式。'));
      const ast = parseFormulaSrc(expr);
      validateFormulaAst(ast, variables);
      return ast;
    },
    evaluate: evalFormulaAst, random: loopFormulaRandom, shift: shiftTw,
    validate(bone) {
      if (!Number.isSafeInteger(bone.time) || bone.time < 0 || !Number.isSafeInteger(bone.duration)) {
        throw Error(msg('自定义属性值无效。'));
      }
      if (bone.repeatEffect?.sequence) compileSequence(bone, bone.repeatEffect.sequence, sequenceApi);
      else if (bone.repeatEffect) validateLoop({ ...bone.repeatEffect, loopTemplate: bone });
      else if (bone.kind === 'loop') validateLoop(bone);
      for (const mod of bone.mods || []) if (mod.kind === 'formula') {
        const parsed = parseFormula(mod.expr);
        if (parsed.err) throw Error(parsed.err);
      }
    }
  });
  const presetAnimation = presetAnimationTools({
    find: presetById, owner: host => {
      while (creationOrigins.has(host) || creationContexts.has(host)) host = creationOrigins.get(host) || creationContexts.get(host).source;
      return presetLibrary.find(p => p.bones?.includes(host));
    }, values: (preset, overrides) => presetParameters.values(preset, overrides),
    fields: host => boneMode(host).definition.tweenable,
    builtin: name => ['t','time','pi','e', ...MOD_BONE_PROPS, ...BOARD_PROPS].includes(name) || Object.hasOwn(BOARD_ALIAS, name),
    tween: tweenValue, offset: modOffset, speed: speedAt, speedKey, parse: parseFormula, message: msg
  });
  const presetParameterUI = presetParameterPanel({
    tools: presetParameters, active: () => presetById(presetId) || presetLibrary[0], find: presetById,
    editing: () => presetsView,
    selection: () => [...selected].map(boneById).filter(Boolean), label: objectLabel,
    instanceError: instance => emissionSchedule().errors.get(instance.id),
    preview: (instance, time) => presetAnimation.evaluate(instance, time),
    configure: configureNumberInput, setValue: setVal, undo: pushUndo,
    commit() { renderAll(); save(); }
  });
  const sequencePanel = composer(sequenceApi);
  function openComposer() {
    if (playing) setPlaying(false);
    finishPlacement(null);
    if (selected.size === 1 && primaryBone()?.kind === 'attack') { openAttackEditor(); return; }
    const items = [...selected].map(boneById).filter(b => b && b !== state.camera);
    const templates = items.filter(canSequence);
    if (items.length && templates.length !== items.length) {
      notify(msg('选区含绑定、旧重复效果或非弹幕对象，已打开按帧复制。'));
      repeatByFrame(); return;
    }
    const used = emissionSchedule().steps - templates.reduce((sum, b) => sum + (b.repeatEffect?.loopCount || 0), 0);
    sequencePanel.open({ selected: templates, kinds: sequenceKinds.map(k => [k, OBJECT_LABELS[k]]),
      kind: sequenceKinds.includes(resourceKind) ? resourceKind : 'normal', used: Math.max(0, used), allUsed: emissionSchedule().steps,
      frame: Math.min(59999, Math.round(curTime)), total: timelineTotal(), nextId,
      hasSelection: !!items.length, canStagger: !!staggerTargets().length,
      ab: abA != null && abB > abA ? { a: abA, b: abB } : null });
  }
  $('btn-batch').onclick = $('seq-edit').onclick = openComposer;
  $('wave-edit').onclick = openAttackEditor;
  $('batch-cancel').addEventListener('click', function () { batchDialog.close(); });
  batchForm.addEventListener('input', updateBatchPreview);
  batchForm.addEventListener('submit', function (e) {
    e.preventDefault();
    const plan = batchPlan();
    if (plan.error) { updateBatchPreview(); return; }
    pushUndo();
    const ids = new Set();
    for (let i = 0; i < plan.count; i++) {
      const shift = plan.offset + i * plan.interval;
      const batchIds = new Map(batchSource.map(source => [source.id, nextId++]));
      for (const source of batchSource) {
        const bone = structuredClone(source);
        bone.id = batchIds.get(source.id);
        bone.time += shift;
        const relation = bone.parentBinding;
        if (relation && batchIds.has(relation.id)) {
          relation.id = batchIds.get(relation.id);
          relation.at += shift;
          if (Number.isSafeInteger(relation.parentStart)) relation.parentStart += shift;
        } else if (relation && bone.kind === 'audio') relation.offset += shift;
        state.bones.push(bone);
        ids.add(bone.id);
      }
    }
    selected = ids;
    boardSelected = false;
    twSel = null;
    curTime = plan.start;
    openInspector('properties');
    batchDialog.close();
    renderAll();
    save();
  });
  document.addEventListener('click', function (e) {
    for (const menu of document.querySelectorAll('.toolbar-menu[open]')) {
      if (!menu.contains(e.target)) menu.open = false;
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    const menu = e.target.closest('.toolbar-menu[open]');
    if (!menu) return;
    menu.open = false;
    menu.querySelector('summary').focus();
  });
  $('btn-add').addEventListener('click', function () { startPlacement('click'); });
  $('btn-copy').addEventListener('click', copySelected);
  $('btn-paste').addEventListener('click', pasteCopied);
  $('btn-del').addEventListener('click', deleteSelected);
  $('btn-undo').addEventListener('click', undo);
  $('btn-redo').addEventListener('click', redo);
  $('btn-download').addEventListener('click', downloadGml);
  $('btn-save-json').addEventListener('click', saveProjectJson);
  $('quick-save').onclick = saveWorkspace;
  $('quick-export').onclick = downloadGml;
  $('open-library').onclick = () => desktop.openLibrary().catch(error => notify(error.message, true));
  $('open-library').hidden = !desktop.available;
  $('open-tutorial').onclick = () => desktop.openTutorial().catch(error => notify(error.message, true));
  $('open-tutorial').hidden = !desktop.available;
  $('quick-code').onclick = () => $('btn-code').click();
  cv.addEventListener('pointermove', event => {
    const point = toGame(event);
    $('canvas-pos').textContent = 'X ' + Math.round(point.x) + '   Y ' + Math.round(point.y);
  });
  cv.addEventListener('pointerleave', () => { $('canvas-pos').textContent = 'X  —   Y  —'; });
  $('stage').addEventListener('animationend', (e) => {
    if (e.animationName === 'stage-flash' && e.target === $('stage')) e.target.classList.remove(...stageFlashClasses);
  });
  $('btn-snap-save').addEventListener('click', saveSnapshot);
  $('btn-snap-restore').addEventListener('click', restoreSnapshot);
  $('btn-snap-del').addEventListener('click', deleteSnapshot);
  renderSnapList();
  refreshDrafts().catch(error => notify(error.message, true));
  $('btn-open-json').addEventListener('click', function () { $('project-file').click(); });
  $('project-file').addEventListener('change', async function () {
    const file = this.files && this.files[0];
    this.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!confirm(msg('打开项目会替换当前场景和预设（可以用撤销恢复），继续？'))) return;
      openProjectJson(data, { name: file.name.replace(/\.json$/i, '') });
    } catch (error) {
      alert(msg('项目 JSON 读取失败：') + error.message);
    }
  });
  $('btn-clear').addEventListener('click', function () {
    const defaults = defaultWorkspaceBoard(presetsView);
    const camera = defaultCamera();
    if (!state.bones.length && JSON.stringify(state.board) === JSON.stringify(defaults) &&
        JSON.stringify(state.camera) === JSON.stringify(camera) && !state.soulHidden) return;
    if (!confirm(msg('清空所有对象并恢复战斗框和摄像机的默认设置？'))) return;
    pushUndo();
    state.bones = [];
    state.board = defaults;
    state.camera = camera;
    state.soulHidden = false;
    selected.clear();
    boardSelected = false;
    renderAll();
    save();
  });

  $('opt-hud').addEventListener('change', () => {
    localStorage.setItem('uteu_hud', $('opt-hud').checked ? 'on' : 'off');
    draw();
  });
  $('opt-hud').checked = localStorage.getItem('uteu_hud') !== 'off';
  for (const id of ['opt-hits', 'opt-hit-pause', 'opt-hitboxes']) {
    const input = $(id), key = 'uteu_' + id;
    const saved = localStorage.getItem(key);
    if (saved !== null) input.checked = saved === 'on';
    input.addEventListener('change', () => {
      localStorage.setItem(key, input.checked ? 'on' : 'off');
      $('opt-hit-pause').disabled = !$('opt-hits').checked;
      if (!$('opt-hits').checked) resetHitFeedback();
      draw();
    });
  }
  $('opt-hit-pause').disabled = !$('opt-hits').checked;
  $('opt-grid').addEventListener('change', function () {
    settings.grid = this.checked;
    draw();
  });
  $('opt-snap').addEventListener('change', function () {
    settings.snap = this.checked;
  });
  $('opt-snapstep').addEventListener('change', function () {
    settings.snapStep = clamp(parseFloat(this.value) || 10, 1, 200);
    this.value = settings.snapStep;
  });
  $('opt-out').addEventListener('change', function () {
    settings.showOut = this.checked;
    renderAll();
  });
  $('opt-angsnap').addEventListener('change', function () {
    settings.angleSnap = this.checked;
  });
  $('opt-angstep').addEventListener('change', function () {
    settings.angleStep = parseFloat(this.value) || 15;
  });
  $('opt-twopoint').addEventListener('change', function () {
    settings.twoPoint = this.checked;
    const sub = $('opt-twopoint-angle');
    sub.disabled = !this.checked;
    $('lbl-twopoint-angle').style.opacity = this.checked ? '1' : '.45';
    if (!this.checked) {
      sub.checked = false;
      settings.twoPointAngle = false;
    }
  });
  $('opt-twopoint-angle').addEventListener('change', function () {
    settings.twoPointAngle = this.checked;
  });
  $('opt-zoom').addEventListener('input', function () {
    const nz = clamp(parseFloat(this.value) || 2, 0.5, 4);
    if (Math.abs(nz - zoom) < 0.001) return;
    autoFit = false;
    zoom = nz;
    resizeCanvas();
    syncCanvasZoomUI();
    draw();
  });

  const modal = $('code-modal');
  $('btn-code').addEventListener('click', function () {
    this.closest('details').open = false;
    try { $('code-text').value = buildExport(); }
    catch (error) { alert(error.message); return; }
    modal.style.display = 'flex';
  });
  $('modal-close').addEventListener('click', function () { modal.style.display = 'none'; });
  $('modal-copy').addEventListener('click', async function () {
    const ok = await copyText($('code-text').value);
    this.textContent = ok ? msg('已复制') : msg('复制失败');
    setTimeout(() => { $('modal-copy').textContent = msg('复制'); }, 1200);
  });
  modal.addEventListener('click', function (e) { if (e.target === modal) modal.style.display = 'none'; });

  function setTimelineCut(bone, duration) {
    if (['blaster', 'boneWall', 'roundWall', 'circle'].includes(bone.kind)) bone.timelineCut = duration;
    else bone.duration = duration;
  }

  function moveSoulCue(cue, frame) {
    const root = boneById(cue.emissionRoot);
    if (!root) { cue.time = frame; return; }
    const offsets = root.soulCueOffsets ??= {};
    offsets[cue.emissionPath] = (offsets[cue.emissionPath] || 0) + frame - cue.time;
  }

  function timelineRangeEnd(bone) {
    const duration = timelineBarDuration(bone);
    return duration < 0 ? timelineTotal() : Math.min(timelineTotal(), bone.time + duration);
  }

  function trimSoulSelection(frame, fromLeft) {
    const cues = effectiveSoulCues(emissionSchedule().soulCues);
    const index = cues.findLastIndex(cue => cue.t <= frame);
    const current = cues[index]?.b;
    if (!current || !selected.has(current.id) || frame <= current.time || frame >= timelineTotal()) return false;
    if (fromLeft) {
      pushUndo();
      moveSoulCue(current, frame);
      return true;
    }
    const next = cues[index + 1]?.b;
    pushUndo();
    if (next) moveSoulCue(next, frame);
    else {
      const red = makeBone(state.board.x, state.board.y, 'soulRed', nextId++);
      red.time = frame;
      state.bones.push(red);
    }
    return true;
  }

  function trimTimelineSelection(fromLeft) {
    const frame = Math.round(curTime);
    const modHost = modSel && twHostByKey(modSel.key);
    const mod = modHost && modHost === twqHost() && modHost.mods?.find(entry => entry.id === modSel.id);
    if (mod?.kind === 'shaker') return false;
    const tween = twCurrent();
    const clip = mod ? { host: modHost, item: mod } : tween ? { host: tween.host, item: tween.tw } : null;
    if (clip) {
      const { host, item } = clip;
      const row = { host, mod: item };
      const { s, e } = mod ? modTimes(row) : twTimes(item, host);
      if (frame <= s || frame >= e) return false;
      pushUndo();
      if (fromLeft) item.delay = frame - twHostStart(host);
      item.dur = fromLeft ? e - frame : frame - s;
    } else {
      const objects = state.bones.filter(bone => selected.has(bone.id) && !isSoul(bone) && !bone.repeatEffect?.sequence &&
        bone.time < frame && frame < timelineRangeEnd(bone));
      if (objects.length) {
        pushUndo();
        for (const bone of objects) {
          const end = timelineRangeEnd(bone);
          const removed = fromLeft ? frame - bone.time : end - frame;
          if (fromLeft) {
            if (bone.kind === 'audio') bone.audioIn = audioInFrame(bone) + removed;
            bone.time = frame;
          }
          setTimelineCut(bone, fromLeft ? end - frame : frame - bone.time);
        }
      } else if (!trimSoulSelection(frame, fromLeft)) return false;
    }
    renderAll();
    save();
    return true;
  }

  function splitSelectedAudio() {
    const frame = Math.round(curTime);
    const clips = state.bones.filter(bone => selected.has(bone.id) && bone.kind === 'audio' &&
      bone.time < frame && frame < audioEndFrame(bone));
    if (!clips.length) return false;
    pushUndo();
    const rightClips = [];
    const tracks = new Map(twLanePack(state.bones).flatMap((lane, index) =>
      lane.items.map(({ b }) => [b.id, index])));
    for (const clip of clips) {
      const end = audioEndFrame(clip);
      const offset = frame - clip.time;
      clip.track = tracks.get(clip.id);
      const right = { ...structuredClone(clip), id: nextId++, time: frame,
        duration: end - frame, audioIn: audioInFrame(clip) + offset };
      clip.duration = offset;
      state.bones.push(right);
      rightClips.push(right.id);
    }
    selected = new Set(rightClips);
    renderAll();
    save();
    return true;
  }

  /* ---------------- 键盘 ---------------- */
  window.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (!e.repeat) {
        if (document.activeElement?.classList.contains('number-control') || document.activeElement === formulaInput) {
          document.activeElement.blur();
        }
        saveWorkspace();
      }
      return;
    }
    if (document.querySelector('dialog[open]')) return;
    if (e.code === 'AltLeft' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (!e.repeat && !drag && !tlDrag && !gripDrag && modal.style.display !== 'flex') startPlacement('alt');
      return;
    }
    // Left Alt alone previews a new object. An arrow turns it into a nudge,
    // so releasing Alt must not place the preview under the pointer.
    const altArrow = e.altKey && e.key.startsWith('Arrow');
    if (altArrow && placement?.mode === 'alt') finishPlacement(null);
    if (placement) {
      if (e.key === 'Escape') { e.preventDefault(); finishPlacement(null); }
      return;
    }
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (altArrow && !drag && !tlDrag) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      nudge((Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')) * step,
        (Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')) * step);
      return;
    }
    if (playing && !mod && !e.altKey && (e.key.startsWith('Arrow') || e.key === 'Shift' || ['x', 'z', 'enter'].includes(key))) {
      const button = key === 'x' ? key : ['z', 'enter'].includes(key) ? 'fire' : e.key;
      if (!e.repeat) soulPressed.add(button);
      soulKeys.add(button);
      if (e.key !== 'Shift') e.preventDefault();
      return;
    }

    if (!e.repeat && !drag && !tlDrag) {
      if (!mod && !e.altKey && key === 'b' && modal.style.display !== 'flex') {
        e.preventDefault(); $('btn-batch').click(); return;
      }
      if (mod && key === 'b' && splitSelectedAudio()) { e.preventDefault(); return; }
      if (!mod && !e.altKey && (key === 'q' || key === 'e') && trimTimelineSelection(key === 'q')) {
        e.preventDefault();
        return;
      }
    }
    if (mod && (key === 'z' || key === 'y')) {
      e.preventDefault();
      if (!drag && !tlDrag) applyHistory(key === 'y' || e.shiftKey);
      return;
    }
    if (e.code === 'Space' && e.target.closest?.('button')) return;
    if (mod && key === 'c') { e.preventDefault(); copySelected(); return; }
    if (mod && key === 'v') { e.preventDefault(); pasteCopied(); return; }
    if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); setPlaying(!playing); return; }
    const deleting = e.key === 'Delete' || e.key === 'Backspace';
    if (modSel) {
      const host = twHostByKey(modSel.key);
      if (host !== twqHost()) modSel = null;
      else if (deleting && deleteMod(host, modSel.id)) { e.preventDefault(); return; }
      else if (e.key === 'Escape') {
        modSel = null;
        e.preventDefault();
        drawTimeline();
        return;
      }
    }
    /* 选中缓动块时：Delete/[ ]/←→ 作用于该缓动 */
    if (deleting && twCurrent()) {
      e.preventDefault();
      deleteTwSel();
      drawTimeline();
      return;
    }
    if (twSel) {
      const cur = twCurrent();
      if (cur) {
        const step = e.shiftKey ? 10 : 1;
        if (e.key === 'Escape') { e.preventDefault(); twSel = null; renderTweenQueue(); drawTimeline(); return; }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          pushUndo();
          cur.tw.delay = fitTween(cur.host, cur.tw, twSpan(cur.tw).s + (e.key === 'ArrowLeft' ? -step : step));
          renderAll();
          save();
          return;
        }
        if (e.key === '[' || e.key === ']') {
          e.preventDefault();
          pushUndo();
          cur.tw.dur = Math.max(1, cur.tw.dur + (e.key === ']' ? step : -step));
          cur.tw.delay = fitTween(cur.host, cur.tw, twSpan(cur.tw).s);
          renderAll();
          save();
          return;
        }
      }
    }
    if (deleting) { e.preventDefault(); deleteSelected(); return; }
    if (e.key === 'Escape') { selected.clear(); renderAll(); return; }
    if (e.key === 'Home') { e.preventDefault(); setPlaying(false); seek(0); return; }
    if (e.key === 'End') { e.preventDefault(); setPlaying(false); seek(timelineTotal()); return; }
    if (!mod && key === 'i') { setAbPoint('a'); return; }
    if (!mod && key === 'o') { setAbPoint('b'); return; }
    if (e.key.indexOf('Arrow') === 0) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      if (e.altKey) return;
      /* ←/→：逐帧；Shift：±10 帧 */
      if (e.key === 'ArrowLeft') { setPlaying(false); seek(curTime - step); }
      else if (e.key === 'ArrowRight') { setPlaying(false); seek(curTime + step); }
      else if (e.key === 'ArrowUp') nudge(0, -step);
      else if (e.key === 'ArrowDown') nudge(0, step);
      return;
    }
  });
  window.addEventListener('keyup', function (e) {
    const key = e.key.toLowerCase();
    soulKeys.delete(key === 'x' ? key : ['z', 'enter'].includes(key) ? 'fire' : e.key);
    if (e.code !== 'AltLeft' || placement?.mode !== 'alt') return;
    e.preventDefault();
    finishPlacement(placementPoint);
  });
  window.addEventListener('blur', () => { soulKeys.clear(); soulPressed.clear(); });

  /* ---------------- 启动 ---------------- */
  initLanguage($('opt-language'), [boneDefinitions, OBJECT_LABELS, RESOURCE_FOLDERS,
    curveLabels, TWQ_PROPS_BONE, TWQ_PROPS_BOARD, timeUnitLabels, MOD_LABELS, LOOP_PATTERN_FIELDS,
    GB_TARGET_LABELS, GB_OFFSET_LABELS, gutterTips], () => {
    syncCanvasFonts();
    delete $('bone-extra').dataset.kind;
    formulaCache.clear();
    $('tl-play').querySelector('span').textContent = playing ? msg('暂停') : msg('播放');
    renderProjectStatus();
    renderSnapList($('snap-list').value);
    renderResources();
    renderAll();
    syncZoomUI();
  });
  syncCanvasFonts();
  const recovered = await load();
  const name = recovered?.name ?? $('export-name').value;
  const recoveryNotice = recovered?.dirty === true ? recoveryMessage(name) : null;
  beginProject(name, recoveryNotice ? null : snapshot(), recoveryNotice);
  if (recovered?.draft) projectFile.archived = { id: name, json: snapshot() };
  renderResources();
  reloadLibrary();
  const stage = $('stage');
  zoom = fitZoom();
  resizeCanvas();
  new ResizeObserver(() => {
    if (!presetsView && autoFit) {
      zoom = fitZoom();
      syncCanvasZoomUI();
    }
    resizeCanvas();
    draw();
  }).observe(stage);

  syncCanvasZoomUI();
  renderAll();
  syncZoomUI();
  await loadDiskLibrary(recovered?.legacy);
  if (recoveryNotice && projectFile.status === recoveryNotice && isDirty(projectFile, snapshot())) notify(recoveryNotice());
  function redrawWithFonts() {
    markerLayout = null;
    draw();
    drawTimeline();
  }
  document.fonts.addEventListener('loadingdone', redrawWithFonts);
  document.fonts.ready.then(redrawWithFonts);

  /* 浏览器回归测试接口 */
  if (!window.__TAURI_INTERNALS__) window.__tlDebug = {
    get state() { return state; },
    get soulPreview() { return soulPreview; },
    get contacts() { return { count: hitCount, touching, last: lastHit, paused: pausedOnHit }; },
    get activeEmissions() { return previewEmissions(curTime, curTime).filter(b => b.emissionRoot != null && boneView(b).active); },
    get sequenceChildren() { return emissionSchedule().bones.filter(b => String(b.id).startsWith('sq_')); },
    get attackChildren() { return emissionSchedule().bones.filter(b => b.attackRoot != null); },
    get soulShots() { return soulShots; },
    confineSoul, isRemoved: id => previewRemoved.has(id),
    get playing() { return playing; },
    rows: twRows,
    metrics: tlMetrics,
    x: tlX,
    sel: function () { return twSel; },
    get lane() { return TL_LANE; },
    get ruler() { return TL_RULER; },
    select: function (key, index) { twSel = { key: key, index: index }; drawTimeline(); },
    open: function (key) { twOpenState[key] = true; drawTimeline(); },
    view: boneView,
    parts: function (bone) {
      const parts = [];
      forEachBonePart(boneView(bone), ({ x, y, angle, length }) => parts.push({ x, y, angle, length }));
      return parts;
    },
    boardView: boardView, playableBoard,
    travel: travel,
    speedAt: speedAt,
    path: tweenPath,
    zoom: function () { return zoom; },
    export: buildExport,
    onlySel: function (v) { tlOnlySel = !!v; $('tl-only-sel').checked = !!v; drawTimeline(); return twRows().length; },
    pick: function (ids, board) {
      selected = new Set(ids || []);
      boardSelected = !!board;
      renderList(); syncInputs(); draw(); drawTimeline();
    },
    seek: function (t) { curTime = t; draw(); drawTimeline(); }
  };
})();
