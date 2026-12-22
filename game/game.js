// Harborlight Grand Prix — an original sunset-harbor kart racer.
// One canvas, no libraries, no network, no assets: every kart, palm, sign and
// sound is drawn or synthesized here. Race seven rival drivers over three laps
// of a seaside circuit: drift through corners to charge a mini-turbo, grab item
// crates and coins, dodge oil, and cross the line first.
//
//   Drive ....... Arrow keys / WASD        Drift ...... hold Shift while steering
//   Item ........ Space or E               Pause ...... P or Esc
//   Mute ........ M                        Restart .... R (on the results screen)
//
// The pure helpers at the top (track building, ranking, boost tiers, time
// formatting) are exported so tests/sim.test.mjs can exercise them in Node;
// everything that touches the DOM only runs in a browser.

export const SEG_LEN = 200;            // world units per road segment
export const ROAD_W = 2100;            // half-width of the asphalt
export const MAX_SPEED = 11800;        // units per second, flat out
export const DRAW_DIST = 190;          // segments drawn ahead
export const CAM_H = 1120;             // camera height above the road
export const CAM_DEPTH = 0.84;         // 1 / tan(fov/2)
export const PLAYER_Z = CAM_H * CAM_DEPTH;
export const TOTAL_LAPS_DEFAULT = 3;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const overlap = (x1, w1, x2, w2, pct = 1) => {
  const half = pct / 2;
  return !(x1 + w1 * half < x2 - w2 * half || x1 - w1 * half > x2 + w2 * half);
};
// Deterministic little RNG so the circuit, grid and item crates are the same
// for every player (and for the screenshots).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function formatTime(sec) {
  if (!isFinite(sec) || sec == null) return "--:--.---";
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}
// Drift charge -> boost: a short blue mini-turbo, then a long orange one.
export function boostTier(charge) {
  if (charge >= 1.55) return { tier: 2, seconds: 1.5, power: 1.42 };
  if (charge >= 0.65) return { tier: 1, seconds: 0.85, power: 1.3 };
  return { tier: 0, seconds: 0, power: 1 };
}
export function ordinal(n) {
  return n + (["th", "st", "nd", "rd"][(n % 100 > 10 && n % 100 < 14) ? 0 : Math.min(n % 10, 4)] || "th");
}
// Rank racers (objects with totalDist, finishedAt) best-first.
export function rankRacers(racers) {
  return [...racers].sort((a, b) => {
    if (a.finishedAt != null && b.finishedAt != null) return a.finishedAt - b.finishedAt;
    if (a.finishedAt != null) return -1;
    if (b.finishedAt != null) return 1;
    return b.totalDist - a.totalDist;
  });
}

// ---------------------------------------------------------------- the circuit
// A lap of Harborlight Bay: start straight past the grandstand, a lighthouse
// sweeper, the palm esses, a climb over the cliff, a hairpin above the marina,
// then the long harbor straight home. Sections are [enter, hold, leave, curve,
// hill]; easing in and out keeps the road smooth.
const SECTIONS = [
  [30, 30, 30, 0, 0],      // start / finish straight
  [26, 26, 26, 2, 10],     // lighthouse sweeper, gentle climb
  [22, 22, 22, -3, -14],   // down toward the water
  [18, 18, 18, 4, 0],      // palm esses, right
  [18, 18, 18, -4, 6],     // palm esses, left
  [24, 24, 24, 0, 42],     // cliff climb
  [20, 20, 20, 5, 18],     // cliff-top bend
  [16, 16, 16, -6, -8],    // marina hairpin
  [26, 26, 26, -2, -38],   // plunge back to sea level
  [22, 22, 22, 3, 0],      // boardwalk curve
  [30, 30, 30, 0, 0],      // harbor straight
  [20, 20, 20, -3, 12],    // final kink before the line
];
const SIGNS = ["HARBOR GP", "TURBO!", "DRIFT →", "GO GO GO", "BAY VIEW", "ITEMS ↑", "FINAL LAP", "MIND THE OIL"];
export function buildTrack() {
  const segments = [];
  let y = 0;
  const lastY = () => (segments.length ? segments[segments.length - 1].p2.y : 0);
  const addSegment = (curve, yy) => {
    const n = segments.length;
    segments.push({
      index: n, curve,
      p1: { x: 0, y: lastY(), z: n * SEG_LEN },
      p2: { x: 0, y: yy, z: (n + 1) * SEG_LEN },
      sprites: [], coins: [], crates: [], color: Math.floor(n / 3) % 2,
      fog: 0, clip: 0, looped: false,
      screen: { x1: 0, y1: 0, w1: 0, x2: 0, y2: 0, w2: 0, scale: 0 },
    });
  };
  const addRoad = (enter, hold, leave, curve, hill) => {
    const startY = lastY(), endY = startY + hill * SEG_LEN, total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(curve * (n / enter), lerp(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSegment(curve, lerp(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSegment(curve * (1 - n / leave), lerp(startY, endY, (enter + hold + n) / total));
  };
  for (const s of SECTIONS) addRoad(...s);
  // Close the loop: ease the last stretch back to the start height.
  const tail = segments.slice(-24), drop = lastY();
  tail.forEach((seg, i) => { seg.p2.y -= drop * ((i + 1) / tail.length); if (i) seg.p1.y = tail[i - 1].p2.y; });
  segments[0].p1.y = 0;
  decorate(segments);
  return { segments, length: segments.length * SEG_LEN };
}
function decorate(segments) {
  const rng = mulberry32(20261222);
  const N = segments.length;
  for (let i = 0; i < N; i++) {
    const seg = segments[i];
    // Roadside dressing: palms and lamps alternate, signs at the corners.
    if (i % 7 === 0) seg.sprites.push({ type: "palm", offset: -2.4 - rng() * 1.6, seed: rng() });
    if (i % 7 === 3) seg.sprites.push({ type: "palm", offset: 2.5 + rng() * 1.8, seed: rng() });
    if (i % 11 === 5) seg.sprites.push({ type: "lamp", offset: i % 22 < 11 ? -1.45 : 1.45, seed: rng() });
    if (i % 53 === 20) seg.sprites.push({ type: "sign", offset: seg.curve >= 0 ? -2.1 : 2.1, text: SIGNS[Math.floor(i / 53) % SIGNS.length], seed: rng() });
    if (i % 17 === 9) seg.sprites.push({ type: "cone", offset: (rng() < 0.5 ? -1 : 1) * (1.25 + rng() * 0.3), seed: rng() });
    if (i === 6 || i === 12) seg.sprites.push({ type: "stand", offset: -3.4, seed: rng() });
    if (i === 40) seg.sprites.push({ type: "lighthouse", offset: 4.6, seed: 0.5 });
    if (i === Math.floor(N * 0.62)) seg.sprites.push({ type: "wheel", offset: -5.2, seed: 0.5 });
    // Item crates in rows of three, coins in arcs on the racing line.
    if (i > 30 && i % 58 === 0) for (const off of [-0.55, 0, 0.55]) seg.crates.push({ offset: off, takenLap: -1 });
    if (i > 20 && i % 44 >= 0 && i % 44 < 6) seg.coins.push({ offset: Math.sin((i % 44) / 5 * Math.PI) * 0.55 - 0.2, takenLap: -1 });
  }
  // The start gantry and checkered line live on segment 2.
  segments[2].sprites.push({ type: "gantry", offset: 0, seed: 0 });
  segments[2].startLine = true;
}

// ------------------------------------------------------------------- the grid
export const KART_COLORS = [
  { name: "Sunset", body: "#ff5a3c", trim: "#ffd166", helmet: "#fff3e0" },
  { name: "Lagoon", body: "#12b5a5", trim: "#e0fff8", helmet: "#073b4c" },
  { name: "Grape", body: "#8b5cf6", trim: "#f0abfc", helmet: "#2e1065" },
  { name: "Lemon", body: "#f5c518", trim: "#3b2f04", helmet: "#ffffff" },
  { name: "Bubblegum", body: "#ff5da2", trim: "#ffe0ef", helmet: "#5b1030" },
  { name: "Sky", body: "#3aa0ff", trim: "#dbeafe", helmet: "#0b2a4a" },
];
const RIVALS = [
  { name: "Marina", color: 1, skill: 0.985 }, { name: "Bodhi", color: 2, skill: 0.975 },
  { name: "Pippa", color: 4, skill: 0.965 }, { name: "Caspian", color: 5, skill: 0.955 },
  { name: "Wren", color: 3, skill: 0.945 }, { name: "Otto", color: 0, skill: 0.935 },
  { name: "Sable", color: 2, skill: 0.925 },
];
const ITEMS = {
  turbo: { label: "TURBO CELL", icon: "▲", color: "#ffb703" },
  shield: { label: "BUBBLE SHIELD", icon: "◎", color: "#4cc9f0" },
  oil: { label: "OIL SLICK", icon: "●", color: "#9d8cff" },
  comet: { label: "COMET STAR", icon: "★", color: "#ffe45e" },
};
const DIFFICULTY = [
  { name: "Cruise", ai: 0.87 }, { name: "Grand Prix", ai: 0.94 }, { name: "Master", ai: 0.99 },
];

const track = buildTrack();
const SEGMENTS = track.segments, TRACK_LEN = track.length;
const segAt = (z) => SEGMENTS[Math.floor((((z % TRACK_LEN) + TRACK_LEN) % TRACK_LEN) / SEG_LEN) % SEGMENTS.length];

function makeRacer(name, colorIdx, isPlayer, skill) {
  return {
    name, color: KART_COLORS[colorIdx], isPlayer, skill,
    totalDist: 0, offset: 0, speed: 0, lap: 1, finishedAt: null,
    spin: 0, boost: 0, boostPower: 1, shield: 0, comet: 0,
    wander: Math.random() * Math.PI * 2, itemTimer: 4 + Math.random() * 8,
    lapStart: 0, bestLap: null, lastLap: null,
  };
}

const G = {
  state: "menu",           // menu | countdown | race | paused | finish
  time: 0, raceTime: 0, countdown: 0, message: "", messageT: 0,
  colorIdx: 0, diffIdx: 1, laps: TOTAL_LAPS_DEFAULT,
  player: null, rivals: [], oils: [], particles: [],
  playerX: 0, steerVis: 0, drifting: false, driftDir: 0, driftCharge: 0,
  item: null, coins: 0, skyOff: 0, hillOff: 0, shake: 0, muted: false,
  rev: 0, rocket: false, shot: null, results: [],
};
function resetRace() {
  G.player = makeRacer("You", G.colorIdx, true, 1);
  G.rivals = RIVALS.map((r) => makeRacer(r.name, r.color, false, r.skill));
  // Grid: rivals staggered ahead, player at the back with work to do.
  G.rivals.forEach((r, i) => {
    r.totalDist = (7 - i) * SEG_LEN * 2.2;
    r.offset = (i % 2 === 0 ? -0.45 : 0.45);
  });
  G.player.totalDist = 0; G.player.offset = 0;
  G.playerX = 0; G.item = null; G.coins = 0; G.oils = []; G.particles = [];
  G.raceTime = 0; G.drifting = false; G.driftCharge = 0; G.rev = 0; G.rocket = false;
  for (const seg of SEGMENTS) { seg.coins.forEach((c) => c.takenLap = -1); seg.crates.forEach((c) => c.takenLap = -1); }
}
resetRace();
const allRacers = () => [G.player, ...G.rivals];
const playerRank = () => rankRacers(allRacers()).indexOf(G.player) + 1;
function say(msg, seconds = 2.2) { G.message = msg; G.messageT = seconds; }

// ---------------------------------------------------------------------- audio
// Everything is synthesized: a two-oscillator engine, item chimes, a soft
// marimba-ish bassline. Created on first user gesture; M mutes.
const AudioBox = {
  ctx: null, engine: null, engineGain: null, step: 0, nextNote: 0,
  init() {
    if (this.ctx || typeof AudioContext === "undefined") return;
    const ctx = this.ctx = new AudioContext();
    this.master = ctx.createGain(); this.master.gain.value = G.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);
    this.engine = ctx.createOscillator(); this.engine.type = "sawtooth";
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900;
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
    this.engine.connect(lp).connect(this.engineGain).connect(this.master);
    this.engine.start();
    this.nextNote = ctx.currentTime + 0.1;
  },
  tone(freq, dur, type = "sine", vol = 0.18, slide = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  },
  jingle(notes, step = 0.11, type = "triangle") {
    notes.forEach((f, i) => setTimeout(() => this.tone(f, 0.22, type, 0.16), i * step * 1000));
  },
  update(speedPct, racing) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engine.frequency.setTargetAtTime(55 + speedPct * 165 + (G.player.boost > 0 ? 40 : 0), t, 0.05);
    this.engineGain.gain.setTargetAtTime(racing ? 0.045 + speedPct * 0.05 : 0, t, 0.1);
    if (racing && !G.muted) {           // sunny bassline, A major pentatonic
      const bass = [110, 0, 164.8, 0, 130.8, 0, 196, 164.8, 110, 0, 164.8, 0, 146.8, 0, 220, 196];
      while (this.nextNote < t + 0.15) {
        const f = bass[this.step % bass.length];
        if (f) { const o = this.ctx.createOscillator(), g = this.ctx.createGain();
          o.type = "triangle"; o.frequency.value = f;
          g.gain.setValueAtTime(0.11, this.nextNote);
          g.gain.exponentialRampToValueAtTime(0.001, this.nextNote + 0.24);
          o.connect(g).connect(this.master); o.start(this.nextNote); o.stop(this.nextNote + 0.26); }
        this.step++; this.nextNote += 0.21;
      }
    }
  },
};

// ------------------------------------------------------------------- gameplay
const keys = {};
function useItem() {
  const p = G.player;
  if (!G.item || G.state !== "race") return;
  const item = G.item; G.item = null;
  if (item === "turbo") { p.boost = 2.1; p.boostPower = 1.45; say("TURBO CELL!"); AudioBox.tone(300, 0.5, "sawtooth", 0.1, 700); }
  if (item === "shield") { p.shield = 9; say("BUBBLE SHIELD UP"); AudioBox.jingle([660, 880, 1320]); }
  if (item === "comet") { p.comet = 5.5; p.boost = 5.5; p.boostPower = 1.38; say("COMET STAR — UNSTOPPABLE!"); AudioBox.jingle([523, 659, 784, 1047, 1319]); }
  if (item === "oil") {
    G.oils.push({ z: p.totalDist - SEG_LEN * 1.6, offset: G.playerX, owner: "You", born: G.raceTime });
    say("OIL SLICK DROPPED"); AudioBox.tone(220, 0.3, "sine", 0.14, -140);
  }
}
function rollItem() {
  const rank = playerRank(), r = Math.random();
  // The further back you are, the kinder the crate.
  if (rank >= 6) return r < 0.34 ? "comet" : r < 0.72 ? "turbo" : "shield";
  if (rank >= 3) return r < 0.12 ? "comet" : r < 0.48 ? "turbo" : r < 0.76 ? "shield" : "oil";
  return r < 0.3 ? "oil" : r < 0.62 ? "shield" : "turbo";
}
function burst(x, y, n, color, spread = 3, life = 0.7, size = 5, gravity = 0) {
  for (let i = 0; i < n; i++) G.particles.push({
    x, y, vx: (Math.random() - 0.5) * spread * 60, vy: (Math.random() - 0.7) * spread * 60,
    life: life * (0.5 + Math.random() * 0.8), maxLife: life, color, size: size * (0.6 + Math.random()), gravity,
  });
}
function spinOut(racer, why) {
  if (racer.shield > 0 || racer.comet > 0) { racer.shield = 0; if (racer.isPlayer) say("SHIELD SAVED YOU!"); return; }
  racer.spin = 1.15; racer.speed *= 0.25;
  if (racer.isPlayer) { say(why); G.shake = 0.5; AudioBox.tone(500, 0.6, "square", 0.1, -420); }
}
function updateRacerCommon(r, dt) {
  r.boost = Math.max(0, r.boost - dt); r.shield = Math.max(0, r.shield - dt);
  r.comet = Math.max(0, r.comet - dt); r.spin = Math.max(0, r.spin - dt);
  const prevLap = Math.floor(r.totalDist / TRACK_LEN);
  r.totalDist += r.speed * dt;
  const newLap = Math.floor(r.totalDist / TRACK_LEN);
  r.lap = Math.min(G.laps, newLap + 1);
  if (newLap > prevLap && r.finishedAt == null) {
    const lapTime = G.raceTime - r.lapStart; r.lapStart = G.raceTime;
    if (prevLap >= 0 && lapTime > 3) { r.lastLap = lapTime; r.bestLap = r.bestLap == null ? lapTime : Math.min(r.bestLap, lapTime); }
    if (newLap >= G.laps) {
      r.finishedAt = G.raceTime;
      if (r.isPlayer) finishRace();
      else if (G.state === "race") say(`${r.name} finished ${ordinal(rankRacers(allRacers()).indexOf(r) + 1)}`, 1.6);
    } else if (r.isPlayer && G.state === "race") {
      say(newLap === G.laps - 1 ? "FINAL LAP!" : `LAP ${newLap + 1} — ${formatTime(r.lastLap)}`);
      AudioBox.jingle([784, 1047]);
    }
  }
}
function updatePlayer(dt) {
  const p = G.player;
  const seg = segAt(p.totalDist + PLAYER_Z);
  const speedPct = p.speed / MAX_SPEED;
  const steer = (keys.ArrowLeft || keys.KeyA ? -1 : 0) + (keys.ArrowRight || keys.KeyD ? 1 : 0);
  G.steerVis = lerp(G.steerVis, steer, Math.min(1, dt * 10));
  const wantDrift = (keys.ShiftLeft || keys.ShiftRight) && steer !== 0 && speedPct > 0.42 && p.spin <= 0;
  if (wantDrift && !G.drifting) { G.drifting = true; G.driftDir = steer; G.driftCharge = 0; }
  if (G.drifting) {
    if (!(keys.ShiftLeft || keys.ShiftRight) || speedPct < 0.3 || p.spin > 0) {
      const b = boostTier(G.driftCharge);
      if (b.tier > 0) {
        p.boost = Math.max(p.boost, b.seconds); p.boostPower = b.power;
        say(b.tier === 2 ? "ORANGE MINI-TURBO!" : "MINI-TURBO!", 1.1);
        AudioBox.tone(360, 0.45, "sawtooth", 0.09, 640);
      }
      G.drifting = false; G.driftCharge = 0;
    } else {
      G.driftCharge += dt * (steer === G.driftDir ? 1.15 : 0.55);
      if (Math.random() < 0.75) burst(640 + (Math.random() - 0.5) * 90, 690, 2, "rgba(240,240,245,0.75)", 1.6, 0.55, 7, -30);
    }
  }
  const dx = dt * (G.drifting ? 2.9 : 2.15) * Math.min(1, speedPct * 1.6);
  if (p.spin <= 0) G.playerX += steer * dx;
  G.playerX -= dx * speedPct * seg.curve * (G.drifting ? 0.15 : 0.27);  // centrifugal pull
  G.playerX = clamp(G.playerX, -2.6, 2.6);
  p.offset = G.playerX;

  const coinBonus = 1 + Math.min(10, G.coins) * 0.006;
  let top = MAX_SPEED * coinBonus * (p.boost > 0 ? p.boostPower : 1);
  if (Math.abs(G.playerX) > 1 && p.boost <= 0) top = Math.min(top, MAX_SPEED * 0.46);  // sand & grass
  if (p.spin > 0) top = MAX_SPEED * 0.12;
  if (keys.ArrowUp || keys.KeyW) p.speed += (MAX_SPEED / 3.0) * dt * (p.boost > 0 ? 1.7 : 1);
  else if (keys.ArrowDown || keys.KeyS) p.speed -= MAX_SPEED * 0.95 * dt;
  else p.speed -= (MAX_SPEED / 7) * dt;
  if (Math.abs(G.playerX) > 1 && p.speed > top) p.speed -= MAX_SPEED * 0.55 * dt;
  p.speed = clamp(p.speed, 0, top);
  if (p.boost > 0 && Math.random() < 0.9)
    burst(640 + (Math.random() - 0.5) * 46, 712, 2, Math.random() < 0.5 ? "#ffb703" : "#4cc9f0", 1.1, 0.35, 6, 60);
  if (Math.abs(G.playerX) > 1 && speedPct > 0.3 && Math.random() < 0.6)
    burst(640 + (Math.random() - 0.5) * 120, 706, 2, "rgba(214,178,110,0.8)", 2, 0.5, 6, 90);

  // Pickups on the segment under the kart.
  const lapIdx = Math.floor(p.totalDist / TRACK_LEN);
  for (const c of seg.coins) if (c.takenLap !== lapIdx && overlap(G.playerX, 0.34, c.offset, 0.3)) {
    c.takenLap = lapIdx; G.coins++; AudioBox.tone(1568, 0.14, "sine", 0.12); AudioBox.tone(2093, 0.2, "sine", 0.08);
  }
  for (const c of seg.crates) if (c.takenLap !== lapIdx && !G.item && overlap(G.playerX, 0.4, c.offset, 0.42)) {
    c.takenLap = lapIdx; G.item = rollItem();
    say(`GOT: ${ITEMS[G.item].label}  (Space)`, 1.8); AudioBox.jingle([880, 1175, 1568]);
  }
  // Oil, rivals, and the scenery all bite.
  for (const oil of G.oils) {
    if (oil.owner !== "You" && Math.abs(((p.totalDist - oil.z) % TRACK_LEN + TRACK_LEN) % TRACK_LEN) < SEG_LEN * 0.7
        && overlap(G.playerX, 0.36, oil.offset, 0.4) && p.spin <= 0 && G.raceTime - oil.born > 0.5) {
      spinOut(p, "OIL! YOU SPUN OUT"); oil.z = -1e9;
    }
  }
  for (const r of G.rivals) {
    const dz = r.totalDist - p.totalDist;
    if (Math.abs(dz) < SEG_LEN * 0.85 && overlap(G.playerX, 0.36, r.offset, 0.36)) {
      if (p.comet > 0 && r.spin <= 0) { spinOut(r); say(`COMET HIT — ${r.name} SPUN!`); }
      else if (p.shield > 0) { r.offset += G.playerX < r.offset ? 0.35 : -0.35; }
      else if (dz > 0 && p.speed > r.speed) { p.speed = r.speed * 0.82; G.shake = Math.max(G.shake, 0.25); AudioBox.tone(140, 0.18, "square", 0.12); }
      G.playerX += (G.playerX < r.offset ? -1 : 1) * dt * 1.4;
    }
  }
  updateRacerCommon(p, dt);
}
function updateRival(r, dt) {
  const ahead = segAt(r.totalDist + SEG_LEN * 14);
  const diff = DIFFICULTY[G.diffIdx].ai;
  let target = MAX_SPEED * r.skill * diff * (1 - Math.min(0.34, Math.abs(ahead.curve) * 0.045));
  const gap = r.totalDist - G.player.totalDist;                 // gentle rubber-banding
  if (gap < -TRACK_LEN * 0.14) target *= 1.045;
  if (gap > TRACK_LEN * 0.2) target *= 0.965;
  if (r.boost > 0) target *= r.boostPower;
  if (r.spin > 0) target = MAX_SPEED * 0.1;
  r.speed += clamp(target - r.speed, -MAX_SPEED * 0.8 * dt, (MAX_SPEED / 4.2) * dt);
  r.speed = clamp(r.speed, 0, MAX_SPEED * 1.5);
  // Racing line: lean into the corner, wander a little, dodge oil sometimes.
  r.wander += dt * 0.7;
  const line = clamp(-ahead.curve * 0.11 + Math.sin(r.wander + r.skill * 20) * 0.22, -0.78, 0.78);
  r.offset = lerp(r.offset, line, Math.min(1, dt * 0.9));
  r.itemTimer -= dt;
  if (r.itemTimer <= 0 && G.state === "race" && r.finishedAt == null) {
    r.itemTimer = 7 + Math.random() * 11;
    const roll = Math.random();
    if (roll < 0.42) { r.boost = 1.6; r.boostPower = 1.34; }
    else if (roll < 0.62 && r.totalDist > G.player.totalDist)
      G.oils.push({ z: r.totalDist - SEG_LEN * 1.6, offset: r.offset, owner: r.name, born: G.raceTime });
    else if (roll < 0.74) r.shield = 7;
  }
  for (const oil of G.oils) {
    if (oil.owner !== r.name && Math.abs(r.totalDist - oil.z) < SEG_LEN * 0.7
        && overlap(r.offset, 0.36, oil.offset, 0.4) && r.spin <= 0 && G.raceTime - oil.born > 0.5) {
      spinOut(r); oil.z = -1e9;
      if (oil.owner === "You") say(`YOUR OIL SPUN ${r.name.toUpperCase()}!`);
    }
  }
  updateRacerCommon(r, dt);
}
function finishRace() {
  G.state = "finish";
  G.results = rankRacers(allRacers());
  const place = G.results.indexOf(G.player) + 1;
  say(place === 1 ? "YOU WIN THE HARBORLIGHT GP!" : `FINISHED ${ordinal(place).toUpperCase()}`, 4);
  AudioBox.jingle(place <= 3 ? [523, 659, 784, 1047, 784, 1047] : [392, 494, 587, 784], 0.14);
  for (let i = 0; i < 5; i++) burst(240 + i * 200, 180, 26, ["#ffd166", "#ff5a3c", "#4cc9f0", "#ff5da2", "#8b5cf6"][i], 4.5, 1.4, 6, 160);
  announce(`Race finished. You placed ${ordinal(place)} of 8 in ${formatTime(G.player.finishedAt)}.`);
}
function startCountdown() {
  resetRace();
  G.state = "countdown"; G.countdown = 3.6; G.rev = 0;
  announce("Countdown. Hold accelerate in the green zone for a rocket start.");
}
function update(dt) {
  G.time += dt;
  G.messageT = Math.max(0, G.messageT - dt);
  G.shake = Math.max(0, G.shake - dt * 1.6);
  for (const pt of G.particles) { pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += pt.gravity * dt; }
  G.particles = G.particles.filter((pt) => pt.life > 0);
  if (G.state === "countdown") {
    const before = Math.ceil(G.countdown - 0.6);
    G.countdown -= dt;
    const now = Math.ceil(G.countdown - 0.6);
    if (now !== before && now >= 0) AudioBox.tone(now === 0 ? 1047 : 523, 0.25, "square", 0.12);
    G.rev = (keys.ArrowUp || keys.KeyW) ? Math.min(1, G.rev + dt * 0.55) : Math.max(0, G.rev - dt * 0.8);
    if (G.countdown <= 0.6) {
      G.state = "race"; G.raceTime = 0;
      allRacers().forEach((r) => r.lapStart = 0);
      if (G.rev > 0.62 && G.rev < 0.94) { G.rocket = true; G.player.boost = 1.5; G.player.boostPower = 1.4; say("ROCKET START!"); }
      else if (G.rev >= 0.94) { G.player.spin = 0.9; say("OVER-REVVED — WHEELSPIN!"); }
      else say("GO!");
      AudioBox.tone(1047, 0.5, "square", 0.14);
    }
  } else if (G.state === "race" || G.state === "finish") {
    if (G.state === "race") G.raceTime += dt;
    if (G.state === "race") updatePlayer(dt);
    else { G.player.speed = Math.max(0, G.player.speed - MAX_SPEED * 0.25 * dt); updateRacerCommon(G.player, dt); }
    for (const r of G.rivals) updateRival(r, dt);
    const seg = segAt(G.player.totalDist + PLAYER_Z);
    G.skyOff += seg.curve * (G.player.speed / MAX_SPEED) * dt * 14;
    G.hillOff += seg.curve * (G.player.speed / MAX_SPEED) * dt * 6;
  }
  AudioBox.update(G.player.speed / MAX_SPEED, G.state === "race" || G.state === "countdown");
}

// ------------------------------------------------------------------- painting
const W = 1280, H = 800, HORIZON = 330;
let ctx = null;
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color = "#fff", align = "center", weight = 800, font = '"Trebuchet MS","Segoe UI",sans-serif') {
  ctx.font = `${weight} ${size}px ${font}`; ctx.textAlign = align; ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(20,10,40,0.55)"; ctx.fillText(str, x + 2, y + 3);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4); ctx.closePath(); ctx.fill();
}
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, HORIZON + 90);
  g.addColorStop(0, "#2b2a6b"); g.addColorStop(0.42, "#7b3f8c"); g.addColorStop(0.72, "#e85d75");
  g.addColorStop(0.92, "#ffb35c"); g.addColorStop(1, "#ffd98a");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, HORIZON + 90);
  // Sun with a soft halo, drifting opposite the corners.
  const sunX = 880 - (G.skyOff % 1600) * 0.25, sunY = 252;
  const halo = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 190);
  halo.addColorStop(0, "rgba(255,214,130,0.9)"); halo.addColorStop(1, "rgba(255,160,90,0)");
  ctx.fillStyle = halo; ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  ctx.fillStyle = "#ffe9b0"; ctx.beginPath(); ctx.arc(sunX, sunY, 52, 0, 7); ctx.fill();
  // Clouds, two parallax layers.
  ctx.fillStyle = "rgba(255,205,190,0.5)";
  for (let i = 0; i < 9; i++) {
    const cx = ((i * 317 - G.skyOff * (0.5 + (i % 3) * 0.22)) % 1500 + 1500) % 1500 - 110;
    const cy = 52 + (i * 47) % 150, s = 0.7 + (i % 4) * 0.28;
    for (const [ox, oy, r] of [[0, 0, 34], [36, 6, 26], [-38, 8, 24], [8, -14, 24]]) {
      ctx.beginPath(); ctx.ellipse(cx + ox * s, cy + oy * s, r * s * 1.7, r * s * 0.52, 0, 0, 7); ctx.fill();
    }
  }
  // Harbor silhouette: headland, cranes, masts, a ferris wheel, town lights.
  const off = ((G.hillOff * 2.2) % 1280 + 1280) % 1280;
  ctx.fillStyle = "#46306b";
  ctx.beginPath(); ctx.moveTo(0, HORIZON + 4);
  for (let x = 0; x <= W; x += 40) {
    const t = (x + off) / 1280;
    ctx.lineTo(x, HORIZON - 26 - Math.abs(Math.sin(t * 9.4)) * 74 - Math.sin(t * 23) * 12);
  }
  ctx.lineTo(W, HORIZON + 4); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "rgba(38,24,66,0.9)"; ctx.lineWidth = 5;
  for (let i = 0; i < 4; i++) {
    const cx = ((i * 430 - off * 1.4) % 1500 + 1500) % 1500 - 100;
    ctx.beginPath(); ctx.moveTo(cx, HORIZON); ctx.lineTo(cx, HORIZON - 92); ctx.lineTo(cx + 74, HORIZON - 92);
    ctx.moveTo(cx + 58, HORIZON - 92); ctx.lineTo(cx + 58, HORIZON - 58); ctx.stroke();
  }
  const wx = ((980 - off * 1.15) % 1500 + 1500) % 1500 - 100;
  ctx.strokeStyle = "rgba(255,190,160,0.75)"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(wx, HORIZON - 74, 56, 0, 7); ctx.stroke();
  for (let i = 0; i < 8; i++) {
    const a = G.time * 0.12 + i * Math.PI / 4;
    ctx.beginPath(); ctx.moveTo(wx, HORIZON - 74);
    ctx.lineTo(wx + Math.cos(a) * 56, HORIZON - 74 + Math.sin(a) * 56); ctx.stroke();
    ctx.fillStyle = "#ffd166"; ctx.beginPath();
    ctx.arc(wx + Math.cos(a) * 56, HORIZON - 74 + Math.sin(a) * 56, 4, 0, 7); ctx.fill();
  }
  ctx.fillStyle = "rgba(255,214,140,0.9)";
  for (let i = 0; i < 70; i++) {
    const lx = ((i * 173 - off * 1.8) % 1280 + 1280) % 1280;
    ctx.fillRect(lx, HORIZON - 6 - (i * 29) % 34, 3, 3);
  }
  // Sea band either side of the road's vanishing point.
  const sea = ctx.createLinearGradient(0, HORIZON, 0, H);
  sea.addColorStop(0, "#e88a6d"); sea.addColorStop(0.25, "#7c5a8e"); sea.addColorStop(1, "#274b73");
  ctx.fillStyle = sea; ctx.fillRect(0, HORIZON, W, H - HORIZON);
  ctx.fillStyle = "rgba(255,220,160,0.35)";
  for (let i = 0; i < 26; i++) {
    const sx = ((i * 211 - G.skyOff * 3) % 1280 + 1280) % 1280;
    ctx.fillRect(sx, HORIZON + 8 + (i * 37) % 120, 26 + (i % 4) * 12, 2.5);
  }
}
const ROAD_COLORS = [
  { road: "#4a4a58", grass: "#3f9e63", sand: "#e8c98a", rumble: "#e63946", lane: "#f8f4e3" },
  { road: "#454554", grass: "#37915a", sand: "#dfc07e", rumble: "#f8f4e3", lane: null },
];
function project(p, camX, camY, camZ) {
  const dz = Math.max(1, p.z - camZ), scale = CAM_DEPTH / dz;
  return {
    x: W / 2 + scale * (p.x - camX) * (W / 2),
    y: HORIZON + 70 - scale * (p.y - camY) * (H / 2),
    w: scale * ROAD_W * (W / 2), scale,
  };
}
function drawRoad() {
  const p = G.player;
  const pos = ((p.totalDist % TRACK_LEN) + TRACK_LEN) % TRACK_LEN;
  const base = segAt(pos);
  const basePct = (pos % SEG_LEN) / SEG_LEN;
  const playerSeg = segAt(pos + PLAYER_Z);
  const playerPct = ((pos + PLAYER_Z) % SEG_LEN) / SEG_LEN;
  const playerY = lerp(playerSeg.p1.y, playerSeg.p2.y, playerPct);
  let maxY = H, x = 0, dx = -(base.curve * basePct);
  const drawList = [];
  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = SEGMENTS[(base.index + n) % SEGMENTS.length];
    seg.looped = seg.index < base.index;
    seg.fog = Math.pow(n / DRAW_DIST, 2) * 0.92;
    seg.clip = maxY;
    const camZ = pos - (seg.looped ? TRACK_LEN : 0);
    const s1 = project(seg.p1, G.playerX * ROAD_W - x, playerY + CAM_H, camZ);
    const s2 = project(seg.p2, G.playerX * ROAD_W - x - dx, playerY + CAM_H, camZ);
    seg.screen = { x1: s1.x, y1: s1.y, w1: s1.w, x2: s2.x, y2: s2.y, w2: s2.w, scale: s1.scale };
    x += dx; dx += seg.curve;
    if (s1.y >= maxY || s2.y >= s1.y) continue;
    const c = ROAD_COLORS[seg.color];
    // Verge: grass on the landward side, sand toward the sea — both bands drawn.
    ctx.fillStyle = c.grass; ctx.fillRect(0, s2.y, W, s1.y - s2.y);
    ctx.fillStyle = c.sand;
    ctx.fillRect(0, s2.y, Math.max(0, s2.x - s2.w * 1.6), s1.y - s2.y);
    ctx.fillRect(s2.x + s2.w * 1.6, s2.y, W, s1.y - s2.y);
    const r1 = s1.w / 7.5, r2 = s2.w / 7.5;
    poly(s1.x - s1.w - r1, s1.y, s1.x - s1.w, s1.y, s2.x - s2.w, s2.y, s2.x - s2.w - r2, s2.y, c.rumble);
    poly(s1.x + s1.w + r1, s1.y, s1.x + s1.w, s1.y, s2.x + s2.w, s2.y, s2.x + s2.w + r2, s2.y, c.rumble);
    poly(s1.x - s1.w, s1.y, s1.x + s1.w, s1.y, s2.x + s2.w, s2.y, s2.x - s2.w, s2.y, c.road);
    if (seg.startLine) {
      const sq = s1.w / 4;
      for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 ? "#14141c" : "#f8f4e3";
        const fx = s1.x - s1.w + i * sq, fy = s1.y - j * Math.max(2, (s1.y - s2.y) / 2);
        ctx.fillRect(fx, fy - Math.max(2, (s1.y - s2.y) / 2), sq, Math.max(2, (s1.y - s2.y) / 2));
      }
    } else if (c.lane) {
      const lw1 = Math.max(1, s1.w / 42), lw2 = Math.max(1, s2.w / 42);
      for (const f of [-0.34, 0.34])
        poly(s1.x + s1.w * f - lw1, s1.y, s1.x + s1.w * f + lw1, s1.y,
             s2.x + s2.w * f + lw2, s2.y, s2.x + s2.w * f - lw2, s2.y, c.lane);
    }
    if (seg.fog > 0.02) {
      ctx.fillStyle = `rgba(244,164,120,${seg.fog * 0.85})`;
      ctx.fillRect(0, s2.y, W, s1.y - s2.y);
    }
    maxY = s1.y;
    drawList.push(seg);
  }
  // Sprites, crates, coins, oil and rival karts: far to near.
  for (let i = drawList.length - 1; i >= 0; i--) {
    const seg = drawList[i], s = seg.screen;
    if (i >= 6) for (const spr of seg.sprites) drawSprite(spr, s, seg);
    const lapIdx = Math.floor(p.totalDist / TRACK_LEN);
    if (i >= 2) for (const coin of seg.coins) if (coin.takenLap !== lapIdx) drawCoin(s, coin.offset);
    if (i >= 2) for (const crate of seg.crates) if (crate.takenLap !== lapIdx) drawCrate(s, crate.offset);
    for (const oil of G.oils) {
      const oz = ((oil.z % TRACK_LEN) + TRACK_LEN) % TRACK_LEN;
      if (Math.floor(oz / SEG_LEN) === seg.index) drawOil(s, oil.offset);
    }
    for (const r of G.rivals) {
      const rz = ((r.totalDist % TRACK_LEN) + TRACK_LEN) % TRACK_LEN;
      if (Math.floor(rz / SEG_LEN) === seg.index && r.totalDist - p.totalDist > -SEG_LEN * 0.4 && r.totalDist - p.totalDist < TRACK_LEN * 0.6) {
        const pct = (rz % SEG_LEN) / SEG_LEN;
        const kx = lerp(s.x1, s.x2, pct) + r.offset * lerp(s.w1, s.w2, pct);
        const ky = lerp(s.y1, s.y2, pct);
        const kw = Math.min(300, lerp(s.w1, s.w2, pct) * 0.34);
        if (ky < seg.clip + kw && kw > 3) drawKart(kx, ky, kw, r, 0);
      }
    }
  }
}
function spriteX(s, offset) { return s.x1 + offset * s.w1; }
function drawSprite(spr, s, seg) {
  const x = spriteX(s, spr.offset), y = s.y1, u = s.w1;   // u ~ road half-width px
  if (y > seg.clip + u * 2 || u < 2) return;
  ctx.save();
  if (spr.type === "palm") {
    const hgt = u * 0.92, lean = (spr.seed - 0.5) * u * 0.5;
    ctx.strokeStyle = "#7a4a2b"; ctx.lineWidth = Math.max(1.5, u * 0.07); ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + lean * 0.4, y - hgt * 0.6, x + lean, y - hgt); ctx.stroke();
    ctx.strokeStyle = "#1e7d4f"; ctx.lineWidth = Math.max(1.5, u * 0.055);
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI * (0.08 + i * 0.14), fx = x + lean, fy = y - hgt;
      ctx.beginPath(); ctx.moveTo(fx, fy);
      ctx.quadraticCurveTo(fx + Math.cos(a) * u * 0.55, fy + Math.sin(a) * u * 0.4 - u * 0.12,
                           fx + Math.cos(a) * u * 0.85, fy + Math.sin(a) * u * 0.55 + u * 0.16);
      ctx.stroke();
    }
    ctx.fillStyle = "#8a5a33";
    for (const o of [-0.07, 0.07]) { ctx.beginPath(); ctx.arc(x + lean + o * u, y - hgt + u * 0.05, Math.max(1, u * 0.055), 0, 7); ctx.fill(); }
  } else if (spr.type === "lamp") {
    const hgt = u * 0.82, dir = spr.offset < 0 ? 1 : -1;
    ctx.strokeStyle = "#33334a"; ctx.lineWidth = Math.max(1.5, u * 0.045);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - hgt); ctx.lineTo(x + dir * u * 0.34, y - hgt); ctx.stroke();
    const glow = ctx.createRadialGradient(x + dir * u * 0.34, y - hgt, 1, x + dir * u * 0.34, y - hgt, u * 0.3);
    glow.addColorStop(0, "rgba(255,224,150,0.95)"); glow.addColorStop(1, "rgba(255,200,110,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x + dir * u * 0.34, y - hgt, u * 0.3, 0, 7); ctx.fill();
  } else if (spr.type === "sign") {
    const w = u * 0.7, h = u * 0.27;
    ctx.fillStyle = "#4a3b63"; ctx.fillRect(x - u * 0.03, y - u * 0.46, u * 0.06, u * 0.46);
    rr(x - w / 2, y - u * 0.46 - h, w, h, u * 0.05);
    ctx.fillStyle = "#fff7e6"; ctx.fill(); ctx.lineWidth = Math.max(1.5, u * 0.05);
    ctx.strokeStyle = "#e63946"; ctx.stroke();
    if (w > 46) text(spr.text, x, y - u * 0.46 - h / 2, h * 0.52, "#c81e3a");
  } else if (spr.type === "cone") {
    const w = u * 0.15, h = u * 0.24;
    poly(x - w / 2, y, x + w / 2, y, x + w * 0.16, y - h, x - w * 0.16, y - h, "#ff6b35");
    ctx.fillStyle = "#fff"; ctx.fillRect(x - w * 0.3, y - h * 0.55, w * 0.6, h * 0.18);
  } else if (spr.type === "stand") {
    const w = u * 2.5, h = u * 1.05;
    ctx.fillStyle = "#5b4a7a"; ctx.fillRect(x - w / 2, y - h, w, h);
    ctx.fillStyle = "#e63946"; poly(x - w * 0.56, y - h, x + w * 0.56, y - h, x + w * 0.44, y - h * 1.22, x - w * 0.44, y - h * 1.22, "#e63946");
    const crowd = ["#ffd166", "#4cc9f0", "#ff5da2", "#f8f4e3", "#8b5cf6", "#12b5a5"];
    for (let r2 = 0; r2 < 5; r2++) for (let c2 = 0; c2 < 22; c2++) {
      ctx.fillStyle = crowd[(r2 * 7 + c2 * 3) % crowd.length];
      ctx.beginPath(); ctx.arc(x - w / 2 + (c2 + 0.5) * w / 22, y - h + (r2 + 0.7) * h / 6, Math.max(1, u * 0.045), 0, 7); ctx.fill();
    }
    if (w > 120) text("HARBORLIGHT GP", x, y - h * 1.11, h * 0.17, "#ffffff");
  } else if (spr.type === "lighthouse") {
    const w = u * 0.6, h = u * 2.1;
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? "#e63946" : "#f8f4e3";
      const bw = w * (1 - i * 0.07), tw = w * (1 - (i + 1) * 0.07);
      poly(x - bw / 2, y - h * i / 6, x + bw / 2, y - h * i / 6, x + tw / 2, y - h * (i + 1) / 6, x - tw / 2, y - h * (i + 1) / 6, ctx.fillStyle);
    }
    ctx.fillStyle = "#33334a"; ctx.fillRect(x - w * 0.3, y - h - u * 0.3, w * 0.6, u * 0.3);
    const beam = ctx.createRadialGradient(x, y - h - u * 0.15, 1, x, y - h - u * 0.15, u * 1.1);
    beam.addColorStop(0, "rgba(255,240,180,0.95)"); beam.addColorStop(1, "rgba(255,240,180,0)");
    ctx.fillStyle = beam; ctx.beginPath(); ctx.arc(x, y - h - u * 0.15, u * 1.1, 0, 7); ctx.fill();
  } else if (spr.type === "wheel") {
    const r = u * 1.15, cy = y - r - u * 0.35;
    ctx.strokeStyle = "rgba(255,220,190,0.9)"; ctx.lineWidth = Math.max(1.5, u * 0.04);
    ctx.beginPath(); ctx.arc(x, cy, r, 0, 7); ctx.stroke();
    for (let i = 0; i < 10; i++) {
      const a = G.time * 0.15 + i * Math.PI / 5;
      ctx.beginPath(); ctx.moveTo(x, cy); ctx.lineTo(x + Math.cos(a) * r, cy + Math.sin(a) * r); ctx.stroke();
      ctx.fillStyle = ["#ffd166", "#ff5da2", "#4cc9f0"][i % 3];
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * r, cy + Math.sin(a) * r, Math.max(1.5, u * 0.09), 0, 7); ctx.fill();
    }
    ctx.strokeStyle = "#46306b"; ctx.lineWidth = Math.max(2, u * 0.07);
    ctx.beginPath(); ctx.moveTo(x - r * 0.5, y); ctx.lineTo(x, cy); ctx.lineTo(x + r * 0.5, y); ctx.stroke();
  } else if (spr.type === "gantry") {
    const w = s.w1, top = y - u * 1.5;
    ctx.fillStyle = "#33334a";
    ctx.fillRect(x - w * 1.18, top, u * 0.09, u * 1.5); ctx.fillRect(x + w * 1.09, top, u * 0.09, u * 1.5);
    rr(x - w * 1.22, top - u * 0.42, w * 2.44, u * 0.46, u * 0.06);
    ctx.fillStyle = "#2b2a6b"; ctx.fill();
    ctx.lineWidth = Math.max(1.5, u * 0.035); ctx.strokeStyle = "#ffd166"; ctx.stroke();
    if (w > 60) text("★ HARBORLIGHT GRAND PRIX ★", x, top - u * 0.19, u * 0.27, "#ffd166");
    for (let i = 0; i < 12; i++) { ctx.fillStyle = i % 2 ? "#14141c" : "#f8f4e3"; ctx.fillRect(x - w * 1.22 + i * w * 2.44 / 12, top + u * 0.04, w * 2.44 / 12, u * 0.09); }
  }
  ctx.restore();
}
function drawCoin(s, offset) {
  const x = spriteX(s, offset), bob = Math.sin(G.time * 4 + offset * 9) * s.w1 * 0.03;
  const r = Math.max(1.5, s.w1 * 0.05), y = s.y1 - s.w1 * 0.22 + bob;
  const squash = Math.abs(Math.cos(G.time * 3.2 + offset * 7)) * 0.75 + 0.25;
  ctx.save(); ctx.translate(x, y); ctx.scale(squash, 1);
  ctx.fillStyle = "#ffd166"; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.22); ctx.strokeStyle = "#d9940d"; ctx.stroke();
  ctx.fillStyle = "#d9940d"; ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, 7); ctx.fill();
  ctx.restore();
}
function drawCrate(s, offset) {
  const x = spriteX(s, offset), w = Math.max(3, s.w1 * 0.17);
  const y = s.y1 - w * 0.62 + Math.sin(G.time * 3 + offset * 11) * w * 0.12;
  const hue = (G.time * 140 + offset * 90) % 360;
  ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(G.time * 2.4 + offset * 8) * 0.14);
  rr(-w / 2, -w / 2, w, w, w * 0.16);
  ctx.fillStyle = `hsl(${hue} 85% 62%)`; ctx.fill();
  ctx.lineWidth = Math.max(1.5, w * 0.07); ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.stroke();
  if (w > 20) text("?", 0, w * 0.03, w * 0.72, "#ffffff");
  ctx.restore();
}
function drawOil(s, offset) {
  const x = spriteX(s, offset), w = Math.max(3, s.w1 * 0.26);
  ctx.fillStyle = "rgba(24,20,44,0.88)";
  ctx.beginPath(); ctx.ellipse(x, s.y1 - w * 0.08, w, w * 0.3, 0, 0, 7); ctx.fill();
  ctx.fillStyle = "rgba(140,120,255,0.5)";
  ctx.beginPath(); ctx.ellipse(x - w * 0.3, s.y1 - w * 0.14, w * 0.4, w * 0.1, -0.3, 0, 7); ctx.fill();
}

// A kart from behind: fat rear tyres, spoiler, driver, exhausts. `w` is the
// kart's width in pixels; (x, y) is the ground contact point.
function drawKart(x, y, w, racer, tilt) {
  const c = racer.color, h = w * 0.78;
  ctx.save(); ctx.translate(x, y);
  if (racer.spin > 0) ctx.rotate(Math.sin((1.15 - racer.spin) * 11) * 0.5);
  else ctx.rotate(tilt * 0.09);
  // shadow
  ctx.fillStyle = "rgba(10,8,30,0.35)";
  ctx.beginPath(); ctx.ellipse(0, -h * 0.02, w * 0.56, h * 0.1, 0, 0, 7); ctx.fill();
  // boost flames
  if (racer.boost > 0 || racer.comet > 0) {
    for (const sgn of [-1, 1]) {
      const fl = w * (0.34 + Math.random() * 0.22);
      const grad = ctx.createLinearGradient(0, -h * 0.16, 0, -h * 0.16 + fl);
      grad.addColorStop(0, racer.comet > 0 ? "#fff3b0" : "#aee9ff");
      grad.addColorStop(0.45, "#ffb703"); grad.addColorStop(1, "rgba(255,90,60,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(sgn * w * 0.17 - w * 0.055, -h * 0.16);
      ctx.lineTo(sgn * w * 0.17 + w * 0.055, -h * 0.16);
      ctx.lineTo(sgn * w * 0.17, -h * 0.16 + fl);
      ctx.closePath(); ctx.fill();
    }
  }
  // rear tyres with hubcaps
  for (const sgn of [-1, 1]) {
    rr(sgn * w * 0.5 - w * 0.13, -h * 0.42, w * 0.26, h * 0.42, w * 0.07);
    ctx.fillStyle = "#191924"; ctx.fill();
    ctx.fillStyle = "#3d3d52"; ctx.fillRect(sgn * w * 0.5 - w * 0.13, -h * 0.3, w * 0.26, h * 0.07);
    ctx.fillStyle = "#c9ced6"; ctx.beginPath(); ctx.arc(sgn * w * 0.5, -h * 0.2, w * 0.055, 0, 7); ctx.fill();
  }
  // body shell + rear bumper + exhausts
  rr(-w * 0.42, -h * 0.52, w * 0.84, h * 0.4, w * 0.14); ctx.fillStyle = c.body; ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.22)"; rr(-w * 0.42, -h * 0.52, w * 0.84, h * 0.13, w * 0.1); ctx.fill();
  rr(-w * 0.46, -h * 0.24, w * 0.92, h * 0.13, w * 0.05); ctx.fillStyle = "#26263a"; ctx.fill();
  for (const sgn of [-1, 1]) {
    ctx.fillStyle = "#9aa3b2"; ctx.beginPath(); ctx.arc(sgn * w * 0.17, -h * 0.17, w * 0.05, 0, 7); ctx.fill();
    ctx.fillStyle = "#22222f"; ctx.beginPath(); ctx.arc(sgn * w * 0.17, -h * 0.17, w * 0.03, 0, 7); ctx.fill();
  }
  // number roundel
  ctx.fillStyle = "#fff7e6"; ctx.beginPath(); ctx.arc(0, -h * 0.34, w * 0.115, 0, 7); ctx.fill();
  if (w > 46) text(String(KART_COLORS.indexOf(c) + 1), 0, -h * 0.335, w * 0.15, "#26263a");
  // seat, driver torso, arms to the wheel
  rr(-w * 0.24, -h * 0.78, w * 0.48, h * 0.34, w * 0.1); ctx.fillStyle = "#26263a"; ctx.fill();
  rr(-w * 0.19, -h * 0.74, w * 0.38, h * 0.3, w * 0.09); ctx.fillStyle = c.trim; ctx.fill();
  ctx.strokeStyle = c.trim; ctx.lineWidth = w * 0.085; ctx.lineCap = "round";
  for (const sgn of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(sgn * w * 0.17, -h * 0.66);
    ctx.quadraticCurveTo(sgn * w * 0.34, -h * 0.58, sgn * w * 0.27, -h * 0.46); ctx.stroke();
  }
  // helmet with stripe and visor shadow
  ctx.fillStyle = c.helmet; ctx.beginPath(); ctx.arc(0, -h * 0.86, w * 0.185, 0, 7); ctx.fill();
  ctx.fillStyle = c.body;
  ctx.beginPath(); ctx.arc(0, -h * 0.86, w * 0.185, Math.PI * 1.18, Math.PI * 1.82); ctx.closePath(); ctx.fill();
  ctx.fillRect(-w * 0.045, -h * 1.045, w * 0.09, h * 0.2);
  ctx.fillStyle = "rgba(20,16,40,0.28)";
  ctx.beginPath(); ctx.ellipse(0, -h * 0.76, w * 0.15, h * 0.055, 0, 0, 7); ctx.fill();
  // spoiler on struts
  ctx.fillStyle = "#26263a";
  ctx.fillRect(-w * 0.3, -h * 0.68, w * 0.05, h * 0.2); ctx.fillRect(w * 0.25, -h * 0.68, w * 0.05, h * 0.2);
  rr(-w * 0.5, -h * 0.76, w, h * 0.11, w * 0.045); ctx.fillStyle = c.body; ctx.fill();
  ctx.fillStyle = c.trim; ctx.fillRect(-w * 0.5, -h * 0.685, w, h * 0.03);
  // shield bubble / comet sparkle
  if (racer.shield > 0) {
    ctx.strokeStyle = "rgba(120,220,255,0.85)"; ctx.lineWidth = Math.max(1.5, w * 0.02);
    ctx.fillStyle = "rgba(120,220,255,0.13)";
    ctx.beginPath(); ctx.ellipse(0, -h * 0.48, w * 0.62, h * 0.62, 0, 0, 7); ctx.fill(); ctx.stroke();
  }
  if (racer.comet > 0) {
    ctx.fillStyle = "rgba(255,228,94,0.9)";
    for (let i = 0; i < 6; i++) {
      const a = G.time * 6 + i * Math.PI / 3;
      ctx.beginPath(); ctx.arc(Math.cos(a) * w * 0.55, -h * 0.5 + Math.sin(a) * h * 0.45, Math.max(1.5, w * 0.025), 0, 7); ctx.fill();
    }
  }
  ctx.restore();
  if (!racer.isPlayer && w > 34) text(racer.name, x, y - h * 1.28, Math.min(19, w * 0.17), "rgba(255,255,255,0.92)");
}
// Minimap outline, integrated once from the circuit's curves.
const MAP_PTS = (() => {
  const pts = []; let heading = -Math.PI / 2, px = 0, py = 0;
  for (const seg of SEGMENTS) {
    heading += seg.curve * 0.0026;
    px += Math.cos(heading) * 2.1; py += Math.sin(heading) * 2.1;
    pts.push([px, py]);
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  return pts.map(([a, b]) => [(a - minX) / (maxX - minX), (b - minY) / (maxY - minY)]);
})();
function drawHUD() {
  const p = G.player, rank = playerRank();
  // position + lap, top left
  rr(22, 20, 218, 104, 16); ctx.fillStyle = "rgba(18,16,44,0.62)"; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,209,102,0.7)"; ctx.stroke();
  text(`${ordinal(rank)}`, 66, 62, 52, rank === 1 ? "#ffd166" : "#ffffff", "center");
  text("of 8", 128, 74, 22, "#cfd6ff", "left");
  text(`LAP ${Math.min(p.lap, G.laps)}/${G.laps}`, 128, 40, 24, "#ffffff", "left");
  // times, top centre
  rr(452, 20, 376, 64, 16); ctx.fillStyle = "rgba(18,16,44,0.55)"; ctx.fill();
  text(formatTime(G.raceTime), 640, 44, 34, "#ffffff");
  text(`BEST ${formatTime(p.bestLap)}   LAST ${formatTime(p.lastLap)}`, 640, 72, 17, "#cfd6ff");
  // coins + item slot, top right
  rr(1032, 20, 226, 104, 16); ctx.fillStyle = "rgba(18,16,44,0.62)"; ctx.fill();
  ctx.strokeStyle = "rgba(255,209,102,0.7)"; ctx.stroke();
  ctx.fillStyle = "#ffd166"; ctx.beginPath(); ctx.arc(1072, 52, 17, 0, 7); ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = "#d9940d"; ctx.stroke();
  text(`× ${G.coins}`, 1098, 52, 30, "#ffffff", "left");
  if (G.item) {
    const it = ITEMS[G.item];
    rr(1052, 76, 186, 38, 10); ctx.fillStyle = it.color; ctx.fill();
    text(`${it.icon} ${it.label}`, 1145, 96, 19, "#26263a");
  } else text("item: —  (grab a ? crate)", 1145, 96, 16, "#9aa3c7");
  // minimap, bottom left
  const mx = 30, my = 586, mw = 196, mh = 178;
  rr(mx - 8, my - 8, mw + 16, mh + 16, 16); ctx.fillStyle = "rgba(18,16,44,0.5)"; ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 7; ctx.lineJoin = "round";
  ctx.beginPath();
  MAP_PTS.forEach(([a, b], i) => { const X = mx + a * mw, Y = my + b * mh; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
  ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = "rgba(70,70,95,0.9)"; ctx.lineWidth = 3.5; ctx.stroke();
  for (const r of allRacers()) {
    const idx = Math.floor((((r.totalDist % TRACK_LEN) + TRACK_LEN) % TRACK_LEN) / SEG_LEN) % MAP_PTS.length;
    const [a, b] = MAP_PTS[idx];
    ctx.fillStyle = r.isPlayer ? "#ffffff" : r.color.body;
    ctx.beginPath(); ctx.arc(mx + a * mw, my + b * mh, r.isPlayer ? 6.5 : 4.5, 0, 7); ctx.fill();
    if (r.isPlayer) { ctx.lineWidth = 2.5; ctx.strokeStyle = "#e63946"; ctx.stroke(); }
  }
  // speedometer, bottom right
  const kmh = Math.round(p.speed / MAX_SPEED * 148);
  const cx = 1148, cy = 690, rad = 86;
  ctx.fillStyle = "rgba(18,16,44,0.62)"; ctx.beginPath(); ctx.arc(cx, cy, rad + 14, 0, 7); ctx.fill();
  ctx.lineWidth = 13; ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.beginPath(); ctx.arc(cx, cy, rad, Math.PI * 0.78, Math.PI * 2.22); ctx.stroke();
  ctx.strokeStyle = p.boost > 0 ? "#4cc9f0" : "#ffb703";
  ctx.beginPath(); ctx.arc(cx, cy, rad, Math.PI * 0.78, Math.PI * (0.78 + 1.44 * clamp(p.speed / (MAX_SPEED * 1.45), 0, 1))); ctx.stroke();
  text(String(kmh), cx, cy - 8, 52, "#ffffff");
  text("km/h", cx, cy + 32, 19, "#cfd6ff");
  // drift meter above the kart
  if (G.drifting || G.driftCharge > 0) {
    const b = boostTier(G.driftCharge), bw = 240;
    rr(640 - bw / 2, 472, bw, 20, 10); ctx.fillStyle = "rgba(18,16,44,0.65)"; ctx.fill();
    rr(640 - bw / 2 + 3, 475, (bw - 6) * clamp(G.driftCharge / 1.55, 0, 1), 14, 7);
    ctx.fillStyle = b.tier === 2 ? "#ff8c42" : b.tier === 1 ? "#4cc9f0" : "#e8ecff"; ctx.fill();
    text(b.tier ? "RELEASE FOR BOOST!" : "DRIFTING…", 640, 452, 19, b.tier ? "#ffd166" : "#ffffff");
  }
  if (G.messageT > 0 && G.state === "race")
    text(G.message, 640, 150, 40, "#ffd166");
  // live standings strip, right edge
  const order = rankRacers(allRacers());
  rr(1052, 140, 206, 8 * 27 + 14, 14); ctx.fillStyle = "rgba(18,16,44,0.45)"; ctx.fill();
  order.forEach((r, i) => {
    const y = 160 + i * 27;
    ctx.fillStyle = r.color.body; ctx.beginPath(); ctx.arc(1076, y, 8, 0, 7); ctx.fill();
    text(`${i + 1}. ${r.name}`, 1092, y, 19, r.isPlayer ? "#ffd166" : "#eef1ff", "left", r.isPlayer ? 900 : 700);
  });
}
function drawCountdown() {
  const n = Math.ceil(G.countdown - 0.6);
  // rev meter: keep the needle in the green for a rocket start
  rr(440, 600, 400, 34, 17); ctx.fillStyle = "rgba(18,16,44,0.7)"; ctx.fill();
  ctx.fillStyle = "#2fbf71"; rr(440 + 400 * 0.62, 603, 400 * 0.32, 28, 12); ctx.fill();
  ctx.fillStyle = "#e63946"; rr(440 + 400 * 0.94, 603, 400 * 0.055, 28, 10); ctx.fill();
  rr(443, 603, Math.max(0, 394 * G.rev), 28, 14);
  ctx.fillStyle = G.rev > 0.62 && G.rev < 0.94 ? "#b6ffd9" : "#ffd166"; ctx.fill();
  text("HOLD ↑ — KEEP THE REV IN THE GREEN!", 640, 662, 22, "#ffffff");
  if (n >= 1) {
    const scale = 1 + (G.countdown - Math.floor(G.countdown)) * 0.25;
    text(String(n), 640, 300, 170 * scale, "#ffd166");
  }
  // start lights
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = "rgba(18,16,44,0.8)"; ctx.beginPath(); ctx.arc(560 + i * 80, 150, 30, 0, 7); ctx.fill();
    ctx.fillStyle = n <= 3 - i ? "#e63946" : "#4a4a63";
    ctx.beginPath(); ctx.arc(560 + i * 80, 150, 21, 0, 7); ctx.fill();
  }
}

// ------------------------------------------------------------- menu & results
const menuHits = [];
function drawMenu() {
  menuHits.length = 0;
  // The circuit idles behind the title: a slow parade lap.
  G.player.totalDist = (G.time * 2600) % TRACK_LEN;
  G.rivals.forEach((r, i) => { r.totalDist = G.player.totalDist + (i + 2) * SEG_LEN * 7; r.offset = Math.sin(G.time + i * 2) * 0.4; });
  G.playerX = Math.sin(G.time * 0.4) * 0.25;
  drawSky(); drawRoad();
  const p = G.player; p.color = KART_COLORS[G.colorIdx];
  drawKart(205, 748, 272, p, Math.sin(G.time * 0.4) * 0.4);
  const grad = ctx.createLinearGradient(0, 0, 0, 430);
  grad.addColorStop(0, "rgba(16,12,44,0.78)"); grad.addColorStop(1, "rgba(16,12,44,0)");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, 430);
  text("HARBORLIGHT", 640, 96, 96, "#ffd166", "center", 900);
  text("G R A N D   P R I X", 640, 168, 54, "#ffffff", "center", 900);
  text("Eight karts. Three laps of the bay. Drift the corners, grab the crates, cross first.", 640, 216, 23, "#ffe9c9");
  // kart colour picker
  rr(330, 448, 620, 196, 22); ctx.fillStyle = "rgba(18,16,44,0.9)"; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,209,102,0.65)"; ctx.stroke();
  text("YOUR KART", 640, 482, 21, "#cfd6ff");
  KART_COLORS.forEach((c, i) => {
    const x = 640 + (i - 2.5) * 88, y = 536;
    ctx.fillStyle = c.body; ctx.beginPath(); ctx.arc(x, y, 30, 0, 7); ctx.fill();
    ctx.fillStyle = c.trim; ctx.beginPath(); ctx.arc(x, y - 8, 13, 0, 7); ctx.fill();
    if (i === G.colorIdx) { ctx.lineWidth = 5; ctx.strokeStyle = "#ffd166"; ctx.beginPath(); ctx.arc(x, y, 37, 0, 7); ctx.stroke(); }
    menuHits.push({ x: x - 38, y: y - 38, w: 76, h: 76, act: () => { G.colorIdx = i; AudioBox.tone(880, 0.12, "triangle", 0.12); } });
  });
  text(`${KART_COLORS[G.colorIdx].name}  ·  ← → to change`, 640, 592, 20, "#ffffff");
  DIFFICULTY.forEach((d, i) => {
    const x = 640 + (i - 1) * 196, y = 684;
    rr(x - 88, y - 26, 176, 52, 14);
    ctx.fillStyle = i === G.diffIdx ? "#ffb703" : "rgba(18,16,44,0.78)"; ctx.fill();
    if (i !== G.diffIdx) { ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,255,255,0.4)"; ctx.stroke(); }
    text(d.name, x, y + 1, 23, i === G.diffIdx ? "#26263a" : "#eef1ff");
    menuHits.push({ x: x - 88, y: y - 26, w: 176, h: 52, act: () => { G.diffIdx = i; AudioBox.tone(740, 0.12, "triangle", 0.12); } });
  });
  const pulse = 1 + Math.sin(G.time * 4) * 0.02;
  ctx.save(); ctx.translate(640, 762); ctx.scale(pulse, pulse);
  text("PRESS ENTER OR CLICK TO RACE", 0, 0, 30, "#ffd166", "center", 900);
  ctx.restore();
  menuHits.push({ x: 340, y: 730, w: 600, h: 60, act: () => startCountdown() });
  text("↑↓←→ / WASD drive · SHIFT drift · SPACE item · P pause · M mute", 640, 30, 19, "rgba(255,255,255,0.85)");
}
function drawFinish() {
  drawSky(); drawRoad();
  drawKart(640, 742, 300, G.player, G.steerVis);
  ctx.fillStyle = "rgba(14,10,38,0.66)"; ctx.fillRect(0, 0, W, H);
  const place = G.results.indexOf(G.player) + 1;
  text(place === 1 ? "🏆 YOU WIN!" : `FINISHED ${ordinal(place).toUpperCase()}`, 640, 92, 72, place === 1 ? "#ffd166" : "#ffffff", "center", 900);
  text(place === 1 ? "Champion of Harborlight Bay — the sunset is yours."
    : place <= 3 ? "On the podium! One cleaner drift and the trophy is yours."
    : "The bay keeps its secrets… for now. Run it back!", 640, 146, 24, "#ffe9c9");
  rr(340, 182, 600, 8 * 52 + 30, 20); ctx.fillStyle = "rgba(20,17,50,0.88)"; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,209,102,0.7)"; ctx.stroke();
  G.results.forEach((r, i) => {
    const y = 222 + i * 52;
    if (r.isPlayer) { rr(362, y - 23, 556, 46, 12); ctx.fillStyle = "rgba(255,183,3,0.2)"; ctx.fill(); }
    text(`${i + 1}`, 404, y, 30, i === 0 ? "#ffd166" : "#cfd6ff");
    ctx.fillStyle = r.color.body; ctx.beginPath(); ctx.arc(452, y, 14, 0, 7); ctx.fill();
    text(r.name, 482, y, 27, r.isPlayer ? "#ffd166" : "#ffffff", "left", r.isPlayer ? 900 : 700);
    const gap = r.finishedAt != null ? formatTime(r.finishedAt)
      : `+${Math.max(0, (G.laps * TRACK_LEN - r.totalDist) / MAX_SPEED).toFixed(1)}s est.`;
    text(gap, 900, y, 25, "#cfd6ff", "right");
  });
  text(`Your best lap ${formatTime(G.player.bestLap)} · coins ${G.coins} · ${DIFFICULTY[G.diffIdx].name}`, 640, 660, 23, "#ffe9c9");
  text("ENTER / R — race again        ESC — back to menu", 640, 712, 26, "#ffd166", "center", 900);
}
function drawPaused() {
  ctx.fillStyle = "rgba(14,10,38,0.62)"; ctx.fillRect(0, 0, W, H);
  text("PAUSED", 640, 320, 76, "#ffffff", "center", 900);
  text("P / Esc resume · R restart race · Q quit to menu · M mute", 640, 396, 25, "#ffe9c9");
  text("Drift: hold Shift while steering, release for a mini-turbo.", 640, 448, 23, "#cfd6ff");
  text("Crates hold turbo cells, bubble shields, oil slicks and comet stars.", 640, 484, 23, "#cfd6ff");
}
function render() {
  ctx.save();
  if (G.shake > 0) ctx.translate((Math.random() - 0.5) * G.shake * 22, (Math.random() - 0.5) * G.shake * 14);
  if (G.state === "menu") drawMenu();
  else if (G.state === "finish") drawFinish();
  else {
    drawSky(); drawRoad();
    const bounce = Math.abs(G.playerX) > 1 && G.player.speed > 2000 ? Math.sin(G.time * 42) * 3 : Math.sin(G.time * 9) * 1.2;
    drawKart(640, 742 + bounce, 308, G.player, G.drifting ? G.driftDir * 1.6 : G.steerVis);
    for (const pt of G.particles) {
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // speed lines while boosting
    if (G.player.boost > 0) {
      ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 3;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2 + G.time * 2, r0 = 330 + (i * 53) % 160;
        ctx.beginPath();
        ctx.moveTo(640 + Math.cos(a) * r0, 420 + Math.sin(a) * r0 * 0.62);
        ctx.lineTo(640 + Math.cos(a) * (r0 + 90), 420 + Math.sin(a) * (r0 + 90) * 0.62);
        ctx.stroke();
      }
    }
    drawHUD();
    if (G.state === "countdown") drawCountdown();
    if (G.state === "paused") drawPaused();
  }
  ctx.restore();
}
// ---------------------------------------------------------------------- input
function announce(msg) {
  const el = typeof document !== "undefined" && document.getElementById("status");
  if (el) el.textContent = msg;
}
function onKey(down) {
  return (e) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
    keys[e.code] = down;
    if (!down) return;
    AudioBox.init();
    if (e.code === "KeyM") { G.muted = !G.muted; if (AudioBox.master) AudioBox.master.gain.value = G.muted ? 0 : 0.5; say(G.muted ? "MUTED" : "SOUND ON", 1); }
    if (G.state === "menu") {
      if (e.code === "ArrowLeft" || e.code === "KeyA") G.colorIdx = (G.colorIdx + KART_COLORS.length - 1) % KART_COLORS.length;
      if (e.code === "ArrowRight" || e.code === "KeyD") G.colorIdx = (G.colorIdx + 1) % KART_COLORS.length;
      if (e.code === "ArrowUp" || e.code === "KeyW") G.diffIdx = (G.diffIdx + DIFFICULTY.length - 1) % DIFFICULTY.length;
      if (e.code === "ArrowDown" || e.code === "KeyS") G.diffIdx = (G.diffIdx + 1) % DIFFICULTY.length;
      if (e.code === "Enter" || e.code === "Space") startCountdown();
    } else if (G.state === "race") {
      if (e.code === "Space" || e.code === "KeyE") useItem();
      if (e.code === "KeyP" || e.code === "Escape") G.state = "paused";
    } else if (G.state === "paused") {
      if (e.code === "KeyP" || e.code === "Escape") G.state = "race";
      if (e.code === "KeyR") startCountdown();
      if (e.code === "KeyQ") { G.state = "menu"; resetRace(); }
    } else if (G.state === "finish") {
      if (e.code === "Enter" || e.code === "KeyR" || e.code === "Space") startCountdown();
      if (e.code === "Escape") { G.state = "menu"; resetRace(); }
    }
  };
}
// Deterministic scenes for the entry screenshots (?shot=menu|race|drift|finish).
function setupShot(name) {
  G.shot = name;
  resetRace();
  G.time = 12.4;
  if (name === "menu") { G.state = "menu"; G.colorIdx = 0; return; }
  G.state = "race"; G.raceTime = 31.382; G.coins = 7; G.item = "turbo";
  G.player.totalDist = TRACK_LEN + SEG_LEN * 318; G.player.lap = 2;
  G.player.speed = MAX_SPEED * 0.94; G.player.bestLap = 16.208; G.player.lastLap = 17.017;
  G.playerX = 0.18; G.player.offset = 0.18;
  const gaps = [7600, 4800, 2600, -1600, -3800, -6200, -9000];
  G.rivals.forEach((r, i) => {
    r.totalDist = G.player.totalDist + gaps[i];
    r.offset = [-0.42, 0.38, -0.15, 0.5, -0.55, 0.22, -0.3][i];
    r.speed = MAX_SPEED * 0.92; r.lap = 2;
  });
  say(name === "drift" ? "" : "FINAL LAP PACE — KEEP PUSHING!", 9);
  if (name === "drift") {
    G.drifting = true; G.driftDir = 1; G.driftCharge = 1.72; G.steerVis = 1;
    G.item = "comet"; G.coins = 9;
    for (let i = 0; i < 46; i++)
      G.particles.push({ x: 560 + Math.random() * 170, y: 660 + Math.random() * 66,
        vx: 0, vy: 0, life: 0.9, maxLife: 1, color: "rgba(242,242,248,0.8)", size: 5 + Math.random() * 9, gravity: 0 });
    say("ORANGE MINI-TURBO CHARGED!", 9);
  }
  if (name === "finish") {
    G.player.bestLap = 16.208; G.player.lap = G.laps;
    G.rivals.forEach((r, i) => {
      r.totalDist = G.laps * TRACK_LEN - [0, 0, 2600, 5200, 8100, 11400, 15200][i];
      if (i < 2) r.finishedAt = 52.9 + i * 0.83;
    });
    G.results = rankRacers(allRacers());
    // Show a win: nudge the player to the top of the board for the cover shot.
    G.player.finishedAt = 51.806; G.results = rankRacers(allRacers());
    G.state = "finish";
    for (let i = 0; i < 90; i++)
      G.particles.push({ x: Math.random() * W, y: Math.random() * 420, vx: 0, vy: 0,
        life: 2, maxLife: 2, color: ["#ffd166", "#ff5a3c", "#4cc9f0", "#ff5da2"][i % 4], size: 4 + Math.random() * 4, gravity: 0 });
  }
}
function boot() {
  const canvas = document.getElementById("game");
  ctx = canvas.getContext("2d");
  window.HARBORLIGHT = G;   // handy for debugging and automated playtests
  const shot = new URLSearchParams(location.search).get("shot");
  if (shot) setupShot(shot);
  addEventListener("keydown", onKey(true));
  addEventListener("keyup", onKey(false));
  canvas.addEventListener("pointerdown", (e) => {
    AudioBox.init();
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width * W, y = (e.clientY - rect.top) / rect.height * H;
    if (G.state === "menu") { const hit = menuHits.find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h); if (hit) hit.act(); }
    else if (G.state === "finish") startCountdown();
    else if (G.state === "race") useItem();
  });
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!G.shot) update(dt);
    render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  announce("Harborlight Grand Prix. Press Enter to race.");
}
if (typeof document !== "undefined") boot();
