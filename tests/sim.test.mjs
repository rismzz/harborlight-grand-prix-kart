// Node tests for Harborlight Grand Prix's pure helpers (no DOM needed).
// Run: node tests/sim.test.mjs
import assert from 'node:assert';
import { buildTrack, boostTier, formatTime, ordinal, rankRacers, mulberry32, SEG_LEN } from '../game/game.js';

let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; };

// Track shape: a closed, continuous loop of sane length.
const { segments, length } = buildTrack();
ok(segments.length > 400 && segments.length < 900, `segment count ${segments.length}`);
ok(length === segments.length * SEG_LEN, 'track length matches segments');
for (let i = 1; i < segments.length; i++) {
  ok(Math.abs(segments[i].p1.y - segments[i - 1].p2.y) < 0.001, `height continuous at ${i}`);
  ok(segments[i].p1.z === segments[i - 1].p2.z, `z continuous at ${i}`);
}
ok(Math.abs(segments[segments.length - 1].p2.y) < SEG_LEN, 'loop closes near start height');
const curves = segments.map((s) => s.curve);
ok(Math.max(...curves) >= 4 && Math.min(...curves) <= -4, 'track has real corners both ways');
ok(segments.some((s) => s.startLine), 'start line exists');
ok(segments.reduce((n, s) => n + s.crates.length, 0) >= 18, 'item crates placed');
ok(segments.reduce((n, s) => n + s.coins.length, 0) >= 40, 'coins placed');
ok(segments.reduce((n, s) => n + s.sprites.length, 0) >= 120, 'roadside dressing placed');
// Deterministic: rebuilding yields the same circuit.
const again = buildTrack();
ok(JSON.stringify(again.segments.map((s) => s.curve)) === JSON.stringify(curves), 'track is deterministic');

// Drift boost tiers.
ok(boostTier(0).tier === 0 && boostTier(0.64).tier === 0, 'short drift: no boost');
ok(boostTier(0.65).tier === 1 && boostTier(1.54).tier === 1, 'medium drift: blue mini-turbo');
ok(boostTier(1.55).tier === 2 && boostTier(3).seconds > boostTier(1).seconds, 'long drift: orange mini-turbo');

// Ranking: finishers by time first, then by distance.
const field = [
  { name: 'a', totalDist: 900, finishedAt: null },
  { name: 'b', totalDist: 100, finishedAt: 95 },
  { name: 'c', totalDist: 1200, finishedAt: null },
  { name: 'd', totalDist: 50, finishedAt: 90 },
];
ok(rankRacers(field).map((r) => r.name).join('') === 'dbca', 'rank order finishers then distance');

// Formatting + ordinals + rng.
ok(formatTime(74.382) === '1:14.382', 'formatTime minutes');
ok(formatTime(9.5) === '0:09.500', 'formatTime pads');
ok(formatTime(null) === '--:--.---', 'formatTime null');
ok([1, 2, 3, 4, 11, 12, 13, 21].map(ordinal).join(' ') === '1st 2nd 3rd 4th 11th 12th 13th 21st', 'ordinals');
const rng = mulberry32(42), vals = Array.from({ length: 1000 }, () => rng());
ok(vals.every((v) => v >= 0 && v < 1), 'rng range');
ok(Math.abs(vals.reduce((a, b) => a + b, 0) / vals.length - 0.5) < 0.05, 'rng roughly uniform');

console.log(`sim.test.mjs: ${passed} passed, 0 failed (track ${segments.length} segments, ${(length / 1000).toFixed(1)}k units/lap)`);
