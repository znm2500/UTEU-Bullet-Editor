import { msg } from './i18n.js';
const invoke = window.__TAURI__?.core?.invoke;

async function call(command, args) {
  try { return await invoke(command, args); }
  catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    const prefix = '无效的文件名 ';
    throw new Error(text.startsWith(prefix)
      ? msg('无效的文件名 {name}', { name: text.slice(prefix.length) }) : msg(text));
  }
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
  openTutorial: () => call('open_tutorial'),
  listLibrary: () => call('list_library'),
  readProject: name => call('read_project', { name }),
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
