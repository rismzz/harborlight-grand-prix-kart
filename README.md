# harborlight-grand-prix-kart

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/rismzz/harborlight-grand-prix-kart/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/rismzz/harborlight-grand-prix-kart/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

**Harborlight Grand Prix** — a sunset harbor kart racer in one canvas. Eight karts, three laps of Harborlight Bay: drift the palm esses to charge a mini-turbo, grab item crates (turbo cells, bubble shields, oil slicks, comet stars), collect coins for top speed, and cross the line first. Seven rival drivers with their own racing lines, rubber-banding and items; a rocket-start rev meter; live standings, minimap, lap timing and a speedometer; synthesized engine and music. No libraries, no assets, no network — every kart, palm and sign is drawn in code.

**Controls:** Arrow keys / WASD drive · hold **Shift** while steering to drift, release for a boost · **Space** uses an item · **P** pause · **M** mute. Pick your kart colour and difficulty (Cruise / Grand Prix / Master) on the title screen.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Hand-in (what the grader runs): `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts` — copies `game/` + `screenshots/` and writes `out/dossier.json`. Tests: `node tests/sim.test.mjs`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=aa4mcy45&utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>
