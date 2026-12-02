// The files of a plugin in its own folder (app/core/pluginfiles.js): paths, the walk, the move of the old storage
import { folderOf, storePath, oldStorePath, walkFolder, loadStorage, fileHooks } from '../app/core/pluginfiles.js';
import { memoryFiles } from './memoryfiles.mjs';
import { check, eq } from './helpers.mjs';

const ID = 'some-plugin-0123456789ab', DIR = 'my folder';
eq([folderOf(DIR), storePath(DIR), oldStorePath(ID)], ['plugins/' + DIR, `plugins/${DIR}/user/storage.json`, `plugin-data/${ID}.json`], 'pluginfiles: the paths (the folder has its own name, the old storage was named by the id)');
{ const f = memoryFiles({ [`plugins/${DIR}/plugin.json`]: '{}', [`plugins/${DIR}/data/items.json`]: 'abc', [`plugins/${DIR}/user/learned.json`]: '한글', 'plugins/other/x': 'zzzz' });
  eq((await walkFolder(f, DIR)).sort(), [['data/items.json', 3], ['plugin.json', 2], ['user/learned.json', 6]], 'pluginfiles: the walk lists every file of the folder only, the size in bytes');
  const h = fileHooks(f, DIR);
  await h.filesWrite('user/a.txt', 'hi'); eq([await h.filesRead('user/a.txt'), await f.read(`plugins/${DIR}/user/a.txt`), await h.filesList('user')], ['hi', 'hi', ['a.txt', 'learned.json']], 'pluginfiles: the hooks work inside the folder');
  await h.filesRemove('user/a.txt'); eq(await h.filesRead('user/a.txt'), null, 'pluginfiles: removed');
  check((await h.filesList('')).includes('data/') && !(await h.filesList('')).includes('other/'), 'pluginfiles: the list of the folder itself');
}
{ // the storage: the new place first; the old one is moved when the new is not there
  const notes = [];
  const f = memoryFiles({ [oldStorePath(ID)]: '{"a":1}' });
  eq([await loadStorage(f, DIR, ID, t => notes.push(t)), await f.read(storePath(DIR)), await f.read(oldStorePath(ID)), notes.length], [{ a: 1 }, '{"a":1}', null, 1], 'pluginfiles: the old storage is moved into the folder and the old file goes');
  eq(await loadStorage(f, DIR, ID), { a: 1 }, 'pluginfiles: and read from the new place afterwards');
  const g = memoryFiles({ [storePath(DIR)]: '{"n":2}', [oldStorePath(ID)]: '{"old":1}' });
  eq([await loadStorage(g, DIR, ID), await g.read(oldStorePath(ID))], [{ n: 2 }, '{"old":1}'], 'pluginfiles: the new one wins; the old one is not touched');
  eq(await loadStorage(memoryFiles(), DIR, ID), null, 'pluginfiles: nothing there: null');
  const bad = memoryFiles({ [oldStorePath(ID)]: 'not json' });
  eq([await loadStorage(bad, DIR, ID), await bad.read(oldStorePath(ID))], [null, 'not json'], 'pluginfiles: an old file that is not JSON starts empty and stays');
}
