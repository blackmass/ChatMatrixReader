// The files of a plugin: everything it keeps is in its own folder `plugins/<dir>/` (since 4-0cr; before, its storage was `plugin-data/<id>.json` outside). `dir` is the name of the folder, which has nothing to do with the id of the plugin (4-0cz). `files` is the file access of the program
// (app/fs.js: read, write, list, remove; tests/memoryfiles.mjs is the stand-in). The calls of the plugin come through the bridge (core/pluginbridge.js, permission "files"), which checks the path and the quota; this
// only turns them into paths of the folder. No page, no program: tested in node.
export const folderOf = dir => `plugins/${dir}`;
export const storePath = dir => `${folderOf(dir)}/user/storage.json`;           // cmr.storage: the plugin's keys and values
export const oldStorePath = id => `plugin-data/${id}.json`;                    // (before 4-0cr)

// every file of the folder of a plugin with its size in bytes (for the quota): [[path inside the folder, bytes]]
export async function walkFolder(files, dir, rel = '', out = []) {
  let names = [];
  try { names = await files.list(rel ? `${folderOf(dir)}/${rel}` : folderOf(dir)); } catch { return out; }
  for (const n of names) {
    if (n.endsWith('/')) { if (out.length < 5000) await walkFolder(files, dir, rel + n, out); continue; }
    let t = null; try { t = await files.read(`${folderOf(dir)}/${rel}${n}`); } catch { /* unreadable: not counted */ }
    if (typeof t === 'string') out.push([rel + n, new TextEncoder().encode(t).length]);
  }
  return out;
}

// the storage of a plugin -> an object or null; the one of the old place is moved into the folder (and the old file goes) when the new one is not there yet. `note(text)`: for the log of the plugin
export async function loadStorage(files, dir, id, note = () => {}) {
  let t = await files.read(storePath(dir));
  if (!t) {
    const old = await files.read(oldStorePath(id)).catch(() => null);
    if (old) {
      try { JSON.parse(old); await files.write(storePath(dir), old); await files.remove(oldStorePath(id)).catch(() => {}); note('the storage moved into the folder of the plugin (user/storage.json)'); t = old; }
      catch { /* not usable: it starts empty (the old file stays where it is) */ }
    }
  }
  return t ? JSON.parse(t) : null;
}

// the hooks of the bridge for the files of one plugin; `dir` is the name of its folder, or a function that tells it (the folder is looked up when the call is made)
export const fileHooks = (files, dir) => {
  const d = typeof dir === 'function' ? dir : () => dir;
  return {
    filesRead: rel => files.read(`${folderOf(d())}/${rel}`),
    filesWrite: (rel, text) => files.write(`${folderOf(d())}/${rel}`, text),
    filesList: rel => files.list(rel ? `${folderOf(d())}/${rel}` : folderOf(d())),
    filesRemove: rel => files.remove(`${folderOf(d())}/${rel}`),
    filesWalk: () => walkFolder(files, d()),
  };
};
