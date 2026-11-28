'use strict';

const { spawnSync } = require('node:child_process');

function plan(platform, wayland) {
  if (platform === 'darwin') return ['pbcopy', []];
  if (platform === 'win32') return ['clip.exe', []];
  return wayland ? ['wl-copy', []] : ['xclip', ['-selection', 'clipboard']];
}

function copy(text, { platform = process.platform, wayland = Boolean(process.env.WAYLAND_DISPLAY), runner } = {}) {
  const [cmd, args] = plan(platform, wayland);
  const execute = runner || ((c, a) => {
    const r = spawnSync(c, a, { input: text, encoding: 'utf8', timeout: 5000 });
    return { status: r.status === null ? -1 : r.status };
  });
  return execute(cmd, args).status === 0;
}

module.exports = { plan, copy };
