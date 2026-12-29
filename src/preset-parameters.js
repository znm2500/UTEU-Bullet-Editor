import { msg } from './i18n.js';

const ownObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const reserved = new Set(('base i n t time w j pi e scale board __proto__ constructor prototype ' +
  'sin cos tan abs min max clamp floor ceil round sqrt pow lerp sign random random_range irandom irandom_range choose').split(' '));
const numericContext = ['base', 'i', 'n', 'pi', 'e'];
const sequenceContext = ['i', 'n', 'w', 'j', 'base', 'time', 'pi', 'e',
  'board.x', 'board.y', 'board.up', 'board.down', 'board.left', 'board.right'];
const get = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
function set(object, path, value) {
  const keys = path.split('.'), last = keys.pop();
  keys.reduce((value, key) => value[key], object)[last] = value;
}

// Only enumerated, editable fields can be addressed; formulas use the editor's restricted parser.
export function presetParameterTools(api) {
  function fields(bone) {
    const result = new Map();
    const parameters = api.fields(bone);
    for (const [key, field] of Object.entries(parameters)) {
      if (field.editable === false || ['presetId', 'follow_target'].includes(key) ||
          !['number', 'integer', 'boolean'].includes(field.type)) continue;
      result.set(key, { ...field, label: field.label || key });
    }
    if (['pairH', 'pairV'].includes(bone.kind) && bone.gapLocked !== false) {
      result.set('gapCenterOffset', { type: 'number', default: 0, label: msg('间隙位置偏移') });
    }
    const numeric = (object, prefix, label, allowed) => {
      for (const [key, value] of Object.entries(object || {})) {
        if (!allowed.includes(key) || !Number.isFinite(value)) continue;
        result.set(prefix + key, { label: label + ' · ' + key, type: 'number',
          ...(['count','waves','interval','columns','spawnStep','tweenStep','loopCount','delay','dur','fadein','fadeout'].includes(key)
            ? { type: 'integer', minimum: ['count','waves','interval','columns','loopCount'].includes(key) ? 1 : 0,
              maximum: ['count','waves','loopCount'].includes(key) ? 5000 : 60000 } : {}) });
      }
    };
    const expression = (path, label, runtime) => result.set(path, { type: 'expression', label, runtime });
    for (const [i, tween] of (bone.tws || []).entries()) {
      numeric(tween, 'tws.' + i + '.', msg('缓动') + ' ' + (i + 1) + ' (' + tween.prop + ')', ['from','to','delay','dur']);
      if (result.has('tws.' + i + '.dur')) result.get('tws.' + i + '.dur').minimum = 1;
    }
    for (const [i, mod] of (bone.mods || []).entries()) {
      const label = msg('调制') + ' ' + (i + 1) + ' (' + mod.prop + ')';
      numeric(mod, 'mods.' + i + '.', label, ['weight','delay','dur','fadein','fadeout','min','max',
        'shake_distance','shake_speed','shake_decrease','dist','interval','smooth']);
      if (mod.kind === 'formula') expression('mods.' + i + '.expr', label + ' · ' + msg('公式'), 'modifier');
    }
    const repeat = bone.repeatEffect;
    const loop = repeat || (bone.kind === 'loop' ? bone : null);
    if (loop) {
      const prefix = repeat ? 'repeatEffect.' : '';
      numeric(loop, prefix, msg('重复'), ['loopCount']);
      numeric(loop.loopPattern, prefix + 'loopPattern.', msg('排列'), ['x','y','angle','columns','radius','start','sweep']);
      for (const key of Object.keys(loop.loopExpr || {})) {
        expression(prefix + 'loopExpr.' + key, msg('重复公式') + ' · ' + key, numericContext);
      }
      const sequence = loop.sequence;
      if (sequence) {
        numeric(sequence, prefix + 'sequence.', msg('编排'), ['count','waves','interval','spacingX','spacingY','angle',
          'columns','radius','startAngle','sweep','spawnStep','tweenStep']);
        for (const [i, rule] of (sequence.rules || []).entries()) {
          if (rule.mode === 'formula' || !rule.mode) expression(prefix + 'sequence.rules.' + i + '.expr',
            msg('编排公式') + ' ' + (i + 1) + ' (' + rule.key + ')', sequenceContext);
        }
        for (const [i, tween] of (sequence.tweens || []).entries()) {
          for (const key of ['from','to','delay','dur']) if (tween[key] !== '') {
            expression(prefix + 'sequence.tweens.' + i + '.' + key, msg('编排缓动') + ' ' + (i + 1) + ' · ' + key, sequenceContext);
          }
        }
      }
    }
    return result;
  }

  function definitions(raw = []) {
    if (!Array.isArray(raw) || raw.length > 64) throw Error(msg('自定义属性格式无效。'));
    const keys = new Set();
    return raw.map(item => {
      if (!ownObject(item) || typeof item.key !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(item.key) ||
          reserved.has(item.key) || keys.has(item.key) || typeof item.label !== 'string' || !item.label.trim() ||
          item.label.length > 60 || !Number.isFinite(item.default) ||
          ['min','max'].some(k => item[k] != null && !Number.isFinite(item[k])) ||
          item.integer !== undefined && typeof item.integer !== 'boolean') throw Error(msg('属性标识须唯一，使用英文字母、数字和下划线，且不能使用保留变量。'));
      const min = item.min ?? -Infinity, max = item.max ?? Infinity;
      if (min > max || item.default < min || item.default > max || item.integer &&
          (!Number.isSafeInteger(item.default) || Math.ceil(min) > Math.floor(max))) {
        throw Error(item.label + msg(' 的默认值或范围无效。'));
      }
      keys.add(item.key);
      return { key: item.key, label: item.label.trim(), default: item.default,
        ...(item.min != null ? { min: item.min } : {}), ...(item.max != null ? { max: item.max } : {}), integer: !!item.integer };
    });
  }

  function values(preset, overrides = {}) {
    if (!ownObject(overrides) || Object.keys(overrides).length > 64 ||
        Object.values(overrides).some(value => !Number.isFinite(value))) throw Error(msg('自定义属性值无效。'));
    return Object.fromEntries(definitions(preset.customParameters).map(p => {
      let value = Object.hasOwn(overrides, p.key) ? overrides[p.key] : p.default;
      if (p.integer) value = Math.round(value);
      value = Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, value));
      if (p.integer) value = Math.max(Math.ceil(p.min ?? -Infinity), Math.min(Math.floor(p.max ?? Infinity), value));
      return [p.key, value];
    }));
  }

  function sparseValues(preset, overrides) {
    const normalized = values(preset, overrides);
    return Object.fromEntries(definitions(preset.customParameters).filter(p =>
      Object.hasOwn(overrides, p.key) && normalized[p.key] !== p.default).map(p => [p.key, normalized[p.key]]));
  }

  function parse(expr, keys, field) {
    return field.runtime === 'modifier' ? api.parseModifier(expr, keys) : api.parse(expr, [...keys, ...(field.runtime || numericContext)]);
  }

  function bindingData(preset) {
    const raw = preset.parameterBindings ?? [];
    if (!Array.isArray(raw) || raw.length > 512) throw Error(msg('属性关联格式无效。'));
    return raw.map(binding => {
      if (!ownObject(binding) || !(binding.objectId === '*' || Number.isSafeInteger(binding.objectId) && binding.objectId > 0) ||
          typeof binding.path !== 'string' || binding.path.length > 128 ||
          typeof binding.expr !== 'string' || binding.expr.length > 512) throw Error(msg('属性关联格式无效。'));
      return { objectId: binding.objectId, path: binding.path, expr: binding.expr.trim() };
    });
  }

  function bindings(preset) {
    const keys = definitions(preset.customParameters).flatMap(p => [p.key, 'param.' + p.key]);
    const occupied = new Set();
    return bindingData(preset).map(binding => {
      const targets = preset.bones.filter(b => binding.objectId === '*' || b.id === binding.objectId)
        .map(b => [b, fields(b).get(binding.path)]).filter(([, field]) => field);
      if (!targets.length) throw Error(msg('关联的对象或属性已不存在。'));
      for (const [bone, field] of targets) {
        const identity = bone.id + ':' + binding.path;
        if (occupied.has(identity)) throw Error(msg('同一属性不能重复关联。'));
        occupied.add(identity);
        parse(binding.expr, keys, field);
      }
      return binding;
    });
  }

  function replaceTracks(preset, bone, key, next) {
    for (const binding of preset.parameterBindings || []) {
      if (binding.objectId !== '*' && binding.objectId !== bone.id || !binding.path.startsWith(key + '.')) continue;
      const [, index, field] = binding.path.split('.');
      if (!/^\d+$/.test(index) || !bone[key]?.[index]) continue;
      const moved = next.indexOf(bone[key][index]);
      if (moved === Number(index)) continue;
      // A wildcard depends on the same path across objects and their shared i/n order.
      // Leave a repairable binding if its original track was replaced or the paths diverge.
      const replacement = moved < 0 || binding.objectId === '*' ? 'missing' : moved;
      binding.path = [key, replacement, field].join('.');
    }
  }

  function prepare(preset) {
    const rules = bindings(preset);
    const keys = definitions(preset.customParameters).flatMap(p => [p.key, 'param.' + p.key]);
    const tables = new Map(preset.bones.map(bone => [bone, fields(bone)]));
    const tasks = [...rules.filter(b => !b.path.includes('.')), ...rules.filter(b => b.path.includes('.'))].map(binding => ({
      binding, targets: preset.bones.filter(b => (binding.objectId === '*' || b.id === binding.objectId) && tables.get(b).has(binding.path))
        .map(original => ({ original, field: tables.get(original).get(binding.path),
          ast: parse(binding.expr, keys, tables.get(original).get(binding.path)) }))
    }));
    return { tasks, parsed: new Set() };
  }
  function compile(preset) {
    const prepared = prepare(preset);
    return overrides => resolve(preset, overrides, prepared);
  }
  function resolve(preset, overrides = {}, prepared = prepare(preset)) {
    const parameters = values(preset, overrides);
    const variables = Object.keys(parameters).flatMap(key => [key, 'param.' + key]);
    const substitute = (expr, runtime) => expr.replace(/(?:[0-9]+(?:[.][0-9]*)?|[.][0-9]+)(?:e[+-]?[0-9]+)?|[A-Za-z_][A-Za-z0-9_.]*/gi, name => {
      const key = name.startsWith('param.') ? name.slice(6) : name;
      return Object.hasOwn(parameters, key) && (name.startsWith('param.') || !runtime || !api.builtin(name)) ? '(' + parameters[key] + ')' : name;
    });
    const copies = new Map();
    const copy = bone => {
      if (!copies.has(bone.id)) copies.set(bone.id, structuredClone(bone));
      return copies.get(bone.id);
    };
    // Shift authored tween tracks with base properties before setting explicit endpoints.
    for (const { binding, targets } of prepared.tasks) {
      for (const [i, { original, field, ast }] of targets.entries()) {
        const bone = copy(original);
        const base = get(original, binding.path) ?? field.default ?? 0;
        const context = { ...parameters, ...Object.fromEntries(Object.entries(parameters).map(([key, value]) => ['param.' + key, value])), pi: Math.PI, e: Math.E, i, n: targets.length, base: Number(base) };
        if (field.type === 'expression') {
          // Runtime t/i/base stay in the formula; only custom parameter tokens are substituted.
          const expr = substitute(binding.expr, field.runtime === 'modifier');
          set(bone, binding.path, expr);
        } else {
          let value = api.evaluate(ast, { strictDivision: true, random: api.random(original.id, i, binding.path), var: name => context[name] });
          if (field.type === 'integer' || field.options) value = Math.round(value);
          if (!Number.isFinite(value) || field.type === 'integer' && !Number.isSafeInteger(value) ||
              value < (field.minimum ?? -Infinity) || value > (field.maximum ?? Infinity) ||
              field.options && !Object.hasOwn(field.options, value)) throw Error(field.label + msg(' 的关联结果无效。'));
          if (field.type === 'boolean') value = !!value;
          if (!binding.path.includes('.') && (bone.tws || []).some(t => t.prop === binding.path)) {
            api.shift(bone, binding.path, Number(value) - Number(base));
          }
          set(bone, binding.path, value);
        }
      }
    }
    // Modifiers authored inside the preset can read its properties directly.
    for (const original of preset.bones) {
      const bone = copies.get(original.id) || original;
      for (const [index, mod] of (bone.mods || []).entries()) {
        if (mod.kind !== 'formula') continue;
        const expr = substitute(mod.expr, true);
        if (expr === mod.expr) continue;
        if (!prepared.parsed.has(mod.expr)) { api.parseModifier(mod.expr, variables); prepared.parsed.add(mod.expr); }
        copy(original).mods[index].expr = expr;
      }
    }
    const result = preset.bones.map(bone => copies.get(bone.id) || bone);
    for (const bone of copies.values()) api.validate(bone);
    return result;
  }

  return { fields, definitions, values, sparseValues, bindingData, bindings, replaceTracks, compile, resolve };
}
