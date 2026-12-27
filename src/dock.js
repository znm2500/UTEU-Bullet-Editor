import { msg } from './i18n.js';
/* PR 式面板停靠：按住面板头部的 ⠿ 拖到窗口上下左右边缘即可停靠 */
(function () {
  'use strict';
  const app = document.getElementById('app');
  const main = document.getElementById('main');
  const stage = document.getElementById('stage');
  const timeline = document.getElementById('timeline');
  const panels = ['panel', 'object-panel', 'resources', 'preset-panel'].map(function (id) { return document.getElementById(id); });
  if (!app || !main || !stage || !timeline || panels.some(function (p) { return !p; })) return;
  if (document.getElementById('dock-top')) return;

  const KEY = 'uteu_dock_v1';
  const PREF = { panel: 292, 'object-panel': 256, resources: 256, 'preset-panel': 292 };
  const MIN = 140;
  function slot(id) { const d = document.createElement('div'); d.id = id; d.className = 'dock-slot'; return d; }
  const top = slot('dock-top'), mid = slot('dock-mid'), left = slot('dock-left'),
        right = slot('dock-right'), bottom = slot('dock-bottom'), center = slot('dock-center');
  const toolbar = document.getElementById('toolbar');
  if (!toolbar) return;
  const edgeL = document.createElement('div');
  edgeL.className = 'dock-resizer';
  edgeL.hidden = true;
  const edgeR = document.createElement('div');
  edgeR.className = 'dock-resizer';
  edgeR.hidden = true;

  app.insertBefore(toolbar, main);
  center.appendChild(document.getElementById('stage-tools'));
  center.appendChild(stage);
  mid.appendChild(left); mid.appendChild(edgeL); mid.appendChild(center); mid.appendChild(edgeR); mid.appendChild(right);
  main.insertBefore(top, timeline);
  main.insertBefore(mid, timeline);
  main.insertBefore(bottom, timeline);
  bottom.appendChild(timeline);
  app.classList.add('dock-mode');

  const docks = { left: left, right: right, top: top, bottom: bottom };
  const dir = { left: 'col', right: 'col', top: 'row', bottom: 'row' };
  const dockW = { left: 0, right: 0 };
  const size = {};
  function zoneOf(el) {
    for (const z in docks) if (docks[z].contains(el)) return z;
    return null;
  }
  function panelsIn(box) {
    return Array.prototype.filter.call(box.children, function (n) { return n.tagName === 'ASIDE'; });
  }
  function removeSplits(box) {
    Array.prototype.slice.call(box.querySelectorAll(':scope > .panel-split')).forEach(function (n) { n.remove(); });
  }
  function prefW(el) { return PREF[el.id] || 220; }
  function save() {
    const zones = {};
    panels.forEach(function (p) { const z = zoneOf(p); if (z) zones[p.id] = z; });
    try { localStorage.setItem(KEY, JSON.stringify({ zones: zones, dir: dir, width: dockW, size: size })); } catch (e) {}
  }
  function bindSplit(sp, a, b, row) {
    sp.title = msg('拖动调整面板大小');
    sp.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      e.preventDefault();
      const start = row ? e.clientX : e.clientY;
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const aw = row ? ra.width : ra.height;
      const bw = row ? rb.width : rb.height;
      function move(ev) {
        const raw = (row ? ev.clientX : ev.clientY) - start;
        /* 两侧都不小于最小尺寸；到最小值后拖动量被截断，不再牵动另一侧或其他面板 */
        const minA = Math.min(MIN, aw), minB = Math.min(MIN, bw);
        const d = Math.min(bw - minB, Math.max(minA - aw, raw));
        const na = Math.max(minA, Math.round(aw + d));
        const nb = Math.max(minB, Math.round(bw - d));
        if (!size[a.id]) size[a.id] = {};
        if (!size[b.id]) size[b.id] = {};
        if (row) { size[a.id].w = na; size[b.id].w = nb; }
        else { size[a.id].h = na; size[b.id].h = nb; }
        a.style.flex = '0 0 ' + na + 'px';
        b.style.flex = '0 0 ' + nb + 'px';
        const side = zoneOf(a);
        if (row && (side === 'left' || side === 'right') && dir[side] === 'row') {
          let w = 0;
          panelsIn(docks[side]).forEach(function (k) { w += k.getBoundingClientRect().width; });
          docks[side].style.width = Math.round(w) + 'px';
        }
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        save();
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  }
  function layoutSide(side) {
    const box = docks[side];
    if (!box) return;
    removeSplits(box);
    const kids = panelsIn(box);
    const horizontal = side === 'left' || side === 'right';
    const flowRow = dir[side] === 'row';
    box.classList.toggle('dock-row', flowRow);
    if (side !== 'bottom') box.hidden = !kids.length;
    kids.forEach(function (el, i) {
      const s = size[el.id] || {};
      el.style.flex = '';
      el.style.width = '';
      el.style.height = '';
      if (horizontal) {
        if (flowRow) {
          el.style.width = (s.w || prefW(el)) + 'px';
          el.style.flex = '0 0 auto';
        } else {
          el.style.width = '100%';
          if (s.h) el.style.flex = '0 0 ' + s.h + 'px';
        }
      } else if (flowRow) {
        el.style.flex = '0 0 ' + (s.w || 280) + 'px';
      } else {
        el.style.width = '100%';
        el.style.flex = '0 0 ' + (s.h || 190) + 'px';
      }
      if (i < kids.length - 1) {
        const sp = document.createElement('div');
        sp.className = 'panel-split ' + (flowRow ? 'h' : 'v');
        box.insertBefore(sp, kids[i + 1]);
        bindSplit(sp, el, kids[i + 1], flowRow);
      }
    });
    if (!kids.length) { box.style.width = ''; return; }
    if (!horizontal) { box.style.width = ''; return; }
    if (flowRow) {
      let w = 0;
      kids.forEach(function (k) { w += (size[k.id] || {}).w || prefW(k); });
      box.style.width = w + 'px';
    } else {
      box.style.width = (dockW[side] || Math.max.apply(null, kids.map(prefW).concat([200]))) + 'px';
    }
  }
  function layoutAll() {
    ['left', 'right', 'top', 'bottom'].forEach(function (s) { layoutSide(s); });
    edgeL.hidden = panelsIn(left).length === 0;
    edgeR.hidden = panelsIn(right).length === 0;
  }
  function load() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    const zones = (d && d.zones) || { panel: 'right', 'object-panel': 'left', resources: 'left' };
    zones['preset-panel'] ??= 'right';
    // 只允许左右停靠：旧数据里的上下停靠迁回左右
    panels.forEach(function (el) {
      if (zones[el.id] === 'top') zones[el.id] = 'left';
      else if (zones[el.id] === 'bottom') zones[el.id] = 'right';
    });
    if (d && d.dir) {
      ['left', 'right', 'top', 'bottom'].forEach(function (s) {
        if (d.dir[s]) dir[s] = d.dir[s] === 'row' ? 'row' : 'col';
      });
    }
    if (d && d.width) { dockW.left = d.width.left || 0; dockW.right = d.width.right || 0; }
    if (d && d.size) { for (const k in d.size) size[k] = d.size[k]; }
    panels.forEach(function (el) {
      const z = zones[el.id];
      if (!z || !docks[z]) return;
      if (z === 'bottom') docks.bottom.insertBefore(el, timeline);
      else docks[z].appendChild(el);
    });
    layoutAll();
  }
  function bindEdge(el, side) {
    el.title = msg('拖动调整侧栏宽度');
    el.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      e.preventDefault();
      const start = e.clientX;
      const box = docks[side];
      const rowMode = dir[side] === 'row';
      /* 并排时只改靠近中央的那块面板，其余面板尺寸保持不变 */
      const kids = panelsIn(box);
      const target = rowMode ? (side === 'left' ? kids[kids.length - 1] : kids[0]) : null;
      if (rowMode && !target) return;
      const w0 = rowMode ? target.getBoundingClientRect().width : box.getBoundingClientRect().width;
      function move(ev) {
        let w = w0 + (side === 'left' ? ev.clientX - start : start - ev.clientX);
        w = Math.max(MIN, w);
        if (rowMode) {
          const nw = Math.round(w);
          if (!size[target.id]) size[target.id] = {};
          size[target.id].w = nw;
          target.style.width = nw + 'px';
          target.style.flex = '0 0 auto';
          let sum = 0;
          panelsIn(box).forEach(function (k) { sum += k.getBoundingClientRect().width; });
          box.style.width = Math.round(sum) + 'px';
          return;
        }
        w = Math.min(w, window.innerWidth * 0.5);
        dockW[side] = Math.round(w);
        box.style.width = dockW[side] + 'px';
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        save();
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  }
  bindEdge(edgeL, 'left');
  bindEdge(edgeR, 'right');

  function addGrip(panel, header) {
    if (!header) return;
    const g = document.createElement('span');
    g.className = 'dock-grip';
    g.innerHTML = '<svg class="ui-icon" aria-hidden="true" focusable="false"><use href="#ui-grip-vertical"/></svg>';
    g.title = msg('按住拖到面板组上停靠（可放到上/下侧或内/外侧）');
    g.addEventListener('pointerdown', function (e) { begin(e, panel); });
    header.insertBefore(g, header.firstChild);
  }
  addGrip(panels[0], document.querySelector('#panel .panel-title'));
  addGrip(panels[1], document.querySelector('#object-panel > h2'));
  addGrip(panels[2], document.querySelector('#resources h2'));
  addGrip(panels[3], document.getElementById('preset-title'));

  const ov = document.createElement('div');
  ov.id = 'dock-overlay';
  ov.hidden = true;
  ['outer', 'inner', 'top', 'bottom'].forEach(function (z) {
    const d = document.createElement('div');
    d.className = 'dock-gz g-' + z;
    d.dataset.zone = z;
    ov.appendChild(d);
  });
  document.body.appendChild(ov);

  const edgeOv = document.createElement('div');
  edgeOv.id = 'dock-edge';
  edgeOv.hidden = true;
  [['left', msg('左侧')], ['right', msg('右侧')]].forEach(function (it) {
    const d = document.createElement('div');
    d.className = 'dock-big b-' + it[0];
    d.dataset.side = it[0];
    d.textContent = it[1];
    edgeOv.appendChild(d);
  });
  document.body.appendChild(edgeOv);
  function edgeAt(x, y) {
    const kids = edgeOv.children;
    for (let i = 0; i < kids.length; i++) {
      const r = kids[i].getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return kids[i].dataset.side;
    }
    return null;
  }
  function hotBig(side) {
    Array.prototype.forEach.call(edgeOv.children, function (n) {
      n.classList.toggle('hot', n.dataset.side === side);
    });
  }

  let drag = null;
  function begin(e, panel) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    drag = { panel: panel, x: e.clientX, y: e.clientY, side: null, zone: null, edge: null, active: false };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp, { once: true });
    document.addEventListener('pointercancel', onUp, { once: true });
  }
  function dockAt(x, y) {
    const order = ['left', 'right'];
    for (let i = 0; i < order.length; i++) {
      const s = order[i], b = docks[s];
      if (!b || b.hidden) continue;
      const r = b.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return s;
    }
    return null;
  }
  function zoneAt(side, x, y, r) {
    if (side === 'left' || side === 'right') {
      const rx = (x - r.left) / Math.max(1, r.width);
      if (rx < 0.27) return side === 'right' ? 'inner' : 'outer';
      if (rx > 0.73) return side === 'right' ? 'outer' : 'inner';
      return (y - r.top) / Math.max(1, r.height) < 0.5 ? 'top' : 'bottom';
    }
    const ry = (y - r.top) / Math.max(1, r.height);
    if (ry < 0.27) return side === 'top' ? 'outer' : 'inner';
    if (ry > 0.73) return side === 'top' ? 'inner' : 'outer';
    return (x - r.left) / Math.max(1, r.width) < 0.5 ? 'top' : 'bottom';
  }
  function showZones(side) {
    const r = docks[side].getBoundingClientRect();
    ov.style.left = r.left + 'px';
    ov.style.top = r.top + 'px';
    ov.style.width = Math.max(80, r.width) + 'px';
    ov.style.height = Math.max(80, r.height) + 'px';
    const vertical = side === 'left' || side === 'right';
    ov.classList.toggle('dock-h', !vertical);
    const bo = ov.querySelector('.g-outer');
    const bi = ov.querySelector('.g-inner');
    const bt = ov.querySelector('.g-top');
    const bb = ov.querySelector('.g-bottom');
    if (vertical) {
      bo.style.top = ''; bo.style.bottom = '';
      bi.style.top = ''; bi.style.bottom = '';
      if (side === 'right') { bo.style.left = ''; bo.style.right = '0'; bi.style.left = '0'; bi.style.right = ''; }
      else { bo.style.left = '0'; bo.style.right = ''; bi.style.left = ''; bi.style.right = '0'; }
      bo.textContent = msg('外侧');
      bi.textContent = msg('内侧');
      bt.textContent = msg('上侧');
      bb.textContent = msg('下侧');
    } else {
      bo.style.left = ''; bo.style.right = '';
      bi.style.left = ''; bi.style.right = '';
      if (side === 'top') { bo.style.top = '0'; bo.style.bottom = ''; bi.style.top = ''; bi.style.bottom = '0'; }
      else { bo.style.top = ''; bo.style.bottom = '0'; bi.style.top = '0'; bi.style.bottom = ''; }
      bo.textContent = msg('外侧');
      bi.textContent = msg('内侧');
      bt.textContent = msg('左');
      bb.textContent = msg('右');
    }
    ov.hidden = false;
  }
  function onMove(e) {
    if (!drag) return;
    if (!drag.active) {
      if (Math.abs(e.clientX - drag.x) < 6 && Math.abs(e.clientY - drag.y) < 6) return;
      drag.active = true;
    }
    const side = dockAt(e.clientX, e.clientY);
    if (!side) {
      // 指针不在任何面板组上：改为显示窗口四边的大矩形停靠区
      drag.side = null;
      drag.zone = null;
      ov.hidden = true;
      edgeOv.hidden = false;
      drag.edge = edgeAt(e.clientX, e.clientY);
      hotBig(drag.edge);
      return;
    }
    drag.edge = null;
    edgeOv.hidden = true;
    if (drag.side !== side) { drag.side = side; showZones(side); }
    drag.zone = zoneAt(side, e.clientX, e.clientY, docks[side].getBoundingClientRect());
    Array.prototype.forEach.call(ov.children, function (n) {
      n.classList.toggle('hot', n.dataset.zone === drag.zone);
    });
  }
  function onUp() {
    if (drag) {
      if (drag.side && drag.zone) dropOn(drag.panel, drag.side, drag.zone);
      else if (drag.edge) dropSide(drag.panel, drag.edge);
    }
    drag = null;
    ov.hidden = true;
    edgeOv.hidden = true;
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
  }
  function placeFirst(box, el, kids) {
    if (kids.length) box.insertBefore(el, kids[0]);
    else box.appendChild(el);
  }
  function placeLast(box, el) {
    if (box === bottom) box.insertBefore(el, timeline);
    else box.appendChild(el);
  }
  function dropSide(el, side) {
    const box = docks[side];
    if (!box) return;
    delete size[el.id];
    el.style.flex = '';
    el.style.width = '';
    el.style.height = '';
    dir[side] = side === 'left' || side === 'right' ? 'col' : 'row';
    placeLast(box, el);
    layoutAll();
    save();
  }
  function dropOn(el, side, zone) {
    const box = docks[side];
    if (!box) return;
    delete size[el.id];
    el.style.flex = '';
    el.style.width = '';
    el.style.height = '';
    const horizontal = side === 'left' || side === 'right';
    const kids = panelsIn(box).filter(function (k) { return k !== el; });
    if (zone === 'top' || zone === 'bottom') {
      // 小矩形：组内顺序（左/右栏为上/下，顶/底栏为左/右）
      dir[side] = horizontal ? 'col' : 'row';
      if (zone === 'top') placeFirst(box, el, kids);
      else placeLast(box, el);
    } else {
      // 大矩形：另起一列 / 一行（左/右栏为内/外，顶/底栏为外/内）
      dir[side] = horizontal ? 'row' : 'col';
      const outerFirst = side !== 'right';
      const atStart = (zone === 'outer') === outerFirst;
      if (atStart) placeFirst(box, el, kids);
      else placeLast(box, el);
    }
    layoutAll();
    save();
  }

  load();

  window.dispatchEvent(new Event('resize'));
})();
