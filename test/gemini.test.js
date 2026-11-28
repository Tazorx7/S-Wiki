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
