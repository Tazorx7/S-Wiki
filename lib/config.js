'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

function loadConfig(root) {
  const envPath = path.join(root, '.env');
  if (fs.existsSync(envPath)) process.loadEnvFile(envPath);

  const key = process.env.GEMINI_API_KEY;
  if (!key || !key.trim()) {
    throw new Error('Missing GEMINI_API_KEY — copy .env.example to .env and add your key');
  }

  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  // The model name is interpolated into a URL path; keep it to a safe shape.
  if (!/^[A-Za-z0-9._-]+$/.test(model)) {
    throw new Error('Invalid GEMINI_MODEL (allowed: letters, digits, dot, underscore, dash)');
  }
  return { key: key.trim(), model };
}

function validateKeyMap(map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) {
    throw new Error('Invalid config.json');
  }
  for (const [letter, entry] of Object.entries(map)) {
    if (!/^[A-Z]$/.test(letter) || !entry ||
        !Number.isInteger(entry.device) || entry.device < 0 ||
        !Number.isInteger(entry.led) || entry.led < 0) {
      throw new Error('Invalid config.json: expected A-Z mapped to { device, led }');
    }
  }
  return map;
}

function loadKeyMap(root) {
  const file = path.join(root, 'config.json');
  if (!fs.existsSync(file)) return {};
  return validateKeyMap(JSON.parse(fs.readFileSync(file, 'utf8')));
}

function saveKeyMap(root, map) {
  validateKeyMap(map);
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify(map, null, 2) + '\n', { mode: 0o600 });
}

module.exports = { loadConfig, loadKeyMap, saveKeyMap, validateKeyMap, DEFAULT_MODEL };
