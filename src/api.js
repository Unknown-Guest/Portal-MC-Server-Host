// Every action the window can ask for, in one place.
const fs = require('fs');
const path = require('path');
const files = require('./core/files');
const mods = require('./core/mods');
const versions = require('./core/versions');
const players = require('./core/players');
const worlds = require('./core/worlds');
const PROPERTIES = require('./core/properties');

module.exports = function api(m, { pickFiles, openFolder, trash, stats, scheduler, web, startup, pickFolder, updates }) {
  const all = {
    list: () => m.list(),
    versions: (type) => versions.list(type),
    create: (opts) => m.create(opts),
    start: (id) => m.start(id),
    stop: (id) => m.stop(id),
    kill: (id) => m.kill(id),
    command: (id, text) => m.command(id, text),
    history: (id) => ({ lines: m.history(id), n: m.logCount(id) }),
    remove: (id) => m.remove(id),
    settings: (id) => m.settings(id),
    saveSettings: (id, s) => { m.mustBeStopped(id); m.saveSettings(id, s); },
    propsGet: (id) => ({ groups: PROPERTIES, values: m.readProps(id) }),
    propsSave: (id, changes) => m.saveProps(id, changes),
    restart: (id) => m.restart(id),
    changeVersion: (id, v) => m.changeVersion(id, v),
    duplicate: (id) => m.duplicate(id),
    stats: (id) => stats.get(id),
    overview: () => m.list().map((s) => ({ ...s, now: stats.get(s.id).at(-1) || null })),
    players: (id) => players.lists(m, id),
    playerAction: (id, action, name) => players.act(m, id, action, name),
    schedules: (id) => scheduler.list(id),
    scheduleAdd: (id, s) => scheduler.add(id, s),
    scheduleToggle: (id, t) => scheduler.toggle(id, t),
    scheduleRemove: (id, t) => scheduler.remove(id, t),
    fileRename: (id, rel, name) => files.rename(m.dir(id), rel, name),
    fix: (id) => m.fix(id),
    worlds: (id) => worlds.list(m, id),
    worldUse: (id, name) => worlds.use(m, id, name),
    worldRemove: (id, name) => worlds.remove(m, id, name),
    worldImport: async (id) => {
      m.mustBeStopped(id);
      const [file] = await pickFiles([{ name: 'Zip files', extensions: ['zip'] }]);
      if (file) await worlds.importZip(m, id, file);
    },
    webGet: () => ({ ...web.get(), address: m.lanAddress() }),
    webSet: (cfg) => web.set(all, cfg),
    webSignOut: () => web.signOut(),
    updateGet: () => updates.get(),
    updateCheck: () => updates.check(),
    updateInstall: () => updates.install(),
    openFolder: (id) => openFolder(m.dir(id)),
    filesList: (id, rel) => files.list(m.dir(id), rel),
    fileRead: (id, rel) => files.read(m.dir(id), rel),
    fileWrite: (id, rel, body) => files.write(m.dir(id), rel, body),
    fileMkdir: (id, rel) => files.mkdir(m.dir(id), rel),
    fileDelete: (id, rel) => trash(files.entry(m.dir(id), rel)),
    fileUpload: async (id, rel) => files.add(m.dir(id), rel, await pickFiles()),
    modsList: (id) => mods.list(m.dir(id), m.config(id)),
    modsSearch: (id, q) => mods.search(m.config(id), q),
    modsInstall: (id, project) => { m.mustBeStopped(id); return mods.install(m.dir(id), m.config(id), project); },
    modsToggle: (id, file) => { m.mustBeStopped(id); mods.toggle(m.dir(id), m.config(id), file); },
    modsRemove: (id, file) => { m.mustBeStopped(id); mods.remove(m.dir(id), m.config(id), file); },
    modsAdd: async (id) => {
      m.mustBeStopped(id);
      const dir = mods.folder(m.dir(id), m.config(id));
      files.add(dir, '', await pickFiles([{ name: 'Jar files', extensions: ['jar'] }]));
    },
    backups: (id) => m.backups(id),
    backupInfo: (id) => ({ list: m.backups(id), keep: m.config(id).keepBackups || 0, free: m.freeSpace() }),
    backupKeep: (id, count) => { m.setKeepCount(id, count); },
    favourite: (id, name, on) => { m.favourite(id, name, on); },
    disk: () => m.freeSpace(),
    appGet: () => ({ startWithWindows: startup.get(), backupCopy: m.appSettings().backupCopy || '' }),
    appStartup: (on) => startup.set(!!on),
    appPickCopy: async () => {
      const dir = await pickFolder();
      if (!dir) return;
      const data = path.resolve(m.dataDir);
      if (path.resolve(dir) === data || path.resolve(dir).startsWith(data + path.sep)) throw new Error('Choose a folder outside the app’s own data');
      m.saveAppSettings({ backupCopy: dir });
      for (const s of m.list()) await m.syncCopies(s.id);
    },
    appClearCopy: () => m.saveAppSettings({ backupCopy: '' }),
    openKept: () => { const d = path.join(m.dataDir, 'kept'); fs.mkdirSync(d, { recursive: true }); return openFolder(d); },
    backup: (id) => m.backup(id),
    restore: (id, name) => m.restore(id, name),
    deleteBackup: (id, name) => m.deleteBackup(id, name),
  };
  return all;
};
