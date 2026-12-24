// The server.properties settings shown as controls: [key, label, type or choices, default].
module.exports = [
  ['Gameplay', [
    ['gamemode', 'Game mode', ['survival', 'creative', 'adventure', 'spectator'], 'survival'],
    ['force-gamemode', 'Force game mode', 'bool', 'false'],
    ['difficulty', 'Difficulty', ['peaceful', 'easy', 'normal', 'hard'], 'easy'],
    ['hardcore', 'Hardcore', 'bool', 'false'],
    ['pvp', 'Player combat', 'bool', 'true'],
    ['allow-flight', 'Allow flight', 'bool', 'false'],
    ['spawn-protection', 'Spawn protection', 'number', '16'],
    ['enable-command-block', 'Command blocks', 'bool', 'false'],
  ]],
  ['World', [
    ['level-name', 'World folder', 'text', 'world'],
    ['level-seed', 'Seed', 'text', ''],
    ['level-type', 'World type', ['minecraft:normal', 'minecraft:flat', 'minecraft:large_biomes', 'minecraft:amplified'], 'minecraft:normal'],
    ['generate-structures', 'Structures', 'bool', 'true'],
    ['allow-nether', 'Nether', 'bool', 'true'],
    ['max-world-size', 'World size limit', 'number', '29999984'],
  ]],
  ['Players', [
    ['motd', 'Message', 'text', 'A Minecraft Server'],
    ['max-players', 'Max players', 'number', '20'],
    ['white-list', 'Whitelist', 'bool', 'false'],
    ['enforce-whitelist', 'Enforce whitelist', 'bool', 'false'],
    ['online-mode', 'Check accounts', 'bool', 'true'],
    ['player-idle-timeout', 'Idle kick (minutes)', 'number', '0'],
    ['hide-online-players', 'Hide player list', 'bool', 'false'],
  ]],
  ['Performance', [
    ['view-distance', 'View distance', 'number', '10'],
    ['simulation-distance', 'Simulation distance', 'number', '10'],
    ['entity-broadcast-range-percentage', 'Entity range (%)', 'number', '100'],
    ['max-tick-time', 'Watchdog (ms)', 'number', '60000'],
  ]],
  ['Network', [
    ['server-port', 'Port', 'number', '25565'],
    ['server-ip', 'Bind address', 'text', ''],
    ['enable-status', 'Show in server list', 'bool', 'true'],
    ['resource-pack', 'Resource pack link', 'text', ''],
    ['require-resource-pack', 'Require resource pack', 'bool', 'false'],
  ]],
];
