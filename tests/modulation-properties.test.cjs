const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdir, mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { chromium } = require('playwright');
const { startServer, connectLibrary } = require('./harness.cjs');

const board = { x: 320, y: 320, angle: 0, up: 65, down: 65, left: 65, right: 65, tws: [] };
const bone = (id, extra = {}) => ({ id, kind: 'normal', x: 100, y: 100, angle: 0, rotate: 0,
  hspeed: 0, vspeed: 0, time: 0, duration: 60, length: 60, type: 0, out: false, tws: [], ...extra });
const formula = (prop, expr, extra = {}) => ({ kind: 'formula', prop, expr, ...extra });
const project = (bones, extra = {}) => ({ editor: 'BoneEditor_Animora', version: 1, board, bones,
  presets: [], nextId: 100, total: 240, ...extra });

test('property formulas share typed creation samples across preview, scheduling and export', async t => {
  const root = await mkdtemp(join(tmpdir(), 'uteu-properties-'));
  await Promise.all(['projects', 'presets'].map(name => mkdir(join(root, name))));
  const server = await startServer(resolve(__dirname, '../src'));
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(async () => { await browser.close(); server.close(); await rm(root, { recursive: true, force: true }); });
  async function open(data) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await connectLibrary(page, root);
    await page.addInitScript(data => { localStorage.setItem('uteu_locale', 'zh-CN');
      if (!localStorage.getItem('uteu_v1')) localStorage.setItem('uteu_v1', JSON.stringify(data)); }, data);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.__tlDebug);
    t.after(() => assert.deepEqual(errors, []));
    return page;
  }

  await t.test('time, lifespan, enums, switches and fixed random lengths preserve their authored values', async () => {
    const data = project([bone(1, { mods: [formula('time', '20-base'), formula('duration', '35-base'),
      formula('type', '2-base'), formula('out', '1-base'),
      formula('length', 'random_range(25,45)-base', { sample: 'spawn' })] })]);
    const page = await open(data);
    try {
      const result = await page.evaluate(() => {
        const d = window.__tlDebug, b = d.state.bones[0];
        return { frames: [0,19,20,30,54,55,30].map(frame => { d.seek(frame); const v = d.view(b);
          return { active: v.active, length: v.length, time: v.src.time, duration: v.src.duration, type: v.type, out: v.out }; }),
          raw: { time: b.time, duration: b.duration, length: b.length, type: b.type, out: b.out }, code: d.export(),
          span: d.rows().flatMap(row => row.items || []).find(item => item.b.id === 1) };
      });
      assert.deepEqual(result.frames.map(v => v.active), [false,false,true,true,true,false,true]);
      assert.ok(result.frames.every(v => v.length >= 25 && v.length < 45 && v.time === 20 && v.duration === 35 && v.type === 2 && v.out === true));
      assert.equal(new Set(result.frames.map(v => v.length)).size, 1);
      assert.deepEqual(result.raw, { time: 0, duration: 60, length: 60, type: 0, out: false });
      assert.deepEqual([result.span.t, result.span.end], [20,55]);
      assert.match(result.code, /if \(time == 20\)/);
      assert.match(result.code, /if \(time == 55\)/);
      assert.doesNotMatch(result.code, /random_range|NaN|undefined/);
      assert.ok(result.code.includes(String(result.frames[0].length)));
    } finally { await page.close(); }
  });

  await t.test('the panel exposes creation fields and switches ordinary lengths between both sampling modes', async () => {
    const page = await open(project([bone(1)]));
    try {
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('[data-inspector=mods]').click();
      await page.locator('[data-mod-add=formula]').click();
      const form = page.locator('#mod-form');
      const choices = await form.locator('[name=prop] option').evaluateAll(options => options.map(o => o.value));
      for (const key of ['time','duration','type','out','auto_destroy','follow','length']) assert.ok(choices.includes(key), key);
      await form.locator('[name=prop]').selectOption('duration');
      assert.equal(await form.locator('[name=sample]').inputValue(), 'spawn');
      assert.equal(await form.locator('[name=sample]').isDisabled(), true);
      assert.equal(await form.locator('[name=delay]').isVisible(), false);
      await form.locator('[name=prop]').selectOption('length');
      await form.locator('[name=sample]').selectOption('spawn');
      await form.locator('[name=expr]').fill('irandom_range(20,40)-base');
      await form.locator('button[type=submit]').click();
      const lengths = await page.evaluate(() => { const d=window.__tlDebug; return [0,10,0].map(t => { d.seek(t); return d.view(d.state.bones[0]).length; }); });
      assert.equal(new Set(lengths).size, 1);
      assert.ok(lengths[0] >= 20 && lengths[0] <= 40);
      await page.reload();
      await page.waitForFunction(() => window.__tlDebug);
      assert.equal(await page.evaluate(() => window.__tlDebug.state.bones[0].mods[0].sample), 'spawn');
      assert.equal(await page.evaluate(() => window.__tlDebug.view(window.__tlDebug.state.bones[0]).length), lengths[0]);
      await page.evaluate(() => window.__tlDebug.pick([1]));
      await page.locator('[data-inspector=mods]').click();
      await page.locator('#modq-list summary').click();
      await form.locator('[name=sample]').selectOption('frame');
      await form.locator('[name=expr]').fill('t');
      await form.locator('button[type=submit]').click();
      assert.deepEqual(await page.evaluate(() => { const d=window.__tlDebug; return [0,10].map(t => { d.seek(t); return d.view(d.state.bones[0]).length; }); }), [60,70]);
    } finally { await page.close(); }
  });

  await t.test('emitter count and interval formulas drive the same shot times in preview and GML', async () => {
    const page = await open(project([bone(1, { kind: 'emitter', angle: 0, time: 7, duration: -1,
      emitCount: 10, emitInterval: 5, emitOffset: 0, emitPhase: 0, emitOrientationVersion: 1, emitTarget: 'normal',
      mods: [formula('emitCount', '3-base'), formula('emitInterval', '4-base')] })]));
    try {
      const result = await page.evaluate(() => { const d=window.__tlDebug; d.seek(16);
        return { times: d.activeEmissions.map(b => b.time).sort((a,b)=>a-b), code: d.export() }; });
      assert.deepEqual(result.times, [7,11,15]);
      assert.match(result.code, /time - 7/);
      assert.match(result.code, /_t % 4 == 0/);
      assert.match(result.code, /_t < 12/);
      assert.doesNotMatch(result.code, /\.emitCount =|\.emitInterval =|NaN|undefined/);
    } finally { await page.close(); }
  });

  await t.test('special-object creation parameters and paired-bone animation are evaluated and exported', async () => {
    const page = await open(project([bone(1, { kind: 'blaster', mods: [formula('targetX','120-base'), formula('scaleX','3-base')] }),
      bone(2, { kind: 'pairH', x:320, y:320, gap:10, gapPosition:0, mods:[formula('gapPosition','t')] }),
      bone(3, { kind: 'bullet', mods:[formula('spriteFrame','t*0.5')] })]));
    try {
      const result = await page.evaluate(() => { const d=window.__tlDebug; d.seek(0); const before=d.parts(d.state.bones[1]);
        d.seek(10); return { src:d.view(d.state.bones[0]).src, before, after:d.parts(d.state.bones[1]), code:d.export() }; });
      assert.equal(result.src.targetX,120); assert.equal(result.src.scaleX,3);
      assert.equal(result.after[0].length-result.before[0].length,10);
      assert.equal(result.after[1].length-result.before[1].length,-10);
      assert.match(result.code,/Battle_MakeGB\(100, 100, 220, 100/);
      assert.match(result.code,/__preset_anim_2_0/);
      assert.match(result.code,/_bone_3.image_index =/);
      assert.doesNotMatch(result.code,/NaN|undefined/);
    } finally { await page.close(); }
  });

  await t.test('invalid creation results block export and never overwrite authored attributes', async () => {
    for (const expr of ['99', 'pow(-1,0.5)', '1/0']) {
      const page = await open(project([bone(1, { mods:[formula('type',expr)] })]));
      try {
        const result=await page.evaluate(() => { const d=window.__tlDebug; let error; try { d.export(); } catch(e) { error=e.message; }
          return { error, type:d.state.bones[0].type }; });
        assert.ok(result.error,expr); assert.equal(result.type,0);
      } finally { await page.close(); }
    }
  });

  await t.test('board dimensions, shape fields and camera creation samples use the same values at export', async () => {
    const page=await open(project([], {board:{...board,shape:'round',corner:18,sides:6,
      mods:[formula('x','14',{sample:'spawn'}),formula('corner','5-base')]},
      camera:{x:0,y:0,angle:0,scale:1,mods:[formula('scale','2-base',{sample:'spawn'})]}}));
    try {
      const result=await page.evaluate(()=>({board:window.__tlDebug.boardView(),code:window.__tlDebug.export()}));
      assert.equal(result.board.x,334);assert.equal(result.board.corner,5);
      assert.match(result.code,/battle_board.x = 334/);
      assert.match(result.code,/camera.scale_x = 2/);
      assert.doesNotMatch(result.code,/NaN|undefined/);
    } finally {await page.close();}
  });

  await t.test('preset parameters, mirrors and repeated creation formulas retain local coordinates and independent random samples', async () => {
    const preset = { id:10, name:'公式预设', board:{ ...board,x:0,y:0 }, total:240,
      customParameters:[{key:'size',label:'长度',default:40,min:10,max:100}],
      bones:[bone(11,{x:10,y:0,time:5,length:40,mods:[formula('length','param.size-base',{sample:'spawn'}),
        formula('x','30-base',{sample:'spawn'}),formula('duration','30-base')]}),
        bone(12,{x:0,y:0,time:5,mods:[formula('length','random_range(20,80)-base',{sample:'spawn'})]})] };
    const instance=(id,extra={})=>bone(id,{kind:'presetInstance',presetId:10,x:200,y:200,time:20,angle:0,duration:-1,...extra});
    const page=await open(project([instance(1,{mirrorX:1,mods:[formula('param.size','70-base',{sample:'spawn'})]}),
      instance(2,{x:400})],{presets:[preset]}));
    try {
      const result=await page.evaluate(()=>{const d=window.__tlDebug; d.seek(25);
        const frames=d.activeEmissions.map(b=>{const v=d.view(b);return {root:b.emissionRoot,x:v.x,length:v.length,time:b.time};});
        d.seek(26);const lengths=d.activeEmissions.map(b=>d.view(b).length);
        return {frames,lengths,code:d.export()};});
      const left=result.frames.filter(b=>b.root===1),right=result.frames.filter(b=>b.root===2);
      assert.equal(left.length,2);assert.equal(right.length,2);
      assert.deepEqual([left[0].x,left[0].length,left[0].time],[170,70,25]);
      assert.deepEqual([right[0].x,right[0].length,right[0].time],[430,40,25]);
      assert.notEqual(left[1].length,right[1].length);
      assert.deepEqual(result.lengths,result.frames.map(b=>b.length));
      assert.doesNotMatch(result.code,/param\.|random_range|NaN|undefined/);
    } finally {await page.close();}
  });

  await t.test('formula spawn times drive parent links, follow lifetimes and soul continuity', async () => {
    const page = await open(project([
      bone(1, { hspeed: 1, duration: 10, mods: [formula('time', '20-base')] }),
      bone(2, { x: 200, time: 20, parentBinding: { id: 1, at: 20, parentStart: 20,
        pose: { x: 100, y: 100, angle: 0 } } }),
      bone(3, { x: 200, time: 20, follow: 1, follow_target: 1 }),
      bone(4, { kind: 'soulRed', x: 310, y: 300, duration: -1, resetPosition: 1,
        tws: [{ prop: 'x', from: 310, to: 350, dur: 40, delay: 0, type: 'LINEAR', ease: 'IN' }] }),
      bone(5, { kind: 'soulGreen', time: 80, duration: -1, mods: [formula('time', '10-base')] }),
      bone(6, { kind: 'soulYellow', time: 20, duration: -1, mods: [formula('time', '30-base')] })
    ]));
    try {
      const result = await page.evaluate(() => {
        const d = window.__tlDebug;
        const linked = [25, 50].map(frame => { d.seek(frame); return d.state.bones.slice(1, 3).map(b => d.view(b).x); });
        d.seek(10); const green = d.view(d.state.bones[4]).x;
        d.seek(30); const yellow = d.view(d.state.bones[5]).x;
        let code, error; try { code = d.export(); } catch (e) { error = e.message; }
        return { linked, green, yellow, code, error };
      });
      assert.deepEqual(result.linked, [[205, 205], [209, 209]]);
      assert.deepEqual([result.green, result.yellow], [320, 320]);
      assert.equal(result.error, undefined);
      assert.doesNotMatch(result.code, /NaN|undefined/);
    } finally { await page.close(); }
  });

  await t.test('creation formulas resolve parameter dependencies in any order and reject real cycles', async () => {
    const preset={id:10,name:'参数依赖',board:{...board,x:0,y:0},total:240,
      customParameters:[{key:'a',label:'A',default:1},{key:'b',label:'B',default:2}],
      bones:[bone(11,{x:0,y:0})],parameterBindings:[{objectId:11,path:'length',expr:'a * 10'}]};
    for (const cyclic of [false,true]) {
      const page=await open(project([bone(1,{kind:'presetInstance',presetId:10,duration:-1,
        mods:[formula('param.a','param.b * 2 - base',{sample:'spawn'}),
          formula('param.b',cyclic?'param.a-base':'6-base',{sample:'spawn'})]})],{presets:[preset]}));
      try {
        const result=await page.evaluate(()=>{const d=window.__tlDebug;d.seek(0);let code,error;
          try {code=d.export();}catch(e){error=e.message;}
          return {code,error,lengths:d.activeEmissions.map(b=>d.view(b).length)};});
        if (cyclic) assert.match(result.error,/循环引用/);
        else {assert.equal(result.error,undefined);assert.deepEqual(result.lengths,[120]);}
      } finally {await page.close();}
    }
  });
});
