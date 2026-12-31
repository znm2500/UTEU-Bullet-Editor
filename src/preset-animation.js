// Runtime samplers live outside project data, so saving, undo and cloning remain plain data.
export function presetAnimationTools(api) {
  const samplers = new WeakMap(), aliases = new WeakMap();
  let cache = new WeakMap(), valueCache = new WeakMap(), speedCache = new WeakMap();
  const sharedSpeeds = new Map();
  const preset = host => host?.kind === 'presetInstance' ? api.find(host.presetId) : api.owner(host);
  const definitions = host => preset(host)?.customParameters || [];
  const props = (host, defined = definitions(host)) => {
    const result = defined.map(p => ['param.' + p.key, p.label]);
    for (const track of [...host.tws || [], ...host.mods || []]) {
      if (/^param[.][A-Za-z][A-Za-z0-9_]{0,39}$/.test(track.prop) && !result.some(([key]) => key === track.prop)) {
        result.push([track.prop, track.prop + api.message('（已失效）')]);
      }
    }
    return result;
  };
  const variables = host => definitions(host).flatMap(p => ['param.' + p.key, p.key]);
  const key = (host, name) => definitions(host).find(p => 'param.' + p.key === name ||
    p.key === name && !api.builtin(name))?.key;
  const animated = host => [...host.tws || [], ...host.mods || []].some(t => t.prop?.startsWith('param.'));

  function values(host, time) {
    let cached = valueCache.get(host);
    if (cached?.time === time) return cached;
    const preset = api.find(host.presetId);
    const base = api.values(preset, host.presetValues);
    const result = {}, pending = new Set();
    const read = name => {
      const parameter = definitions(host).find(p => p.key === name);
      if (!parameter) return 0;
      if (Object.hasOwn(result, name)) return result[name];
      if (pending.has(name)) throw Error(api.message('预设属性调制存在循环引用：') + name);
      pending.add(name);
      try {
        const dt = Math.max(0, time - host.time);
        let value = api.tween(host, 'param.' + name, dt) + api.offset(host, 'param.' + name, dt);
        if (!Number.isFinite(value)) throw Error(api.message('自定义属性值无效。'));
        if (parameter.integer) value = Math.round(value);
        value = Math.max(parameter.min ?? -Infinity, Math.min(parameter.max ?? Infinity, value));
        if (parameter.integer) value = Math.max(Math.ceil(parameter.min ?? -Infinity), Math.min(Math.floor(parameter.max ?? Infinity), value));
        return result[name] = value;
      } finally { pending.delete(name); }
    };
    cached = { time, base, result, read, pending };
    valueCache.set(host, cached);
    return cached;
  }
  function evaluate(host, time) {
    const context = values(host, time);
    for (const p of definitions(host)) context.read(p.key);
    return context.result;
  }
  function validate(host) {
    const edges = new Map(definitions(host).map(p => [p.key, []]));
    for (const track of [...host.tws || [], ...host.mods || []]) {
      if (track.prop?.startsWith('param.') && !key(host, track.prop)) throw Error(api.message('属性已不存在') + '：' + track.prop);
    }
    for (const mod of host.mods || []) {
      if (mod.kind !== 'formula') continue;
      const ast = api.parse(mod.expr, host);
      if (ast.err) throw Error(ast.err);
      const target = mod.prop.startsWith('param.') ? key(host, mod.prop) : null;
      if (!target) continue;
      const visit = node => {
        if (node.t === 'var' && key(host, node.name)) edges.get(target).push(key(host, node.name));
        if (node.a) visit(node.a);
        if (node.b) visit(node.b);
        for (const arg of node.args || []) visit(arg);
      };
      visit(ast.ast);
    }
    const done = new Set(), path = new Set();
    const visit = name => {
      if (path.has(name)) throw Error(api.message('预设属性调制存在循环引用：') + [...path, name].join(' → '));
      if (done.has(name)) return;
      path.add(name);
      for (const other of edges.get(name) || []) visit(other);
      path.delete(name); done.add(name);
    };
    for (const name of edges.keys()) visit(name);
  }
  const origin = host => aliases.get(host) || host;
  function register(host, sample, error) {
    samplers.set(host, { sample, error });
    return host;
  }
  function transform(target, source, apply) {
    if (target === source || !samplers.has(origin(source))) return target;
    const sampler = samplers.get(origin(source));
    return register(target, time => apply(at(source, time)), sampler.error);
  }
  function at(host, time) {
    host = origin(host);
    const sampler = samplers.get(host);
    if (!sampler) return host;
    const cached = cache.get(host);
    if (cached?.time === time) return cached.host;
    try {
      const sampled = sampler.sample(time);
      const copy = { ...host };
      // Spawn time, lifespan and repeat topology are fixed at creation. Geometry and tracks are live.
      for (const prop of [...api.fields(host), 'gap', 'gapCenterOffset', 'emissionAngle', 'tws', 'mods', 'templateMotion']) {
        if (Object.hasOwn(sampled, prop)) copy[prop] = sampled[prop];
        else delete copy[prop];
      }
      if (copy.templateMotion && host.templateMotion && samplers.has(origin(host.templateMotion.host))) {
        copy.templateMotion = { ...copy.templateMotion, host: host.templateMotion.host };
      }
      cache.set(host, { time, host: copy });
      aliases.set(copy, host);
      return copy;
    } catch (error) {
      sampler.error?.(error);
      return host;
    }
  }
  function integral(host, prop, first, last, includeMods) {
    host = origin(host);
    let tracks = speedCache.get(host);
    if (!tracks) speedCache.set(host, tracks = new Map());
    const key = prop + ':' + includeMods;
    // Animated presets share their absolute clock. Ordinary velocity resumes
    // after a position tween, so start exactly there and preserve summation order.
    const live = samplers.has(host);
    const start = live ? 0 : first;
    let track = tracks.get(key);
    if (track?.start !== start) {
      // Batches often reuse the very same velocity curve. Only canonicalize
      // plain, deterministic tracks once, and bound retention for unique ones.
      const signature = live ? null : api.speedKey?.(host, prop, start, includeMods);
      track = signature && sharedSpeeds.get(signature);
      if (!track) {
        track = { start, checkpoints: [0], frame: 0, distance: 0 };
        if (signature && sharedSpeeds.size < 256) sharedSpeeds.set(signature, track);
      }
      tracks.set(key, track);
    }
    // Retain one prefix per 64 frames plus the current cursor. Forward playback
    // samples each new step once. Revisiting a block needs at most 63 full steps.
    const stride = 64;
    const sum = time => {
      const elapsed = time - start;
      const frame = Math.floor(Math.max(0, elapsed));
      const block = Math.min(Math.floor(frame / stride), track.checkpoints.length - 1);
      if (track.frame > frame || track.frame < block * stride) {
        track.frame = block * stride;
        track.distance = track.checkpoints[block];
      }
      while (track.frame < frame) {
        track.distance += api.speed(host, prop, start + track.frame, includeMods);
        track.frame++;
        if (track.frame % stride === 0) track.checkpoints[track.frame / stride] = track.distance;
      }
      return elapsed === frame ? track.distance : track.distance +
        (elapsed - frame) * api.speed(host, prop, start + frame, includeMods);
    };
    const before = first === start ? 0 : sum(first);
    return sum(last) - before;
  }
  function reset() {
    cache = new WeakMap(); valueCache = new WeakMap(); speedCache = new WeakMap();
    sharedSpeeds.clear();
  }
  return { preset, definitions, props, variables, key, animated, values, evaluate, validate, register, transform, at, origin, integral, reset,
    reading: host => !!valueCache.get(host)?.pending.size, has: host => samplers.has(origin(host)) };
}
