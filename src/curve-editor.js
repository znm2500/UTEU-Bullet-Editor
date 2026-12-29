import { msg } from './i18n.js';
import { curveData, curveTypes, nativeCurves, curveLabels, directions, isCustom,
  BEZ_PRESETS, bezControls, bezCoord, pointSegments, twEaseValue } from './curves.js';

const $ = id => document.getElementById(id);
const clamp = (n, a, b) => Math.max(a, Math.min(n, b));
const round = n => Math.round(n * 1000) / 1000;
const percent = n => Math.round(n * 1000) / 10 + '%';
const handles = tw => tw.type === 'POINTS' ? tw.points :
  tw.type === 'CUSTOM' ? bezControls(tw.bez) : [];

function bounds(tw) {
  let low = -0.25, high = 1.25;
  const expand = v => { low = Math.min(low, v); high = Math.max(high, v); };
  if (isCustom(tw.type)) {
    for (const [, v] of handles(tw)) expand(v);
  } else {
    for (let i = 1; i < 64; i++) expand(twEaseValue(tw, i / 64));
  }
  return { low, high };
}

function curvePath(tw, x, y, steps) {
  const point = (t, v) => round(x(t)) + ' ' + round(y(v));
  let path = 'M' + point(0, 0);
  if (tw.type === 'CUSTOM') {
    const { bez } = tw, [a, b, c, d] = bez;
    if (!bez.length) return path + 'L' + point(1, 1);
    if (bez.length === 2) return path + 'Q' + point(a, b) + ' ' + point(1, 1);
    if (bez.length === 4) return path + 'C' + point(a, b) + ' ' + point(c, d) + ' ' + point(1, 1);
    // SVG has no higher-degree command. Sample in parameter space so even
    // nearly vertical portions are represented without an inverse X search.
    const work = new Float64Array(bez.length / 2 + 2);
    for (let i = 1; i <= steps; i++) {
      path += 'L' + point(bezCoord(bez, 0, i / steps, work), bezCoord(bez, 1, i / steps, work));
    }
    return path;
  }
  if (tw.type === 'POINTS') {
    for (const s of pointSegments(tw)) {
      path += tw.smooth ? 'C' + point(s.x + s.width / 3, s.y + s.c / 3) + ' ' +
        point(s.end - s.width / 3, s.to - s.d / 3) + ' ' + point(s.end, s.to) : 'L' + point(s.end, s.to);
    }
    return path;
  }
  for (let i = 1; i <= steps; i++) path += 'L' + point(i / steps, twEaseValue(tw, i / steps));
  return path;
}

// The timeline redraws during playback. Rebuild its paths only on edits or zoom.
const timelinePaths = new WeakMap();
export function drawCurveClip(ctx, tw, left, top, width, height, color) {
  let saved = timelinePaths.get(tw);
  if (!saved || saved.width !== width || saved.height !== height || saved.type !== tw.type ||
      saved.ease !== tw.ease || saved.bez !== tw.bez || saved.points !== tw.points || saved.smooth !== tw.smooth) {
    const { low, high } = bounds(tw);
    const path = curvePath(tw, t => t * width, v => 2 + (height - 4) * (high - v) / (high - low), 72);
    saved = { ...tw, width, height, path: new Path2D(path) };
    timelinePaths.set(tw, saved);
  }
  ctx.save();
  ctx.translate(left, top);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke(saved.path);
  ctx.restore();
}

export function curveButton(tw) {
  const { low, high } = bounds(tw);
  const path = curvePath(tw, t => 2 + 62 * t, v => 2 + 22 * (high - v) / (high - low), 48);
  return '<button class="mini curve-edit' + (tw.type === 'CUSTOM' ? ' twq-bez' : '') + '" type="button">' +
    '<svg aria-hidden="true" viewBox="0 0 66 26"><path fill="none" stroke="currentColor" stroke-width="2" d="' +
    path + '"/></svg>' + msg(tw.type === 'CUSTOM' ? '编辑贝塞尔' : '编辑曲线') + '</button>';
}

// Work on a private draft. A single Apply commits it to the queue or its parent dialog.
export function editCurve(source, options) {
  const dialog = $('tw-pop'), graph = $('bez-preview'), fields = $('tw-pop-fields');
  const type = $('tw-pop-type'), ease = $('tw-pop-ease'), preset = $('bez-preset');
  const index = $('curve-index'), mode = $('curve-mode'), seek = $('curve-seek');
  const bezFields = $('tw-pop-bez');
  let bezInputs = [];
  const pointInputs = [$('curve-x'), $('curve-y')];
  const marker = $('curve-marker'), play = $('curve-play'), motion = $('curve-motion');
  const tw = { type: source.type, ease: source.ease, ...curveData(source) };
  const allowed = () => options.canCustomize($('tw-pop-prop')?.value);
  let selected = 0, visibleRow, drag, scale, frame;
  const x = t => 56 + 440 * t;
  const y = v => 18 + 270 * (scale.high - v) / (scale.high - scale.low);
  $('tw-pop-title').textContent = options.title;
  fields.hidden = !options.fields;
  fields.innerHTML = options.fields || '';
  $('tw-pop-del').hidden = !options.remove;
  ease.replaceChildren(...directions.map(k => new Option(curveLabels[k], k)));
  preset.replaceChildren(new Option(msg('选择预设'), ''),
    ...BEZ_PRESETS.map(([label], i) => new Option(msg(label), i)));
  seek.value = 0;

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    play.textContent = msg('播放');
  }
  const position = v => 100 * (v - scale.low) / (scale.high - scale.low) + '%';
  function sample() {
    const t = seek.valueAsNumber / 1000, value = twEaseValue(tw, t);
    const cx = x(t), cy = y(value);
    marker.firstElementChild.setAttribute('d', 'M' + cx + ' 288V18');
    marker.lastElementChild.setAttribute('cx', cx);
    marker.lastElementChild.setAttribute('cy', cy);
    motion.lastElementChild.style.left = position(value);
    const actual = options.sample?.(t, value);
    $('curve-sample').textContent = actual ?? percent(t) + ' → ' + percent(value);
  }
  play.onclick = () => {
    if (frame) return stop();
    const start = seek.valueAsNumber === 1000 ? 0 : seek.valueAsNumber;
    const then = performance.now(), seconds = options.duration?.() ?? 2;
    const tick = now => {
      seek.value = start + (now - then) / seconds;
      sample();
      if (seek.valueAsNumber >= 1000) stop();
      else frame = requestAnimationFrame(tick);
    };
    play.textContent = msg('暂停');
    frame = requestAnimationFrame(tick);
  };
  seek.oninput = () => { stop(); sample(); };

  function paintGrid() {
    motion.firstElementChild.style.left = position(0);
    motion.firstElementChild.style.width = 100 / (scale.high - scale.low) + '%';
    let grid = '';
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      grid += '<path stroke="' + (i === 0 || i === 4 ? '#777' : '#333') + '" d="M' + x(t) +
        ' 18V288M56 ' + y(t) + 'H496"/><text x="' + x(t) + '" y="313" text-anchor="middle">' +
        percent(t) + '</text>';
    }
    const ticks = [0, 0.25, 0.5, 0.75, 1, scale.low, scale.high].sort((a, b) => a - b);
    let last = Infinity;
    for (const tick of ticks) {
      if (last - y(tick) < 18) continue;
      last = y(tick);
      grid += '<text x="46" y="' + (last + 5) + '" text-anchor="end">' + round(tick) + '</text>';
    }
    $('curve-grid').innerHTML = grid + '<path stroke="#555" stroke-dasharray="5 6" d="M56 ' +
      y(0) + 'L496 ' + y(1) + '"/>';
  }

  function draw() {
    if (!drag) { scale = bounds(tw); paintGrid(); }
    $('curve-line').setAttribute('d', curvePath(tw, x, y, 320));
    const points = handles(tw);
    let lines = '', knobs = '', activeKnob = '';
    for (const i of [0, 1]) {
      knobs += '<rect fill="white" x="' + (x(i) - 4) + '" y="' + (y(i) - 4) + '" width="8" height="8"/>';
    }
    if (tw.type === 'CUSTOM' && points.length) {
      const polygon = [[0, 0], ...points, [1, 1]].map(([t, v]) => x(t) + ',' + y(v));
      lines = '<polyline points="' + polygon.join(' ') +
        '" fill="none" stroke="#aaa" stroke-width="1.5" stroke-dasharray="5 4"/>';
    }
    for (const [i, [t, v]] of points.entries()) {
      const a = x(t), b = y(v), color = i === selected ? '#ff0' : '#fff';
      const knob = '<g data-handle="' + i + '" transform="translate(' + a + ' ' + b + ')">' +
        '<circle r="14" fill="transparent"/><circle class="knob" r="7" stroke-width="3" stroke="' +
        color + '" fill="black"/>' + (i === selected ? '<circle r="3" fill="#ff0"/>' : '') + '</g>';
      if (i === selected) activeKnob = knob;
      else knobs += knob;
    }
    $('curve-handles').innerHTML = lines + knobs + activeKnob;
    const values = tw.type === 'CUSTOM' ? tw.bez : points[selected] || [];
    const inputs = tw.type === 'CUSTOM' ? bezInputs : pointInputs;
    inputs.forEach((input, i) => {
      if (document.activeElement !== input) input.value = values[i] ?? '';
      input.disabled = !values.length;
      input.parentElement.classList.toggle('active', tw.type === 'CUSTOM' && Math.floor(i / 2) === selected);
    });
    if (tw.type === 'CUSTOM' && bezInputs.length && visibleRow !== selected) {
      const row = bezInputs[2 * selected].parentElement;
      visibleRow = selected;
      if (row.offsetTop < bezFields.scrollTop) bezFields.scrollTop = row.offsetTop;
      else if (row.offsetTop + row.offsetHeight > bezFields.scrollTop + bezFields.clientHeight) {
        bezFields.scrollTop = row.offsetTop + row.offsetHeight - bezFields.clientHeight;
      }
    }
    index.value = String(selected);
    preset.value = tw.type === 'CUSTOM' ? String(BEZ_PRESETS.findIndex(([, p]) =>
      p.length === tw.bez.length && p.every((v, i) => v === tw.bez[i]))) : '';
    if (preset.selectedIndex < 0) preset.value = '';
    sample();
  }

  function configure() {
    const editable = allowed();
    if (!editable && isCustom(tw.type)) tw.type = 'CIRC';
    const multi = tw.type === 'POINTS', bez = tw.type === 'CUSTOM';
    Object.assign(tw, curveData(tw));
    type.replaceChildren(...(editable ? curveTypes : nativeCurves).map(k => new Option(curveLabels[k], k)));
    graph.dataset.mode = type.value = tw.type;
    ease.value = tw.ease;
    ease.disabled = ease.parentElement.hidden = multi || bez;
    $('curve-controls').hidden = $('curve-actions').hidden = !multi && !bez;
    mode.parentElement.hidden = !multi;
    preset.parentElement.hidden = !bez;
    bezFields.hidden = !bez || !tw.bez.length;
    $('curve-points').hidden = !multi;
    $('curve-convert').hidden = multi || !editable;
    $('curve-reset').hidden = !isCustom(tw.type);
    if (multi) mode.value = tw.smooth ? 'smooth' : 'linear';
    const points = handles(tw);
    $('curve-index-label').textContent = msg(bez ? '控制点' : '关键点');
    index.replaceChildren(...points.map((_, i) => new Option('#' + (i + 1) + ' / ' + points.length, i)));
    selected = clamp(selected, 0, Math.max(0, points.length - 1));
    index.disabled = $('curve-remove').disabled = !points.length;
    if (bez) {
      visibleRow = undefined;
      bezFields.innerHTML = points.map((_, i) => {
        const n = i + 1;
        return '<label>X' + n + '<input aria-label="x' + n + '" type="number" min="0" max="1" step="0.01"></label>' +
          '<label>Y' + n + '<input aria-label="y' + n + '" type="number" step="0.01"></label>';
      }).join('');
      bezInputs = [...bezFields.querySelectorAll('input')];
      bezInputs.forEach(bindCoordinate);
    }
    $('curve-help').textContent = msg(multi ? '点击空白处加点，拖动调整。按 Delete 删除选中点。' :
      bez ? '点击空白处加控制点，拖动调整。按 Delete 删除选中点。' :
      '横轴为时间，纵轴为动画进度。拖动滑块查看取值。');
    draw();
  }

  function move(i, axis, next) {
    if (!Number.isFinite(next)) return;
    selected = i;
    if (tw.type === 'CUSTOM') {
      const ordered = tw.bez.length > 4;
      const left = ordered ? tw.bez[2 * i - 2] ?? 0 : 0;
      const right = ordered ? tw.bez[2 * i + 2] ?? 1 : 1;
      tw.bez[2 * i + axis] = axis ? next : clamp(next, left, right);
    } else {
      const left = tw.points[i - 1]?.[0] ?? 0, right = tw.points[i + 1]?.[0] ?? 1;
      const gap = Math.min(0.0001, (right - left) / 3);
      const point = [...tw.points[i]];
      point[axis] = axis ? next : clamp(next, left + gap, right - gap);
      tw.points = tw.points.with(i, point);
    }
  }
  function add(t, value) {
    if (t <= 0 || t >= 1) return;
    if (tw.type === 'CUSTOM') {
      const points = handles(tw).sort((a, b) => a[0] - b[0]);
      selected = points.filter(([x]) => x <= t).length;
      tw.bez = points.toSpliced(selected, 0, [t, value]).flat();
    } else {
      selected = tw.points.filter(([x]) => x < t).length;
      if (tw.points[selected]?.[0] !== t) tw.points = tw.points.toSpliced(selected, 0, [t, value]);
    }
    configure();
  }
  function remove() {
    if (tw.type === 'CUSTOM') tw.bez = tw.bez.toSpliced(selected * 2, 2);
    else if (tw.type === 'POINTS') tw.points = tw.points.toSpliced(selected, 1);
    else return;
    configure();
  }
  $('curve-add').onclick = () => {
    const times = [0, ...handles(tw).map(([x]) => x), 1].sort((a, b) => a - b);
    let widest = 0, t = 0.5;
    for (let i = 1; i < times.length; i++) {
      const width = times[i] - times[i - 1];
      if (width > widest) {
        widest = width;
        t = times[i - 1] + width / 2;
        if (round(t) > times[i - 1] && round(t) < times[i]) t = round(t);
      }
    }
    add(t, round(twEaseValue(tw, t)));
    graph.focus();
  };
  $('curve-remove').onclick = remove;
  $('curve-reset').onclick = () => {
    Object.assign(tw, curveData({ type: tw.type }));
    selected = 0;
    configure();
  };
  $('curve-convert').onclick = () => {
    const points = Array.from({ length: 15 }, (_, i) => [(i + 1) / 16, round(twEaseValue(tw, (i + 1) / 16))]);
    Object.assign(tw, { type: 'POINTS', points, smooth: true });
    selected = 0;
    configure();
  };
  type.onchange = () => { tw.type = type.value; selected = 0; configure(); };
  ease.onchange = () => { tw.ease = ease.value; draw(); };
  mode.onchange = () => { tw.smooth = mode.value === 'smooth'; draw(); };
  index.onchange = () => { selected = Number(index.value); draw(); };
  preset.onchange = () => {
    if (preset.value === '') return;
    tw.bez = BEZ_PRESETS[Number(preset.value)][1].slice();
    selected = 0;
    configure();
  };
  function bindCoordinate(input, i, inputs) {
    input.onfocus = () => {
      if (inputs === bezInputs) { selected = Math.floor(i / 2); draw(); }
    };
    input.oninput = () => { move(selected, i % 2, input.valueAsNumber); draw(); };
    input.onblur = () => {
      input.value = handles(tw)[selected]?.[i % 2] ?? '';
    };
  }
  pointInputs.forEach(bindCoordinate);

  function locate(e) {
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(graph.getScreenCTM().inverse());
    return [round((pt.x - 56) / 440), round(scale.high - (pt.y - 18) / 270 * (scale.high - scale.low))];
  }
  graph.onpointerdown = e => {
    if (e.button !== 0 || drag || !isCustom(tw.type)) return;
    graph.focus();
    stop();
    const target = e.target.closest('[data-handle]');
    const [t, v] = locate(e);
    if (!target) {
      if (t <= 0 || t >= 1 || v < scale.low || v > scale.high) return;
      add(t, v);
    } else selected = Number(target.dataset.handle);
    drag = { id: e.pointerId };
    graph.setPointerCapture(e.pointerId);
    graph.classList.add('dragging');
    draw();
  };
  graph.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    const [t, v] = locate(e);
    move(selected, 0, t);
    move(selected, 1, v);
    draw();
  };
  graph.onlostpointercapture = () => {
    drag = null;
    graph.classList.remove('dragging');
    draw();
  };
  graph.onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); $('curve-form').requestSubmit(); return; }
    if (e.key === ' ') { e.preventDefault(); play.click(); return; }
    if (!handles(tw).length || drag) return;
    if (['Delete','Backspace'].includes(e.key)) { e.preventDefault(); remove(); return; }
    if (!e.key.startsWith('Arrow')) return;
    e.preventDefault();
    const axis = Number(['ArrowUp','ArrowDown'].includes(e.key));
    const step = (e.shiftKey ? 0.001 : 0.01) * (['ArrowUp','ArrowRight'].includes(e.key) ? 1 : -1);
    move(selected, axis, round(handles(tw)[selected][axis] + step));
    draw();
  };

  fields.oninput = e => {
    if (e.target.id === 'tw-pop-prop') { options.updateFields(); configure(); }
    else sample();
  };
  $('tw-pop-close').onclick = () => dialog.close();
  $('tw-pop-del').onclick = () => { dialog.close(); options.remove(); };
  $('curve-form').onsubmit = e => {
    e.preventDefault();
    document.activeElement?.blur();
    dialog.close();
    options.apply({ type: tw.type, ease: tw.ease, ...curveData(tw) });
  };
  dialog.onclose = () => {
    stop();
    graph.classList.remove('dragging');
  };
  configure();
  dialog.showModal();
  graph.focus();
}
