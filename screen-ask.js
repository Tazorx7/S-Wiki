#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline/promises');

const { loadConfig, loadKeyMap, saveKeyMap } = require('./lib/config');
const capture = require('./lib/capture');
const clipboard = require('./lib/clipboard');
const gemini = require('./lib/gemini');
const openrgb = require('./lib/openrgb');

const ROOT = __dirname;

function fail(message, code = 1) {
  console.error(`screen-ask: ${message}`);
  process.exitCode = code;
}

async function setupKeys() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const devices = await openrgb.listDevices();
    if (!devices.length) {
      fail('No OpenRGB devices found. Start OpenRGB with the SDK server enabled.', 1);
      return;
    }
    for (const device of devices) {
      console.log(`[${device.index}] ${device.name}`);
      device.leds.forEach((name, index) => console.log(`    ${index}: ${name}`));
    }

    const map = {};
    for (const letter of ['A', 'B', 'C', 'D']) {
      const input = (await rl.question(`${letter} LED index (device:index, blank to skip): `)).trim();
      if (!input) continue;
      const match = /^(\d+):(\d+)$/.exec(input);
      const device = match && devices[Number(match[1])];
      if (!device || Number(match[2]) >= device.leds.length) {
        console.error(`  skipped: "${input}" is not a listed LED`);
        continue;
      }
      map[letter] = { device: Number(match[1]), led: Number(match[2]) };
    }
    saveKeyMap(ROOT, map);
    console.log('Saved config.json');
  } catch (err) {
    fail(err.message, 1);
  } finally {
    rl.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--help' || args[0] === '-h') {
    console.log('Usage: screen-ask [question]  |  screen-ask --setup-keys');
    return;
  }
  if (args[0] === '--setup-keys') return setupKeys();

  if (typeof process.loadEnvFile !== 'function') {
    fail('Node.js 20.12 or newer is required', 1);
    return;
  }

  let config;
  try {
    config = loadConfig(ROOT);
  } catch (err) {
    fail(err.message, 1);
    return;
  }

  const question = args.join(' ').trim().slice(0, 2000) || 'Answer what is shown in this screenshot.';
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screen-ask-'));
  try {
    const imagePath = path.join(tempDir, 'capture.png');
    if (!capture.region(imagePath)) return; // user cancelled

    const { answer, choices } = await gemini.ask({
      imagePath,
      question,
      key: config.key,
      model: config.model,
      root: ROOT,
    });

    console.log(answer);
    clipboard.copy(answer);
    if (choices.length) await openrgb.flash(choices, loadKeyMap(ROOT));
  } catch (err) {
    fail(err.message, err.code || 3);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main();
