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

// Fixed command lists only — no user input reaches a shell.
function plan(platform, wayland, output) {
  if (platform === 'darwin') return [['screencapture', ['-i', '-x', output]]];
  if (platform === 'win32') {
    return [['powershell', ['-NoProfile', '-STA', '-File', path.join(__dirname, 'capture-windows.ps1'), '-Output', output]]];
  }
  if (platform === 'linux' && wayland) {
    return [['slurp', []], ['grim', ['-g', '<geometry>', output]]];
  }
  return [['scrot', ['-s', output]]];
}

function region(output, { platform = process.platform, wayland = Boolean(process.env.WAYLAND_DISPLAY), runner = run } = {}) {
  let geometry = '';
  for (const [cmd, args] of plan(platform, wayland, output)) {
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
