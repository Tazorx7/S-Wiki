'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 120000 });
  return {
    status: r.status === null ? -1 : r.status,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    error: r.error ? r.error.message : '',
  };
}

function available(cmd) {
  return (process.env.PATH || '').split(path.delimiter).some(dir => {
    try {
      fs.accessSync(path.join(dir, cmd), fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

// Fixed command lists only — no user input reaches a shell.
function plan(platform, wayland, output, has = available) {
  if (platform === 'darwin') return [['screencapture', ['-i', '-x', output]]];
  if (platform === 'win32') {
    return [['powershell', ['-NoProfile', '-STA', '-File', path.join(__dirname, 'capture-windows.ps1'), '-Output', output]]];
  }
  if (platform === 'linux' && wayland) {
    if (has('slurp') && has('grim')) return [['slurp', []], ['grim', ['-g', '<geometry>', output]]];
    if (has('gnome-screenshot')) return [['gnome-screenshot', ['-a', '-f', output]]];
    return [['slurp', []], ['grim', ['-g', '<geometry>', output]]]; // error names the missing tools
  }
  return [['scrot', ['-s', output]]];
}

function region(output, { platform = process.platform, wayland = Boolean(process.env.WAYLAND_DISPLAY), runner = run, has = available } = {}) {
  let geometry = '';
  for (const [cmd, args] of plan(platform, wayland, output, has)) {
    const r = runner(cmd, args.map(a => (a === '<geometry>' ? geometry : a)));
    if (r.status === 1) return null; // user cancelled the selection
    if (r.status !== 0) {
      const detail = (r.stderr || r.error).trim() || `exit ${r.status}`;
      throw Object.assign(new Error(`${cmd} failed: ${detail}`), { code: 2 });
    }
    if (cmd === 'slurp') geometry = r.stdout.trim();
  }
  return fs.existsSync(output) ? output : null;
}

module.exports = { plan, region, run };
