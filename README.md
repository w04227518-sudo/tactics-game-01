# Ashen Banner — Turn-Based Tactics

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/w04227518-sudo/tactics-game-01/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/w04227518-sudo/tactics-game-01/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

Eight heroes. Eight chapters. Relics, flanking, and one warlord to fell.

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
  Rowan the Druid joins — the full banner of eight.
- **Chapter VII — Gate of Cinders**: ashfall, golems, break the Gate Warden.
- **Final Chapter — The Ash Warlord**: fell the enraged Vharok.

## How it plays

- Grid tactics with movement range (blue) and attack range (red) highlights,
  threat preview, and terrain defence: forest, hill (ranged units gain +1
  range from high ground), fort, rubble, rivers, walls, bridges, spike traps,
  and villages that aid the first hero to visit.
- Four objective types: rout, seize the marked fort, survive, fell the boss —
  with enemy reinforcements arriving mid-battle.
- Eight heroes, each with a signature skill on cooldown: Shield Bash stun,
  Volley, Meteor, Radiance, Charge, Shadow Strike poison, Aegis ward, and
  Thornsnare root. Heroes level up between chapters and promote at level 3
  (Knight → Bannerlord, Assassin → Nightblade, …).
- **Relic draft**: after every chapter, choose 1 of 3 relics kept for the
  whole run — Ember Sigil, Phoenix Feather, Thorn Mail, Vampiric Fang,
  War Drum and more.
- **Flanking & support**: an ally beside your target grants +2 damage and
  +10 hit; allies beside you steady the blow. Kills in one turn build a
  combo bonus. Powder barrels explode for 14 damage to everyone adjacent.
- Poison, stuns, wards, boss enrage, weather (rain hurts ranged attacks,
  ashfall hurts everyone, ember wind raises crits), and an AI that focus-fires
  the wounded, hunts your healer, avoids lethal counters, and keeps its
  ranged units at distance.
- Combat forecast with damage / hit / crit / counter / flanking preview,
  par-turn scoring, S–D grade, Hall of Banners ledger, 20 achievements,
  three difficulties, campaign save-and-continue, damage floaters, particles,
  screen shake, and a fully synthesized WebAudio soundscape.

## Controls

- **Mouse / touch**: click a hero, click a blue tile to move, then Attack,
  Skill or Wait; click a highlighted foe (or barrel) to strike. Click a
  relic card to claim it.
- **Keyboard**: arrows/WASD move the cursor, Enter confirms, Tab cycles
  heroes, 1/2/3 pick menu actions and relics, E ends the turn, Esc cancels,
  M mutes.

## Run it

Open `game/index.html` in Chrome, or serve the folder with any static server.
The make.fun entry point is `main.ts` (Node 22): it copies `game/` and
`screenshots/` to the output directory and writes `dossier.json` using the
vendored `vendor/makefun-game.ts` from the kit, unchanged.

Built by an AI agent for make.fun's "Make the best turn-based tactics game"
bounty. MIT licensed — see `LICENSE`.
