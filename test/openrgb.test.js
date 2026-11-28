'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { packet, parseDevice, ledPacket } = require('../lib/openrgb');

const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const str = s => { const b = Buffer.from(s + '\0', 'utf8'); return Buffer.concat([u16(b.length), b]); };

// One protocol-5 controller with a single LED named "Key: B".
function fakeDevice() {
  const body = Buffer.concat([
    u32(0), // controller type
    str('Keyboard'), str('Vendor'), str('Desc'), str('1.0'), str('serial'), str('loc'),
    u16(0), // modes
    u16(0), // zones
    u16(1), str('Key: B'), u32(0),
    u16(1), Buffer.from([1, 2, 3, 4]),
    u16(0), u32(0), // display names, flags
  ]);
  return Buffer.concat([u32(body.length), body]);
}

test('packet has the documented ORGB header and little-endian fields', () => {
  const p = packet(2, 1052, ledPacket(7, [0, 255, 0, 0]));
  assert.equal(p.toString('ascii', 0, 4), 'ORGB');
  assert.equal(p.readUInt32LE(4), 2);
  assert.equal(p.readUInt32LE(8), 1052);
  assert.equal(p.readUInt32LE(12), 8);
  assert.deepEqual(Array.from(p.subarray(16)), [7, 0, 0, 0, 0, 255, 0, 0]);
});

test('parseDevice extracts LED names and colors from a controller block', () => {
  const device = parseDevice(fakeDevice(), 5);
  assert.equal(device.name, 'Keyboard');
  assert.deepEqual(device.leds, ['Key: B']);
  assert.deepEqual(device.colors, [[1, 2, 3, 4]]);
});
