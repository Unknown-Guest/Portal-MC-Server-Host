const path = require('path');
// Refuses any path that would leave the server's own folder.
function safeJoin(root, rel = '') {
  const full = path.resolve(root, '.' + path.sep + rel);
  if (full !== path.resolve(root) && !full.startsWith(path.resolve(root) + path.sep)) throw new Error('That path is outside the server folder');
  return full;
}
module.exports = { safeJoin };
