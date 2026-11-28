'use strict';

// Minimal OpenRGB SDK client (protocol <= 5, indexed device IDs). Built-in net only.
const net = require('node:net');

const PORT = 6742;
const MAGIC = Buffer.from('ORGB');
const ID = { VERSION: 40, CLIENT_NAME: 50, CONTROLLER_COUNT: 0, CONTROLLER_DATA: 1, UPDATE_SINGLE_LED: 1052 };
const GREEN = [0, 255, 0, 0]; // OpenRGB RGBColor is B, G, R, A
const BLACK = [0, 0, 0, 0];

const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function packet(devId, id, payload = Buffer.alloc(0)) {
  const header = Buffer.alloc(16);
  MAGIC.copy(header, 0);
  header.writeUInt32LE(devId >>> 0, 4);
  header.writeUInt32LE(id, 8);
  header.writeUInt32LE(payload.length, 12);
  return Buffer.concat([header, payload]);
}

class Client {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.pending = new Map();
    socket.on('data', chunk => this._onData(chunk));
    socket.on('error', () => this.close());
    socket.on('close', () => this.close());
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 16) {
      const size = this.buffer.readUInt32LE(12);
      if (this.buffer.length < 16 + size) break;
      const id = this.buffer.readUInt32LE(8);
      const payload = this.buffer.subarray(16, 16 + size);
      this.buffer = this.buffer.subarray(16 + size);
      const waiting = this.pending.get(id);
      if (waiting) {
        this.pending.delete(id);
        clearTimeout(waiting.timer);
        waiting.resolve(payload);
      }
    }
  }

  send(devId, id, payload = Buffer.alloc(0)) {
    this.socket.write(packet(devId, id, payload));
  }

  request(devId, id, payload = Buffer.alloc(0), timeout = 1500) {
    return new Promise((resolve, reject) => {
      if (this.pending.has(id)) return reject(new Error(`OpenRGB request ${id} already pending`));
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`OpenRGB request ${id} timed out`));
      }, timeout);
      this.pending.set(id, { resolve, timer });
      this.send(devId, id, payload);
    });
  }

  close() {
    this.socket.destroy();
    for (const waiting of this.pending.values()) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error('OpenRGB connection closed'));
    }
    this.pending.clear();
  }
}

function connect(timeout = 500) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port: PORT });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('OpenRGB is not reachable on 127.0.0.1:6742'));
    }, timeout);
    socket.once('connect', () => { clearTimeout(timer); resolve(new Client(socket)); });
    socket.once('error', err => { clearTimeout(timer); reject(err); });
  });
}

function reader(buf) {
  let offset = 0;
  return {
    u16() { const v = buf.readUInt16LE(offset); offset += 2; return v; },
    u32() { const v = buf.readUInt32LE(offset); offset += 4; return v; },
    bytes(n) { const v = buf.subarray(offset, offset + n); offset += n; return v; },
    str() { const n = this.u16(); const v = buf.toString('utf8', offset, offset + n).replace(/\0+$/, ''); offset += n; return v; },
  };
}

function skipMode(r, version) {
  r.str();
  if (version < 6) r.u32(); // mode_value
  r.u32(); r.u32(); r.u32(); // flags, speed_min, speed_max
  if (version >= 3) { r.u32(); r.u32(); } // brightness_min, brightness_max
  r.u32(); r.u32(); r.u32(); // colors_min, colors_max, speed
  if (version >= 3) r.u32(); // brightness
  r.u32(); r.u32(); // direction, color_mode
  r.bytes(4 * r.u16()); // mode colors
}

function skipZone(r, version) {
  r.str();
  r.u32(); r.u32(); r.u32(); r.u32(); // type, leds_min, leds_max, leds_count
  r.bytes(r.u16()); // matrix map
  if (version >= 4) {
    const segments = r.u16();
    for (let i = 0; i < segments; i++) {
      r.str(); r.u32(); r.u32(); r.u32();
    }
  }
  if (version >= 5) r.u32(); // zone flags
}

function parseDevice(payload, version) {
  const r = reader(payload);
  r.u32(); // data_size
  r.u32(); // controller type
  const name = r.str();
  if (version >= 1) r.str(); // vendor
  for (let i = 0; i < 4; i++) r.str(); // description, version, serial, location

  const modes = r.u16();
  for (let i = 0; i < modes; i++) skipMode(r, version);

  const zones = r.u16();
  for (let i = 0; i < zones; i++) skipZone(r, version);

  const leds = [];
  const ledCount = r.u16();
  for (let i = 0; i < ledCount; i++) {
    const ledName = r.str();
    if (version < 6) r.u32(); // led_value
    leds.push(ledName);
  }

  const colors = [];
  const colorCount = r.u16();
  for (let i = 0; i < colorCount; i++) colors.push(Array.from(r.bytes(4)));

  if (version >= 5) {
    const displayNames = r.u16();
    for (let i = 0; i < displayNames; i++) r.str();
    r.u32(); // controller flags
  }
  return { name, leds, colors };
}

async function fetchDevices(client) {
  let version = 0;
  try {
    const response = await client.request(0, ID.VERSION, u32(5), 300);
    if (response.length >= 4) version = Math.min(response.readUInt32LE(0), 5);
  } catch {
    version = 0; // protocol 0 servers never answer
  }

  client.send(0, ID.CLIENT_NAME, Buffer.from('S-Wiki\0'));
  const count = (await client.request(0, ID.CONTROLLER_COUNT)).readUInt32LE(0);
  const devices = [];
  for (let i = 0; i < count; i++) {
    const payload = await client.request(i, ID.CONTROLLER_DATA, version ? u32(version) : Buffer.alloc(0));
    try {
      devices.push({ index: i, ...parseDevice(payload, version) });
    } catch {
      // Skip controllers with an unexpected layout; the rest still work.
    }
  }
  return devices;
}

async function listDevices() {
  const client = await connect();
  try {
    return await fetchDevices(client);
  } finally {
    client.close();
  }
}

function ledPacket(index, color) {
  return Buffer.concat([u32(index), Buffer.from(color)]);
}

async function flash(letters, keyMap, { durationMs = 1800, intervalMs = 150 } = {}) {
  const targets = letters.map(letter => keyMap[letter]).filter(Boolean);
  if (!targets.length) return false;

  let client;
  try {
    client = await connect();
    const devices = await fetchDevices(client);
    const restore = [];
    for (const target of targets) {
      const device = devices.find(d => d.index === target.device);
      if (!device || target.led >= device.leds.length) continue;
      restore.push({ device: target.device, led: target.led, color: device.colors[target.led] || BLACK });
    }
    if (!restore.length) return false;

    const deadline = Date.now() + durationMs;
    let lit = true;
    while (Date.now() < deadline) {
      for (const target of restore) {
        client.send(target.device, ID.UPDATE_SINGLE_LED, ledPacket(target.led, lit ? GREEN : BLACK));
      }
      lit = !lit;
      await sleep(intervalMs);
    }
    for (const target of restore) {
      client.send(target.device, ID.UPDATE_SINGLE_LED, ledPacket(target.led, target.color));
    }
    return true;
  } catch (err) {
    console.error(`screen-ask: OpenRGB unavailable (${err.message}); answer printed instead.`);
    return false;
  } finally {
    if (client) client.close();
  }
}

module.exports = { packet, parseDevice, ledPacket, listDevices, flash };
