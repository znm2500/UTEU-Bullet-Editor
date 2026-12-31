// Reflect authored local coordinates before the normal placement rotation.
// Work on copies so two instances can use different mirrors of one preset.
export function presetMirror(flipX, flipY, definitions, findObject = () => null) {
  const sx = flipX ? -1 : 1, sy = flipY ? -1 : 1, turn = sx * sy;
  const cache = new WeakMap();
  const frameKinds = new Set(['emitter', 'parent', 'loop', 'circle', 'solid']);
  const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
  function mapping(kind, key) {
    if (key === 'sequence.spacingX') return [sx, 0];
    if (key === 'sequence.spacingY') return [sy, 0];
    if (key === 'sequence.startAngle') return [turn, flipX ? 180 : 0];
    if (key === 'sequence.angle' || key === 'sequence.sweep') return [turn, 0];
    if (['x', 'hspeed', 'targetX', 'follow_x'].includes(key)) return [sx, 0];
    if (['y', 'vspeed', 'targetY', 'follow_y'].includes(key)) return [sy, 0];
    if (['angle', 'targetAngle', 'phase', 'approach', 'direction'].includes(key)) {
      return [turn, flipX && (key !== 'angle' || !frameKinds.has(kind)) ? 180 : 0];
    }
    if (['rotate', 'ringRotate', 'extraAngle', 'angle_offset', 'follow_angle', 'angleZ', 'rotateZ', 'emissionAngle'].includes(key)) return [turn, 0];
    if (kind === 'solid') {
      if (['angleX', 'rotateX'].includes(key)) return [sy, 0];
      if (['angleY', 'rotateY'].includes(key)) return [sx, 0];
      if (key === 'scaleX') return [sx, 0];
      if (key === 'scaleY') return [sy, 0];
    }
    if (kind === 'bullet' && key === 'scaleY') return [turn, 0];
    if (['pairH', 'pairV'].includes(kind) && ['gapPosition', 'gapCenterOffset'].includes(key)) return [kind === 'pairH' ? sx : sy, 0];
    return [1, 0];
  }
  const value = (kind, key, number, delta = false) => {
    const [sign, offset] = mapping(kind, key);
    return sign * number + (delta ? 0 : offset);
  };
  function expression(kind, key, source, delta = false) {
    if (source === '' || source == null) return source;
    const [sign, offset] = mapping(kind, key);
    if (sign === 1 && (!offset || delta)) return source;
    const inverse = offset ? '(' + sign + ' * (base - ' + offset + '))' : '(' + sign + ' * base)';
    const expr = String(source).replace(/\bbase\b/g, inverse);
    return sign + ' * (' + expr + ')' + (offset && !delta ? ' + ' + offset : '');
  }
  function tracks(kind, list = []) {
    return list.map(track => {
      const t = { ...track };
      for (const key of ['from', 'to']) if (Number.isFinite(t[key])) t[key] = value(kind, t.prop, t[key]);
      return t;
    });
  }
  function pattern(data) {
    if (!data) return data;
    const p = { ...data };
    if (Number.isFinite(p.x)) p.x *= sx;
    if (Number.isFinite(p.y)) p.y *= sy;
    if (Number.isFinite(p.angle)) p.angle *= turn;
    if (Number.isFinite(p.start)) p.start = value('normal', 'angle', p.start);
    if (Number.isFinite(p.sweep)) p.sweep *= turn;
    p.mirrorAngleOffset = flipX ? 180 : 0;
    return p;
  }
  function sequence(kind, data) {
    if (!data) return data;
    return { ...data, spacingX: data.spacingX * sx, spacingY: data.spacingY * sy, angle: data.angle * turn,
      startAngle: value('normal', 'angle', data.startAngle ?? 0), sweep: (data.sweep ?? 360) * turn,
      mirrorAngleOffset: flipX ? 180 : 0,
      rules: data.rules.map(rule => {
        const delta = ['step', 'waveStep', 'sourceStep'].includes(rule.mode);
        const cycle = ['cycle', 'waveCycle', 'sourceCycle'].includes(rule.mode);
        const expr = cycle ? rule.expr.trim().split(/[,，、\s]+/).map(n => value(kind, rule.key, Number(n))).join(', ') :
          rule.mode && rule.mode !== 'formula' ? String(value(kind, rule.key, Number(rule.expr), delta)) :
          expression(kind, rule.key, rule.expr);
        return { ...rule, expr };
      }),
      tweens: data.tweens.map(tw => ({ ...tw, from: expression(kind, tw.prop, tw.from), to: expression(kind, tw.prop, tw.to),
        ...(tw.increments ? { increments: Object.fromEntries(Object.entries(tw.increments).map(([key, rule]) =>
          [key, { ...rule, value: ['from', 'to'].includes(key) ? value(kind, tw.prop, rule.value, true) : rule.value }])) } : {}) })) };
  }
  function reflect(source, partial = false) {
    if (!source || (!flipX && !flipY)) return source;
    if (!partial && cache.has(source)) return cache.get(source);
    const kind = source.kind;
    const b = { ...source };
    if (!partial) {
      cache.set(source, b);
      for (const [key, field] of Object.entries(definitions[kind]?.parameters || {})) {
        if (field.default !== undefined) b[key] ??= field.default;
      }
    }
    for (const [key, number] of Object.entries(b)) if (typeof number === 'number') b[key] = value(kind, key, number);
    if ((flipX && ['left', 'right'].includes(kind)) || (flipY && ['top', 'bottom'].includes(kind))) b.kind = opposite[kind];
    if (source.tws) b.tws = tracks(kind, source.tws);
    if (source.mods) b.mods = source.mods.map(mod => {
      const sign = mapping(kind, mod.prop)[0];
      return { ...mod, mirrorSign: (mod.mirrorSign ?? 1) * sign,
        expr: mod.expr?.replace(/\b[A-Za-z_][A-Za-z0-9_.]*\b/g, key => {
          if (key === 'base') {
            const [s, offset] = mapping(kind, mod.prop);
            return s === 1 && !offset ? key : '(' + s + ' * (base - ' + offset + '))';
          }
          const [s, offset] = mapping(kind, key);
          return s === 1 && !offset ? key : '(' + s + ' * (' + key + ' - ' + offset + '))';
        }) };
    });
    if (source.emitAnchor) b.emitAnchor = { x: source.emitAnchor.x * sx, y: source.emitAnchor.y * sy };
    if (source.parentBinding) {
      const relation = source.parentBinding, pose = relation.pose;
      const parent = findObject(relation.id);
      const offset = mapping(parent?.kind ?? 'parent', 'angle')[1];
      b.parentBinding = { ...relation, pose: { x: pose.x * sx, y: pose.y * sy, angle: pose.angle * turn - offset } };
    }
    if (source.polygonPoints) b.polygonPoints = source.polygonPoints.map(([x, y]) => [x, y * turn]);
    if (kind === 'texture') b.presetImageY = (source.presetImageY ?? 1) * turn;
    if (kind === 'boneWall') {
      const swaps = flipX ? { 1: 2, 2: 1 } : {};
      if (flipY) Object.assign(swaps, { 0: 3, 3: 0 });
      b.side = swaps[b.side] ?? b.side;
    }
    if (['pairH', 'pairV'].includes(kind) && (kind === 'pairH' ? flipX : flipY)) {
      if ('firstLength' in b || 'secondLength' in b) [b.firstLength, b.secondLength] = [b.secondLength, b.firstLength];
      b.tws = b.tws?.map(tw => ({ ...tw, prop: tw.prop === 'firstLength' ? 'secondLength' : tw.prop === 'secondLength' ? 'firstLength' : tw.prop }));
    }
    if (source.loopTemplate) b.loopTemplate = reflect(source.loopTemplate);
    if (source.loopPattern) b.loopPattern = pattern(source.loopPattern);
    if (source.loopExpr) b.loopExpr = Object.fromEntries(Object.entries(source.loopExpr).map(([key, expr]) =>
      [key, expression(key === 'angle' ? 'emitter' : source.loopTemplate?.kind, key, expr)]));
    if (source.repeatEffect) b.repeatEffect = { ...source.repeatEffect,
      loopPattern: pattern(source.repeatEffect.loopPattern),
      loopExpr: source.repeatEffect.loopExpr && Object.fromEntries(Object.entries(source.repeatEffect.loopExpr).map(([key, expr]) =>
        [key, expression(key === 'angle' ? 'emitter' : kind, key, expr)])),
      sequence: sequence(kind, source.repeatEffect.sequence) };
    if (source.repeatEffect) b.presetMirrorAngle = mapping(kind, 'angle')[1];
    if (source.emitOverrides) b.emitOverrides = Object.fromEntries(Object.entries(source.emitOverrides).map(([path, override]) => {
      const mirrored = reflect({ ...override.values, kind: override.kind, tws: override.tws }, true);
      const { kind: mirroredKind, tws, ...values } = mirrored;
      return [path, { ...override, kind: mirroredKind, values, ...(tws ? { tws } : {}) }];
    }));
    return b;
  }
  return reflect;
}
