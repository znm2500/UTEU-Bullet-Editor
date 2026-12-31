import english from './en.js';
import japanese from './ja.js';
import russian from './ru.js';
import korean from './ko.js';

// Chinese source strings are the fallback. Keep saved names, enum values,
// formulas and executable code independent of the selected display language.
const locales = { en: english, 'zh-CN': {}, ja: japanese, ru: russian, ko: korean };
const preference = 'uteu_locale';
const defaultLocale = 'en';
// Controls created before initLanguage must retain their source keys until
// the initial DOM scan registers them for subsequent language changes.
let locale = 'zh-CN';
export function msg(source, values) {
  const key = source.trim();
  const catalog = locales[locale];
  const text = Object.hasOwn(catalog, key) ? source.replace(key, () => catalog[key]) : source;
  if (!values) return text;
  return text.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (placeholder, name) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder);
}

export function initLanguage(select, labels, refresh) {
  const updates = [];
  const register = (source, write) => {
    if (Object.hasOwn(english, source.trim())) updates.push(() => write(msg(source)));
  };
  // Capture static controls before rendering project content. Dynamic controls
  // call msg when rendered. Never rescan the user's scene for matching words.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement.closest('script,style,textarea,[translate=no]')) continue;
    register(node.data, value => { if (node.isConnected) node.data = value; });
  }
  const attributes = ['title', 'aria-label', 'placeholder', 'alt', 'data-empty'];
  for (const el of document.querySelectorAll(attributes.map(attr => '[' + attr + ']').join(','))) {
    for (const attr of attributes) {
      if (el.hasAttribute(attr)) register(el.getAttribute(attr), value => el.setAttribute(attr, value));
    }
  }
  const visited = new Set();
  function collect(obj) {
    if (!obj || typeof obj !== 'object' || visited.has(obj)) return;
    visited.add(obj);
    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === 'string') register(value, text => { obj[key] = text; });
      else collect(value);
    }
  }
  collect(labels);
  function apply(code) {
    locale = Object.hasOwn(locales, code) ? code : defaultLocale;
    document.documentElement.lang = locale;
    select.value = locale;
    for (const update of updates) update();
  }
  apply(localStorage.getItem(preference));
  select.addEventListener('change', () => {
    apply(select.value);
    localStorage.setItem(preference, locale);
    refresh();
  });
}
