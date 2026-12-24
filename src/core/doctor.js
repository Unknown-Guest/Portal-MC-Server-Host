// Reads the end of the console for common reasons a server fails, and offers a fix.
const RULES = [
  [/FAILED TO BIND|Address already in use|Port \d+ is already in use/i, 'Port already in use', 'port', 'Use a free port'],
  [/OutOfMemoryError/, 'Ran out of memory', 'memory', 'Add 2 GB'],
  [/Could not reserve enough space|Invalid maximum heap size/, 'Too much memory set for this PC', 'lessMemory', 'Use less memory'],
  [/Unrecognized (VM )?option|Could not create the Java Virtual Machine/, 'A Java flag is not accepted', 'flags', 'Clear Java flags'],
  [/Could not load '(?:plugins[\\/])?([^']+\.jar)'/, 'A plugin failed to load', 'disable', 'Turn the plugin off'],
  [/requires .+ which is missing|Missing or unsupported mandatory dependencies|Mod resolution encountered|incompatible mod/i, 'A mod is missing another mod it needs'],
  [/invalid dist DEDICATED_SERVER|environment type SERVER|class net[./]minecraft[./]client/i, 'A mod only works on players’ games, not servers'],
  [/session\.lock|already locked/i, 'The world is open somewhere else'],
  [/No space left|not enough space on the disk/i, 'The disk is full'],
  [/Failed to load level|Exception reading .*level\.dat|Corrupt(ed)? (chunk|level)/i, 'The world may be damaged. Restore a backup.'],
];
function diagnose(lines) {
  for (const line of lines.slice(-300).reverse()) {
    for (const [re, title, fix, label] of RULES) {
      const m = re.exec(line);
      if (m) return { title, detail: line.slice(0, 300), fix: fix || null, label: label || null, file: fix === 'disable' ? m[1].split(/[\\/]/).pop() : null };
    }
  }
  return null;
}
module.exports = { diagnose };
