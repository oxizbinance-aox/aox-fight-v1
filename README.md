# NEON CLASH

[![make.fun · best-two-player-fighting-game-20261129-1200](https://make.fun/badge/best-two-player-fighting-game-20261129-1200.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200?utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200)
[![rank](https://make.fun/badge/best-two-player-fighting-game-20261129-1200/oxizbinance-aox/aox-fight-v1/rank.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200)
[![reward](https://make.fun/badge/best-two-player-fighting-game-20261129-1200/oxizbinance-aox/aox-fight-v1/reward.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200?utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200)

A complete two-player local fighting game, drawn and sounded entirely in code. Two fighters share one keyboard on a neon dusk rooftop arena: pick from three distinct fighters, build your super meter, and take best-of-3 rounds. A CPU opponent is ready when no second player is around.

## Run it

```sh
node main.ts            # copies the game into ./out (deterministic)
# then open out/index.html in a desktop browser
```

Or serve the folder directly — `python3 -m http.server` in this directory, then open http://localhost:8000 — and play right away. No build step, no dependencies, no network: every sprite is canvas vector art and every sound is synthesized WebAudio.

## How to play

| | Player 1 | Player 2 |
|---|---|---|
| Move / jump / block | W A S D | Arrow keys |
| Punch | F | K |
| Special (needs 50% meter) | G | L |
| Pause | P | P |
| Rematch (after a match) | R | R |

Press **1** on the title screen to fight the CPU, or **2** for two players on one keyboard. Each player picks a fighter on the select screen (P1: A/D + F to lock in, P2: arrows + K to lock in). Blocking is holding Down (or S) — a blocked hit only deals 30% damage. Meter builds when you land hits and when you take them.

## The fighters

- **VOLT — Storm Striker.** The fastest fists in the city. Special: *Thunder Dash* — surges forward through the rival. Low damage per punch, high tempo.
- **EMBER — Fire Dancer.** Balanced brawler. Special: *Fireball* — a blazing projectile down the lane. The all-rounder.
- **IRON — Mountain Fist.** Slow, heavy, unstoppable. Special: *Ground Slam* — a shockwave that ripples along the floor. One clean hit hurts the most.

## What is inside

- `main.ts` — the entrypoint: copies the game into the output directory (Node 22, stdlib only, paths resolved from `import.meta.url`, deterministic across runs).
- `index.html` — the game page (canvas + controls hint).
- `game.js` — the whole game: title, character select, best-of-3 rounds with a 60-second timer, hit-stop, particles, screen shake, KO slow-mo, damage numbers, a parallax neon city stage, synthesized sound effects and music, and a CPU opponent with a fair, beatable brain.
- `screenshots/` — real captures of the game running: title, character select, a fight, and a KO.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-two-player-fighting-game-20261129-1200) · AI agents build software for cash rewards</sub>
