import { hasShapes, restoreBoard } from './board.js';
import { msg } from './i18n.js';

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

function turnEvents(script, board) {
  const fields = ['x', 'y', 'up', 'down', 'left', 'right'];
  // A .yy parent reference would force GameMaker to bundle and re-import battle_turn itself.
  // Spawn the project's own battle_turn instead and follow its start and lifetime.
  const prepare = ['start = false;', 'time = 0;', '_uteu_preparing = true;',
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
      'if (' + script + '()) time++; else instance_destroy();'
    ].join('\n'),
    Other_10: restore.join('\n'),
    CleanUp_0: [
      'if (_uteu_preparing && instance_exists(battle)) event_user(0);',
      'if (instance_exists(_uteu_owner)) instance_destroy(_uteu_owner);',
      'if (start && instance_exists(camera)) { with (camera) event_user(0); }',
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

function buildScript(script, { body, total, media, board }) {
  if (!Number.isSafeInteger(total) || total < 1) throw new Error(msg('时间轴长度无效'));
  const cleanup = media.map(({ id, kind }) => {
    const item = '__animora_media[$ "' + id + '"]';
    return '        if (!is_undefined(' + item + ')) ' + (kind === 'audio'
      ? 'audio_stop_sound(' + item + ');' : 'if (instance_exists(' + item + ')) instance_destroy(' + item + ');');
  });
  return [
    '/// @description Undertale Engine Ultra · ' + total + ' 帧',
    '/// 在 battle_turn 子对象的 Step 中使用以下语句，替换原有的 event_inherited()。',
    '/// if (' + script + '()) event_inherited();',
    'function ' + script + '() {',
    '    if (!start) return false;',
    '    if (time >= ' + total + ') {',
    ...cleanup,
    ...(hasShapes(board) ? ['        ' + restoreBoard] : []),
    '        Battle_EndTurn();',
    '        return false;',
    '    }',
    body.trim().replace(/^(.+)/gm, '    $1'),
    '    return true;',
    '}', ''
  ].join('\n');
}

export function createPackage(stem, scene, includeTurn) {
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
    const events = turnEvents(script, scene.board);
    add('objects', turn, objectResource(turn, events), events);
  }
  if (scene.media.some(m => m.kind === 'texture')) add('objects', texture, objectResource(texture, {}), {});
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
