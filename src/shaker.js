// UTEU objects/shaker/Step_0 takes a sample, then skips shake_speed steps.
// Its alternating mode subtracts the decay BEFORE each negative excursion.
export function shakerFrames(mod) {
  const { shake_distance: distance, shake_decrease: decay, shake_speed: wait } = mod;
  if (!distance) return 0;
  if (!decay) return Infinity;
  const count = Math.ceil(distance / decay);
  // A random sample that exhausts the amplitude is the last active Step.
  return mod.shake_random ? (count - 1) * (wait + 1) + 1 : (2 * count - 1) * (wait + 1);
}

// Evaluate by frame so scrubbing backward gives the same offsets as playing.
export function shakerOffset(mod, local, sample) {
  if (local < 0 || local >= shakerFrames(mod)) return 0;
  const index = Math.floor(local / (mod.shake_speed + 1));
  const steps = mod.shake_random ? index : Math.ceil(index / 2);
  const amplitude = Math.max(0, mod.shake_distance - steps * mod.shake_decrease);
  return amplitude * (mod.shake_random ? sample(index) : index % 2 ? -1 : 1);
}

// Add to the animated base instead of letting an instance overwrite it. Keep
// the random sample in a turn variable so it survives between logical frames.
export function shakerGml(mod, tag, dt, dest, number) {
  const duration = shakerFrames(mod);
  if (!duration) return [];
  const local = tag + '_local', index = tag + '_index', amplitude = tag + '_amp';
  const steps = mod.shake_random ? index : 'ceil(' + index + ' / 2)';
  const lines = [
    'var ' + local + ' = ' + dt + ' - ' + mod.delay + ';',
    'if (' + local + ' >= 0' + (Number.isFinite(duration) ? ' && ' + local + ' < ' + number(duration) : '') + ') {',
    '  var ' + index + ' = floor(' + local + ' / ' + (mod.shake_speed + 1) + ');',
    '  var ' + amplitude + ' = max(0, ' + number(mod.shake_distance) + ' - ' + steps + ' * ' + number(mod.shake_decrease) + ');'
  ];
  if (mod.shake_random) {
    lines.push('  if (' + tag + '_i != ' + index + ') {',
      '    ' + tag + '_i = ' + index + ';',
      '    ' + tag + '_t = random_range(-' + amplitude + ', ' + amplitude + ');',
      '  }', '  ' + dest + ' += ' + tag + '_t;');
  } else {
    lines.push('  ' + dest + ' += (' + index + ' % 2 == 0 ? ' + amplitude + ' : -' + amplitude + ');');
  }
  return [...lines, '}'];
}
