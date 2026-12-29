import { msg } from './i18n.js';

const $ = id => document.getElementById(id);
export function presetParameterPanel(api) {
  const tools = api.tools;
  const author = $('preset-author-properties');
  let editing = null, authorSignature = '';
  function control(label, element, key, value) {
    const wrapper = document.createElement('label');
    wrapper.append(document.createTextNode(msg(label)), element);
    element.dataset.field = key;
    if (element.type === 'checkbox') element.checked = !!value;
    else element.value = value ?? '';
    return wrapper;
  }
  function input(type = 'text') {
    const element = document.createElement('input');
    element.type = type;
    if (type === 'number') element.step = 'any';
    return element;
  }
  function removeButton(row, remove = () => row.remove()) {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = msg('删除');
    button.addEventListener('click', () => { api.undo(); remove(); applyDraft(); });
    return button;
  }
  function parameterRow(parameter, open = false) {
    const row = document.createElement('div'); row.className = 'preset-parameter-row';
    const value = input('number'); value.required = true;
    api.configure(value, { type: 'number' });
    const valueLabel = control(parameter.label, value, 'default', parameter.default);
    // User-defined names are data, not translation keys.
    valueLabel.firstChild.data = parameter.label;
    valueLabel.title = msg('默认值');
    row.append(valueLabel);
    const options = document.createElement('details'); options.open = open;
    const summary = document.createElement('summary'); summary.textContent = msg('属性设置');
    const fields = document.createElement('div'); fields.className = 'grid2';
    options.append(summary, fields);
    for (const [key, label, type, fallback] of [
      ['label','属性名称','text',''], ['key','公式标识','text',''],
      ['min','最小值（可选）','number',''], ['max','最大值（可选）','number',''], ['integer','整数','checkbox',false]
    ]) {
      const element = input(type);
      if (type === 'text') { element.maxLength = key === 'key' ? 40 : 60; element.required = true; }
      if (type === 'number') api.configure(element, { type: 'number' });
      if (key === 'key') { element.pattern = '[A-Za-z][A-Za-z0-9_]*'; element.spellcheck = false; }
      fields.append(control(label, element, key, parameter[key] ?? fallback));
    }
    options.append(removeButton(row, () => {
      const key = row.querySelector('[data-field=key]').value;
      for (const binding of $('preset-parameter-bindings').children) {
        if (binding.querySelector('[data-field=expr]').value.match(/[A-Za-z_][A-Za-z0-9_]*/g)?.includes(key)) binding.remove();
      }
      row.remove();
    }));
    row.append(options); $('preset-parameter-definitions').append(row);
  }
  function bindingRow(binding = {}) {
    const row = document.createElement('div'); row.className = 'preset-binding-row';
    const target = document.createElement('select'), path = document.createElement('select'), expr = input();
    expr.required = true; expr.maxLength = 512; expr.spellcheck = false;
    expr.placeholder = 'i * spacing';
    target.append(new Option(msg('全部兼容对象'), '*'), ...editing.bones.map(b => new Option(api.label(b), String(b.id))));
    const refreshPaths = (selected, keepMissing = false) => {
      const fields = new Map();
      for (const bone of editing.bones.filter(b => target.value === '*' || String(b.id) === target.value)) {
        for (const [key, field] of tools.fields(bone)) if (!fields.has(key)) fields.set(key, field);
      }
      path.replaceChildren(...[...fields].map(([key, field]) => new Option(field.label + ' [' + key + ']', key)));
      if (selected && keepMissing && !fields.has(selected)) path.append(new Option(msg('属性已不存在') + ' [' + selected + ']', selected));
      if (selected && (keepMissing || fields.has(selected))) path.value = selected;
    };
    row.append(control('目标对象', target, 'objectId', binding.objectId ?? '*'),
      control('关联属性', path, 'path', ''), control('计算公式', expr, 'expr', binding.expr ?? ''));
    if (!target.value) {
      target.append(new Option(msg('对象已不存在') + ' #' + binding.objectId, String(binding.objectId)));
      target.value = String(binding.objectId);
    }
    refreshPaths(binding.path, true);
    target.addEventListener('input', () => refreshPaths(path.value));
    row.append(removeButton(row)); $('preset-parameter-bindings').append(row);
  }
  function readDraft() {
    const customParameters = [...$('preset-parameter-definitions').children].map(row => {
      const read = key => row.querySelector('[data-field="' + key + '"]');
      const item = { key: read('key').value.trim(), label: read('label').value.trim(),
        default: read('default').valueAsNumber, integer: read('integer').checked };
      for (const key of ['min','max']) if (read(key).value !== '') item[key] = read(key).valueAsNumber;
      return item;
    });
    const parameterBindings = [...$('preset-parameter-bindings').children].map(row => {
      const read = key => row.querySelector('[data-field="' + key + '"]').value;
      return { objectId: read('objectId') === '*' ? '*' : Number(read('objectId')), path: read('path'), expr: read('expr') };
    });
    const draft = { ...editing, customParameters, parameterBindings };
    draft.customParameters = tools.definitions(customParameters);
    draft.parameterBindings = tools.bindings(draft);
    tools.resolve(draft);
    return draft;
  }
  function signature(preset) {
    return JSON.stringify([preset.id, preset.customParameters, preset.parameterBindings,
      preset.bones.map(bone => [bone.id, api.label(bone), [...tools.fields(bone).keys()]]), document.documentElement.lang]);
  }
  function refreshAuthor() {
    const rows = [...$('preset-parameter-definitions').children];
    $('preset-parameter-empty').hidden = !!rows.length;
    $('preset-binding-add').disabled = !editing?.bones.length || !rows.length;
    for (const row of rows) row.querySelector('label').firstChild.data = row.querySelector('[data-field=label]').value;
  }
  function applyDraft() {
    if (!editing || !api.editing()) return;
    refreshAuthor();
    try {
      const draft = readDraft();
      editing.customParameters = draft.customParameters; editing.parameterBindings = draft.parameterBindings;
      authorSignature = signature(editing);
      $('preset-parameter-error').textContent = '';
      api.commit();
    } catch (error) { $('preset-parameter-error').textContent = error.message; }
  }
  author.addEventListener('focusin', event => { if (event.target.matches('input,select')) api.undo(); });
  author.addEventListener('input', event => { if (event.target.dataset.field) applyDraft(); });
  $('preset-parameter-add').addEventListener('click', () => {
    if (!editing) return;
    const keys = new Set();
    for (const element of $('preset-parameter-definitions').querySelectorAll('[data-field=key]')) keys.add(element.value);
    let index = 1;
    while (keys.has('parameter' + index)) index++;
    api.undo();
    parameterRow({ key: 'parameter' + index, label: msg('自定义属性') + ' ' + index, default: 0 }, true);
    applyDraft();
    $('preset-parameter-definitions').lastChild.querySelector('[data-field=label]').focus();
  });
  $('preset-binding-add').addEventListener('click', () => {
    if (!editing?.bones.length) return;
    api.undo();
    const bone = api.selection().find(item => editing.bones.includes(item)) || editing.bones[0];
    const occupied = [...$('preset-parameter-bindings').children].filter(row => {
      const id = row.querySelector('[data-field=objectId]').value;
      return id === '*' || id === String(bone.id);
    }).map(row => row.querySelector('[data-field=path]').value);
    const path = [...tools.fields(bone).keys()].find(key => !occupied.includes(key));
    bindingRow({ objectId: bone.id, path, expr: 'base' });
    $('preset-bindings').open = true;
    applyDraft();
  });
  function syncAuthor() {
    const active = api.editing() ? api.active() : null;
    author.hidden = !active;
    if (!active) { editing = null; authorSignature = ''; return; }
    editing = active;
    $('preset-parameters-name').textContent = active.name;
    const next = signature(active);
    if (next === authorSignature) return;
    authorSignature = next;
    $('preset-parameter-definitions').replaceChildren(); $('preset-parameter-bindings').replaceChildren();
    for (const parameter of active.customParameters || []) parameterRow(parameter);
    for (const binding of active.parameterBindings || []) bindingRow(binding);
    refreshAuthor();
    try { tools.resolve(active); $('preset-parameter-error').textContent = ''; }
    catch (error) { $('preset-parameter-error').textContent = error.message; $('preset-bindings').open = true; }
  }

  function renderValues(container, preset, overrides, change, error) {
    const definitions = tools.definitions(preset?.customParameters);
    const signature = JSON.stringify([preset?.id, definitions, document.documentElement.lang]);
    if (container.dataset.signature !== signature) {
      container.dataset.signature = signature;
      container.replaceChildren();
      for (const parameter of definitions) {
        const label = document.createElement('label'); label.textContent = parameter.label;
        const element = input('number'); element.dataset.parameter = parameter.key;
        api.configure(element, { type: parameter.integer ? 'integer' : 'number', minimum: parameter.min, maximum: parameter.max });
        element.addEventListener('blur', () => { element.value = element.dataset.acceptedValue; });
        const current = document.createElement('small');
        current.className = 'hint preset-parameter-current'; current.dataset.currentParameter = parameter.key;
        element.title = 'param.' + parameter.key;
        label.append(element, current); container.append(label);
      }
      error.textContent = '';
    }
    const values = preset ? tools.values(preset, overrides) : {};
    for (const element of container.querySelectorAll('input[data-parameter]')) {
      const value = values[element.dataset.parameter];
      element.dataset.acceptedValue = value;
      api.setValue(element, value);
    }
    container.oninput = event => {
      const element = event.target, key = element.dataset.parameter;
      if (!key || !Number.isFinite(element.valueAsNumber)) return;
      try {
        change(key, element.valueAsNumber);
        error.textContent = '';
      } catch (reason) {
        error.textContent = reason.message;
        if (element !== document.activeElement) element.value = element.dataset.acceptedValue;
      }
    };
  }
  function sync() {
    syncAuthor();
    try {
      const selection = api.selection(), instance = selection[0];
      const preset = instance?.kind === 'presetInstance' ? api.find(instance.presetId) : null;
      const compatible = preset && selection.every(b => b.kind === 'presetInstance' && b.presetId === preset.id);
      const parameterTracks = instance && [...instance.tws || [], ...instance.mods || []].some(track => track.prop?.startsWith('param.'));
      $('preset-custom-properties').hidden = !compatible || !preset.customParameters?.length && !parameterTracks;
      if (compatible) {
        renderValues($('preset-instance-values'), preset, instance.presetValues || {}, (key, value) => {
          const changes = selection.map(b => ({ bone: b, values: tools.sparseValues(preset, { ...b.presetValues, [key]: value }) }));
          for (const change of changes) tools.resolve(preset, change.values);
          for (const { bone, values } of changes) {
            if (Object.keys(values).length) bone.presetValues = values;
            else delete bone.presetValues;
          }
          api.commit();
        }, $('preset-instance-error'));
        $('preset-instance-status').textContent = api.instanceError(instance) || '';
      } else $('preset-instance-error').textContent = '';
    } catch (error) { $('preset-instance-error').textContent = error.message; }
  }
  $('preset-instance-values').addEventListener('focusin', api.undo);
  $('preset-instance-reset').addEventListener('click', () => {
    api.undo(); for (const bone of api.selection()) delete bone.presetValues;
    $('preset-instance-error').textContent = ''; api.commit();
  });
  function preview(time) {
    const instance = api.selection()[0];
    if (instance?.kind !== 'presetInstance') return;
    try {
      const values = api.preview(instance, Math.max(instance.time, time));
      for (const output of $('preset-instance-values').querySelectorAll('[data-current-parameter]')) {
        const key = output.dataset.currentParameter;
        output.textContent = 'param.' + key + String.fromCharCode(10) + msg('当前值：') + Number(values[key]?.toFixed(3));
      }
      $('preset-instance-status').textContent = api.instanceError(instance) || '';
    } catch (error) { $('preset-instance-status').textContent = error.message; }
  }
  return { sync, preview };
}
