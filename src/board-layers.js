// UTEU applies boards in descending depth, then in registration order. Add
// boards open the mask, cover boards close it, and a later add can reopen it.
import { shapes, shapeView } from './board.js';

export const layerShapes = Object.keys(shapes);
export const isBoardLayer = b => b?.kind === 'boardAdd' || b?.kind === 'boardCut';
export const layerShape = b => layerShapes[b.boardShape] ?? 'rect';
export const uniformLayer = b => ['circle', 'round'].includes(layerShape(b));

export function layerView(view, value) {
  const b = view.src;
  const rx = Math.max(1, value('radiusX'));
  const ry = uniformLayer(b) ? rx : Math.max(1, value('radiusY'));
  return shapeView({ shape: layerShape(b), sides: b.sides, polygonPoints: b.polygonPoints, corner: Math.max(0, value('corner')) },
    { x: view.x, y: view.y, angle: -view.angle, left: rx, right: rx, up: ry, down: ry,
      depth: b.boardDepth, cut: b.kind === 'boardCut', time: b.time }, 0, 1);
}

// Convex primitives in clockwise screen order. A cover's collision boundary
// includes its five-pixel frame. A positive board's frame is outside the mask.
function contour(b, pad) {
  const a = -b.angle * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const points = [];
  const push = (x, y) => points.push([b.x + x * c - y * s, b.y + x * s + y * c]);
  if (b.vertices) {
    const list = b.vertices, n = list.length;
    const normals = list.map(([x,y], i) => {
      const [u,v] = list[(i+1)%n], d = Math.hypot(u-x, v-y);
      return [(v-y)/d, (x-u)/d];
    });
    list.forEach(([x,y],i) => {
      const [u,v] = normals[(i+n-1)%n], [p,q] = normals[i];
      const m = pad / Math.max(1e-12, 1 + u*p + v*q);
      push(x + m*(u+p), y + m*(v+q));
    });
  } else if (b.shape === 'circle' || b.shape === 'ellipse') {
    for (let i=0; i<96; i++) {
      const t = i * Math.PI / 48;
      push((b.left+pad)*Math.cos(t), (b.up+pad)*Math.sin(t));
    }
  } else if (b.shape === 'round' && b.corner > 0) {
    const r = b.corner, w = b.left-r, h = b.up-r;
    for (const [i,x,y] of [[0,w,h],[1,-w,h],[2,-w,-h],[3,w,-h]]) {
      for (let j=0; j<=16; j++) {
        const t = (i+j/16)*Math.PI/2;
        push(x+(r+pad)*Math.cos(t), y+(r+pad)*Math.sin(t));
      }
    }
  } else {
    push(-b.left-pad,-b.up-pad); push(b.right+pad,-b.up-pad);
    push(b.right+pad,b.down+pad); push(-b.left-pad,b.down+pad);
  }
  return points;
}

function polygon(b,pad) {
  const points = contour(b,pad);
  const edges = points.map(([x,y],i) => {
    const [u,v] = points[(i+1)%points.length];
    return { x, y, dx:u-x, dy:v-y };
  });
  return { cut:!!b.cut, edges };
}

function contains(polys,x,y) {
  outer: for (let i=polys.length-1; i>=0; i--) {
    const p = polys[i];
    for (const e of p.edges) if (e.dx*(y-e.y)-e.dy*(x-e.x) < -1e-8) continue outer;
    return !p.cut;
  }
  return false;
}

// Split an edge only where it enters or leaves another convex primitive.
// Keep the pieces separating occupied and empty space. This also removes
// seams between overlapping additions and handles coincident edges.
function splitAt(edge,poly,ts) {
  let lo=0, hi=1;
  for (const e of poly.edges) {
    const k = e.dx*edge.dy-e.dy*edge.dx;
    const h = e.dx*(edge.y-e.y)-e.dy*(edge.x-e.x);
    if (Math.abs(k)<1e-9) { if (h < -1e-8) return; }
    else if (k>0) lo=Math.max(lo,-h/k);
    else hi=Math.min(hi,-h/k);
    if (lo>=hi) return;
  }
  if (lo>0) ts.push(lo);
  if (hi<1) ts.push(hi);
}

const key = ([x,y]) => Math.round(x*1e6)+','+Math.round(y*1e6);
function boundaries(polys) {
  const pieces = new Map();
  for (const p of polys) for (const edge of p.edges) {
    const {x,y,dx,dy} = edge, len=Math.hypot(dx,dy);
    if (len<1e-8) continue;
    const ts = [0,1];
    for (const q of polys) if (q!==p) splitAt(edge,q,ts);
    ts.sort((a,b)=>a-b);
    const at = t => [x+t*dx,y+t*dy];
    const nx=-dy/len, ny=dx/len;
    for (let j=1; j<ts.length; j++) {
      const l=ts[j-1], r=ts[j];
      if ((r-l)*len < 1e-7) continue;
      const [u,v] = at((l+r)/2);
      const inside = contains(polys,u+nx*1e-5,v+ny*1e-5);
      if (inside === contains(polys,u-nx*1e-5,v-ny*1e-5)) continue;
      const a=at(inside?l:r), b=at(inside?r:l);
      pieces.set(key(a)+'/'+key(b), {a,b, nx:inside?nx:-nx, ny:inside?ny:-ny});
    }
  }
  return [...pieces.values()];
}

function pathOf(edges) {
  const path=new Path2D(), starts=new Map();
  for (const e of edges) {
    const k=key(e.a);
    if (!starts.has(k)) starts.set(k,[]);
    starts.get(k).push(e);
  }
  for (const e of edges) {
    if (e.used) continue;
    path.moveTo(...e.a);
    let cur=e;
    while (cur) {
      cur.used=true;
      path.lineTo(...cur.b);
      if (key(cur.b)===key(e.a)) break;
      cur=starts.get(key(cur.b))?.find(part=>!part.used);
    }
    path.closePath();
  }
  return path;
}

export function combineBoards(main, extras) {
  if (!extras.length) return main;
  const list=[{...main,depth:0,time:main.time??0},...extras]
    .sort((a,b)=>b.depth-a.depth || a.time-b.time);
  const polys=list.map(b=>polygon(b,b.cut?5:0));
  const edges=boundaries(polys);
  let area, frame;
  return {...main, region: {
    contains:(x,y)=>contains(polys,x,y), edges,
    get area() { return area ??= pathOf(edges); },
    get frame() {
      if (!frame) {
        frame=pathOf(boundaries(list.map(b=>polygon(b,b.cut?0:5))));
        frame.addPath(this.area);
      }
      return frame;
    }
  }};
}

export function drawRegion(g,region,background) {
  g.save();
  g.fillStyle=background;
  g.fill(region.area);
  g.fillStyle='#fff';
  g.fill(region.frame,'evenodd');
  g.restore();
}

const probes = [[-8,0],[8,0],[0,-8],[0,8]];
export function confineToRegion({x, y}, region) {
  const fits = (u, v) => probes.every(([dx,dy]) => region.contains(u+dx, v+dy));
  if (fits(x,y) || !region.edges.length) return {x,y};

  // A valid soul center lies in the intersection of four translated copies
  // of the region. Its nearest point is on an exposed segment or at a crossing
  // of two such segments, even when a newly spawned cut covers the soul.
  let best = Infinity, result = {x,y};
  function test(u,v) {
    const d = (u-x)**2 + (v-y)**2;
    if (d < best && fits(u,v)) { best = d; result = {x:u, y:v}; }
  }
  const candidates = [];
  for (const [ox,oy] of probes) for (const {a,b,nx,ny} of region.edges) {
    // Nudge off the inclusive edge of a cut so a resting soul stays still.
    const u = a[0]-ox+nx*1e-6, v = a[1]-oy+ny*1e-6;
    const dx = b[0]-a[0], dy = b[1]-a[1];
    const t = Math.max(0,Math.min(1,((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy)));
    const px = u+dx*t, py = v+dy*t, d = (px-x)**2 + (py-y)**2;
    if (d > best) continue;
    test(px,py);
    if (d < best) candidates.push({u,v,dx,dy,d});
  }
  for (let i=0; i<candidates.length; i++) {
    const a = candidates[i];
    if (a.d >= best) continue;
    for (let j=0; j<i; j++) {
      const b = candidates[j];
      if (b.d >= best) continue;
      const k = a.dx*b.dy - a.dy*b.dx;
      if (Math.abs(k) < 1e-10) continue;
      const du = b.u-a.u, dv = b.v-a.v;
      const t = (du*b.dy-dv*b.dx)/k, s = (du*a.dy-dv*a.dx)/k;
      if (t >= -1e-5 && t <= 1.00001 && s >= -1e-5 && s <= 1.00001) test(a.u+t*a.dx,a.v+t*a.dy);
    }
  }
  return result;
}

// Board constructors return structs, not GameMaker instances. Keep editable
// properties on a separate record so they never collide with engine methods.
const layerKeys = ['x','y','angle','radiusX','radiusY','corner'];
export function layerStateGml(b, number) {
  const fields = layerKeys.map(k => k + ': ' + number(b[k]));
  return '_bone_' + b.id + ' = { ' + fields.join(', ') + ', board: noone };';
}

export function removeLayerGml(b, cleanup = false) {
  const name = '_bone_' + b.id;
  const guard = cleanup ? 'variable_instance_exists(id, "' + name + '") && ' : '';
  return 'if (' + guard + 'is_struct(' + name + ')) { if (is_struct(' + name + '.board)) ' +
    name + '.board.destroy(); ' + name + ' = noone; }';
}

export function layerGml(b, props, number) {
  const name = '_bone_' + b.id, target = name + '.board';
  const shape = layerShape(b), d = number(b.boardDepth), cover = b.kind === 'boardCut' ? '1' : '0';
  const value = k => props.has(k) ? name + '.' + k : number(b[k]);
  const radius = k => props.has(k) ? 'max(1, ' + value(k) + ')' : value(k);
  const x=value('x'), y=value('y'), angle=value('angle'), rx=radius('radiusX'), ry=radius('radiusY');
  const pose=[d,angle,'0',cover];
  const corner='clamp(' + value('corner') + ', 0.5, max(0.5, ' + rx + ' - 1))';
  const calls={
    rect:['Rect',x,y,ry,ry,rx,rx,...pose], circle:['Circle',x,y,rx,d,cover],
    ellipse:['Ellipse',x,y,rx,ry,...pose], round:['Roundrect',x,y,'2 * ' + rx,corner,...pose]
  };
  const [kind,...args]=calls[shape] || ['Points',x,y,...pose];
  const lines=['if (time == ' + b.time + ') {', '    ' + target + ' = Battle_CreateBoard' + kind + '(' + args.join(', ') + ');'];
  const updates=[];
  for (const k of ['x','y','angle']) if (props.has(k)) updates.push(target + '.' + k + ' = ' + value(k) + ';');
  const resizing=props.has('radiusX') || !uniformLayer(b) && props.has('radiusY') || shape==='round' && props.has('corner');
  const set = (field,expr) => updates.push(target + '.' + field + ' = ' + expr + ';');
  if (kind==='Points') {
    const n=shape==='triangle'?3:shape==='diamond'?4:b.sides;
    const v='_vertex_' + b.id, rad='_deg_' + b.id;
    const vertices = shape === 'polygon' && b.polygonPoints ? [
      target + '.listVertex = [' + b.polygonPoints.map(([x, y]) =>
        '[' + rx + ' * (' + number(x) + '), ' + ry + ' * (' + number(y) + ')]').join(', ') + '];',
      target + '.updateDivide();'
    ] : [target+'.listVertex = [];', 'for (var '+v+' = 0; '+v+' < '+n+'; '+v+'++) {',
      '    var '+rad+' = '+v+' * 360 / '+n+';',
      '    array_push('+target+'.listVertex, ['+rx+' * dsin('+rad+'), -'+ry+' * dcos('+rad+')]);',
      '}',target+'.updateDivide();'];
    if (resizing) updates.push(...vertices);
    else lines.push(...vertices.map(s=>'    '+s));
  } else if (kind==='Roundrect') {
    if (resizing) { set('size','2 * '+rx); set('corner_radius',corner); }
    const update=[target+'.update();',target+'.hrect.update();',target+'.vrect.update();'];
    if (updates.length) updates.push(...update);
    else lines.push(...update.map(s=>'    '+s));
  } else if (resizing && kind==='Rect') {
    set('left',rx); set('right',rx); set('up',ry); set('down',ry);
    updates.push(target+'.update();');
  } else if (resizing) {
    set('radius_x',rx); set('radius_y',shape==='circle'?rx:ry);
  }
  lines.push('}');
  if (updates.length) lines.push('if (is_struct('+name+')) {', ...updates.map(s=>'    '+s), '}');
  return lines.join('\n');
}
