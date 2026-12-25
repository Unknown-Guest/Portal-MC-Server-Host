// Line icons drawn the same way on every PC (no emoji).
const PATHS = {
  Start: 'M7 4l13 8-13 8z', Stop: 'M6 6h12v12H6z', Restart: 'M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7', Kill: 'M12 3v9M6.3 6.8a8 8 0 1 0 11.4 0',
  Overview: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', 'Remote access': 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  Status: 'M3 12h4l3-8 4 16 3-8h4', Console: 'M4 6l6 6-6 6M12 19h8', Players: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 0 1 0 7M18 15c3 .5 4 3 4 6',
  Mods: 'M10 4a2 2 0 0 1 4 0v2h5v5h-2a2 2 0 0 0 0 4h2v5H5v-5h2a2 2 0 0 0 0-4H5V6h5z', Worlds: 'M12 3l9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8',
  Files: 'M3 6h6l2 3h10v10H3z', Backups: 'M4 5h16v4H4zM6 9v10h12V9M10 13h4', Schedule: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l4 2',
  Configuration: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', Settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  'New server': 'M12 5v14M5 12h14', 'New world': 'M12 5v14M5 12h14', 'New folder': 'M3 6h6l2 3h10v10H3zM12 12v4M10 14h4', 'Add task': 'M12 5v14M5 12h14',
  Upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', 'Import .zip': 'M12 4v12M7 11l5 5 5-5M4 20h16', 'Add .jar': 'M12 4v12M7 11l5 5 5-5M4 20h16', Install: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  Search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4', Copy: 'M9 9h11v11H9zM5 15H4V4h11v1', 'Back up now': 'M12 16V4M7 9l5-5 5 5M4 20h16',
  Delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', 'Delete server': 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', Remove: 'M6 6l12 12M18 6L6 18',
  Save: 'M5 12l5 5 9-10', Send: 'M4 12l16-8-6 16-3-7z', Up: 'M12 19V5M6 11l6-6 6 6', 'Open folder': 'M3 6h6l2 3h10l-3 10H3z',
  Rename: 'M4 20h4L19 9l-4-4L4 16z', Duplicate: 'M9 9h11v11H9zM5 15H4V4h11v1', 'Change version': 'M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7',
  Favourite: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.7l6.2-.9z', Unfavourite: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.7l6.2-.9z',
  Restore: 'M4 11a8 8 0 1 1 2.3 6.3M4 4v7h7', App: 'M4 5h16v14H4zM4 9h16', 'Choose folder': 'M3 6h6l2 3h10v10H3z', 'Turn off': 'M6 6l12 12M18 6L6 18', 'Open kept backups': 'M3 6h6l2 3h10l-3 10H3z',
  'Sign out': 'M10 4H4v16h6M16 8l4 4-4 4M20 12H9', 'Sign out everyone': 'M10 4H4v16h6M16 8l4 4-4 4M20 12H9',
  'Check for updates': 'M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7', 'Restart and update': 'M12 4v11M7 10l5 5 5-5M5 20h14',
  file: 'M6 3h9l4 4v14H6zM15 3v4h4', folder: 'M3 6h6l2 3h10v10H3z', server: 'M4 4h16v7H4zM4 13h16v7H4zM8 7.5h.01M8 16.5h.01',
};
PATHS.Plugins = PATHS.Mods;
function icon(name) {
  if (!PATHS[name]) return null;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}
