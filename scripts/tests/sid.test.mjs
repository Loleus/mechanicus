import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helpers/tsload.mjs';

test('real WebSid WASM is driven register by register (the game writes $D400-$D418)', async () => {
  const { WebSid6581Core } = load('src/mechanicus/audio/webSid6581Core.ts');
  const core = await WebSid6581Core.create(44100);
  const silent = core.renderFrame();
  assert.ok(silent.length > 800 && silent.length < 960, `~1/50 s per frame (${silent.length})`);
  assert.ok(silent.every((v) => Math.abs(v) < 1e-3));
  for (const profile of ['6581-r2', '6581-r4', '8580']) {
    core.setProfile(profile);
    core.resetChip();
    core.renderFrame(); // let the gate-off settle for a frame, like a real player does
    // voice 1: 440 Hz sawtooth, fast attack, full sustain, volume 15
    core.writeRegister(0x00, 0x00); core.writeRegister(0x01, 0x1d);
    core.writeRegister(0x05, 0x00); core.writeRegister(0x06, 0xf0);
    core.writeRegister(0x18, 0x0f);
    core.writeRegister(0x04, 0x21);
    let peak = 0;
    for (let f = 0; f < 10; f++) for (const v of core.renderFrame()) { assert.ok(Number.isFinite(v)); peak = Math.max(peak, Math.abs(v)); }
    assert.ok(peak > 0.05, `${profile} produces sound (${peak})`);
  }
});
