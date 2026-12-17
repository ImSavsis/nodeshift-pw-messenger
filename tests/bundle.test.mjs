import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, runInNewContext } from 'node:vm';

test('the mobile client parses as one browser script', () => {
  const page = readFileSync('dist/nodeshift.pw.html', 'utf8');
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  new Script(scripts[0][1], {filename:'nodeshift.pw.html'});
});

test('bundled OpusScript encodes and decodes 16kHz PCM cleanly', () => {
  const page = readFileSync('dist/nodeshift.pw.html', 'utf8');
  const s = page.indexOf('const OpusScript=');
  const e = page.indexOf('const subtle=crypto.subtle;');
  const OpusScript = runInNewContext(page.slice(s, e) + '; OpusScript;', {
    Math, Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array,
    ArrayBuffer, DataView, Error, RangeError, TypeError, Object, Array, Number, String, Boolean, RegExp, Date, console,
    setTimeout, clearTimeout
  });
  const codec = new OpusScript(16000, 1, 2048, {wasm: false});
  codec.setBitrate(24000);
  codec.encoderCTL(4006, 0);
  const pcm = new Int16Array(960);
  for (let i = 0; i < 960; i++) pcm[i] = Math.round(Math.sin(2 * Math.PI * 440 * i / 16000) * 16000);
  let out;
  for (let f = 0; f < 3; f++) {
    const enc = codec.encode(new Uint8Array(pcm.buffer), 960);
    const dec = codec.decode(enc);
    assert.equal(dec.constructor.name, 'Uint8Array');
    assert.equal(dec.length, 1920);
    out = new Int16Array(dec.buffer, dec.byteOffset, dec.byteLength / 2);
  }
  assert.equal(out.length, 960);
  let maxAmp = 0;
  for (let i = 0; i < out.length; i++) maxAmp = Math.max(maxAmp, Math.abs(out[i]));
  assert.ok(maxAmp > 8000, 'Expected clean decoded signal, got max amplitude ' + maxAmp);
  codec.delete();
});
