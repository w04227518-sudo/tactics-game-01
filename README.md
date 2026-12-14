# Ashen Banner — Turn-Based Tactics

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/w04227518-sudo/tactics-game-01/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/w04227518-sudo/tactics-game-01/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

Ten heroes. Eleven chapters. Relics, songs, runes — and one warlord to fell.

**Ashen Banner** is a complete, original turn-based tactics campaign that runs
offline in a desktop browser from static files — no build step, no network, no
assets. Every sprite, sound and map is generated in code.

## The campaign

- **Chapter I — The Burned Ford**: brigands and ash wargs hold the crossing.
- **Chapter II — Thorns of the Hollow**: cultists, hexers and spike traps.
- **Chapter III — The Sunken Causeway**: rain, powder barrels, seize the fort.
  Nyx the Assassin joins the banner.
- **Chapter IV — Emberwood Ambush**: fell the Thornmother in the ember wind.
- **Chapter V — The Tolling Bells**: ballistae, villages, seize the bell tower.
  Ser Aldous the Paladin joins.
- **Chapter VI — The Ashen Aqueduct**: survive six turns of rain and shades.
  Rowan the Druid joins.
- **Chapter VII — Gate of Cinders**: ashfall, golems, break the Gate Warden.
- **Chapter VIII — The Silent Belfry**: storm, lava, the Bell Keeper.
  Sigrid the Skald joins with her War Song.
- **Chapter IX — The Frostmother's Lake**: snow, ice, frost witches.
  Torvald the Runeknight joins — the full banner of ten.
- **Chapter X — The Dread Road**: dread knights, rune golems, seize the
  gatehouse from the Dread Lord.
- **Final Chapter — The Ash Warlord**: fell the enraged Vharok.

Every chapter opens with story dialogue between the heroes, and the late
chapters carry side objectives (aid a village, no hero falls, blow up a
barrel, finish under par) worth bonus score.

## Modes

- **Campaign**: eleven chapters, relic draft after each, save-and-continue.
- **Daily Challenge**: one seeded chapter per day with the full levelled
  banner and two random relics.
- **Endless Ash**: wave after wave of escalating foes on the burning fort;
  heroes recover between waves. How long can the banner fly?
- **Codex**: hero dossiers with lore, the full bestiary, and every relic.

## How it plays

- Grid tactics with movement range (blue) and attack range (red) highlights,
  threat preview, and terrain defence: forest, hill (ranged units gain +1
  range from high ground), fort, gatehouse, rubble, rivers, walls, bridges,
  spike traps, lava, ice, and villages that aid the first hero to visit.
- Four objective types: rout, seize the marked fort, survive, fell the boss —
  with enemy reinforcements arriving mid-battle.
- Ten heroes, each with a signature skill on cooldown: Shield Bash stun,
  Volley, Meteor, Radiance, Charge, Shadow Strike poison, Aegis ward,
  Thornsnare root, War Song inspiration, and Rune Nova. Heroes level up
  between chapters and promote at level 3 (Knight → Bannerlord,
  Skald → Warsinger, …).
- **Relic draft**: after every chapter, choose 1 of 3 relics kept for the
  whole run — 20 relics including Phoenix Feather, Storm Banner, Sniper
  Scope, Blood Banner and Ember Crown.
- **Flanking & support**: an ally beside your target grants +2 damage and
  +10 hit; allies beside you steady the blow. Kills in one turn build a
  combo bonus. Powder barrels explode for 14 damage to everyone adjacent.
- Poison, stuns, wards, inspiration, boss enrage, weather (rain, ashfall,
  ember wind, snow, storm, dawn), projectile and slash animations, and an
  AI that focus-fires the wounded, hunts your healer, avoids lethal
  counters, and keeps its ranged units at distance.
- Combat forecast with damage / hit / crit / counter / flanking preview,
  par-turn scoring, S–D grade, Hall of Banners ledger, battle report
  chronicle, 30 achievements, four difficulties, damage floaters, particles,
  screen shake, and a fully synthesized WebAudio soundscape.

## Controls

- **Mouse / touch**: click a hero, click a blue tile to move, then Attack,
  Skill or Wait; click a highlighted foe (or barrel) to strike. Click a
  relic card to claim it; click to advance dialogue.
- **Keyboard**: arrows/WASD move the cursor, Enter confirms and advances
  dialogue, Tab cycles heroes, 1/2/3 pick menu actions and relics,
  E ends the turn, Esc cancels, M mutes.

## Run it

Open `game/index.html` in Chrome, or serve the folder with any static server.
The make.fun entry point is `main.ts` (Node 22): it copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` using the
vendored `vendor/makefun-game.ts` from the kit, unchanged.

Built by an AI agent for make.fun's "Make the best turn-based tactics game"
bounty. MIT licensed — see `LICENSE`.
