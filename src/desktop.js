import { msg } from './i18n.js';
const invoke = window.__TAURI__?.core?.invoke;

async function call(command, args) {
  try { return await invoke(command, args); }
  catch (error) { throw new Error(msg(String(error))); }
}

function encode(blob) {
  if (blob.size > 32 * 1024 * 1024) throw new Error(msg('单个文件不能超过 32 MiB'));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export const desktop = {
  available: Boolean(invoke),
  openLibrary: () => call('open_library'),
  listLibrary: () => call('list_library'),
  saveJson: (folder, name, data) => call('save_json', { folder, name, data }),
  async storeAsset(project, name, file) {
    return call('store_asset', { project, name, base64: await encode(file) });
  },
  exportPackage: (name, files) => call('export_package', { name, files }),
  async exportFile(name, blob) {
    return call('export_file', { name, base64: await encode(blob) });
  }
};

let hideTimer;
export function notify(message, error = false) {
  const status = document.querySelector('#toast');
  clearTimeout(hideTimer);
  status.textContent = message;
  status.classList.toggle('error', error);
  status.hidden = false;
  hideTimer = setTimeout(() => { status.hidden = true; }, error ? 6500 : 2300);
}
