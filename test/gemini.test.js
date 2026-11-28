'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ask, parseAnswer, buildRequest } = require('../lib/gemini');

test('parses a valid answer and choice letters', () => {
  assert.deepEqual(parseAnswer('{"answer":"Paris","choices":["B"]}'), { answer: 'Paris', choices: ['B'] });
});

test('drops hostile fields, bad letters and duplicate choices', () => {
  const output = '{"answer":"Use curl","choices":["A","A","rm -rf /","b",7],"run":"evil"}';
  assert.deepEqual(parseAnswer(output), { answer: 'Use curl', choices: ['A'] });
});

test('falls back to plain text for malformed or schemaless JSON', () => {
  assert.deepEqual(parseAnswer('not json'), { answer: 'not json', choices: [] });
  assert.deepEqual(parseAnswer('{"answer":"","choices":["A"]}'), { answer: '{"answer":"","choices":["A"]}', choices: [] });
});

test('request asks for JSON, sends the image and never embeds the key', () => {
  const { model, body } = buildRequest('aGk=', 'what is this?', 'gemini-3.5-flash-lite');
  assert.equal(model, 'gemini-3.5-flash-lite');
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(body.contents[0].parts[1].inline_data, { mime_type: 'image/png', data: 'aGk=' });
  assert.ok(!JSON.stringify(body).includes('x-goog-api-key'));
});

test('ask sends the key in a header and returns the validated answer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swiki-test-'));
  const imagePath = path.join(dir, 'capture.png');
  fs.writeFileSync(imagePath, Buffer.from('png'));
  let headers;
  const fetchImpl = async (url, options) => {
    headers = options.headers;
    assert.ok(url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/'));
    assert.equal(options.signal instanceof AbortSignal, true);
    return {
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: '{"answer":"42","choices":[]}' }] } }] }),
    };
  };
  try {
    const result = await ask({ imagePath, question: '?', key: 'test-key', model: 'gemini-3.5-flash-lite', fetchImpl });
    assert.deepEqual(result, { answer: '42', choices: [] });
    assert.equal(headers['x-goog-api-key'], 'test-key');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const success = { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"answer":"ok","choices":[]}' }] } }] }) };
const modelOf = url => url.split('/').pop().split(':')[0];

test('auto falls back past unavailable models and caches the winner', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swiki-auto-'));
  const imagePath = path.join(dir, 'capture.png');
  fs.writeFileSync(imagePath, Buffer.from('png'));
  const seen = [];
  const fetchImpl = async url => {
    const name = modelOf(url);
    seen.push(name);
    if (name === 'gemini-3.5-flash-lite') return success;
    return { ok: false, status: 404, json: async () => ({ error: { message: 'Model not found' } }) };
  };
  try {
    assert.deepEqual(await ask({ imagePath, question: '?', key: 'k', model: 'auto', fetchImpl, root: dir }), { answer: 'ok', choices: [] });
    assert.deepEqual(seen, ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    assert.equal(fs.readFileSync(path.join(dir, '.model-cache'), 'utf8').trim(), 'gemini-3.5-flash-lite');

    const cached = [];
    await ask({ imagePath, question: '?', key: 'k', model: 'auto', root: dir, fetchImpl: async url => { cached.push(modelOf(url)); return success; } });
    assert.deepEqual(cached, ['gemini-3.5-flash-lite']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('transient 503 retries the same model instead of falling back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swiki-retry-'));
  const imagePath = path.join(dir, 'capture.png');
  fs.writeFileSync(imagePath, Buffer.from('png'));
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) return { ok: false, status: 503, json: async () => ({ error: { message: 'High demand' } }) };
    return success;
  };
  try {
    assert.deepEqual(await ask({ imagePath, question: '?', key: 'k', model: 'gemini-4-hydrogen', fetchImpl, root: dir }), { answer: 'ok', choices: [] });
    assert.equal(calls, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('auto does not fall back on quota errors', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swiki-auto-'));
  const imagePath = path.join(dir, 'capture.png');
  fs.writeFileSync(imagePath, Buffer.from('png'));
  const seen = [];
  const fetchImpl = async url => {
    seen.push(modelOf(url));
    return { ok: false, status: 429, json: async () => ({ error: { message: 'Quota exceeded' } }) };
  };
  try {
    await assert.rejects(ask({ imagePath, question: '?', key: 'k', model: 'auto', fetchImpl, root: dir }), /Quota exceeded/);
    assert.deepEqual(seen, ['gemini-4-hydrogen']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
