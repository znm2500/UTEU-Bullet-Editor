import { attackNames, attackPlan, attackGml, expandAttack, defaults, limits, sides } from './attack.js';
import { boardPathLocal } from './board.js';
import { drawRegion } from './board-layers.js';
import { msg } from './i18n.js';

const $ = id => document.getElementById('wa-' + id);
const labels = {
  shiftDelay: '移缝延迟', shiftTime: '移缝用时', sequence: '长度循环', wave: '按波次', bone: '按根数',
  count: '每波根数', spacing: '间距', speed: '入场速度', gap: '净空高度', life: '存活帧数', reverse: '折返延迟', brake: '变速时长',
  order: '刺出顺序', stagger: '逐根延迟', rise: '伸出', hold: '停留', fall: '收回', curve: '缓动曲线',
  aim: '锁定目标', margin: '离框距离', move: '入场', wait: '蓄力', fire: '开火', scale: '倍率',
  left: '左侧', right: '右侧', top: '上方', bottom: '下方', both: '双侧', swap: '交替', four: '四面', cross: '十字交替',
  forward: '正向', reverseOrder: '反向', soul: '灵魂', board: '战斗框中心'
};
const seriesLabels = { gate: '缝隙中心偏移 Y', spike: '刺出长度', gb: '瞄准偏移' };
const hints = {
  gate: '正偏移向下。移缝用时大于 0 时，上下骨同步变长或缩短，移向下一个偏移值。折返延迟为 0 时直行。',
  spike: '从战斗框边缘逐根伸出、停留、收回。双侧分别从相反的端点开始，逐根延迟按编号计算。',
  gb: '每波入场时锁定一次。横炮取目标 Y，竖炮取目标 X。开火前另有 8 帧压缩。'
};
export function waveEditor(api) {
  const dialog = document.getElementById('wave');
  const tabs = [...dialog.querySelectorAll('[data-attack]')];
  const g = $('canvas').getContext('2d');
  let scene, host, mode, plan, clip, bullets, raf, view, total;
  const saved = new Map();
  function stop() { cancelAnimationFrame(raf); raf = 0; $('play').textContent = msg('播放'); }
  function choose(next, data) {
    if (mode && clip) saved.set(mode, clip.attack);
    mode = next; scene.test = null;
    const a = data || saved.get(mode) || defaults[mode];
    for (const t of tabs) t.setAttribute('aria-pressed', String(mode === t.dataset.attack));
    $('side').replaceChildren(...sides[mode].map(k => new Option(msg(labels[k]), k)));
    $('side').value = a.side;
    $('heading').textContent = msg(attackNames[mode]);
    $('series').value = a.series.join(', ');
    $('hint').textContent = msg(hints[mode]);
    const options = { aim: ['soul','board'], order: ['forward','reverse','swap'], sequence: ['wave','bone'], curve: ['LINEAR','SINE','CUBIC','QUART','BACK','EXPO'] };
    $('fields').replaceChildren();
    for (const key of Object.keys(defaults[mode])) {
      if (key === 'side' || key === 'series') continue;
      const label = document.createElement('label');
      label.textContent = msg(key === 'count' && mode === 'gate' ? '每波对数' : labels[key]);
      const input = document.createElement(options[key] ? 'select' : 'input');
      input.id = 'wa-' + key;
      if (options[key]) for (const k of options[key]) input.add(new Option(api.curves[k] || msg(labels[k === 'reverse' ? 'reverseOrder' : k]), k));
      else {
        const [min, max, step = 1] = limits[key];
        Object.assign(input, { type: 'number', min, max, step });
      }
      input.value = a[key]; label.append(input); $('fields').append(label);
    }
    refresh(true);
  }
  function open(data) {
    scene = data; host = scene.host;
    $('extend').checked = true;
    stop(); plan = null; mode = null; saved.clear(); clip = null;
    $('from').value = host?.time ?? Math.min(scene.frame, 59999);
    $('to').value = host ? host.time + host.duration - 1 : Math.min(59999, Math.max(+$('from').value, Math.min(scene.total - 1, scene.frame + 180)));
    $('interval').value = host?.attack.interval ?? 45;
    $('clock').value = host?.attack.clock ?? 'local'; $('color').value = host?.attack.color ?? 'white';
    $('stagger-selection').hidden = !scene.canStagger;
    $('repeat').disabled = !scene.hasSelection; $('new').hidden = !host;
    $('ab').disabled = !scene.ab;
    $('apply').textContent = host ? msg('更新攻击段') : msg('加入时间轴');
    if (!dialog.open) dialog.showModal();
    showCode(false);
    choose(host?.attack.mode ?? 'gate', host?.attack);
    tabs.find(t => t.dataset.attack === mode).focus();
  }
  function read(key) {
    const el = $(key);
    if (el.tagName === 'SELECT') return el.value;
    if (key === 'series') {
      const text = el.value.trim();
      return text ? text.split(/[,，、\s]+/).map(v => v ? Number(v) : NaN) : [];
    }
    const n = el.valueAsNumber;
    if (!Number.isFinite(n) || n < +el.min || n > +el.max || (el.step === '1' && !Number.isInteger(n))) {
      throw new Error(el.parentElement.firstChild.textContent + '  ' + el.min + ' – ' + el.max);
    }
    return n;
  }
  function refresh(reset = false) {
    stop();
    try {
      const time = read('from'), duration = read('to') - time + 1;
      const a = { mode };
      for (const key of ['interval','clock','color',...Object.keys(defaults[mode])]) a[key] = read(key);
      $('series-title').textContent = msg(seriesLabels[mode]) + ' · ' + msg(a.sequence === 'bone' ? '按根循环' : '按波次循环');
      const item = { ...api.make('attack', host?.id ?? scene.nextId), time, duration, attack: a };
      const p = attackPlan(item);
      const expanded = expandAttack(item, api, p);
      const end = expanded.reduce((t, b) => Math.max(t, api.end(b)), p.last + 1);
      const tail = Math.min(59999, end);
      $('extend-row').hidden = end <= scene.total;
      total = Math.min(60000, Math.max(scene.total, $('extend').checked ? end : p.last + 1));
      $('seek').min = time; $('seek').max = tail;
      if (reset || !plan || plan.first !== p.first) $('seek').value = Math.min(tail, p.first + (mode === 'gb' ? a.move + a.wait + 13 : mode === 'spike' ? a.rise + Math.floor(a.count * a.stagger / 2) : Math.round((api.board(p.first).right + 12) / a.speed)));
      plan = p; clip = item; bullets = expanded;
      const times = p.frames;
      $('times').textContent = msg('触发帧') + '  ' + times.slice(0, 6).join('  ·  ') + (times.length > 6 ? '  …  ' + times.at(-1) : '');
      $('summary').textContent = times.length + msg(' 波') + '  ×  ' + p.perWave + '  =  ' + p.size + msg(' 个对象') +
        (end > total ? '  ·  ' + msg('尾段超过回合总长') : total > scene.total ? '  ·  ' + msg('总长延至') + ' ' + total : '');
      $('summary').removeAttribute('data-error');
      $('code').textContent = attackGml(item, p);
      $('tip').textContent = mode === 'gb' && a.aim === 'soul' ? msg('拖动红心试瞄。拆成独立对象后，瞄准位置固定。') : msg('拖动滑块查看时序，左右按钮跳转到相邻触发帧。');
      $('bake').disabled = p.size > 2000;
      $('bake').title = msg(p.size > 2000 ? '拆分上限为 2000 个对象。' : '按预览位置展开为可单独编辑的对象，瞄准位置将固定');
      for (const k of ['play','apply','copy','prev','next','seek']) $(k).disabled = false;
      paint();
    } catch (e) {
      g.clearRect(-100000, -100000, 200000, 200000);
      plan = clip = null; $('summary').setAttribute('data-error',''); $('summary').textContent = e.message;
      $('code').textContent = $('times').textContent = '';
      for (const k of ['play','apply','copy','prev','next','seek','bake']) $(k).disabled = true;
    }
  }
  function paint() {
    if (!plan || !dialog.open) return;
    const t = +$('seek').value, b = api.playableBoard(t), soul = scene.test || api.soul(t);
    $('frame').textContent = t + ' / ' + $('seek').max;
    if ($('canvas').hidden) return;
    const w = g.canvas.clientWidth, h = g.canvas.clientHeight;
    if (w !== g.canvas.width) g.canvas.width = w;
    if (h !== g.canvas.height) g.canvas.height = h;
    g.resetTransform(); g.clearRect(0, 0, w, h);
    if (!w || !h) return;
    const pad = mode === 'gb' ? plan.a.margin + 70 : 46;
    const z = Math.min(2.4, w / (b.left + b.right + 2 * pad), h / (b.up + b.down + 2 * pad));
    const x = Math.round(w / 2 - (b.x + (b.right - b.left) / 2) * z), y = Math.round(h / 2 - (b.y + (b.down - b.up) / 2) * z);
    view = { x, y, z };
    g.setTransform(z,0,0,z,x,y); g.fillStyle = '#3b3b3b';
    for (let i = Math.floor(-x / z / 20); i <= (w - x) / z / 20 && z > 0.2; i++) {
      for (let j = Math.floor(-y / z / 20); j <= (h - y) / z / 20; j++) g.fillRect(i*20, j*20, 1/z, 1/z);
    }
    if (b.region) drawRegion(g,b.region,'#090909');
    else {
      g.save(); g.translate(b.x,b.y); g.rotate(-b.angle * Math.PI / 180); g.translate(-b.x,-b.y);
      boardPathLocal(g,b); g.restore();
      g.strokeStyle = '#fff'; g.lineWidth = 8; g.stroke(); g.fillStyle = '#090909'; g.fill();
    }
    g.save();
    api.draw(g, bullets, t, soul, b, mode !== 'gb'); g.restore();
  }
  function showCode(enabled) {
    stop(); $('canvas').hidden = enabled; $('code').hidden = !enabled;
    $('preview').setAttribute('aria-pressed', String(!enabled)); $('gml').setAttribute('aria-pressed', String(enabled));
    if (!enabled) paint();
  }
  function play() {
    if (!plan) return;
    if (raf) { stop(); return; }
    if ($('canvas').hidden) showCode(false);
    const from = +$('seek').value >= +$('seek').max ? clip.time : +$('seek').value;
    const start = performance.now();
    $('play').textContent = msg('暂停');
    const step = now => {
      $('seek').value = from + Math.floor((now - start) * 0.06); paint();
      if (+$('seek').value >= +$('seek').max) stop();
      else raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  function testAim(e) {
    if (!view || !plan || mode !== 'gb' || plan.a.aim !== 'soul') return;
    const rect = g.canvas.getBoundingClientRect();
    scene.test = { x: (e.clientX - rect.left - view.x) / view.z, y: (e.clientY - rect.top - view.y) / view.z };
    bullets = expandAttack(clip, { ...api, soul: () => scene.test }, plan);
    paint();
  }
  g.canvas.onpointerdown = e => { g.canvas.setPointerCapture(e.pointerId); testAim(e); };
  g.canvas.onpointermove = e => { if (g.canvas.hasPointerCapture(e.pointerId)) testAim(e); };
  new ResizeObserver(paint).observe(g.canvas);
  for (const tab of tabs) tab.onclick = () => { if (tab.dataset.attack !== mode) choose(tab.dataset.attack); };
  $('ab').onclick = () => { $('from').value = scene.ab.a; $('to').value = scene.ab.b - 1; refresh(true); };
  $('form').oninput = e => {
    if (e.target === $('seek')) { stop(); paint(); }
    else { scene.test = null; refresh(); }
  };
  $('prev').onclick = () => { stop(); $('seek').value = plan.frames.findLast(t => t < +$('seek').value) ?? plan.first; paint(); };
  $('next').onclick = () => { stop(); $('seek').value = plan.frames.find(t => t > +$('seek').value) ?? plan.frames.at(-1); paint(); };
  $('preview').onclick = () => showCode(false);
  $('gml').onclick = () => showCode(true);
  $('play').onclick = play;
  $('copy').onclick = async () => {
    if (await api.copy($('code').textContent)) $('tip').textContent = msg('本段 GML 已复制。');
    else { showCode(true); $('tip').textContent = msg('请选中代码后按 Ctrl+C。'); }
  };
  $('new').onclick = () => open({ ...scene, host: null, test: null });
  $('stagger-selection').onclick = () => { dialog.close(); api.stagger(); };
  $('repeat').onclick = () => { dialog.close(); api.repeat(); };
  $('cancel').onclick = () => dialog.close();
  dialog.onclose = () => { if (dialog.open) return; stop(); bullets = scene = host = plan = clip = null; };
  $('bake').onclick = () => {
    if (!plan || plan.size > 2000) return;
    dialog.close(); api.apply(host, clip, bullets, total);
  };
  $('form').onsubmit = e => {
    e.preventDefault();
    if (!plan) return;
    dialog.close(); api.apply(host, clip, null, total);
  };
  return { open, paint };
}
