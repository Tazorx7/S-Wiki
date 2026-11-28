'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { plan, region } = require('../lib/capture');

test('capture command per platform', () => {
  const has = () => true;
  assert.deepEqual(plan('linux', true, '/tmp/a.png', has), [['slurp', []], ['grim', ['-g', '<geometry>', '/tmp/a.png']]]);
  assert.deepEqual(plan('linux', false, '/tmp/a.png', has), [['scrot', ['-s', '/tmp/a.png']]]);
  assert.deepEqual(plan('darwin', false, '/tmp/a.png', has), [['screencapture', ['-i', '-x', '/tmp/a.png']]]);
  assert.equal(plan('win32', false, '/tmp/a.png', has)[0][0], 'powershell');
});

test('wayland falls back to gnome-screenshot when slurp/grim are absent', () => {
  const has = cmd => cmd === 'gnome-screenshot';
  assert.deepEqual(plan('linux', true, '/tmp/a.png', has), [['gnome-screenshot', ['-a', '-f', '/tmp/a.png']]]);
});

test('wayland falls back to full-screen ffmpeg when selectors are absent', () => {
  const has = cmd => cmd === 'ffmpeg';
  assert.equal(plan('linux', true, '/tmp/a.png', has)[0][0], 'ffmpeg');
});

test('wayland uses the portal helper when available', () => {
  const has = cmd => cmd === 'python3';
  assert.deepEqual(plan('linux', true, '/tmp/a.png', has), [
    ['python3', [path.join(__dirname, '..', 'lib', 'capture-portal.py'), '/tmp/a.png']],
  ]);
});

test('portal exit 1 is a failure, not a cancelled selection', () => {
  const calls = [];
  const result = region(__filename, {
    platform: 'linux',
    wayland: true,
    has: cmd => cmd === 'python3' || cmd === 'ffmpeg',
    runner: cmd => {
      calls.push(cmd);
      return { status: cmd === 'python3' ? 1 : 0, stdout: '', stderr: 'portal failed', error: '' };
    },
  });
  assert.equal(result, __filename);
  assert.deepEqual(calls, ['python3', 'python3', 'ffmpeg']);
});

test('region tries the next capture candidate after a tool failure', () => {
  const calls = [];
  assert.throws(() => region('/tmp/never-created.png', {
    platform: 'linux',
    wayland: true,
    has: cmd => cmd === 'gnome-screenshot' || cmd === 'ffmpeg',
    runner: cmd => {
      calls.push(cmd);
      return { status: cmd === 'ffmpeg' ? 0 : 2, stdout: '', stderr: 'failed', error: '' };
    },
  }), /gnome-screenshot failed/);
  assert.deepEqual(calls, ['gnome-screenshot', 'ffmpeg']);
});

test('cancelled region selection returns null without touching the file', () => {
  const result = region('/tmp/never-created.png', {
    platform: 'linux',
    wayland: false,
    runner: () => ({ status: 1, stdout: '', stderr: '', error: '' }),
  });
  assert.equal(result, null);
});

test('wayland geometry from slurp is passed to grim', () => {
  const calls = [];
  region('/tmp/a.png', {
    platform: 'linux',
    wayland: true,
    has: () => true,
    runner: (cmd, args) => {
      calls.push([cmd, args]);
      return { status: 0, stdout: '10,20 100x50', stderr: '', error: '' };
    },
  });
  assert.deepEqual(calls[1], ['grim', ['-g', '10,20 100x50', '/tmp/a.png']]);
});
