// The scene and its presets share one undo history. Entries for the same document
// share its save target, so a Save As remains in effect when undoing a property edit.
export function workspaceHistory() {
  const past = [], future = [];
  let anchor;
  const same = (a, b) => a?.file === b.file && a.json === b.json;
  function record(entry) {
    // Several controls capture a snapshot on focus, even if the user types nothing.
    if (!same(past.at(-1), entry)) {
      past.push(entry);
      if (past.length > 120) past.shift();
    }
    if (!same(anchor, entry)) future.length = 0;
  }
  function step(current, redo) {
    // A fresh edit can be followed by undo before the first redo request.
    if (!same(anchor, current)) future.length = 0;
    const source = redo ? future : past;
    while (source.length && same(source.at(-1), current)) source.pop();
    if (!source.length) return null;
    (redo ? past : future).push(current);
    anchor = source.pop();
    return anchor;
  }
  return { record, step };
}

// Persist the recovery information and the matching project in one atomic write.
// Only the local copy gets this field. Project files and GML keep their original format.
export function writeWorkspace(storage, key, json, name, dirty) {
  const info = JSON.stringify({ name, dirty });
  storage.setItem(key, json.slice(0, -1) + ',"_workspace":' + info + '}');
}

// Drafts and imported resources use separate databases. Listing drafts reads
// just the names, regardless of the size of the archived projects.
export function localDatabase(name) {
  let database;
  return async (mode, action) => {
    database ??= new Promise((resolve, reject) => {
      const opening = indexedDB.open(name, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore('entries', { keyPath: 'id' });
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    const db = await database;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('entries', mode);
      const request = action(tx.objectStore('entries'));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error);
    });
  };
}

// WebView2 may allow localStorage while its IndexedDB backing store is
// unavailable. Reserve a single fallback slot per project in that case.
export function projectDrafts(storage) {
  const request = localDatabase('uteu-drafts');
  const prefix = 'uteu_draft:';
  async function names() {
    const ids = await request('readonly', store => store.getAllKeys()).catch(() => []);
    const all = new Set(ids);
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(prefix)) all.add(key.slice(prefix.length));
    }
    return [...all].sort();
  }
  async function read(id) {
    const json = storage.getItem(prefix + id);
    return json === null ? request('readonly', store => store.get(id)) : { id, json };
  }
  async function write(draft) {
    try { await request('readwrite', store => store.put(draft)); }
    catch {
      storage.setItem(prefix + draft.id, draft.json);
      return;
    }
    storage.removeItem(prefix + draft.id);
  }
  async function remove(id, matches) {
    const key = prefix + id, local = storage.getItem(key);
    if (local !== null) {
      if (!matches(local)) return;
      storage.removeItem(key);
    }
    // Compare and delete in one transaction, so a late Ctrl+S can't erase
    // a newer draft which was written while the disk save was pending.
    try {
      await request('readwrite', store => {
        const result = store.get(id);
        result.onsuccess = () => {
          if (result.result && matches(result.result.json)) store.delete(id);
        };
        return result;
      });
    } catch (error) { if (local === null) throw error; }
  }
  return { names, read, write, remove };
}
