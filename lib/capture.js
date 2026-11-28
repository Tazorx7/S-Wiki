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

// Interactive selectors use exit 1 for "user cancelled"; other tools use it for errors.
const CANCELLABLE = new Set(['slurp', 'gnome-screenshot', 'screencapture', 'scrot']);

// Fixed command lists only — no user input reaches a shell.
// Each candidate is a sequence of steps; region() tries the next one if a tool fails.
function plans(platform, wayland, output, has = available) {
  if (platform === 'darwin') return [[['screencapture', ['-i', '-x', output]]]];
  if (platform === 'win32') {
    return [[['powershell', ['-NoProfile', '-STA', '-File', path.join(__dirname, 'capture-windows.ps1'), '-Output', output]]]];
  }
  if (platform === 'linux' && wayland) {
    const candidates = [];
    const portal = path.join(__dirname, 'capture-portal.py');
    if (has('slurp') && has('grim')) candidates.push([['slurp', []], ['grim', ['-g', '<geometry>', output]]]);
    if (has('python3')) {
      // Portal sees native Wayland windows; X11 capture does not. Try silently first,
      // then the automatic UI path used by GNOME when the access dialog is unavailable.
      candidates.push([['python3', [portal, output]]]);
      candidates.push([['python3', [portal, output, 'interactive']]]);
    }
    if (has('gnome-screenshot')) candidates.push([['gnome-screenshot', ['-a', '-f', output]]]);
    // X11 fallback: full-screen only, and black for native Wayland windows.
    if (has('ffmpeg')) {
      candidates.push([['ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'x11grab', '-i', '<display>', '-frames:v', '1', output]]]);
    }
    if (!candidates.length) candidates.push([['slurp', []], ['grim', ['-g', '<geometry>', output]]]); // error names the missing tools
    return candidates;
  }
  return [[['scrot', ['-s', output]]]];
}

function plan(platform, wayland, output, has = available) {
  return plans(platform, wayland, output, has)[0];
}

function region(output, { platform = process.platform, wayland = Boolean(process.env.WAYLAND_DISPLAY), runner = run, has = available } = {}) {
  let firstError = '';
  for (const steps of plans(platform, wayland, output, has)) {
    let geometry = '';
    let failed = false;
    for (const [cmd, args] of steps) {
      const resolved = args.map(a => {
        if (a === '<geometry>') return geometry;
        if (a === '<display>') return process.env.DISPLAY || ':0';
        return a;
      });
      const r = runner(cmd, resolved);
      if (r.status === 1 && CANCELLABLE.has(cmd)) return null; // user cancelled the selection
      if (r.status !== 0) {
        firstError = firstError || `${cmd} failed: ${(r.stderr || r.error).trim() || `exit ${r.status}`}`;
        failed = true;
        break;
      }
      if (cmd === 'slurp') geometry = r.stdout.trim();
    }
    if (!failed && fs.existsSync(output)) return output;
  }
  if (firstError) throw Object.assign(new Error(firstError), { code: 2 });
  return null;
}

module.exports = { plan, plans, region, run };
