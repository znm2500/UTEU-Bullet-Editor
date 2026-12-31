import { hasShapes, restoreBoard } from './board.js';
import { msg } from './i18n.js';
import { pointCurveChannel } from './curves.js';

// Resource layout and event numbering match Undertale Engine Ultra (GameMaker 2026).
const ideVersion = '2026.0.0.16';
const version = '1.0.0';
const folder = (kind) => ({ name: 'Turn', path: 'folders/' + kind + '/Battle/Turn.yy' });
const record = (type, name, tag = '') => ({
  ['$' + type]: tag, '%Name': name, name, resourceType: type, resourceVersion: '2.0'
});
const json = obj => JSON.stringify(obj, null, 2) + '\n';

export function suggestName(project) {
  const text = project.trim().replace(/\.(json|gml)$/i, '') || 'wave';
  // Keep non-ASCII names distinct without relying on the machine's locale.
  return Array.from(text, ch => /[A-Za-z0-9_]/.test(ch) ? ch : /[ -]/.test(ch) ? '_' : 'u' + ch.codePointAt(0).toString(16))
    .join('').slice(0, 48);
}

export function resourceNames(stem) {
  if (!/^[A-Za-z0-9_]{1,48}$/.test(stem)) throw new Error(msg('资源名称请使用 1 到 48 个英文字母、数字或下划线'));
  const name = 'uteu_' + stem;
  return { name, script: 'scr_' + name, turn: 'turn_' + name, texture: 'obj_' + name + '_texture' };
}

function turnEvents(script, board, boardCleanup = []) {
  const fields = ['x', 'y', 'up', 'down', 'left', 'right'];
  // A .yy parent reference would force GameMaker to bundle and re-import battle_turn itself.
  // Spawn the project's own battle_turn instead and follow its start and lifetime.
  const prepare = ['start = false;', 'time = 0;', '_uteu_time_accum = 0;', '_uteu_preparing = true;',
    '_uteu_owner = instance_create_depth(0, 0, depth, battle_turn);'];
  const restore = ['_uteu_preparing = false;'];
  for (const key of fields) {
    const field = 'BATTLE_TURN.BOARD_' + key.toUpperCase();
    prepare.push('_uteu_old_' + key + ' = Battle_GetTurnInfo(' + field + ', BATTLE_BOARD.' + key.toUpperCase() + ');',
      'Battle_SetTurnInfo(' + field + ', ' + board[key] + ');');
    restore.push('Battle_SetTurnInfo(' + field + ', _uteu_old_' + key + ');');
  }
  return {
    Create_0: prepare.join('\n'),
    Step_0: [
      'if (!instance_exists(_uteu_owner)) { instance_destroy(); exit; }',
      'if (!_uteu_owner.start) exit;',
      'if (_uteu_preparing) event_user(0);',
      'start = true;',
      '_uteu_time_accum += max(0, global.delta_time_factor);',
      'var _uteu_steps = floor(_uteu_time_accum);',
      '_uteu_time_accum -= _uteu_steps;',
      'for (var _uteu_step = 0; _uteu_step < _uteu_steps; _uteu_step++) {',
      '    if (' + script + '()) time++; else { instance_destroy(); break; }',
      '}'
    ].join('\n'),
    Other_10: restore.join('\n'),
    CleanUp_0: [
      'if (_uteu_preparing && instance_exists(battle)) event_user(0);',
      'if (instance_exists(_uteu_owner)) instance_destroy(_uteu_owner);',
      'if (start && instance_exists(camera)) { with (camera) event_user(0); }',
      ...boardCleanup,
      ...(hasShapes(board) ? [restoreBoard] : []),
      'if (start && instance_exists(battle_board)) battle_board.angle = 0;'
    ].join('\n')
  };
}

function objectResource(name, events) {
  const eventList = Object.keys(events).map(key => {
    const [event, num] = key.split('_');
    return { ...record('GMEvent', '', 'v1'), collisionObjectId: null, eventNum: Number(num),
      eventType: { Create: 0, Step: 3, Other: 7, CleanUp: 12 }[event], isDnD: false };
  });
  return { ...record('GMObject', name), eventList, managed: true, overriddenProperties: [],
    parent: folder('Objects'), parentObjectId: null, persistent: false, physicsAngularDamping: 0.1,
    physicsDensity: 0.5, physicsFriction: 0.2, physicsGroup: 1, physicsKinematic: false,
    physicsLinearDamping: 0.1, physicsObject: false, physicsRestitution: 0.1, physicsSensor: false,
    physicsShape: 1, physicsShapePoints: [], physicsStartAwake: true, properties: [], solid: false,
    spriteId: null, spriteMaskId: null, visible: true };
}

function buildScript(script, { body, total, media, board, boardCleanup = [], curves = [] }) {
  if (!Number.isSafeInteger(total) || total < 1) throw new Error(msg('时间轴长度无效'));
  const cleanup = media.map(({ id, kind }) => {
    const item = '__animora_media[$ "' + id + '"]';
    return '        if (!is_undefined(' + item + ')) ' + (kind === 'audio'
      ? 'audio_stop_sound(' + item + ');' : 'if (instance_exists(' + item + ')) instance_destroy(' + item + ');');
  });
  return [
    '/// @description ' + msg('Undertale Engine Ultra · {total} 帧', { total }),
    ...(curves.length ? ['/// ' + msg('请先从同名 YYMPS 导入动画曲线资产：{names}。',
      { names: curves.map(curve => curve.name).join(', ') })] : []),
    '/// ' + msg('在 battle_turn 子对象的 Step 中使用以下逻辑帧循环，替换原有的 event_inherited()。'),
    '/// if (!variable_instance_exists(id, "_uteu_time_accum")) _uteu_time_accum = 0;',
    '/// _uteu_time_accum += max(0, global.delta_time_factor);',
    '/// var _uteu_steps = floor(_uteu_time_accum);',
    '/// _uteu_time_accum -= _uteu_steps;',
    '/// for (var _uteu_step = 0; _uteu_step < _uteu_steps; _uteu_step++) {',
    '///     if (' + script + '()) event_inherited(); else break;',
    '/// }',
    'function ' + script + '() {',
    '    if (!start) return false;',
    '    if (time >= ' + total + ') {',
    ...cleanup,
    ...boardCleanup.map(line => '        ' + line),
    ...(hasShapes(board) ? ['        ' + restoreBoard] : []),
    '        Battle_EndTurn();',
    '        return false;',
    '    }',
    body.trim().replace(/^(.+)/gm, '    $1'),
    '    return true;',
    '}', ''
  ].join('\n');
}

// Single-frame v2 sprites use the same layer, sequence and rotated rectangle
// format as UTEU's spr_default. The editor and compiler read different PNGs.
function spriteResource(name, sprite, files) {
  const frame = crypto.randomUUID(), layer = crypto.randomUUID();
  const dir = 'sprites/' + name + '/';
  const { width, height, xorigin, yorigin, left, top, right, bottom } = sprite.sprite;
  files[dir + frame + '.png'] = sprite.png;
  files[dir + 'layers/' + frame + '/' + layer + '.png'] = sprite.png;
  const store = (type, frames = []) => {
    const resourceType = 'KeyframeStore<' + type + '>';
    return { ['$' + resourceType]: '', Keyframes: frames, resourceType, resourceVersion: '2.0' };
  };
  const channel = { $SpriteFrameKeyframe: '', Id: { name: frame, path: dir + name + '.yy' },
    resourceType: 'SpriteFrameKeyframe', resourceVersion: '2.0' };
  const key = { '$Keyframe<SpriteFrameKeyframe>': '', Channels: { 0: channel }, Disabled: false,
    id: crypto.randomUUID(), IsCreationKey: false, Key: 0, Length: 1,
    resourceType: 'Keyframe<SpriteFrameKeyframe>', resourceVersion: '2.0', Stretch: false };
  // GameMaker reads track fields in order and expects builtinName immediately after the tag.
  const track = { $GMSpriteFramesTrack: '', builtinName: 0, events: [],
    inheritsTrackColour: true, interpolation: 1, isCreationTrack: false,
    keyframes: store('SpriteFrameKeyframe', [key]), modifiers: [], name: 'frames',
    resourceType: 'GMSpriteFramesTrack', resourceVersion: '2.0', spriteId: null,
    trackColour: 0, tracks: [], traits: 0 };
  const sequence = { ...record('GMSequence', '', 'v1'), autoRecord: true, backdropHeight: 1080,
    backdropImageOpacity: 0.5, backdropImagePath: '', backdropWidth: 1920, backdropXOffset: 0, backdropYOffset: 0,
    events: store('MessageEventKeyframe'), eventStubScript: null, eventToFunction: {}, length: 1,
    lockOrigin: false, moments: store('MomentsEventKeyframe'), playback: 1, playbackSpeed: 15, playbackSpeedType: 0,
    seqHeight: height, seqWidth: width, showBackdrop: true, showBackdropImage: false, timeUnits: 1,
    tracks: [track], visibleRange: null, volume: 1, xorigin, yorigin };
  return { ...record('GMSprite', name, 'v2'), width, height, sequence, origin: 4,
    bboxMode: 2, bbox_left: left, bbox_right: right, bbox_top: top, bbox_bottom: bottom,
    collisionKind: 5, collisionTolerance: 0, DynamicTexturePage: false, edgeFiltering: false, For3D: false,
    frames: [record('GMSpriteFrame', frame, 'v1')], gridX: 0, gridY: 0, HTile: false, VTile: false,
    layers: [{ ...record('GMImageLayer', layer), blendMode: 0, displayName: 'default', isLocked: false,
      opacity: 100, visible: true }], nineSlice: null, parent: { name: 'Sprites', path: 'folders/Sprites.yy' },
    preMultiplyAlpha: false, swatchColours: null, swfPrecision: 2.525, type: 0,
    textureGroupId: { name: 'Default', path: 'texturegroups/Default' } };
}

function animationCurveResource(curve) {
  const channel = pointCurveChannel(curve);
  // The native reader expects fields in the same order as GameMaker's writer.
  return { $GMAnimCurve: '', '%Name': curve.name, channels: [
    { $GMAnimCurveChannel: '', '%Name': 'curve', colour: 4293982463, name: 'curve',
      points: channel.points.map(({ th0, th1, tv0, tv1, x, y }) => ({ th0, th1, tv0, tv1, x, y })),
      resourceType: 'GMAnimCurveChannel', resourceVersion: '2.0', visible: true }
  ], function: channel.function, name: curve.name, parent: folder('Animation Curves'),
  resourceType: 'GMAnimCurve', resourceVersion: '2.0' };
}

export function createPackage(stem, scene, includeTurn, sprites = []) {
  const { name, script, turn, texture } = resourceNames(stem);
  const source = buildScript(script, scene);
  const files = {};
  const resources = [];
  const folders = new Map();
  function add(kind, asset, data, events) {
    const dir = kind + '/' + asset + '/';
    const path = dir + asset + '.yy';
    resources.push({ id: { name: asset, path } });
    const { name: label, path: folderPath } = data.parent;
    folders.set(folderPath, { ...record('GMFolder', label), folderPath });
    files[path] = json(data);
    for (const [key, code] of Object.entries(events)) files[dir + key + '.gml'] = code.trimEnd() + '\n';
  }
  add('scripts', script, { ...record('GMScript', script, 'v1'), isCompatibility: false, isDnD: false,
    parent: folder('Scripts') }, { [script]: source });
  if (includeTurn) {
    const events = turnEvents(script, scene.board, scene.boardCleanup);
    add('objects', turn, objectResource(turn, events), events);
  }
  if (scene.media.some(m => m.kind === 'texture')) add('objects', texture, objectResource(texture, {}), {});
  for (const sprite of sprites) add('sprites', sprite.name, spriteResource(sprite.name, sprite, files), {});
  for (const curve of scene.curves || []) add('animcurves', curve.name, animationCurveResource(curve), {});
  files['metadata.json'] = json({ package_id: name, display_name: name, version, package_type: 'asset', ide_version: ideVersion });
  files[name + '.yyp'] = json({ ...record('GMProject', name, 'v1'),
    AudioGroups: [{ ...record('GMAudioGroup', 'audiogroup_default', 'v1'), exportDir: '', targets: -1 }],
    configs: { children: [], name: 'Default' }, defaultScriptType: 1, Folders: [...folders.values()],
    ForcedPrefabProjectReferences: [], IncludedFiles: [], isEcma: false, LibraryEmitters: [],
    MetaData: { IDEVersion: ideVersion, PackageType: 'Asset', PackageName: name, PackageID: name,
      PackagePublisher: 'UTEU', PackageVersion: version },
    resources, RoomOrderNodes: [], templateType: null,
    TextureGroups: [{ ...record('GMTextureGroup', 'Default'), autocrop: true, border: 2, compressFormat: 'bz2',
      customOptions: '', directory: '', groupParent: null, isScaled: true, loadType: 'default', mipsToGenerate: 0, targets: -1 }]
  });
  files[name + '.resource_order'] = json({ FolderOrderSettings: [],
    ResourceOrderSettings: resources.map(({ id }, order) => ({ ...id, order })) });
  return { name, files, source, script };
}
