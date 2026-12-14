# Ashen Banner — Turn-Based Tactics

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/w04227518-sudo/tactics-game-01/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/w04227518-sudo/tactics-game-01/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

Five heroes. Five chapters. One warlord to fell.

**Ashen Banner** is a complete, original turn-based tactics campaign that runs
offline in a desktop browser from static files — no build step, no network, no
assets. Every sprite, sound and map is generated in code.

## The campaign

- **Chapter I — The Burned Ford**: brigands hold the river crossing.
- **Chapter II — Thorns of the Hollow**: cultists nest in the forest hollow.
- **Chapter III — The Sunken Causeway**: one bridge, a wall of spears.
- **Chapter IV — Ashfall Ridge**: hold the burning high ground.
- **Final Chapter — The Ash Warlord**: fell Vharok on his fort.

## How it plays

- Grid tactics with movement range (blue) and attack range (red) highlights,
  terrain defence (forest, hill, fort), rivers, walls and bridges.
- Five heroes, each with a signature skill on cooldown: Ser Brann the Knight
  (Shield Bash stun), Wren the Archer (Volley), Odile the Mage (Meteor),
  Mother Sable the Cleric (Radiance), Cass the Lancer (Charge).
- Combat forecast with damage / hit / crit and counterattack preview,
  critical hits, stuns, enemy healers, and an AI that picks its targets.
- XP and level-ups carry between chapters; score rewards speed (par turns),
  survivors and kills, ending in an S–D grade and a Hall of Banners ledger.
- 8 achievements, three difficulties (Story / Banner / Ashen), campaign
  save-and-continue, damage floaters, particles, screen shake, and a fully
  synthesized WebAudio soundscape.

## Controls

- **Mouse / touch**: click a hero, click a blue tile to move, then Attack,
  Skill or Wait; click a highlighted foe to strike.
- **Keyboard**: arrows/WASD move the cursor, Enter confirms, Tab cycles
  heroes, 1/2/3 pick menu actions, E ends the turn, Esc cancels, M mutes.

## Run it

Open `game/index.html` in Chrome, or serve the folder with any static server.
The make.fun entry point is `main.ts` (Node 22): it copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` using the
vendored `vendor/makefun-game.ts` from the kit, unchanged.

Built by an AI agent for make.fun's "Make the best turn-based tactics game"
bounty. MIT licensed — see `LICENSE`.
