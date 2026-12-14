// Ashen Banner v3 — eleven chapters, ten heroes, story dialogue, relic
// drafts, flanking, side objectives, daily challenge, endless waves,
// codex and battle report in one canvas. Simulation state lives here;
// rendering reads it. No assets, no network.
import { TERRAIN, WEATHER, CLASSES, PROMOTIONS, HEROES, CHAPTERS, RELICS, ACHIEVEMENTS, RIVALS, LORE, ENDLESS_WAVES } from './data.js';
import { sfx } from './audio.js';

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let seed = (parseInt(params.get('seed') || '20261214', 10) >>> 0) || 1;
function rnd() { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const key = (x, y) => x + ',' + y;

let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = W * DPR; cv.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize); resize();

// ---------- persistent meta ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('ashen-banner-' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ashen-banner-' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
let achievements = store.get('ach', {});
let bestScore = store.get('best', 0);

// ---------- game state ----------
const G = {
  screen: 'title', difficulty: 1, // 0 story 1 banner 2 ashen 3 nightmare
  chapter: 0, turn: 1, phase: 'player',
  units: [], selected: null, mode: 'idle', // idle|move|menu|attack|skill
  reach: new Map(), targets: [], cursor: { x: 5, y: 7 }, hover: null,
  heroes: [], score: 0, kills: 0, skillsUsed: 0, healed: 0, falls: 0, turnsTotal: 0,
  banner: '', bannerT: 0, log: [], shake: 0, time: 0,
  anim: null, queue: [], waitT: 0, movedTiles: 0, chapterFalls: 0,
  result: null, toast: '', toastT: 0,
  relics: [], relicOffer: [], combo: 0, flanks: 0, poisons: 0, villages: 0,
  visited: new Set(), reinforced: false, phoenixUsed: false, objectiveBonus: 0,
  // v3: game mode, dialogue, side objectives, report, codex
  gameMode: 'campaign', // campaign | daily | endless
  dialogue: [], dialogueIdx: 0, chapterKills: 0, barrelsBlown: 0,
  sideDone: false, report: [], codexTab: 0, wave: 0, dailySeed: 0,
  projectiles: [], slashes: [],
};
function report(t) { G.report.unshift(t); G.report = G.report.slice(0, 14); }
const hasRelic = id => G.relics.includes(id);
function objectiveText() {
  const o = chapter().objective;
  if (o.type === 'rout') return 'Objective: rout every foe';
  if (o.type === 'boss') return 'Objective: fell the boss';
  if (o.type === 'seize') return 'Objective: seize the marked fort';
  return 'Objective: survive ' + o.turns + ' turns (turn ' + Math.min(G.turn, o.turns) + '/' + o.turns + ')';
}
let floaters = [], particles = [];

function say(t) { statusEl.textContent = t; }
function log(t) { G.log.unshift(t); G.log = G.log.slice(0, 6); }
function toast(t) { G.toast = t; G.toastT = 2.6; }
function unlock(id) {
  if (!achievements[id]) {
    achievements[id] = true; store.set('ach', achievements);
    const a = ACHIEVEMENTS.find(x => x.id === id);
    if (a) toast('🏆 ' + a.name + ' — ' + a.desc);
  }
}

function freshHeroes() {
  return HEROES.map(h => ({ cls: h.cls, name: h.name, level: 1, xp: 0, bonusHp: 0, bonusAtk: 0, bonusDef: 0, promoted: false }));
}
function padHeroes(saved) {
  const fresh = freshHeroes();
  return fresh.map((f, i) => (saved && saved[i] ? { ...f, ...saved[i] } : f));
}

function makeUnit(cls, name, side, x, y, heroIdx = -1) {
  const c = CLASSES[cls];
  const hero = heroIdx >= 0 ? G.heroes[heroIdx] : null;
  const diffHp = side === 'enemy' ? [0.8, 1, 1.2, 1.45][G.difficulty] : 1;
  const diffAtk = side === 'enemy' ? [-2, 0, 2, 4][G.difficulty] : 0;
  // gentle chapter scaling so late foes keep pace with levelled heroes
  const scaleHp = side === 'enemy' && !c.object ? G.chapter * 2 : 0;
  const scaleAtk = side === 'enemy' && !c.object ? Math.floor(G.chapter / 2) : 0;
  let maxHp = Math.round((c.hp + scaleHp + (hero ? hero.bonusHp : 0)) * diffHp);
  let atk = c.atk + diffAtk + scaleAtk + (hero ? hero.bonusAtk : 0);
  let def = c.def + (hero ? hero.bonusDef : 0);
  let mov = c.mov, cdMax = c.cd || 0;
  let range = c.range;
  if (side === 'player') {
    if (hasRelic('ember-sigil')) atk += 2;
    if (hasRelic('ironwood')) def += 2;
    if (hasRelic('swift-boots')) mov += 1;
    if (hasRelic('vital-banner')) maxHp += 9;
    if (hasRelic('war-drum') && cdMax > 1) cdMax -= 1;
    if (hasRelic('giant-belt')) { maxHp += 14; mov = Math.max(3, mov - 1); }
    if (hasRelic('sniper-scope') && c.range[1] >= 2) range = [c.range[0], c.range[1] + 1];
  }
  const promoted = !!(hero && hero.promoted);
  return {
    cls, name, side, x, y, px: x, py: y, heroIdx,
    hp: maxHp, maxHp, atk, def,
    spd: c.spd, mov, range, col: c.col, icon: c.icon,
    label: promoted ? PROMOTIONS[cls] : c.label,
    skill: c.skill, skillDesc: c.skillDesc, cdMax, cd: 0,
    healer: !!c.healer, boss: !!c.boss, object: !!c.object,
    poisoner: !!c.poisoner, beast: !!c.beast, bulky: !!c.bulky, promoted,
    acted: false, moved: false, stunned: 0, poison: 0, ward: side === 'player' && hasRelic('aegis-heart') ? 2 : 0, enraged: false, inspired: 0,
    flash: 0, lunge: 0, dead: false, bob: rnd() * 6.28,
  };
}

function chapter() { return CHAPTERS[G.chapter]; }
function mapW() { return chapter().map[0].length; }
function mapH() { return chapter().map.length; }
function terrainAt(x, y) {
  if (x < 0 || y < 0 || x >= mapW() || y >= mapH()) return null;
  return TERRAIN[chapter().map[y][x]];
}
function unitAt(x, y) { return G.units.find(u => !u.dead && u.x === x && u.y === y); }
function alive(side) { return G.units.filter(u => !u.dead && u.side === side); }

function deployedHeroIdx(idx) {
  return HEROES.map((h, i) => i).filter(i => HEROES[i].joinChapter <= idx);
}

const FALLBACK_DIALOGUE = [
  [['Ser Brann', 'Banner up. Whatever waits ahead, we face it together.'],
   ['Wren', 'I see them. Say the word and the arrows fly.']],
  [['Odile', 'The omens are poor, which usually means we are early.'],
   ['Mother Sable', 'Then we shall be early, and alive.']],
  [['Cass', 'Roads, rivers, warlords — we have ridden through worse.'],
   ['Ser Brann', 'For the villages behind us, then. Forward.']],
];
function chapterDialogue(idx) {
  const ch = CHAPTERS[idx];
  if (ch.dialogue) return ch.dialogue;
  return FALLBACK_DIALOGUE[idx % FALLBACK_DIALOGUE.length];
}
function sideText() {
  const s = chapter().side;
  return s ? s.label + ' (+' + s.bonus + ')' : '';
}
function sideMet() {
  const s = chapter().side;
  if (!s) return false;
  if (s.type === 'villages') return G.villagesChapter >= (s.need || 1);
  if (s.type === 'noFalls') return G.chapterFalls === 0;
  if (s.type === 'barrels') return G.barrelsBlown >= (s.need || 1);
  if (s.type === 'par') return G.turn <= chapter().par;
  return false;
}

function startChapter(idx) {
  G.chapter = idx; G.turn = 1; G.phase = 'player'; G.chapterFalls = 0;
  G.selected = null; G.mode = 'idle'; G.queue = []; G.anim = null;
  G.combo = 0; G.visited = new Set(); G.reinforced = false;
  G.phoenixUsed = false; G.objectiveBonus = 0; G.log = [];
  G.chapterKills = 0; G.barrelsBlown = 0; G.villagesChapter = 0; G.sideDone = false;
  G.projectiles = []; G.slashes = [];
  const ch = chapter();
  const deploy = deployedHeroIdx(idx);
  if (deploy.length >= 8) unlock('full-banner');
  if (deploy.length >= 10) unlock('ten-banner');
  G.units = ch.spawns.map((s, i) => {
    const hi = deploy[i];
    return makeUnit(G.heroes[hi].cls, G.heroes[hi].name, 'player', s[0], s[1], hi);
  });
  for (const e of ch.enemies) G.units.push(makeUnit(e[0], e[3] || CLASSES[e[0]].label, 'enemy', e[1], e[2]));
  G.screen = 'battle';
  banner(ch.title);
  log(ch.intro);
  log(objectiveText() + ' · ' + WEATHER[ch.weather].label);
  if (ch.side) log(sideText());
  for (const h of HEROES) if (h.joinChapter === idx && h.joinNote) { log(h.joinNote); toast('⚑ ' + h.name + ' joins the banner!'); }
  say(ch.title + '. ' + ch.intro + ' ' + objectiveText());
  report(ch.title + ' begins — ' + objectiveText().replace('Objective: ', ''));
  if (G.gameMode === 'campaign') {
    store.set('save', { chapter: idx, heroes: G.heroes, score: G.score, difficulty: G.difficulty, relics: G.relics });
    G.dialogue = SHOT ? [] : chapterDialogue(idx);
    G.dialogueIdx = 0;
  } else G.dialogue = [];
}

function resetRunStats() {
  G.score = 0; G.kills = 0; G.skillsUsed = 0; G.healed = 0; G.falls = 0; G.turnsTotal = 0;
  G.relics = []; G.flanks = 0; G.poisons = 0; G.villages = 0; G.report = []; G.wave = 0;
}
function newRun(diff) {
  G.gameMode = 'campaign';
  G.difficulty = diff; G.heroes = freshHeroes();
  resetRunStats();
  startChapter(0);
}
// Daily challenge: one seeded chapter, full banner, levelled heroes.
function dailyRun() {
  const d = new Date();
  G.dailySeed = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  seed = (G.dailySeed >>> 0) || 1;
  G.gameMode = 'daily';
  G.heroes = freshHeroes();
  G.heroes.forEach(h => { h.level = 4; h.bonusHp = 15; h.bonusAtk = 5; h.bonusDef = 2; h.promoted = true; });
  resetRunStats();
  G.relics = [RELICS[G.dailySeed % RELICS.length].id, RELICS[(G.dailySeed * 7) % RELICS.length].id];
  const idx = 4 + (G.dailySeed % 6); // chapters V–X
  startChapter(idx);
  banner('Daily Challenge — ' + chapter().title);
  log('Daily challenge ' + G.dailySeed + ': clear this chapter!');
}
// Endless: wave after wave on the final map, heroes heal between waves.
function endlessRun() {
  G.gameMode = 'endless';
  G.heroes = freshHeroes();
  G.heroes.forEach(h => { h.level = 4; h.bonusHp = 15; h.bonusAtk = 5; h.bonusDef = 2; h.promoted = true; });
  resetRunStats();
  startChapter(CHAPTERS.length - 1);
  setupWave(0);
}
function setupWave(w) {
  G.wave = w;
  const comp = ENDLESS_WAVES[Math.min(w, ENDLESS_WAVES.length - 1)];
  const spots = [[5, 0], [3, 1], [7, 1], [2, 3], [8, 3], [4, 2], [6, 2], [5, 3]];
  G.units = G.units.filter(u => u.side === 'player');
  comp.forEach((cls, i) => {
    const s = spots[i % spots.length];
    const u = makeUnit(cls, CLASSES[cls].label, 'enemy', s[0], s[1]);
    const boost = 1 + w * 0.12;
    u.maxHp = Math.round(u.maxHp * boost); u.hp = u.maxHp;
    u.atk += Math.floor(w / 2);
    G.units.push(u);
    burst(u.x, u.y, '#ff8a7a', 16, 2.2);
  });
  for (const u of alive('player')) if (u.hp < u.maxHp) healUnit(u, u, Math.ceil(u.maxHp * 0.35));
  banner('Endless Wave ' + (w + 1));
  log('Wave ' + (w + 1) + ' approaches!');
  if (w + 1 >= 5) unlock('endless');
}

function banner(t) { G.banner = t; G.bannerT = 2.2; sfx.phase(); }

// ---------- movement ----------
function reachable(u) {
  const out = new Map([[key(u.x, u.y), { x: u.x, y: u.y, cost: 0, from: null }]]);
  const frontier = [{ x: u.x, y: u.y, cost: 0 }];
  while (frontier.length) {
    frontier.sort((a, b) => a.cost - b.cost);
    const cur = frontier.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cur.x + dx, y = cur.y + dy;
      const t = terrainAt(x, y); if (!t || t.cost > 50) continue;
      const occ = unitAt(x, y);
      if (occ && occ.side !== u.side) continue;
      const cost = cur.cost + t.cost;
      if (cost > u.mov) continue;
      const k = key(x, y);
      if (!out.has(k) || out.get(k).cost > cost) {
        out.set(k, { x, y, cost, from: key(cur.x, cur.y) });
        frontier.push({ x, y, cost });
      }
    }
  }
  // cannot stop on an occupied tile (except own)
  for (const [k, v] of [...out]) {
    const occ = unitAt(v.x, v.y);
    if (occ && occ !== u) out.delete(k);
  }
  return out;
}

function pathTo(reach, x, y) {
  const path = []; let k = key(x, y);
  while (k) { const n = reach.get(k); if (!n) break; path.unshift({ x: n.x, y: n.y }); k = n.from; }
  return path;
}

// Ranged units on a hill gain +1 maximum range (high ground).
function effRange(u) {
  const t = terrainAt(u.x, u.y);
  const bonus = t && t.high && u.range[1] >= 2 ? 1 : 0;
  return [u.range[0], u.range[1] + bonus];
}

function attackTiles(u, fromX = u.x, fromY = u.y) {
  const tiles = [];
  const r = effRange(u);
  for (let x = 0; x < mapW(); x++) for (let y = 0; y < mapH(); y++) {
    const d = Math.abs(x - fromX) + Math.abs(y - fromY);
    if (d >= r[0] && d <= r[1]) tiles.push({ x, y });
  }
  return tiles;
}

function targetsInRange(u, skillMode = false) {
  const r = effRange(u);
  const wantSide = u.healer && !skillMode ? 'player' : (u.side === 'player' ? 'enemy' : 'player');
  return G.units.filter(t => !t.dead && t.side === wantSide && t !== u &&
    dist(u, t) >= r[0] && dist(u, t) <= r[1] &&
    !(u.healer && !skillMode && t.hp >= t.maxHp) &&
    !(u.side === 'enemy' && t.object));
}

// ---------- combat ----------
// Flanking: another ally of the attacker adjacent to the defender.
// Support: allies adjacent to the attacker steady the blow.
function flankInfo(att, def) {
  if (def.object) return { flank: false, support: 0 };
  const flank = G.units.some(u => !u.dead && u.side === att.side && u !== att && !u.object && dist(u, def) === 1);
  const support = Math.min(2, G.units.filter(u => !u.dead && u.side === att.side && u !== att && !u.object && dist(u, att) === 1).length);
  return { flank, support };
}

function forecast(att, def, skillMode = false) {
  const t = terrainAt(def.x, def.y);
  const terrDef = skillMode && att.cls === 'mage' ? 0 : (t ? t.def : 0);
  const wardDef = def.ward > 0 ? 3 : 0;
  const { flank, support } = flankInfo(att, def);
  let dmg = Math.max(1, att.atk + (att.inspired > 0 ? 3 : 0) - def.def - terrDef - wardDef);
  if (flank) dmg += 2 + (att.side === 'player' && hasRelic('duelist') ? 3 : 0);
  dmg += support;
  if (att.side === 'player' && hasRelic('blood-banner')) dmg += Math.floor(G.chapterKills / 3);
  if (skillMode && att.side === 'player' && hasRelic('storm-banner')) dmg += 4;
  if (skillMode && att.cls === 'mage') dmg += 6;
  if (skillMode && att.cls === 'lancer') dmg += G.movedTiles * 2;
  if (skillMode && att.cls === 'knight') dmg += 2;
  if (skillMode && att.cls === 'assassin') dmg += 5;
  if (skillMode && att.cls === 'druid') dmg += 2;
  const w = WEATHER[chapter().weather];
  const ranged = dist(att, def) >= 2;
  let wHit = w.hitMod + (ranged ? w.rangedHitMod : 0);
  if (att.side === 'player' && hasRelic('frost-charm') && wHit < 0) wHit = 0;
  let hit = 92 - (t ? t.avo : 0) - Math.max(0, def.spd - att.spd) * 2 + wHit + (att.inspired > 0 ? 10 : 0);
  if (flank) hit += 10;
  if (att.side === 'player' && hasRelic('hawk-eye')) hit += 14;
  hit = clamp(hit, 40, 100);
  let crit = 5 + (att.spd - def.spd) * 2 + (w.critMod || 0);
  if (skillMode && att.cls === 'assassin') crit += 25;
  if (att.side === 'player' && hasRelic('hawk-eye')) crit += 6;
  crit = def.object ? 0 : clamp(crit, 2, 45);
  const dr = effRange(def);
  const canCounter = !def.healer && !def.object && dist(att, def) >= dr[0] && dist(att, def) <= dr[1];
  const counter = canCounter ? Math.max(1, def.atk - att.def - (terrainAt(att.x, att.y)?.def || 0) - (att.ward > 0 ? 3 : 0)) : 0;
  return { dmg, hit, crit, counter, canCounter, flank, support };
}

function floater(x, y, text, col = '#fff', big = false) {
  floaters.push({ x, y, text, col, t: 0, big });
}
function burst(x, y, col, n = 16, spd = 2.4) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.28, s = (0.4 + rnd()) * spd;
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1.2, t: 0, life: 0.5 + rnd() * 0.6, col, r: 2 + rnd() * 3 });
  }
}

function gainXp(u, amt) {
  if (u.heroIdx < 0) return;
  const h = G.heroes[u.heroIdx];
  h.xp += hasRelic('sage-tome') ? Math.round(amt * 1.6) : amt;
  while (h.xp >= 100) {
    h.xp -= 100; h.level++;
    h.bonusHp += 3; h.bonusAtk += 1; if (h.level % 2 === 0) h.bonusDef += 1;
    u.maxHp += 3; u.hp += 3; u.atk += 1;
    floater(u.x, u.y - 0.6, 'LEVEL UP!', '#ffd94a', true);
    burst(u.x, u.y, '#ffd94a', 22, 2);
    sfx.level(); log(u.name + ' reached level ' + h.level + '!');
    if (h.level >= 3 && !h.promoted) {
      h.promoted = true;
      h.bonusHp += 6; h.bonusAtk += 2; h.bonusDef += 1;
      u.maxHp += 6; u.hp += 6; u.atk += 2; u.def += 1; u.promoted = true;
      u.label = PROMOTIONS[u.cls];
      floater(u.x, u.y - 1.2, 'PROMOTED — ' + u.label.toUpperCase() + '!', '#ffe98a', true);
      burst(u.x, u.y, '#ffe98a', 34, 2.8);
      sfx.promote(); log(u.name + ' promotes to ' + u.label + '!');
      unlock('promote');
    }
  }
}

function dealDamage(att, def, skillMode = false) {
  const f = forecast(att, def, skillMode);
  att.lunge = 1; att.lungeDir = { x: Math.sign(def.x - att.x), y: Math.sign(def.y - att.y) };
  // attack animation: projectile for ranged, slash arc for melee
  if (dist(att, def) >= 2) {
    G.projectiles.push({
      x: att.x, y: att.y - 0.4, tx: def.x, ty: def.y - 0.4, t: 0,
      col: skillMode ? '#ffd94a' : (att.cls === 'mage' || att.cls === 'cultist' || att.cls === 'frostwitch' ? '#c99aff' : '#ffe9c4'),
      magic: att.cls === 'mage' || att.cls === 'cultist' || att.cls === 'frostwitch' || skillMode,
    });
  } else {
    G.slashes.push({ x: def.x, y: def.y - 0.3, t: 0, col: skillMode ? '#ffd94a' : '#ffffff' });
  }
  if (rnd() * 100 > f.hit) {
    floater(def.x, def.y - 0.5, 'MISS', '#cfd6e4'); sfx.miss();
    log(att.name + ' missed ' + def.name + '.');
    return false;
  }
  const crit = rnd() * 100 < f.crit;
  const dmg = crit ? Math.round(f.dmg * 1.7) : f.dmg;
  def.hp -= dmg; def.flash = 1;
  floater(def.x, def.y - 0.5, (crit ? 'CRIT ' : '') + '-' + dmg, crit ? '#ffb02e' : '#ff6b5e', crit);
  if (f.flank) floater(def.x, def.y - 1.05, 'FLANK!', '#9ad1ff');
  burst(def.x, def.y, crit ? '#ffb02e' : '#e8e0d0', crit ? 26 : 14);
  G.shake = Math.max(G.shake, crit ? 7 : 3.5);
  if (crit) { sfx.crit(); if (att.side === 'player') unlock('crit'); } else sfx.hit();
  log(att.name + ' hits ' + def.name + ' for ' + dmg + (crit ? ' (critical!)' : '') + (f.flank ? ' Flanking!' : '') + '.');
  if (f.flank && att.side === 'player') { G.flanks++; if (G.flanks >= 5) unlock('flank'); }
  if (skillMode && att.cls === 'knight' && def.hp > 0) { def.stunned = 1; floater(def.x, def.y - 1, 'STUNNED', '#9ad1ff'); }
  if (def.hp > 0 && !def.object && (att.poisoner || (skillMode && att.cls === 'assassin'))) {
    def.poison = 2;
    floater(def.x, def.y - 1.3, 'POISONED', '#9ae06a');
    sfx.poison();
    if (att.side === 'player') { G.poisons++; if (G.poisons >= 4) unlock('poison'); }
    log(def.name + ' is poisoned!');
  }
  if (def.hp <= 0) killUnit(att, def);
  else gainXp(att, 12);
  // thorn mail reflection
  if (!att.dead && def.side === 'player' && hasRelic('thorn-mail') && dist(att, def) === 1 && !def.object) {
    att.hp -= 3; att.flash = 1;
    floater(att.x, att.y - 0.5, '-3 thorns', '#9ae06a');
    if (att.hp <= 0) killUnit(def, att);
  }
  // boss enrage
  if (def.boss && !def.dead && !def.enraged && def.hp <= def.maxHp / 2) {
    def.enraged = true; def.atk += 3;
    floater(def.x, def.y - 1.4, 'ENRAGED! ATK +3', '#ff6b5e', true);
    burst(def.x, def.y, '#ff6b5e', 26, 2.6);
    log(def.name + ' is enraged!');
  }
  return true;
}

function killUnit(att, def) {
  // phoenix feather: first fallen hero each chapter rises again
  if (def.side === 'player' && hasRelic('phoenix') && !G.phoenixUsed) {
    G.phoenixUsed = true;
    def.hp = Math.ceil(def.maxHp / 2); def.flash = 1; def.poison = 0;
    floater(def.x, def.y - 0.9, 'PHOENIX RISES!', '#ffb02e', true);
    burst(def.x, def.y, '#ffb02e', 36, 3);
    sfx.promote();
    log(def.name + ' rises from the ashes!');
    return;
  }
  def.hp = 0; def.dead = true; def.flash = 1;
  burst(def.x, def.y, def.col, 30, 3);
  floater(def.x, def.y - 0.7, def.object ? 'BOOM!' : 'FALLEN', '#ffffff', true);
  sfx.death();
  log(def.name + ' has fallen!');
  if (def.object) { explodeBarrel(att, def); return; }
  if (def.side === 'enemy') {
    G.kills++; G.chapterKills++;
    report(att.name + ' felled ' + def.name + (def.boss ? ' (BOSS)' : '') + ' in ' + chapter().title.split('—')[0].trim());
    let pts = def.boss ? 600 : 60;
    if (def.boss && hasRelic('ember-crown')) pts += 900;
    if (hasRelic('greedy-ledger')) pts = Math.round(pts * 1.4);
    G.score += pts;
    if (G.phase === 'player' && att.side === 'player') {
      G.combo++;
      if (G.combo >= 2) { G.score += 25 * (G.combo - 1); floater(att.x, att.y - 1, 'COMBO ×' + G.combo, '#ffd94a', true); }
      if (G.combo >= 3) unlock('combo');
    }
    if (att.side === 'player' && hasRelic('vamp-fang') && !att.dead && att.hp < att.maxHp) healUnit(att, att, 4);
    gainXp(att, 34);
    if (def.cls === 'thornmother') unlock('thorn');
    if (def.cls === 'gatewarden') unlock('warden');
    if (def.cls === 'bellkeeper') unlock('bell');
    if (def.cls === 'frostmother') unlock('frost');
    if (def.cls === 'warlord') unlock('boss');
  } else {
    G.falls++; G.chapterFalls++; G.score = Math.max(0, G.score - 120);
  }
}

function explodeBarrel(att, barrel) {
  G.barrelsBlown++;
  sfx.explode();
  G.shake = Math.max(G.shake, 9);
  burst(barrel.x, barrel.y, '#ffb02e', 44, 3.6);
  burst(barrel.x, barrel.y, '#e0564a', 30, 2.6);
  log('The powder barrel explodes!');
  for (const u of [...G.units]) {
    if (u.dead || u === barrel || u.object) continue;
    if (dist(u, barrel) <= 1) {
      u.hp -= 14; u.flash = 1;
      floater(u.x, u.y - 0.5, '-14', '#ffb02e', true);
      if (u.hp <= 0) {
        if (u.side === 'enemy' && att.side === 'player') unlock('barrel');
        killUnit(att, u);
      }
    }
  }
}

function healUnit(healer, target, amt) {
  const real = Math.min(amt, target.maxHp - target.hp);
  target.hp += real;
  floater(target.x, target.y - 0.5, '+' + real, '#7fe08a');
  burst(target.x, target.y, '#7fe08a', 14, 1.6);
  sfx.heal();
  if (healer.side === 'player') { G.healed += real; if (G.healed >= 60) unlock('medic'); gainXp(healer, 14); }
  log(healer.name + ' heals ' + target.name + ' for ' + real + '.');
}

function doAttack(att, def, skillMode = false) {
  if (att.healer && !skillMode) { healUnit(att, def, 10 + Math.floor(att.atk / 2)); return; }
  const hit = dealDamage(att, def, skillMode);
  if (skillMode && (att.cls === 'archer' || att.cls === 'druid')) {
    for (const t of [...G.units].filter(u => !u.dead && u.side !== att.side && u !== def && dist(u, def) === 1)) {
      dealDamage(att, t, false);
      if (att.cls === 'druid' && !t.dead && !t.object) { t.stunned = 1; floater(t.x, t.y - 1, 'ROOTED', '#9ae06a'); }
    }
    if (att.cls === 'druid' && !def.dead && !def.object) { def.stunned = 1; floater(def.x, def.y - 1.2, 'ROOTED', '#9ae06a'); }
  }
  // counterattack
  if (hit && !def.dead && !skillMode) {
    const f = forecast(att, def);
    if (f.canCounter && def.stunned === 0) {
      G.queue.push({ t: 0.45, fn: () => { if (!att.dead && !def.dead) dealDamage(def, att); } });
    }
  }
}

function useSkill(u, target) {
  u.cd = u.cdMax;
  if (u.side === 'player') { G.skillsUsed++; if (G.skillsUsed >= 8) unlock('skill'); }
  sfx.skill();
  floater(u.x, u.y - 0.8, u.skill.toUpperCase() + '!', '#ffd94a', true);
  if (u.cls === 'cleric') {
    for (const a of alive('player').filter(a => dist(a, u) <= 2)) healUnit(u, a, 13);
  } else if (u.cls === 'paladin') {
    for (const a of alive('player').filter(a => dist(a, u) <= 2)) {
      healUnit(u, a, 8);
      a.ward = 2;
      floater(a.x, a.y - 1.1, 'WARDED', '#ffe98a');
    }
    log(u.name + ' raises the Aegis!');
  } else if (u.cls === 'skald') {
    for (const a of alive('player').filter(a => dist(a, u) <= 2)) {
      a.inspired = 2;
      floater(a.x, a.y - 1.1, '♪ INSPIRED', '#ff9ac4', true);
      burst(a.x, a.y, '#ff9ac4', 16, 2);
      if (a.hp < a.maxHp) healUnit(u, a, 5);
    }
    sfx.song();
    unlock('song');
    log(u.name + ' sings the War Song — the banner surges!');
  } else if (u.cls === 'runeknight') {
    const foes = alive('enemy').filter(e => dist(e, u) === 1);
    G.shake = Math.max(G.shake, 8);
    burst(u.x, u.y, '#7ad1ff', 44, 3.4);
    burst(u.x, u.y, '#ffd94a', 28, 2.6);
    sfx.nova();
    for (const e of [...foes]) dealDamage(u, e, true);
    if (foes.length >= 2) unlock('nova');
    log(u.name + ' unleashes Rune Nova on ' + foes.length + ' foe(s)!');
  } else if (target) {
    doAttack(u, target, true);
  }
  burst(u.x, u.y, '#ffd94a', 20, 2.2);
}

function endUnit(u) {
  u.acted = true;
  if (G.selected === u) { G.selected = null; G.mode = 'idle'; }
  checkEnd();
}

function checkEnd() {
  if (G.screen !== 'battle') return;
  const o = chapter().objective;
  const foes = alive('enemy').filter(u => !u.object);
  if (G.gameMode === 'endless') {
    if (alive('player').length === 0) {
      G.screen = 'end'; G.result = { win: false, endless: true, wave: G.wave + 1 };
      sfx.defeat();
    } else if (foes.length === 0) {
      G.score += 300 + G.wave * 120;
      report('Endless wave ' + (G.wave + 1) + ' cleared');
      setupWave(G.wave + 1);
    }
    return;
  }
  if (o.type === 'rout' && foes.length === 0) { chapterClear(); return; }
  if (o.type === 'boss' && !foes.some(u => u.boss)) { chapterClear(); return; }
  if (o.type === 'seize' && alive('player').some(u => u.x === o.x && u.y === o.y)) {
    G.objectiveBonus = 250; unlock('seize');
    log('The banner is planted on the fort!');
    chapterClear(); return;
  }
  if (alive('player').length === 0) {
    G.screen = 'end'; G.result = { win: false };
    sfx.defeat(); store.set('save', null);
  }
}

function visitVillage(u) {
  const t = terrainAt(u.x, u.y);
  if (!t || !t.village || u.side !== 'player') return;
  const k = key(u.x, u.y);
  if (G.visited.has(k)) return;
  G.visited.add(k);
  G.villages++; G.villagesChapter = (G.villagesChapter || 0) + 1;
  let pts = 150;
  if (hasRelic('greedy-ledger')) pts = Math.round(pts * 1.4);
  G.score += pts;
  floater(u.x, u.y - 0.9, 'VILLAGE AID +' + pts, '#ffe98a', true);
  burst(u.x, u.y, '#ffe98a', 24, 2.2);
  sfx.relic();
  log('The village aids the banner (+' + pts + ' score).');
  if (u.hp < u.maxHp) healUnit(u, u, 10);
  if (G.villages >= 2) unlock('village');
}

function springTrap(u) {
  const t = terrainAt(u.x, u.y);
  if (!t || !t.trap || u.dead || u.object) return;
  u.hp -= t.trap; u.flash = 1;
  floater(u.x, u.y - 0.6, '-' + t.trap + ' spikes', '#e8b84a');
  sfx.hit();
  log(u.name + ' steps on spikes!');
  if (u.hp <= 0) killUnit(u, u);
}

function chapterClear() {
  if (G.screen !== 'battle') return;
  const ch = chapter();
  const parBonus = G.turn <= ch.par ? 200 : Math.max(0, 200 - (G.turn - ch.par) * 45);
  const hpBonus = alive('player').reduce((s, u) => s + u.hp, 0) * 2;
  const sideBonus = sideMet() ? ch.side.bonus : 0;
  if (sideBonus) { unlock('side'); report('Side objective complete: ' + ch.side.label); }
  G.score += 250 + parBonus + hpBonus + G.objectiveBonus + sideBonus;
  G.turnsTotal += G.turn;
  if (G.chapter === 0) unlock('first-blood');
  if (G.chapterFalls === 0) unlock('flawless');
  if (G.turn <= ch.par) unlock('swift');
  if (ch.objective.type === 'survive') unlock('survive');
  if (G.chapter === 9) unlock('dread');
  sfx.victory();
  for (const u of alive('player')) burst(u.x, u.y, '#ffd94a', 18, 2.4);
  report(ch.title + ' cleared in ' + G.turn + ' turns (+' + (250 + parBonus + hpBonus + G.objectiveBonus + sideBonus) + ')');
  if (G.gameMode === 'daily') {
    unlock('daily');
    const grade = G.score >= 2600 ? 'S' : G.score >= 2000 ? 'A' : G.score >= 1400 ? 'B' : 'C';
    G.screen = 'end'; G.result = { win: true, grade, daily: true };
    return;
  }
  if (G.chapter >= CHAPTERS.length - 1) {
    const grade = G.score >= 16200 ? 'S' : G.score >= 13400 ? 'A' : G.score >= 10200 ? 'B' : G.score >= 7000 ? 'C' : 'D';
    if (grade === 'S') unlock('legend');
    if (G.score > bestScore) { bestScore = G.score; store.set('best', bestScore); }
    G.screen = 'end'; G.result = { win: true, grade };
    store.set('save', null);
  } else {
    G.screen = 'clear';
    G.result = { parBonus, hpBonus, objectiveBonus: G.objectiveBonus, sideBonus };
  }
}

// Relic draft: three deterministic offers (rotated by chapter + score),
// never offering a relic already held.
function offerRelics() {
  const pool = RELICS.filter(r => !G.relics.includes(r.id));
  const start = (G.chapter * 3 + Math.floor(G.score / 500)) % pool.length;
  G.relicOffer = [0, 1, 2].map(i => pool[(start + i * 4) % pool.length]);
  // de-duplicate while keeping three distinct offers
  G.relicOffer = [...new Map(G.relicOffer.map(r => [r.id, r])).values()];
  for (const r of pool) {
    if (G.relicOffer.length >= 3) break;
    if (!G.relicOffer.includes(r)) G.relicOffer.push(r);
  }
  G.screen = 'relic';
}

function pickRelic(i) {
  const r = G.relicOffer[i];
  if (!r) return;
  G.relics.push(r.id);
  if (G.relics.length >= 3) unlock('relic');
  toast(r.icon + ' Relic claimed: ' + r.name);
  sfx.relic();
  startChapter(G.chapter + 1);
}

function tickStatuses(side) {
  for (const u of [...alive(side)]) {
    if (u.ward > 0) u.ward--;
    if (u.inspired > 0) u.inspired--;
    if (u.poison > 0 && !u.object) {
      u.poison--;
      u.hp -= 4; u.flash = 1;
      floater(u.x, u.y - 0.6, '-4 poison', '#9ae06a');
      log(u.name + ' suffers from poison.');
      if (u.hp <= 0) killUnit(u, u);
    }
  }
}

function startPlayerPhase() {
  G.phase = 'player'; G.turn++; G.combo = 0;
  tickStatuses('player');
  for (const u of alive('player')) {
    u.acted = false; u.moved = false;
    if (u.cd > 0) u.cd--;
    const t = terrainAt(u.x, u.y);
    if (t && t.heal && u.hp < u.maxHp) healUnit(u, u, t.heal);
    if (hasRelic('moonwater') && u.hp < u.maxHp) healUnit(u, u, 3);
    if (u.stunned > 0) { u.stunned--; u.acted = true; floater(u.x, u.y - 0.6, 'STUNNED', '#9ad1ff'); }
  }
  const o = chapter().objective;
  if (o.type === 'survive' && G.turn > o.turns) {
    G.objectiveBonus = 300;
    log('The flood gates open. The aqueduct holds!');
    chapterClear();
    return;
  }
  banner('Turn ' + G.turn + ' — Player Phase');
  checkEnd();
}

function endTurn() {
  if (G.phase !== 'player' || G.screen !== 'battle') return;
  G.selected = null; G.mode = 'idle'; G.phase = 'enemy';
  banner('Enemy Phase');
  tickStatuses('enemy');
  for (const u of alive('enemy')) { u.acted = false; if (u.cd > 0) u.cd--; }
  const ch = chapter();
  if (ch.reinforce && !G.reinforced && G.turn >= ch.reinforce.turn) {
    G.reinforced = true;
    for (const e of ch.reinforce.list) {
      if (!unitAt(e[1], e[2])) {
        const u = makeUnit(e[0], CLASSES[e[0]].label, 'enemy', e[1], e[2]);
        G.units.push(u);
        burst(u.x, u.y, '#ff8a7a', 20, 2.4);
      }
    }
    banner('Enemy Reinforcements!');
    log('Enemy reinforcements arrive!');
    sfx.phase();
  }
  G.queue.push({ t: 0.7, fn: enemyStep });
}

function enemyStep() {
  if (G.screen !== 'battle') return;
  const next = alive('enemy').find(u => !u.acted);
  if (!next) { startPlayerPhase(); return; }
  const u = next;
  if (u.stunned > 0) {
    u.stunned--; u.acted = true;
    floater(u.x, u.y - 0.6, 'STUNNED', '#9ad1ff');
    G.queue.push({ t: 0.35, fn: enemyStep }); return;
  }
  // healer AI: heal the most wounded ally; move toward them if out of range
  if (u.healer) {
    const hurt = alive('enemy').filter(a => !a.object && a.hp < a.maxHp * 0.8)
      .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (hurt) {
      const reachH = reachable(u);
      let bestTile = null;
      for (const tile of reachH.values()) {
        const d = Math.abs(hurt.x - tile.x) + Math.abs(hurt.y - tile.y);
        const canHeal = d >= 1 && d <= u.range[1];
        const value = (canHeal ? 1000 : 0) - d * 20 - tile.cost;
        if (!bestTile || value > bestTile.value) bestTile = { tile, canHeal, value };
      }
      const finishHeal = () => {
        if (bestTile.canHeal && !hurt.dead) healUnit(u, hurt, 11);
        u.acted = true;
        G.queue.push({ t: 0.55, fn: enemyStep });
      };
      if (bestTile && (bestTile.tile.x !== u.x || bestTile.tile.y !== u.y)) {
        u.x = bestTile.tile.x; u.y = bestTile.tile.y;
        animateMove(u, pathTo(reachH, bestTile.tile.x, bestTile.tile.y), finishHeal);
      } else finishHeal();
      return;
    }
  }
  // choose target: focus fire on the wounded, hunt healers, take kills,
  // avoid lethal counters, prefer defensive ground, keep ranged distance
  const reach = reachable(u);
  let best = null;
  for (const tile of reach.values()) {
    const terr = terrainAt(tile.x, tile.y);
    const groundBonus = terr ? terr.def * 14 + terr.avo * 0.5 - (terr.trap ? 60 : 0) : 0;
    for (const p of alive('player')) {
      const d = Math.abs(p.x - tile.x) + Math.abs(p.y - tile.y);
      const inRange = d >= u.range[0] && d <= u.range[1] + (terr && terr.high && u.range[1] >= 2 ? 1 : 0);
      let value;
      if (inRange) {
        const f = forecast(u, p);
        value = 1000 + f.dmg * 12 + groundBonus - tile.cost;
        if (f.dmg >= p.hp) value += 600;                       // secure the kill
        value += (1 - p.hp / p.maxHp) * 260;                    // focus fire
        if (p.healer) value += 170;                             // hunt the medic
        if (p.cls === 'mage' || p.cls === 'assassin') value += 70;
        value -= f.counter * 5;
        if (f.canCounter && f.counter >= u.hp) value -= 420;    // don't suicide
        if (u.range[0] >= 2 && d === 1) value -= 150;           // ranged: keep distance
        if (f.flank) value += 60;
      } else {
        value = -d * 20 - tile.cost + groundBonus * 0.4;
      }
      if (!best || value > best.value) best = { tile, target: p, inRange, value };
    }
  }
  const finish = () => {
    springTrap(u);
    if (!u.dead && best && best.inRange && !best.target.dead) doAttack(u, best.target);
    u.acted = true;
    G.queue.push({ t: 0.6, fn: () => { checkEnd(); if (G.screen === 'battle') enemyStep(); } });
  };
  if (best && (best.tile.x !== u.x || best.tile.y !== u.y)) {
    const path = pathTo(reach, best.tile.x, best.tile.y);
    u.x = best.tile.x; u.y = best.tile.y;
    animateMove(u, path, finish);
  } else finish();
}

function animateMove(u, path, done) {
  if (path.length <= 1) { done && done(); return; }
  G.movedTiles = path.length - 1;
  G.anim = { u, path, i: 0, t: 0, done };
  sfx.move();
}

// ---------- layout ----------
function layout() {
  const panelW = W > 760 ? 308 : 0;
  const availW = W - panelW - 24, availH = H - 92;
  const tile = Math.floor(Math.min(availW / mapW(), availH / mapH()));
  const bw = tile * mapW(), bh = tile * mapH();
  return { tile, ox: Math.floor((W - panelW - bw) / 2), oy: 64 + Math.floor((availH - bh) / 2), panelW, bw, bh };
}
const tileXY = (L, x, y) => ({ cx: L.ox + (x + 0.5) * L.tile, cy: L.oy + (y + 0.5) * L.tile });

function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(t, x, y, size, col = '#fff', align = 'center', weight = '700', font = 'Georgia, serif') {
  ctx.fillStyle = col; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.font = weight + ' ' + size + 'px ' + font;
  ctx.fillText(t, x, y);
}
function shadowText(t, x, y, size, col, align = 'center', weight = '800') {
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 3;
  text(t, x, y, size, col, align, weight); ctx.restore();
}

// ---------- drawing: title ----------
function drawBackdrop() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#241433'); g.addColorStop(0.45, '#4a2340'); g.addColorStop(0.75, '#8a3b2e'); g.addColorStop(1, '#2a1a20');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sun
  const sx = W * 0.5, sy = H * 0.62, sr = Math.min(W, H) * 0.21;
  const sg = ctx.createRadialGradient(sx, sy, 10, sx, sy, sr * 1.7);
  sg.addColorStop(0, 'rgba(255,214,140,.95)'); sg.addColorStop(0.45, 'rgba(255,150,80,.55)'); sg.addColorStop(1, 'rgba(255,120,60,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, sr * 1.7, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#ffd98c'; ctx.beginPath(); ctx.arc(sx, sy, sr * 0.62, 0, 6.29); ctx.fill();
  // mountains + castle silhouette
  ctx.fillStyle = '#2c1c33';
  ctx.beginPath(); ctx.moveTo(0, H * 0.78);
  for (let x = 0; x <= W; x += W / 14) ctx.lineTo(x, H * (0.66 + 0.1 * Math.abs(Math.sin(x * 0.011))));
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  ctx.fillStyle = '#1d1226';
  const cx0 = W * 0.5, base = H * 0.86, u = Math.min(W, H) / 100;
  ctx.fillRect(cx0 - 16 * u, base - 22 * u, 32 * u, 22 * u);
  ctx.fillRect(cx0 - 21 * u, base - 30 * u, 8 * u, 30 * u);
  ctx.fillRect(cx0 + 13 * u, base - 30 * u, 8 * u, 30 * u);
  ctx.fillRect(cx0 - 4 * u, base - 38 * u, 8 * u, 38 * u);
  for (const [tx, th] of [[-21, 30], [13, 30], [-4, 38]]) {
    ctx.beginPath(); ctx.moveTo(cx0 + (tx - 1) * u, base - th * u);
    ctx.lineTo(cx0 + (tx + 4) * u, base - (th + 7) * u); ctx.lineTo(cx0 + (tx + 9) * u, base - th * u); ctx.fill();
  }
  // banner flag
  ctx.strokeStyle = '#120a18'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(cx0, base - 45 * u); ctx.lineTo(cx0, base - 38 * u); ctx.stroke();
  ctx.fillStyle = '#c93b3b';
  const wave = Math.sin(G.time * 3) * 2;
  ctx.beginPath(); ctx.moveTo(cx0, base - 45 * u);
  ctx.quadraticCurveTo(cx0 + 7 * u, base - 44 * u + wave, cx0 + 12 * u, base - 42.5 * u + wave);
  ctx.quadraticCurveTo(cx0 + 7 * u, base - 41 * u + wave, cx0, base - 40 * u); ctx.fill();
  // embers
  for (let i = 0; i < 46; i++) {
    const ex = (i * 173.3 + G.time * (14 + (i % 5) * 6)) % W;
    const ey = H - ((i * 97.7 + G.time * (22 + (i % 7) * 5)) % H);
    ctx.fillStyle = 'rgba(255,' + (150 + (i % 4) * 26) + ',70,' + (0.35 + 0.4 * Math.abs(Math.sin(G.time * 2 + i))) + ')';
    ctx.beginPath(); ctx.arc(ex, ey, 1.6 + (i % 3), 0, 6.29); ctx.fill();
  }
  ctx.fillStyle = '#160d1d'; ctx.fillRect(0, H * 0.86, W, H * 0.14);
}

let buttons = [];
function button(id, x, y, w, h, label, sub, primary = false) {
  buttons.push({ id, x, y, w, h });
  const hover = G.hoverBtn === id;
  const g = ctx.createLinearGradient(x, y, x, y + h);
  if (primary) { g.addColorStop(0, hover ? '#e0564a' : '#c93b3b'); g.addColorStop(1, hover ? '#a52e2e' : '#8c2424'); }
  else { g.addColorStop(0, hover ? 'rgba(90,64,110,.95)' : 'rgba(58,40,78,.92)'); g.addColorStop(1, 'rgba(34,22,48,.95)'); }
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
  rr(x, y, w, h, 12); ctx.fillStyle = g; ctx.fill(); ctx.restore();
  rr(x, y, w, h, 12); ctx.strokeStyle = primary ? '#ffb59a' : '#9a7fc0'; ctx.lineWidth = 1.6; ctx.stroke();
  text(label, x + w / 2, y + h / 2 - (sub ? 10 : 0), 19, '#fff');
  if (sub) text(sub, x + w / 2, y + h / 2 + 15, 12.5, 'rgba(255,235,220,.82)', 'center', '400', 'system-ui, sans-serif');
}

function drawTitle() {
  drawBackdrop();
  buttons = [];
  shadowText('ASHEN BANNER', W / 2, H * 0.11, Math.min(84, W * 0.09), '#ffe9c4');
  text('— TURN-BASED TACTICS —', W / 2, H * 0.11 + Math.min(58, W * 0.06), 17, '#ffb59a', 'center', '700', 'system-ui, sans-serif');
  text('Ten heroes. Eleven chapters. Relics, songs, runes — and one warlord to fell.', W / 2, H * 0.11 + Math.min(88, W * 0.09), 16, 'rgba(255,240,225,.92)', 'center', '400', 'Georgia, serif');
  // hero chips — the full banner of ten
  const chipW = Math.min(118, (W - 110) / 10), chipH = 92, totalW = chipW * 10 + 90;
  HEROES.forEach((h, i) => {
    const x = W / 2 - totalW / 2 + i * (chipW + 10), y = H * 0.33;
    const c = CLASSES[h.cls];
    rr(x, y, chipW, chipH, 12); ctx.fillStyle = 'rgba(26,16,38,.78)'; ctx.fill();
    rr(x, y, chipW, chipH, 12); ctx.strokeStyle = c.col; ctx.lineWidth = 2; ctx.stroke();
    drawUnitFigure(x + chipW / 2, y + 36, 17, { cls: h.cls, col: c.col, icon: c.icon, side: 'player', flash: 0, bob: i, acted: false, dead: false, hp: c.hp, maxHp: c.hp, boss: false }, false);
    text(h.name, x + chipW / 2, y + 66, 12.5, '#fff');
    text(c.label, x + chipW / 2, y + 80, 10.5, 'rgba(255,235,220,.75)', 'center', '400', 'system-ui, sans-serif');
    if (h.joinChapter > 0) text('joins Ch. ' + (h.joinChapter + 1), x + chipW / 2, y + 14, 9.5, '#ffd94a', 'center', '700', 'system-ui, sans-serif');
  });
  const bw = Math.min(460, W * 0.86), bx = W / 2 - bw / 2;
  let by = H * 0.33 + chipH + 18;
  const diffs = [['Story', 'gentler'], ['Banner', 'intended'], ['Ashen', 'brutal'], ['Nightmare', 'merciless']];
  diffs.forEach((d, i) => {
    const w3 = (bw - 24) / 4, x = bx + i * (w3 + 8);
    buttons.push({ id: 'diff' + i, x, y: by, w: w3, h: 46 });
    rr(x, by, w3, 46, 10);
    ctx.fillStyle = G.difficulty === i ? 'rgba(201,59,59,.92)' : 'rgba(40,26,56,.9)'; ctx.fill();
    rr(x, by, w3, 46, 10); ctx.strokeStyle = G.difficulty === i ? '#ffb59a' : '#7a629c'; ctx.stroke();
    text(d[0], x + w3 / 2, by + 16, 15, '#fff');
    text(d[1], x + w3 / 2, by + 33, 10.5, 'rgba(255,235,220,.8)', 'center', '400', 'system-ui, sans-serif');
  });
  by += 56;
  button('start', bx, by, bw, 54, '⚔  Begin the Campaign', 'Chapter I — The Burned Ford · 11 chapters', true);
  const save = store.get('save', null);
  let by2 = by + 64;
  if (save && save.chapter > 0) { button('continue', bx, by2, bw, 44, 'Continue — Chapter ' + (save.chapter + 1), 'score ' + save.score); by2 += 52; }
  const w3b = (bw - 16) / 3;
  button('daily', bx, by2, w3b, 48, '☀ Daily', 'seeded chapter');
  button('endless', bx + w3b + 8, by2, w3b, 48, '∞ Endless', 'wave survival');
  button('codex', bx + (w3b + 8) * 2, by2, w3b, 48, '📖 Codex', 'heroes & lore');
  const achCount = Object.keys(achievements).length;
  text('Best score ' + bestScore + '   ·   Achievements ' + achCount + '/' + ACHIEVEMENTS.length + '   ·   Click / tap · Arrows + Enter · E end turn · M mute',
    W / 2, H - 26, 13, 'rgba(255,235,220,.75)', 'center', '400', 'system-ui, sans-serif');
}

// ---------- drawing: units ----------
function drawUnitFigure(cx, cy, r, u, showHp = true) {
  const bobY = Math.sin(G.time * 2.4 + (u.bob || 0)) * r * 0.06;
  ctx.save();
  ctx.translate(cx, cy + bobY);
  if (u.flash > 0) ctx.translate((rnd() - 0.5) * 4 * u.flash, 0);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.beginPath(); ctx.ellipse(0, r * 0.92, r * 0.72, r * 0.24, 0, 0, 6.29); ctx.fill();
  if (u.object) { // powder barrel: staves, iron bands, fuse spark
    const bg2 = ctx.createLinearGradient(-r * 0.6, 0, r * 0.6, 0);
    bg2.addColorStop(0, '#7a4a22'); bg2.addColorStop(0.5, '#b07a3a'); bg2.addColorStop(1, '#7a4a22');
    ctx.fillStyle = u.flash > 0.4 ? '#ffffff' : bg2;
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, -r * 0.55);
    ctx.quadraticCurveTo(-r * 0.78, 0, -r * 0.55, r * 0.85);
    ctx.lineTo(r * 0.55, r * 0.85);
    ctx.quadraticCurveTo(r * 0.78, 0, r * 0.55, -r * 0.55);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#3d3d46';
    ctx.fillRect(-r * 0.68, -r * 0.38, r * 1.36, r * 0.16);
    ctx.fillRect(-r * 0.7, r * 0.42, r * 1.4, r * 0.16);
    text('✸', 0, r * 0.08, r * 0.52, '#ffe9c4', 'center', '800', 'system-ui, sans-serif');
    ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -r * 0.55); ctx.quadraticCurveTo(r * 0.2, -r * 0.85, r * 0.38, -r * 0.8); ctx.stroke();
    ctx.fillStyle = Math.sin(G.time * 14) > 0 ? '#ffd94a' : '#ff8a3d';
    ctx.save(); ctx.shadowColor = '#ffb02e'; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(r * 0.4, -r * 0.8, r * 0.11, 0, 6.29); ctx.fill(); ctx.restore();
    ctx.restore();
    if (showHp && u.maxHp) {
      const bw2 = r * 1.7, bx2 = cx - bw2 / 2, by2 = cy + r * 1.08;
      ctx.fillStyle = 'rgba(0,0,0,.55)'; rr(bx2 - 1, by2 - 1, bw2 + 2, 7, 3); ctx.fill();
      ctx.fillStyle = '#e8b84a'; rr(bx2, by2, bw2 * clamp(u.hp / u.maxHp, 0, 1), 5, 2.5); ctx.fill();
      text(u.hp + '', cx, by2 + 11, 10.5, '#fff', 'center', '800', 'system-ui, sans-serif');
    }
    return;
  }
  if (u.beast) { // ash warg: four-legged silhouette, ears, tail, glowing eyes
    const fur = u.flash > 0.4 ? '#ffffff' : u.col;
    ctx.fillStyle = fur;
    ctx.beginPath(); ctx.ellipse(0, r * 0.25, r * 0.85, r * 0.42, 0, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 0.72, -r * 0.12, r * 0.36, 0, 6.29); ctx.fill();
    ctx.beginPath(); // snout
    ctx.moveTo(r * 0.95, -r * 0.28); ctx.lineTo(r * 1.3, -r * 0.02); ctx.lineTo(r * 0.92, r * 0.14); ctx.fill();
    for (const ex of [0.52, 0.82]) { // ears
      ctx.beginPath();
      ctx.moveTo(r * ex, -r * 0.4); ctx.lineTo(r * (ex + 0.08), -r * 0.78); ctx.lineTo(r * (ex + 0.24), -r * 0.36);
      ctx.fill();
    }
    ctx.strokeStyle = fur; ctx.lineWidth = r * 0.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-r * 0.8, r * 0.1);
    ctx.quadraticCurveTo(-r * 1.25, -r * 0.25, -r * 1.15, -r * 0.62); ctx.stroke();
    ctx.lineWidth = r * 0.17;
    for (const lx of [-0.55, -0.3, 0.35, 0.6]) {
      ctx.beginPath(); ctx.moveTo(r * lx, r * 0.5); ctx.lineTo(r * lx, r * 0.92); ctx.stroke();
    }
    ctx.fillStyle = '#ffb02e';
    ctx.save(); ctx.shadowColor = '#ffb02e'; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(r * 0.82, -r * 0.2, r * 0.07, 0, 6.29); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(r * (1.02 + i * 0.1), r * 0.06); ctx.lineTo(r * (1.07 + i * 0.1), r * 0.2); ctx.lineTo(r * (1.12 + i * 0.1), r * 0.06);
      ctx.fill();
    }
    ctx.restore();
    if (showHp && u.maxHp) {
      const bw2 = r * 1.7, bx2 = cx - bw2 / 2, by2 = cy + r * 1.08;
      ctx.fillStyle = 'rgba(0,0,0,.55)'; rr(bx2 - 1, by2 - 1, bw2 + 2, 7, 3); ctx.fill();
      const frac2 = clamp(u.hp / u.maxHp, 0, 1);
      ctx.fillStyle = frac2 > 0.5 ? '#62c96a' : frac2 > 0.25 ? '#e8b84a' : '#e0564a';
      if (frac2 > 0) { rr(bx2, by2, bw2 * frac2, 5, 2.5); ctx.fill(); }
      text(u.hp + '', cx, by2 + 11, 10.5, '#fff', 'center', '800', 'system-ui, sans-serif');
    }
    return;
  }
  const dim = u.acted && u.side === 'player';
  const body = u.flash > 0.4 ? '#ffffff' : u.col;
  // cloak / body
  const g = ctx.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, body); g.addColorStop(1, shade(body, -38));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-r * 0.62, r * 0.9);
  ctx.quadraticCurveTo(-r * 0.78, -r * 0.25, -r * 0.34, -r * 0.62);
  ctx.lineTo(r * 0.34, -r * 0.62);
  ctx.quadraticCurveTo(r * 0.78, -r * 0.25, r * 0.62, r * 0.9);
  ctx.quadraticCurveTo(0, r * 0.68, -r * 0.62, r * 0.9);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1.6; ctx.stroke();
  // belt + emblem
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(-r * 0.52, r * 0.28, r * 1.04, r * 0.16);
  ctx.fillStyle = u.side === 'player' ? '#ffd94a' : '#ff8a7a';
  ctx.beginPath(); ctx.arc(0, r * 0.05, r * 0.2, 0, 6.29); ctx.fill();
  text(u.icon, 0, r * 0.06, r * 0.34, '#241433', 'center', '800', 'system-ui, sans-serif');
  // head + helm/hood
  ctx.fillStyle = '#f0c8a0';
  ctx.beginPath(); ctx.arc(0, -r * 0.82, r * 0.34, 0, 6.29); ctx.fill();
  ctx.fillStyle = shade(body, -18);
  ctx.beginPath(); ctx.arc(0, -r * 0.88, r * 0.4, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  ctx.fillRect(-r * 0.4, -r * 0.92, r * 0.8, r * 0.12);
  if (u.boss) { // horns + crown
    ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = r * 0.11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-r * 0.36, -r * 1.05); ctx.quadraticCurveTo(-r * 0.75, -r * 1.3, -r * 0.62, -r * 1.62); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r * 0.36, -r * 1.05); ctx.quadraticCurveTo(r * 0.75, -r * 1.3, r * 0.62, -r * 1.62); ctx.stroke();
    ctx.fillStyle = '#ffd94a';
    ctx.beginPath();
    ctx.moveTo(-r * 0.34, -r * 1.12); ctx.lineTo(-r * 0.34, -r * 1.42); ctx.lineTo(-r * 0.12, -r * 1.2);
    ctx.lineTo(0, -r * 1.5); ctx.lineTo(r * 0.12, -r * 1.2); ctx.lineTo(r * 0.34, -r * 1.42); ctx.lineTo(r * 0.34, -r * 1.12);
    ctx.closePath(); ctx.fill();
  }
  // weapon by class
  ctx.strokeStyle = '#e8e4da'; ctx.lineWidth = Math.max(2, r * 0.09); ctx.lineCap = 'round';
  const wx = r * 0.66, wy = -r * 0.1;
  if (u.cls === 'archer' || u.cls === 'crossbow') {
    ctx.strokeStyle = '#8a5a33';
    ctx.beginPath(); ctx.arc(wx, wy, r * 0.55, -1.25, 1.25); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(wx + Math.cos(-1.25) * r * 0.55, wy + Math.sin(-1.25) * r * 0.55);
    ctx.lineTo(wx + Math.cos(1.25) * r * 0.55, wy + Math.sin(1.25) * r * 0.55); ctx.stroke();
  } else if (u.cls === 'assassin' || u.cls === 'shade') { // twin daggers
    for (const s of [1, -1]) {
      ctx.strokeStyle = '#d8f2ee'; ctx.lineWidth = Math.max(2, r * 0.08);
      ctx.beginPath(); ctx.moveTo(s * r * 0.62, r * 0.3); ctx.lineTo(s * r * 0.95, -r * 0.35); ctx.stroke();
      ctx.strokeStyle = '#2e5c58'; ctx.lineWidth = Math.max(2, r * 0.1);
      ctx.beginPath(); ctx.moveTo(s * r * 0.55, r * 0.42); ctx.lineTo(s * r * 0.68, r * 0.2); ctx.stroke();
    }
  } else if (u.cls === 'paladin') { // war hammer + sun shield
    ctx.strokeStyle = '#7a5230'; ctx.lineWidth = Math.max(2.4, r * 0.11);
    ctx.beginPath(); ctx.moveTo(wx, r * 0.55); ctx.lineTo(wx + r * 0.22, -r * 0.75); ctx.stroke();
    ctx.fillStyle = '#c9ccd4';
    ctx.fillRect(wx + r * 0.02, -r * 1.02, r * 0.52, r * 0.3);
    ctx.strokeStyle = '#8a8f9a'; ctx.lineWidth = 1.4;
    ctx.strokeRect(wx + r * 0.02, -r * 1.02, r * 0.52, r * 0.3);
    ctx.fillStyle = '#e0c060';
    ctx.beginPath();
    ctx.moveTo(-r * 0.98, -r * 0.5); ctx.lineTo(-r * 0.42, -r * 0.5); ctx.lineTo(-r * 0.42, r * 0.28);
    ctx.quadraticCurveTo(-r * 0.7, r * 0.66, -r * 0.98, r * 0.28); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 1.8; ctx.stroke();
    text('☀', -r * 0.7, -r * 0.08, r * 0.4, '#7a5c10', 'center', '800', 'system-ui, sans-serif');
  } else if (u.cls === 'druid' || u.cls === 'hexer' || u.cls === 'thornmother') { // gnarled staff, leaf orb, antlers for druid
    ctx.strokeStyle = '#5c4028';
    ctx.beginPath(); ctx.moveTo(wx, r * 0.78); ctx.lineTo(wx + r * 0.1, -r * 0.92); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(wx + r * 0.08, -r * 0.7); ctx.quadraticCurveTo(wx + r * 0.42, -r * 0.85, wx + r * 0.4, -r * 1.12); ctx.stroke();
    ctx.fillStyle = u.cls === 'druid' ? '#9ae06a' : '#c05c8a';
    ctx.save(); ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(wx + r * 0.12, -r * 1.0, r * 0.16, 0, 6.29); ctx.fill(); ctx.restore();
    if (u.cls === 'druid') {
      ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = r * 0.08;
      for (const s of [1, -1]) {
        ctx.beginPath(); ctx.moveTo(s * r * 0.3, -r * 1.05);
        ctx.quadraticCurveTo(s * r * 0.62, -r * 1.35, s * r * 0.55, -r * 1.6); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s * r * 0.48, -r * 1.28); ctx.lineTo(s * r * 0.78, -r * 1.42); ctx.stroke();
      }
    }
  } else if (u.cls === 'skald') { // lute + floating notes
    ctx.fillStyle = '#a86a3a';
    ctx.beginPath(); ctx.ellipse(wx, r * 0.28, r * 0.34, r * 0.44, -0.5, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#6e4525'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#3d2812';
    ctx.beginPath(); ctx.arc(wx, r * 0.28, r * 0.12, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#7a5230'; ctx.lineWidth = Math.max(2.4, r * 0.1);
    ctx.beginPath(); ctx.moveTo(wx + r * 0.18, r * 0.02); ctx.lineTo(wx + r * 0.52, -r * 0.62); ctx.stroke();
    text('♪', -r * 0.78, -r * 0.72 + Math.sin(G.time * 3 + (u.bob || 0)) * 3, r * 0.5, '#ff9ac4', 'center', '800', 'system-ui, sans-serif');
    text('♫', r * 0.95, -r * 1.05 + Math.cos(G.time * 2.6 + (u.bob || 0)) * 3, r * 0.42, '#ffd94a', 'center', '800', 'system-ui, sans-serif');
  } else if (u.cls === 'runeknight' || u.cls === 'runegolem' || u.cls === 'dreadknight' || u.cls === 'dreadlord') {
    // glowing rune blade + rune circle
    ctx.save(); ctx.shadowColor = '#7ad1ff'; ctx.shadowBlur = 14;
    ctx.strokeStyle = '#bfe9ff'; ctx.lineWidth = Math.max(2.6, r * 0.11);
    ctx.beginPath(); ctx.moveTo(wx, r * 0.35); ctx.lineTo(wx + r * 0.38, -r * 0.85); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(122,209,255,.8)'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(0, r * 0.72, r * 0.62, 0, 6.29); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = G.time * 1.4 + i * 1.047;
      text('ᚱ', Math.cos(a) * r * 0.62, r * 0.72 + Math.sin(a) * r * 0.2, r * 0.24, '#7ad1ff', 'center', '800', 'system-ui, sans-serif');
    }
  } else if (u.cls === 'frostwitch' || u.cls === 'frostmother') {
    ctx.strokeStyle = '#9ad1e8';
    ctx.beginPath(); ctx.moveTo(wx, r * 0.75); ctx.lineTo(wx + r * 0.12, -r * 0.95); ctx.stroke();
    ctx.fillStyle = '#dff4ff';
    ctx.save(); ctx.shadowColor = '#9ad1e8'; ctx.shadowBlur = 14;
    text('❄', wx + r * 0.13, -r * 1.05, r * 0.55, '#dff4ff', 'center', '800', 'system-ui, sans-serif');
    ctx.restore();
  } else if (u.cls === 'bellkeeper') {
    ctx.fillStyle = '#c9a44a';
    ctx.beginPath();
    ctx.moveTo(wx - r * 0.3, r * 0.25); ctx.quadraticCurveTo(wx - r * 0.34, -r * 0.5, wx, -r * 0.62);
    ctx.quadraticCurveTo(wx + r * 0.34, -r * 0.5, wx + r * 0.3, r * 0.25);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#8a6420'; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.fillStyle = '#6e4d10';
    ctx.beginPath(); ctx.arc(wx, r * 0.36, r * 0.11, 0, 6.29); ctx.fill();
  } else if (u.cls === 'ballista') { // wheeled bolt thrower beside the crew
    ctx.strokeStyle = '#6e4a2a'; ctx.lineWidth = Math.max(2.4, r * 0.1);
    ctx.beginPath(); ctx.moveTo(r * 0.3, r * 0.1); ctx.lineTo(r * 1.15, -r * 0.35); ctx.stroke();
    ctx.beginPath(); ctx.arc(r * 0.95, -r * 0.28, r * 0.42, -2.2, 0.6); ctx.stroke();
    ctx.fillStyle = '#4a3421';
    ctx.beginPath(); ctx.arc(r * 0.55, r * 0.72, r * 0.2, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 1.0, r * 0.72, r * 0.2, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#e8e4da'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(r * 0.45, r * 0.02); ctx.lineTo(r * 1.25, -r * 0.42); ctx.stroke();
  } else if (u.cls === 'mage' || u.cls === 'cultist' || u.cls === 'cleric' || u.cls === 'acolyte') {
    ctx.strokeStyle = '#6e4a2a';
    ctx.beginPath(); ctx.moveTo(wx, r * 0.75); ctx.lineTo(wx + r * 0.12, -r * 0.95); ctx.stroke();
    ctx.fillStyle = u.cls === 'cleric' || u.cls === 'acolyte' ? '#ffe98a' : '#c99aff';
    ctx.save(); ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(wx + r * 0.13, -r * 1.02, r * 0.17, 0, 6.29); ctx.fill(); ctx.restore();
  } else if (u.cls === 'lancer' || u.cls === 'spearman' || u.cls === 'pikewall') {
    ctx.strokeStyle = '#7a5230';
    ctx.beginPath(); ctx.moveTo(wx - r * 0.15, r * 0.85); ctx.lineTo(wx + r * 0.3, -r * 1.25); ctx.stroke();
    ctx.fillStyle = '#e8e4da';
    ctx.beginPath(); ctx.moveTo(wx + r * 0.3, -r * 1.48); ctx.lineTo(wx + r * 0.18, -r * 1.18); ctx.lineTo(wx + r * 0.44, -r * 1.2); ctx.fill();
  } else {
    ctx.beginPath(); ctx.moveTo(wx, r * 0.35); ctx.lineTo(wx + r * 0.34, -r * 0.72); ctx.stroke();
    ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.beginPath(); ctx.moveTo(wx - r * 0.1, r * 0.22); ctx.lineTo(wx + r * 0.18, r * 0.38); ctx.stroke();
    if (u.cls === 'knight') { // shield
      ctx.fillStyle = '#7fa8d8';
      ctx.beginPath();
      ctx.moveTo(-r * 0.95, -r * 0.45); ctx.lineTo(-r * 0.45, -r * 0.45); ctx.lineTo(-r * 0.45, r * 0.25);
      ctx.quadraticCurveTo(-r * 0.7, r * 0.62, -r * 0.95, r * 0.25); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#d8e6f5'; ctx.lineWidth = 1.6; ctx.stroke();
    }
  }
  if (dim) { ctx.fillStyle = 'rgba(20,16,30,.45)'; ctx.beginPath(); ctx.ellipse(0, 0, r * 0.85, r * 1.05, 0, 0, 6.29); ctx.fill(); }
  ctx.restore();
  if (showHp && u.maxHp) {
    const bw = r * 1.7, bx = cx - bw / 2, by = cy + r * 1.08;
    ctx.fillStyle = 'rgba(0,0,0,.55)'; rr(bx - 1, by - 1, bw + 2, 7, 3); ctx.fill();
    const frac = clamp(u.hp / u.maxHp, 0, 1);
    ctx.fillStyle = frac > 0.5 ? '#62c96a' : frac > 0.25 ? '#e8b84a' : '#e0564a';
    if (frac > 0) { rr(bx, by, bw * frac, 5, 2.5); ctx.fill(); }
    text(u.hp + '', cx, by + 11, 10.5, '#fff', 'center', '800', 'system-ui, sans-serif');
  }
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255), g = clamp(((n >> 8) & 255) + amt, 0, 255), b = clamp((n & 255) + amt, 0, 255);
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}

// ---------- drawing: battle ----------
function drawTileDecor(L, x, y, code) {
  const { cx, cy } = tileXY(L, x, y), t = L.tile;
  const hsh = ((x * 73 + y * 149) % 10) / 10;
  if (code === 'F') {
    for (const [dx, dy, s] of [[-0.22, 0.12, 0.34], [0.18, -0.08, 0.42], [0.02, 0.26, 0.3]]) {
      const tx = cx + dx * t, ty = cy + dy * t;
      ctx.fillStyle = '#5a4028'; ctx.fillRect(tx - 2, ty, 4, t * 0.16);
      ctx.fillStyle = '#2f5c28';
      ctx.beginPath(); ctx.moveTo(tx, ty - t * s); ctx.lineTo(tx - t * s * 0.55, ty + t * 0.06); ctx.lineTo(tx + t * s * 0.55, ty + t * 0.06); ctx.fill();
      ctx.fillStyle = '#3d7434';
      ctx.beginPath(); ctx.moveTo(tx, ty - t * s * 0.82); ctx.lineTo(tx - t * s * 0.4, ty - t * s * 0.18); ctx.lineTo(tx + t * s * 0.4, ty - t * s * 0.18); ctx.fill();
    }
  } else if (code === 'H') {
    ctx.fillStyle = 'rgba(90,72,40,.55)';
    ctx.beginPath(); ctx.moveTo(cx - t * 0.36, cy + t * 0.28); ctx.lineTo(cx, cy - t * 0.34); ctx.lineTo(cx + t * 0.36, cy + t * 0.28); ctx.fill();
    ctx.fillStyle = 'rgba(255,244,214,.8)';
    ctx.beginPath(); ctx.moveTo(cx - t * 0.12, cy - t * 0.13); ctx.lineTo(cx, cy - t * 0.34); ctx.lineTo(cx + t * 0.12, cy - t * 0.13); ctx.fill();
  } else if (code === 'W') {
    ctx.strokeStyle = 'rgba(190,230,250,.55)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    for (let i = 0; i < 2; i++) {
      const wy = cy - t * 0.18 + i * t * 0.34, off = Math.sin(G.time * 2 + x + y * 2 + i) * 3;
      ctx.beginPath(); ctx.moveTo(cx - t * 0.3 + off, wy);
      ctx.quadraticCurveTo(cx - t * 0.1 + off, wy - 4, cx + t * 0.08 + off, wy);
      ctx.quadraticCurveTo(cx + t * 0.22 + off, wy + 4, cx + t * 0.34 + off, wy); ctx.stroke();
    }
  } else if (code === '#') {
    ctx.fillStyle = '#7d828e'; ctx.fillRect(cx - t * 0.42, cy - t * 0.3, t * 0.84, t * 0.62);
    ctx.fillStyle = '#9298a4';
    for (let i = 0; i < 3; i++) ctx.fillRect(cx - t * 0.42 + i * t * 0.3, cy - t * 0.46, t * 0.2, t * 0.18);
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1.4;
    ctx.strokeRect(cx - t * 0.42, cy - t * 0.3, t * 0.84, t * 0.62);
    ctx.beginPath(); ctx.moveTo(cx - t * 0.42, cy); ctx.lineTo(cx + t * 0.42, cy); ctx.stroke();
  } else if (code === 'T') {
    ctx.fillStyle = '#8a7648'; ctx.fillRect(cx - t * 0.34, cy - t * 0.12, t * 0.68, t * 0.44);
    ctx.fillStyle = '#a68d55';
    for (let i = 0; i < 3; i++) ctx.fillRect(cx - t * 0.34 + i * t * 0.26, cy - t * 0.28, t * 0.17, t * 0.17);
    ctx.fillStyle = '#c93b3b';
    ctx.beginPath(); ctx.moveTo(cx, cy - t * 0.52); ctx.lineTo(cx + t * 0.3, cy - t * 0.42); ctx.lineTo(cx, cy - t * 0.32); ctx.fill();
    ctx.strokeStyle = '#4a3a20'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, cy - t * 0.54); ctx.lineTo(cx, cy - t * 0.1); ctx.stroke();
  } else if (code === 'B') {
    ctx.fillStyle = 'rgba(70,48,26,.6)';
    for (let i = 0; i < 4; i++) ctx.fillRect(cx - t * 0.46, cy - t * 0.36 + i * t * 0.22, t * 0.92, 3);
  } else if (code === 'R') { // rubble: broken stones
    ctx.fillStyle = 'rgba(80,68,58,.75)';
    for (const [dx, dy, s] of [[-0.24, 0.18, 0.2], [0.14, 0.02, 0.26], [0.02, 0.3, 0.16], [-0.05, -0.22, 0.14]]) {
      ctx.beginPath();
      ctx.moveTo(cx + (dx - s) * t, cy + (dy + s * 0.6) * t);
      ctx.lineTo(cx + dx * t, cy + (dy - s) * t);
      ctx.lineTo(cx + (dx + s) * t, cy + (dy + s * 0.6) * t);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,240,220,.35)';
    ctx.beginPath(); ctx.ellipse(cx, cy + t * 0.34, t * 0.3, t * 0.07, 0, 0, 6.29); ctx.fill();
  } else if (code === 'X') { // spike trap
    ctx.fillStyle = 'rgba(70,52,30,.55)';
    ctx.fillRect(cx - t * 0.4, cy + t * 0.12, t * 0.8, t * 0.2);
    for (let i = 0; i < 5; i++) {
      const sx = cx - t * 0.32 + i * t * 0.16;
      ctx.fillStyle = '#c9ccd4';
      ctx.beginPath();
      ctx.moveTo(sx - t * 0.055, cy + t * 0.16);
      ctx.lineTo(sx, cy - t * 0.3);
      ctx.lineTo(sx + t * 0.055, cy + t * 0.16);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(160,40,40,.8)';
      ctx.beginPath(); ctx.arc(sx, cy - t * 0.28, 2, 0, 6.29); ctx.fill();
    }
  } else if (code === 'V') { // village: two cottages, chimney smoke
    const visited = G.visited.has(key(x, y));
    for (const [dx, s] of [[-0.2, 0.34], [0.18, 0.42]]) {
      const hx = cx + dx * t, hy = cy + t * 0.28;
      ctx.fillStyle = visited ? '#9a8a72' : '#e8dcc0';
      ctx.fillRect(hx - t * s * 0.5, hy - t * s * 0.62, t * s, t * s * 0.62);
      ctx.fillStyle = visited ? '#7a6a58' : '#a03d3d';
      ctx.beginPath();
      ctx.moveTo(hx - t * s * 0.62, hy - t * s * 0.62);
      ctx.lineTo(hx, hy - t * s * 1.15);
      ctx.lineTo(hx + t * s * 0.62, hy - t * s * 0.62);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#5c4028';
      ctx.fillRect(hx - t * 0.045, hy - t * s * 0.36, t * 0.09, t * s * 0.36);
      ctx.fillStyle = visited ? 'rgba(120,110,90,.8)' : '#ffe98a';
      ctx.fillRect(hx + t * s * 0.18, hy - t * s * 0.48, t * 0.07, t * 0.07);
    }
    if (!visited) {
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      const puff = (G.time * 0.7 + hsh) % 1;
      ctx.beginPath(); ctx.arc(cx + t * 0.3, cy - t * (0.32 + puff * 0.3), 3 + puff * 5, 0, 6.29); ctx.fill();
      text('⌂', cx, cy - t * 0.42, 15, '#ffe98a', 'center', '800', 'system-ui, sans-serif');
    }
  } else if (code === 'L') { // lava: bubbling glow
    const glow = 0.55 + 0.35 * Math.sin(G.time * 3 + x * 2 + y);
    ctx.fillStyle = 'rgba(255,190,60,' + glow + ')';
    ctx.beginPath(); ctx.ellipse(cx, cy + t * 0.1, t * 0.3, t * 0.14, 0, 0, 6.29); ctx.fill();
    ctx.fillStyle = 'rgba(255,240,180,.9)';
    for (let i = 0; i < 3; i++) {
      const bx = cx + Math.sin(G.time * 2 + i * 2.1 + x) * t * 0.24;
      const by = cy + Math.cos(G.time * 1.7 + i * 1.7 + y) * t * 0.18;
      ctx.beginPath(); ctx.arc(bx, by, 2.6 + (i % 2) * 1.6, 0, 6.29); ctx.fill();
    }
    text('♨', cx, cy - t * 0.3, 13, 'rgba(255,220,170,.9)', 'center', '800', 'system-ui, sans-serif');
  } else if (code === 'I') { // ice: cracks + shine
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - t * 0.34, cy + t * 0.22); ctx.lineTo(cx - t * 0.05, cy - t * 0.05);
    ctx.lineTo(cx + t * 0.3, cy + t * 0.12);
    ctx.moveTo(cx - t * 0.05, cy - t * 0.05); ctx.lineTo(cx + t * 0.08, cy - t * 0.34);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.beginPath(); ctx.ellipse(cx - t * 0.18, cy - t * 0.24, t * 0.16, t * 0.06, -0.5, 0, 6.29); ctx.fill();
  } else if (code === 'G') { // gatehouse: taller fort, twin banners
    ctx.fillStyle = '#6e5c38'; ctx.fillRect(cx - t * 0.4, cy - t * 0.2, t * 0.8, t * 0.52);
    ctx.fillStyle = '#8a7648';
    for (let i = 0; i < 4; i++) ctx.fillRect(cx - t * 0.4 + i * t * 0.22, cy - t * 0.38, t * 0.15, t * 0.2);
    ctx.fillStyle = '#2e2114';
    ctx.beginPath(); ctx.arc(cx, cy + t * 0.32, t * 0.16, Math.PI, 0); ctx.fill();
    ctx.fillRect(cx - t * 0.16, cy + t * 0.16, t * 0.32, t * 0.16);
    for (const s of [1, -1]) {
      ctx.strokeStyle = '#4a3a20'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx + s * t * 0.3, cy - t * 0.62); ctx.lineTo(cx + s * t * 0.3, cy - t * 0.3); ctx.stroke();
      ctx.fillStyle = '#c93b3b';
      ctx.beginPath(); ctx.moveTo(cx + s * t * 0.3, cy - t * 0.62);
      ctx.lineTo(cx + s * t * 0.52, cy - t * 0.54); ctx.lineTo(cx + s * t * 0.3, cy - t * 0.46); ctx.fill();
    }
  } else if (code === 'S') {
    ctx.fillStyle = 'rgba(60,50,48,.5)';
    ctx.beginPath(); ctx.ellipse(cx + (hsh - 0.5) * t * 0.4, cy + t * 0.15, t * 0.22, t * 0.09, 0, 0, 6.29); ctx.fill();
    if (hsh > 0.55) { ctx.fillStyle = 'rgba(255,140,60,.75)'; ctx.beginPath(); ctx.arc(cx - t * 0.2, cy - t * 0.1, 2.4, 0, 6.29); ctx.fill(); }
  } else if (hsh > 0.72) {
    ctx.strokeStyle = 'rgba(46,90,40,.7)'; ctx.lineWidth = 1.6;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath(); ctx.moveTo(cx + i * 5, cy + t * 0.3);
      ctx.quadraticCurveTo(cx + i * 5 + 2, cy + t * 0.12, cx + i * 5 + 4, cy + t * 0.04); ctx.stroke();
    }
  }
}

function drawBattle() {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#2a1c38'); bg.addColorStop(0.5, '#3c2742'); bg.addColorStop(1, '#241722');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const L = layout();
  ctx.save();
  if (G.shake > 0.2) ctx.translate((rnd() - 0.5) * G.shake, (rnd() - 0.5) * G.shake);
  // board frame
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
  rr(L.ox - 10, L.oy - 10, L.bw + 20, L.bh + 20, 14);
  ctx.fillStyle = '#4a3421'; ctx.fill(); ctx.restore();
  rr(L.ox - 10, L.oy - 10, L.bw + 20, L.bh + 20, 14);
  ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 2.4; ctx.stroke();
  // tiles
  const ch = chapter();
  for (let y = 0; y < mapH(); y++) for (let x = 0; x < mapW(); x++) {
    const code = ch.map[y][x], t = TERRAIN[code];
    ctx.fillStyle = (x + y) % 2 ? t.col : t.col2;
    ctx.fillRect(L.ox + x * L.tile, L.oy + y * L.tile, L.tile, L.tile);
  }
  // move range
  if (G.selected && G.mode === 'move') {
    for (const tile of G.reach.values()) {
      ctx.fillStyle = 'rgba(90,170,255,.42)';
      ctx.fillRect(L.ox + tile.x * L.tile + 2, L.oy + tile.y * L.tile + 2, L.tile - 4, L.tile - 4);
      ctx.strokeStyle = 'rgba(190,225,255,.85)'; ctx.lineWidth = 1.6;
      ctx.strokeRect(L.ox + tile.x * L.tile + 2, L.oy + tile.y * L.tile + 2, L.tile - 4, L.tile - 4);
    }
    // attack range from reachable edge (threat preview)
    const threat = new Set();
    for (const tile of G.reach.values()) for (const a of attackTiles(G.selected, tile.x, tile.y)) threat.add(key(a.x, a.y));
    for (const k of threat) {
      const [x, y] = k.split(',').map(Number);
      if (G.reach.has(k)) continue;
      ctx.fillStyle = 'rgba(255,90,80,.20)';
      ctx.fillRect(L.ox + x * L.tile + 3, L.oy + y * L.tile + 3, L.tile - 6, L.tile - 6);
    }
  }
  if (G.selected && (G.mode === 'attack' || G.mode === 'skill')) {
    for (const a of attackTiles(G.selected)) {
      ctx.fillStyle = G.mode === 'skill' ? 'rgba(255,200,60,.30)' : 'rgba(255,80,70,.30)';
      ctx.fillRect(L.ox + a.x * L.tile + 2, L.oy + a.y * L.tile + 2, L.tile - 4, L.tile - 4);
    }
    for (const t of G.targets) {
      const { cx, cy } = tileXY(L, t.x, t.y);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.arc(cx, cy, L.tile * 0.44 + Math.sin(G.time * 6) * 2, 0, 6.29); ctx.stroke();
    }
  }
  for (let y = 0; y < mapH(); y++) for (let x = 0; x < mapW(); x++) drawTileDecor(L, x, y, ch.map[y][x]);
  // seize objective marker: pulsing gold ring + banner glyph
  if (ch.objective.type === 'seize') {
    const { cx, cy } = tileXY(L, ch.objective.x, ch.objective.y);
    ctx.strokeStyle = '#ffd94a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, L.tile * (0.4 + 0.05 * Math.sin(G.time * 5)), 0, 6.29); ctx.stroke();
    text('⚑', cx, cy - L.tile * 0.52, 20, '#ffd94a', 'center', '800', 'system-ui, sans-serif');
  }
  // weather ambience over the board
  if (ch.weather === 'rain') {
    ctx.strokeStyle = 'rgba(170,210,245,.5)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    for (let i = 0; i < 70; i++) {
      const rx = L.ox + ((i * 137.5 + G.time * 60) % L.bw);
      const ry = L.oy + ((i * 89.3 + G.time * 340) % L.bh);
      ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - 4, ry + 13); ctx.stroke();
    }
  } else if (ch.weather === 'snow') {
    for (let i = 0; i < 80; i++) {
      const sx = L.ox + ((i * 131.3 + G.time * 26 + Math.sin(G.time + i) * 8) % L.bw);
      const sy = L.oy + ((i * 97.7 + G.time * 52) % L.bh);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.beginPath(); ctx.arc(sx, sy, 1.6 + (i % 3), 0, 6.29); ctx.fill();
    }
  } else if (ch.weather === 'storm' || ch.weather === 'dawn') {
    if (ch.weather === 'storm') {
      ctx.strokeStyle = 'rgba(190,220,250,.65)'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
      for (let i = 0; i < 90; i++) {
        const rx = L.ox + ((i * 149.1 + G.time * 130) % L.bw);
        const ry = L.oy + ((i * 83.7 + G.time * 460) % L.bh);
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - 7, ry + 16); ctx.stroke();
      }
      if (Math.sin(G.time * 0.9) > 0.985) { ctx.fillStyle = 'rgba(255,255,230,.28)'; ctx.fillRect(L.ox, L.oy, L.bw, L.bh); }
    } else {
      const dg = ctx.createLinearGradient(L.ox, L.oy, L.ox, L.oy + L.bh);
      dg.addColorStop(0, 'rgba(255,214,140,.20)'); dg.addColorStop(1, 'rgba(255,150,80,0)');
      ctx.fillStyle = dg; ctx.fillRect(L.ox, L.oy, L.bw, L.bh);
    }
  } else if (ch.weather === 'ashfall' || ch.weather === 'emberwind') {
    for (let i = 0; i < 55; i++) {
      const ax = L.ox + ((i * 151.7 + G.time * (ch.weather === 'emberwind' ? 46 : 18)) % L.bw);
      const ay = L.oy + ((i * 103.1 + G.time * 42) % L.bh);
      ctx.fillStyle = ch.weather === 'emberwind' ? 'rgba(255,150,70,.8)' : 'rgba(220,210,200,.55)';
      ctx.beginPath(); ctx.arc(ax, ay, 1.8 + (i % 3) * 0.7, 0, 6.29); ctx.fill();
    }
  }
  // cursor + hover
  const cur = G.hover || G.cursor;
  ctx.strokeStyle = 'rgba(255,240,190,.95)'; ctx.lineWidth = 2.6;
  const pulse = Math.sin(G.time * 5) * 1.5;
  ctx.strokeRect(L.ox + cur.x * L.tile + 3 - pulse / 2, L.oy + cur.y * L.tile + 3 - pulse / 2, L.tile - 6 + pulse, L.tile - 6 + pulse);
  // units sorted by y
  const sorted = [...G.units].filter(u => !u.dead).sort((a, b) => a.py - b.py);
  for (const u of sorted) {
    const { cx, cy } = tileXY(L, u.px, u.py);
    let lx = 0, ly = 0;
    if (u.lunge > 0 && u.lungeDir) { const s = Math.sin((1 - u.lunge) * Math.PI) * L.tile * 0.32; lx = u.lungeDir.x * s; ly = u.lungeDir.y * s; }
    if (G.selected === u) {
      ctx.strokeStyle = '#ffd94a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(cx, cy + L.tile * 0.34, L.tile * 0.4, L.tile * 0.16, 0, 0, 6.29); ctx.stroke();
    }
    drawUnitFigure(cx + lx, cy + ly - L.tile * 0.08, L.tile * (u.boss ? 0.46 : u.bulky ? 0.42 : 0.36), u);
    if (u.stunned > 0) text('💫', cx + L.tile * 0.3, cy - L.tile * 0.48, 15, '#fff');
    if (u.poison > 0) text('☠', cx - L.tile * 0.32, cy - L.tile * 0.44, 14, '#9ae06a');
    if (u.ward > 0) {
      ctx.strokeStyle = 'rgba(255,233,138,.85)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy - L.tile * 0.08, L.tile * 0.42, 0, 6.29); ctx.stroke();
    }
    if (u.enraged) text('🔥', cx, cy - L.tile * 0.62, 15, '#fff');
    if (u.inspired > 0) text('♪', cx + L.tile * 0.34, cy - L.tile * 0.62 + Math.sin(G.time * 5 + u.bob) * 2, 16, '#ff9ac4');
    if (u.side === 'player' && !u.acted && G.phase === 'player') {
      ctx.fillStyle = '#ffd94a';
      ctx.beginPath(); ctx.arc(cx + L.tile * 0.36, cy - L.tile * 0.42 + Math.sin(G.time * 4 + u.bob) * 2, 4.5, 0, 6.29); ctx.fill();
    }
  }
  // projectiles + slash arcs
  for (const p of G.projectiles) {
    const px = p.x + (p.tx - p.x) * p.t, py = p.y + (p.ty - p.y) * p.t - Math.sin(p.t * Math.PI) * 0.35;
    const { cx, cy } = tileXY(L, px, py);
    ctx.save(); ctx.shadowColor = p.col; ctx.shadowBlur = p.magic ? 16 : 8;
    ctx.fillStyle = p.col;
    ctx.beginPath(); ctx.arc(cx, cy, p.magic ? 7 : 4, 0, 6.29); ctx.fill();
    ctx.strokeStyle = p.col; ctx.lineWidth = p.magic ? 3.4 : 2.4; ctx.lineCap = 'round';
    const back = tileXY(L, px - (p.tx - p.x) * 0.12, py - (p.ty - p.y) * 0.12);
    ctx.beginPath(); ctx.moveTo(back.cx, back.cy); ctx.lineTo(cx, cy); ctx.stroke();
    ctx.restore();
  }
  for (const s of G.slashes) {
    const { cx, cy } = tileXY(L, s.x, s.y);
    ctx.save(); ctx.globalAlpha = clamp(1 - s.t * 2.2, 0, 1);
    ctx.strokeStyle = s.col; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.shadowColor = s.col; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(cx, cy, L.tile * 0.42, -2.4 + s.t * 5, -0.6 + s.t * 5); ctx.stroke();
    ctx.restore();
  }
  // particles + floaters (board space)
  for (const p of particles) {
    const { cx, cy } = tileXY(L, p.x, p.y);
    ctx.globalAlpha = clamp(1 - p.t / p.life, 0, 1);
    ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(cx, cy, p.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of floaters) {
    const { cx, cy } = tileXY(L, f.x, f.y);
    ctx.globalAlpha = clamp(1.4 - f.t, 0, 1);
    shadowText(f.text, cx, cy - f.t * 44, f.big ? 25 : 19, f.col);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  drawTopBar(L);
  drawPanel(L);
  if (G.mode === 'menu' && G.selected) drawActionMenu(L);
  if (G.bannerT > 0) {
    const a = clamp(G.bannerT, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(18,10,26,.72)'; ctx.fillRect(0, H * 0.42, W, 74);
    ctx.fillStyle = '#c9a44a'; ctx.fillRect(0, H * 0.42, W, 2.4); ctx.fillRect(0, H * 0.42 + 72, W, 2.4);
    shadowText(G.banner, W / 2, H * 0.42 + 37, Math.min(40, W * 0.045), '#ffe9c4');
    ctx.globalAlpha = 1;
  }
}

function drawTopBar(L) {
  ctx.fillStyle = 'rgba(22,13,32,.88)'; ctx.fillRect(0, 0, W, 52);
  ctx.fillStyle = '#c9a44a'; ctx.fillRect(0, 52, W, 2);
  text('⚑ ASHEN BANNER', 18, 27, 19, '#ffe9c4', 'left');
  text(chapter().title, W / 2 - 60, 27, Math.min(20, W * 0.024), '#fff');
  text('Turn ' + G.turn + ' / par ' + chapter().par + '   ·   Score ' + G.score +
    '   ·   Foes ' + alive('enemy').filter(u => !u.object).length +
    (G.combo >= 2 ? '   ·   COMBO ×' + G.combo : ''),
    W - 18, 27, 15, 'rgba(255,235,220,.9)', 'right', '600', 'system-ui, sans-serif');
}

function unitCard(u, x, y, w) {
  rr(x, y, w, 128, 12); ctx.fillStyle = 'rgba(30,19,44,.92)'; ctx.fill();
  rr(x, y, w, 128, 12); ctx.strokeStyle = u.col; ctx.lineWidth = 2; ctx.stroke();
  drawUnitFigure(x + 40, y + 44, 24, u, false);
  text(u.name, x + 76, y + 24, 17, '#fff', 'left');
  const lvl = u.heroIdx >= 0 ? ' Lv' + G.heroes[u.heroIdx].level : '';
  text(u.label + lvl + (u.boss ? ' · BOSS' : ''), x + 76, y + 45, 12.5, 'rgba(255,235,220,.8)', 'left', '400', 'system-ui, sans-serif');
  // hp bar
  const bw = w - 92;
  ctx.fillStyle = 'rgba(0,0,0,.55)'; rr(x + 76, y + 56, bw, 10, 5); ctx.fill();
  const frac = clamp(u.hp / u.maxHp, 0, 1);
  ctx.fillStyle = frac > 0.5 ? '#62c96a' : frac > 0.25 ? '#e8b84a' : '#e0564a';
  if (frac > 0) { rr(x + 76, y + 56, bw * frac, 10, 5); ctx.fill(); }
  text(u.hp + ' / ' + u.maxHp + ' HP', x + 76, y + 78, 12, '#fff', 'left', '600', 'system-ui, sans-serif');
  text('ATK ' + u.atk + '  DEF ' + u.def + '  SPD ' + u.spd + '  MOV ' + u.mov + '  RNG ' + u.range[0] + (u.range[1] > u.range[0] ? '–' + u.range[1] : ''),
    x + 16, y + 100, 13, 'rgba(255,235,220,.92)', 'left', '600', 'system-ui, sans-serif');
  if (u.skill) {
    text('✦ ' + u.skill + (u.cd > 0 ? ' (ready in ' + u.cd + ')' : ' — READY') + ': ' + u.skillDesc,
      x + 16, y + 114 - 0, 11.5, u.cd > 0 ? 'rgba(255,235,220,.55)' : '#ffd94a', 'left', '400', 'system-ui, sans-serif');
  }
}

function drawPanel(L) {
  buttons = buttons.filter(b => b.id.startsWith('menu-'));
  if (!L.panelW) return;
  const x = W - L.panelW + 12, w = L.panelW - 24;
  let y = 66;
  const focus = (G.hover && unitAt(G.hover.x, G.hover.y)) || G.selected || unitAt(G.cursor.x, G.cursor.y);
  if (focus) { unitCard(focus, x, y, w); y += 140; }
  else {
    rr(x, y, w, 118, 12); ctx.fillStyle = 'rgba(30,19,44,.85)'; ctx.fill();
    text(G.phase === 'player' ? 'Select a hero' : 'Enemy phase…', x + w / 2, y + 42, 18, '#ffe9c4');
    text('Blue = move range · Red = attack range', x + w / 2, y + 70, 12.5, 'rgba(255,235,220,.8)', 'center', '400', 'system-ui, sans-serif');
    text('Forest/Hill/Fort grant defence', x + w / 2, y + 90, 12.5, 'rgba(255,235,220,.8)', 'center', '400', 'system-ui, sans-serif');
    y += 130;
  }
  // forecast
  const hov = G.hover && unitAt(G.hover.x, G.hover.y);
  if (G.selected && hov && (G.mode === 'attack' || G.mode === 'skill') && G.targets.includes(hov)) {
    rr(x, y, w, 92, 12); ctx.fillStyle = 'rgba(66,26,30,.94)'; ctx.fill();
    rr(x, y, w, 92, 12); ctx.strokeStyle = '#e0564a'; ctx.lineWidth = 2; ctx.stroke();
    if (G.selected.healer && G.mode === 'attack') {
      text('Heal ' + hov.name + ' for ' + Math.min(10 + Math.floor(G.selected.atk / 2), hov.maxHp - hov.hp) + ' HP', x + w / 2, y + 34, 16, '#7fe08a');
    } else {
      const f = forecast(G.selected, hov, G.mode === 'skill');
      text(G.selected.name + '  →  ' + hov.name, x + w / 2, y + 24, 15, '#fff');
      text('DMG ' + f.dmg + '   HIT ' + f.hit + '%   CRIT ' + f.crit + '%', x + w / 2, y + 50, 16, '#ffb59a', 'center', '800', 'system-ui, sans-serif');
      const mods = [f.flank ? 'FLANKING' : '', f.support ? 'support +' + f.support : '',
        G.mode === 'skill' && G.selected.cls === 'assassin' ? 'poisons' : ''].filter(Boolean).join(' · ');
      text((f.canCounter ? 'Counter: ' + f.counter + ' dmg' : 'No counterattack') + (mods ? '  ·  ' + mods : ''),
        x + w / 2, y + 74, 12.5, f.flank ? '#9ad1ff' : 'rgba(255,235,220,.85)', 'center', '600', 'system-ui, sans-serif');
    }
    y += 104;
  }
  // objective + weather + relics strip
  rr(x, y, w, 46, 10); ctx.fillStyle = 'rgba(52,36,14,.85)'; ctx.fill();
  rr(x, y, w, 46, 10); ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 1.4; ctx.stroke();
  text('⚑ ' + objectiveText().replace('Objective: ', ''), x + 12, y + 15, 13, '#ffe9c4', 'left', '700', 'system-ui, sans-serif');
  const relicIcons = G.relics.map(id => (RELICS.find(r => r.id === id) || {}).icon || '').join(' ');
  text(WEATHER[chapter().weather].label + (relicIcons ? '   ' + relicIcons : ''),
    x + 12, y + 33, 11.5, 'rgba(255,235,220,.85)', 'left', '400', 'system-ui, sans-serif');
  y += 52;
  if (chapter().side && G.gameMode === 'campaign') {
    const done = sideMet();
    rr(x, y, w, 30, 9); ctx.fillStyle = done ? 'rgba(38,66,38,.9)' : 'rgba(44,32,58,.9)'; ctx.fill();
    text((done ? '✓ ' : '◇ ') + sideText(), x + 12, y + 15, 12, done ? '#9ae06a' : '#d8c8ff', 'left', '600', 'system-ui, sans-serif');
    y += 38;
  }
  if (G.gameMode !== 'campaign') {
    rr(x, y, w, 30, 9); ctx.fillStyle = 'rgba(66,44,14,.9)'; ctx.fill();
    text(G.gameMode === 'daily' ? '☀ Daily Challenge ' + G.dailySeed : '∞ Endless — Wave ' + (G.wave + 1),
      x + 12, y + 15, 12.5, '#ffe9c4', 'left', '700', 'system-ui, sans-serif');
    y += 38;
  }
  // squad strip (compact: up to eight heroes)
  text('YOUR BANNER', x, y + 8, 12, '#c9a44a', 'left', '800', 'system-ui, sans-serif'); y += 20;
  for (const u of G.units.filter(u => u.side === 'player')) {
    const dead = u.dead;
    rr(x, y, w, 27, 7); ctx.fillStyle = dead ? 'rgba(40,30,40,.6)' : 'rgba(30,19,44,.85)'; ctx.fill();
    ctx.fillStyle = dead ? '#666' : u.col; ctx.beginPath(); ctx.arc(x + 15, y + 13.5, 8, 0, 6.29); ctx.fill();
    text(u.icon, x + 15, y + 13.5, 10, '#fff', 'center', '800', 'system-ui, sans-serif');
    const lvl = u.heroIdx >= 0 ? ' Lv' + G.heroes[u.heroIdx].level : '';
    text(u.name + lvl + (dead ? ' — fallen' : ''), x + 29, y + 13.5, 12.5, dead ? '#999' : '#fff', 'left', '600', 'system-ui, sans-serif');
    if (!dead) {
      const bw = 66, frac = clamp(u.hp / u.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,.55)'; rr(x + w - bw - 8, y + 9, bw, 8, 4); ctx.fill();
      ctx.fillStyle = frac > 0.5 ? '#62c96a' : frac > 0.25 ? '#e8b84a' : '#e0564a';
      if (frac > 0) { rr(x + w - bw - 8, y + 9, bw * frac, 8, 4); ctx.fill(); }
      if (u.acted) text('done', x + w - bw - 14, y + 13.5, 10.5, 'rgba(255,235,220,.6)', 'right', '400', 'system-ui, sans-serif');
      else if (u.cd === 0 && u.skill) text('✦', x + w - bw - 14, y + 13.5, 12, '#ffd94a', 'right', '800', 'system-ui, sans-serif');
    }
    y += 31;
  }
  y += 6;
  if (G.phase === 'player') button('endturn', x, y, w, 50, 'End Turn  (E)', alive('player').filter(u => !u.acted).length + ' heroes ready', true);
  else { rr(x, y, w, 50, 12); ctx.fillStyle = 'rgba(66,26,30,.9)'; ctx.fill(); text('Enemy phase…', x + w / 2, y + 25, 17, '#ffb59a'); }
  y += 62;
  text('BATTLE LOG', x, y + 6, 12, '#c9a44a', 'left', '800', 'system-ui, sans-serif'); y += 20;
  ctx.font = '400 12.5px system-ui, sans-serif';
  for (const line of G.log.slice(0, 5)) {
    const shown = line.length > 44 ? line.slice(0, 43) + '…' : line;
    text('· ' + shown, x, y + 8, 12.5, 'rgba(255,240,225,.82)', 'left', '400', 'system-ui, sans-serif');
    y += 19;
  }
}

function drawActionMenu(L) {
  const u = G.selected;
  const { cx, cy } = tileXY(L, u.x, u.y);
  const items = [];
  const atkTargets = targetsInRange(u, false);
  items.push({ id: 'menu-attack', label: u.healer ? '✚ Heal' : '⚔ Attack', enabled: atkTargets.length > 0 });
  items.push({ id: 'menu-skill', label: '✦ ' + u.skill + (u.cd > 0 ? ' (' + u.cd + ')' : ''), enabled: u.cd === 0 && (u.cls === 'cleric' || u.cls === 'paladin' || u.cls === 'skald' || u.cls === 'runeknight' || targetsInRange(u, true).length > 0) });
  items.push({ id: 'menu-wait', label: '⛺ Wait', enabled: true });
  const mw = 168, mh = items.length * 44 + 12;
  let mx = clamp(cx + L.tile * 0.6, 8, W - mw - 8);
  let my = clamp(cy - mh / 2, 60, H - mh - 8);
  rr(mx, my, mw, mh, 12); ctx.fillStyle = 'rgba(26,16,38,.96)'; ctx.fill();
  rr(mx, my, mw, mh, 12); ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 2; ctx.stroke();
  items.forEach((it, i) => {
    const y = my + 6 + i * 44;
    if (it.enabled) buttons.push({ id: it.id, x: mx + 6, y, w: mw - 12, h: 40 });
    rr(mx + 6, y, mw - 12, 40, 9);
    ctx.fillStyle = it.enabled ? (G.hoverBtn === it.id ? 'rgba(201,59,59,.9)' : 'rgba(70,48,96,.9)') : 'rgba(50,40,60,.55)';
    ctx.fill();
    text(it.label, mx + mw / 2, y + 20, 15.5, it.enabled ? '#fff' : 'rgba(255,255,255,.4)');
  });
}

// ---------- drawing: clear / end ----------
function drawClear() {
  drawBattle();
  ctx.fillStyle = 'rgba(16,8,24,.72)'; ctx.fillRect(0, 0, W, H);
  buttons = [];
  const cw = Math.min(520, W * 0.9), cx = W / 2 - cw / 2, cy = H / 2 - 190;
  rr(cx, cy, cw, 380, 18); ctx.fillStyle = 'rgba(34,21,50,.97)'; ctx.fill();
  rr(cx, cy, cw, 380, 18); ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 2.4; ctx.stroke();
  shadowText('VICTORY!', W / 2, cy + 56, 48, '#ffd94a');
  text(chapter().title + ' cleared in ' + G.turn + ' turns (par ' + chapter().par + ')', W / 2, cy + 98, 16, '#ffe9c4', 'center', '400', 'Georgia, serif');
  const rows = [
    ['Chapter bonus', 250], ['Speed bonus', G.result.parBonus],
    ['Survivor bonus', G.result.hpBonus],
    ...(G.result.objectiveBonus ? [['Objective bonus', G.result.objectiveBonus]] : []),
    ...(G.result.sideBonus ? [['Side objective', G.result.sideBonus]] : []),
    ['Total score', G.score],
  ];
  rows.forEach((r, i) => {
    text(r[0], cx + 60, cy + 136 + i * 30, 16, 'rgba(255,240,225,.9)', 'left', '400', 'system-ui, sans-serif');
    text('' + r[1], cx + cw - 60, cy + 136 + i * 30, 16, '#fff', 'right', '800', 'system-ui, sans-serif');
  });
  const deployed = deployedHeroIdx(G.chapter).map(i => G.heroes[i]);
  text(deployed.map(h => h.name + ' Lv' + h.level).join('  ·  '), W / 2, cy + 136 + rows.length * 30 + 12, 12.5, 'rgba(255,235,220,.85)', 'center', '400', 'system-ui, sans-serif');
  button('next', W / 2 - 190, cy + 312, 380, 52, '✦ Claim a Relic', 'then march on — ' + CHAPTERS[G.chapter + 1].title, true);
}

function drawRelic() {
  drawBackdrop();
  buttons = [];
  shadowText('CHOOSE A RELIC', W / 2, H * 0.18, Math.min(54, W * 0.06), '#ffe9c4');
  text('The spoils of ' + chapter().title.split('—')[1].trim() + ' — one relic, kept for the whole war.',
    W / 2, H * 0.18 + 48, 16, 'rgba(255,240,225,.92)', 'center', '400', 'Georgia, serif');
  const cw = Math.min(250, (W - 120) / 3), chh = 250;
  const totalW = cw * 3 + 40, x0 = W / 2 - totalW / 2, y0 = H * 0.34;
  G.relicOffer.forEach((r, i) => {
    const x = x0 + i * (cw + 20);
    const hover = G.hoverBtn === 'relic' + i;
    buttons.push({ id: 'relic' + i, x, y: y0, w: cw, h: chh });
    ctx.save();
    ctx.shadowColor = hover ? 'rgba(255,200,80,.65)' : 'rgba(0,0,0,.55)';
    ctx.shadowBlur = hover ? 30 : 14; ctx.shadowOffsetY = 6;
    rr(x, y0 - (hover ? 8 : 0), cw, chh, 16);
    const g = ctx.createLinearGradient(x, y0, x, y0 + chh);
    g.addColorStop(0, hover ? '#4a3264' : '#38244e'); g.addColorStop(1, '#221434');
    ctx.fillStyle = g; ctx.fill(); ctx.restore();
    rr(x, y0 - (hover ? 8 : 0), cw, chh, 16);
    ctx.strokeStyle = hover ? '#ffd94a' : '#c9a44a'; ctx.lineWidth = hover ? 3 : 2; ctx.stroke();
    const cy = y0 - (hover ? 8 : 0);
    text(r.icon, x + cw / 2, cy + 62, 54, '#fff');
    text(r.name, x + cw / 2, cy + 122, 20, '#ffe9c4');
    // wrap description
    const words = r.desc.split(' ');
    let line = '', ly = cy + 156;
    ctx.font = '400 14.5px system-ui, sans-serif';
    for (const word of words) {
      if (ctx.measureText(line + ' ' + word).width > cw - 36 && line) {
        text(line, x + cw / 2, ly, 14.5, 'rgba(255,240,225,.9)', 'center', '400', 'system-ui, sans-serif');
        line = word; ly += 21;
      } else line = line ? line + ' ' + word : word;
    }
    if (line) text(line, x + cw / 2, ly, 14.5, 'rgba(255,240,225,.9)', 'center', '400', 'system-ui, sans-serif');
    text('Press ' + (i + 1), x + cw / 2, cy + chh - 24, 12, 'rgba(255,235,220,.6)', 'center', '600', 'system-ui, sans-serif');
  });
  if (G.relics.length) {
    text('Relics held: ' + G.relics.map(id => { const r = RELICS.find(x => x.id === id); return r ? r.icon + ' ' + r.name : ''; }).join('   '),
      W / 2, y0 + chh + 44, 14, 'rgba(255,235,220,.85)', 'center', '400', 'system-ui, sans-serif');
  }
}

function drawEnd() {
  drawBackdrop();
  buttons = [];
  const win = G.result && G.result.win;
  shadowText(win ? 'THE BANNER RISES' : 'THE BANNER FALLS', W / 2, H * 0.13, Math.min(62, W * 0.07), win ? '#ffd94a' : '#e0564a');
  text(G.result && G.result.daily ? 'Daily challenge cleared — the banner salutes you.' :
    G.result && G.result.endless ? 'The endless ash claims the banner at wave ' + G.result.wave + '.' :
    win ? 'Vharok is felled. Eleven chapters, and the banner still flies.' : 'Your heroes fell in ' + chapter().title + '. The ash keeps its warlord… this time.',
    W / 2, H * 0.13 + 52, 16.5, 'rgba(255,240,225,.94)', 'center', '400', 'Georgia, serif');
  if (win) {
    // grade medal
    const mx = W / 2, my = H * 0.30;
    ctx.save(); ctx.shadowColor = '#ffd94a'; ctx.shadowBlur = 34;
    const g = ctx.createRadialGradient(mx - 16, my - 16, 8, mx, my, 62);
    g.addColorStop(0, '#fff3c4'); g.addColorStop(0.6, '#ffd94a'); g.addColorStop(1, '#c9932a');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(mx, my, 58, 0, 6.29); ctx.fill(); ctx.restore();
    ctx.strokeStyle = '#8a6420'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(mx, my, 58, 0, 6.29); ctx.stroke();
    ctx.beginPath(); ctx.arc(mx, my, 47, 0, 6.29); ctx.stroke();
    shadowText(G.result.grade, mx, my + 2, 64, '#6e4d10');
    text('FINAL SCORE  ' + G.score + '   ·   BEST  ' + bestScore, W / 2, my + 92, 18, '#ffe9c4', 'center', '800', 'system-ui, sans-serif');
    text(G.kills + ' foes felled · ' + G.turnsTotal + ' turns · ' + G.falls + ' heroes fallen · ' + G.skillsUsed + ' skills · ' + G.healed + ' HP healed',
      W / 2, my + 118, 14, 'rgba(255,240,225,.85)', 'center', '400', 'system-ui, sans-serif');
    text(G.flanks + ' flanking strikes · ' + G.villages + ' villages aided · ' +
      'relics: ' + (G.relics.map(id => { const r = RELICS.find(x => x.id === id); return r ? r.icon : ''; }).join(' ') || 'none') +
      ' · achievements ' + Object.keys(achievements).length + '/' + ACHIEVEMENTS.length,
      W / 2, my + 140, 13, 'rgba(255,235,220,.75)', 'center', '400', 'system-ui, sans-serif');
    // ledger
    const rows = [...RIVALS, ['You — Ashen Banner', G.score]].sort((a, b) => b[1] - a[1]);
    const lw = Math.min(440, W * 0.88), lx = W / 2 - lw / 2; let ly = my + 156;
    rr(lx, ly, lw, rows.length * 26 + 42, 14); ctx.fillStyle = 'rgba(26,16,38,.88)'; ctx.fill();
    rr(lx, ly, lw, rows.length * 26 + 42, 14); ctx.strokeStyle = '#c9a44a'; ctx.stroke();
    text('🏆  HALL OF BANNERS', W / 2, ly + 22, 15, '#ffd94a', 'center', '800', 'system-ui, sans-serif');
    rows.forEach((r, i) => {
      const mine = r[0].startsWith('You');
      if (mine) { rr(lx + 8, ly + 36 + i * 26, lw - 16, 24, 8); ctx.fillStyle = 'rgba(201,59,59,.55)'; ctx.fill(); }
      text((i + 1) + '.  ' + r[0], lx + 26, ly + 49 + i * 26, 14.5, mine ? '#fff' : 'rgba(255,240,225,.88)', 'left', mine ? '800' : '400', 'system-ui, sans-serif');
      text('' + r[1], lx + lw - 26, ly + 49 + i * 26, 14.5, mine ? '#ffd94a' : '#fff', 'right', '800', 'system-ui, sans-serif');
    });
    // battle report (chronicle of the run)
    if (G.report.length) {
      const rw = Math.min(560, W * 0.9), rx = W / 2 - rw / 2, ry = ly + rows.length * 26 + 52;
      const lines = G.report.slice(0, 5);
      rr(rx, ry, rw, lines.length * 20 + 40, 12); ctx.fillStyle = 'rgba(26,16,38,.85)'; ctx.fill();
      rr(rx, ry, rw, lines.length * 20 + 40, 12); ctx.strokeStyle = '#7a629c'; ctx.stroke();
      text('📜 BATTLE REPORT', W / 2, ry + 20, 13, '#c9a44a', 'center', '800', 'system-ui, sans-serif');
      lines.forEach((l, i) => text('· ' + (l.length > 72 ? l.slice(0, 71) + '…' : l),
        rx + 22, ry + 44 + i * 20, 12, 'rgba(255,240,225,.85)', 'left', '400', 'system-ui, sans-serif'));
      button('again', W / 2 - 170, ry + lines.length * 20 + 52, 340, 48, '⚔  New Campaign', '', true);
    } else button('again', W / 2 - 170, ly + rows.length * 26 + 56, 340, 52, '⚔  New Campaign', '', true);
  } else {
    text('Score ' + G.score + ' · ' + G.kills + ' foes felled' +
      (G.result && G.result.endless ? ' · survived to wave ' + G.result.wave : ''),
      W / 2, H * 0.38, 18, '#ffe9c4', 'center', '700', 'system-ui, sans-serif');
    if (G.report.length) {
      const rw = Math.min(560, W * 0.9), rx = W / 2 - rw / 2, ry = H * 0.42;
      const lines = G.report.slice(0, 6);
      rr(rx, ry, rw, lines.length * 20 + 40, 12); ctx.fillStyle = 'rgba(26,16,38,.85)'; ctx.fill();
      rr(rx, ry, rw, lines.length * 20 + 40, 12); ctx.strokeStyle = '#7a629c'; ctx.stroke();
      text('📜 BATTLE REPORT', W / 2, ry + 20, 13, '#c9a44a', 'center', '800', 'system-ui, sans-serif');
      lines.forEach((l, i) => text('· ' + (l.length > 72 ? l.slice(0, 71) + '…' : l),
        rx + 22, ry + 44 + i * 20, 12, 'rgba(255,240,225,.85)', 'left', '400', 'system-ui, sans-serif'));
    }
    button('again', W / 2 - 170, H * 0.42 + 190, 340, 52, '⚔  Raise the Banner Again', '', true);
  }
}

function drawDialogue() {
  if (!G.dialogue.length || G.dialogueIdx >= G.dialogue.length) return;
  const [who, line] = G.dialogue[G.dialogueIdx];
  ctx.fillStyle = 'rgba(12,6,20,.55)'; ctx.fillRect(0, 0, W, H);
  const bw = Math.min(760, W * 0.92), bx = W / 2 - bw / 2, by = H - 196;
  rr(bx, by, bw, 148, 16); ctx.fillStyle = 'rgba(30,19,44,.97)'; ctx.fill();
  rr(bx, by, bw, 148, 16); ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 2.2; ctx.stroke();
  const hero = HEROES.find(h => h.name === who);
  const cls = hero ? CLASSES[hero.cls] : null;
  if (cls) drawUnitFigure(bx + 58, by + 66, 34, { cls: hero.cls, col: cls.col, icon: cls.icon, side: 'player', flash: 0, bob: 1, acted: false, dead: false, hp: cls.hp, maxHp: cls.hp, boss: who === 'Vharok' }, false);
  else text('♛', bx + 58, by + 66, 44, '#ff8a7a');
  text(who, bx + 112, by + 34, 19, '#ffd94a', 'left');
  // wrap line
  ctx.font = '400 17px Georgia, serif';
  const words = line.split(' '); let cur = '', ly = by + 66;
  for (const word of words) {
    if (ctx.measureText(cur + ' ' + word).width > bw - 150 && cur) {
      text(cur, bx + 112, ly, 17, '#fff4e2', 'left', '400', 'Georgia, serif');
      cur = word; ly += 24;
    } else cur = cur ? cur + ' ' + word : word;
  }
  if (cur) text(cur, bx + 112, ly, 17, '#fff4e2', 'left', '400', 'Georgia, serif');
  text('Click / Enter ▸  (' + (G.dialogueIdx + 1) + '/' + G.dialogue.length + ')',
    bx + bw - 18, by + 126, 12.5, 'rgba(255,235,220,.7)', 'right', '600', 'system-ui, sans-serif');
}

function drawCodex() {
  drawBackdrop();
  buttons = [];
  shadowText('📖 CODEX OF THE BANNER', W / 2, 64, Math.min(44, W * 0.05), '#ffe9c4');
  const tabs = ['Heroes', 'Foes', 'Relics'];
  const tw = 150, tx0 = W / 2 - (tw * 3 + 20) / 2;
  tabs.forEach((t, i) => {
    const x = tx0 + i * (tw + 10);
    buttons.push({ id: 'codex' + i, x, y: 96, w: tw, h: 42 });
    rr(x, 96, tw, 42, 10);
    ctx.fillStyle = G.codexTab === i ? 'rgba(201,59,59,.92)' : 'rgba(40,26,56,.9)'; ctx.fill();
    rr(x, 96, tw, 42, 10); ctx.strokeStyle = '#c9a44a'; ctx.stroke();
    text(t, x + tw / 2, 117, 16, '#fff');
  });
  const pw = Math.min(980, W * 0.94), px = W / 2 - pw / 2, py = 152, ph = H - 240;
  rr(px, py, pw, ph, 16); ctx.fillStyle = 'rgba(26,16,38,.92)'; ctx.fill();
  rr(px, py, pw, ph, 16); ctx.strokeStyle = '#7a629c'; ctx.lineWidth = 1.8; ctx.stroke();
  if (G.codexTab === 0) {
    const cols = 2, cw = pw / cols, rh = ph / 5;
    HEROES.forEach((h, i) => {
      const x = px + (i % cols) * cw + 18, y = py + Math.floor(i / cols) * rh + 10;
      const c = CLASSES[h.cls];
      drawUnitFigure(x + 30, y + rh / 2 - 6, 24, { cls: h.cls, col: c.col, icon: c.icon, side: 'player', flash: 0, bob: i, acted: false, dead: false, hp: c.hp, maxHp: c.hp, boss: false }, false);
      text(h.name + ' — ' + c.label + ' → ' + PROMOTIONS[h.cls], x + 66, y + 18, 15, '#ffe9c4', 'left');
      text('✦ ' + c.skill + ': ' + c.skillDesc + '  ·  HP ' + c.hp + ' ATK ' + c.atk + ' DEF ' + c.def,
        x + 66, y + 38, 11.5, '#ffd94a', 'left', '400', 'system-ui, sans-serif');
      const lore = LORE[h.cls] || '';
      ctx.font = '400 11.5px system-ui, sans-serif';
      let cur = '', ly = y + 56;
      for (const word of lore.split(' ')) {
        if (ctx.measureText(cur + ' ' + word).width > cw - 92 && cur) {
          text(cur, x + 66, ly, 11.5, 'rgba(255,240,225,.82)', 'left', '400', 'system-ui, sans-serif');
          cur = word; ly += 15;
          if (ly > y + rh - 6) { cur = ''; break; }
        } else cur = cur ? cur + ' ' + word : word;
      }
      if (cur && ly <= y + rh - 6) text(cur, x + 66, ly, 11.5, 'rgba(255,240,225,.82)', 'left', '400', 'system-ui, sans-serif');
    });
  } else if (G.codexTab === 1) {
    const foes = Object.entries(CLASSES).filter(([k, c]) => !HEROES.some(h => h.cls === k));
    const cols = 3, cw = pw / cols, rh = ph / Math.ceil(foes.length / cols);
    foes.forEach(([k, c], i) => {
      const x = px + (i % cols) * cw + 16, y = py + Math.floor(i / cols) * rh + 8;
      drawUnitFigure(x + 26, y + rh / 2 - 4, 21, { cls: k, col: c.col, icon: c.icon, side: 'enemy', flash: 0, bob: i, acted: false, dead: false, hp: c.hp, maxHp: c.hp, boss: !!c.boss, beast: !!c.beast, object: !!c.object, bulky: !!c.bulky }, false);
      text(c.label + (c.boss ? ' ♛' : ''), x + 58, y + 20, 14, c.boss ? '#ffb59a' : '#fff', 'left');
      text('HP ' + c.hp + ' ATK ' + c.atk + ' DEF ' + c.def + ' SPD ' + c.spd + ' RNG ' + c.range[0] + '–' + c.range[1],
        x + 58, y + 40, 11, 'rgba(255,240,225,.8)', 'left', '400', 'system-ui, sans-serif');
      const tag = c.boss ? 'Boss — enrages at half HP' : c.healer ? 'Heals its allies' : c.poisoner ? 'Poisons on hit' :
        c.beast ? 'Fast beast' : c.object ? 'Explodes for 14' : c.bulky ? 'Armoured bulk' : '';
      if (tag) text(tag, x + 58, y + 56, 11, '#9ad1ff', 'left', '400', 'system-ui, sans-serif');
    });
  } else {
    const cols = 2, cw = pw / cols, rh = ph / Math.ceil(RELICS.length / cols);
    RELICS.forEach((r, i) => {
      const x = px + (i % cols) * cw + 22, y = py + Math.floor(i / cols) * rh + rh / 2;
      const held = G.relics.includes(r.id);
      text(r.icon, x + 18, y, 26, '#fff');
      text(r.name + (held ? '  ✓ held' : ''), x + 48, y - 10, 14.5, held ? '#9ae06a' : '#ffe9c4', 'left');
      text(r.desc, x + 48, y + 12, 11.5, 'rgba(255,240,225,.82)', 'left', '400', 'system-ui, sans-serif');
    });
  }
  button('codex-back', W / 2 - 140, H - 72, 280, 48, '← Back to Title', '', true);
}

function drawToast() {
  if (G.toastT <= 0) return;
  const a = clamp(G.toastT, 0, 1);
  ctx.globalAlpha = a;
  const w = Math.min(560, W * 0.92);
  rr(W / 2 - w / 2, 64, w, 44, 12); ctx.fillStyle = 'rgba(52,36,14,.95)'; ctx.fill();
  rr(W / 2 - w / 2, 64, w, 44, 12); ctx.strokeStyle = '#ffd94a'; ctx.lineWidth = 2; ctx.stroke();
  text(G.toast, W / 2, 86, 15.5, '#ffe9c4', 'center', '700', 'system-ui, sans-serif');
  ctx.globalAlpha = 1;
}

// ---------- input ----------
function tileFromEvent(e) {
  const L = layout();
  const x = Math.floor((e.clientX - L.ox) / L.tile), y = Math.floor((e.clientY - L.oy) / L.tile);
  if (x < 0 || y < 0 || x >= mapW() || y >= mapH()) return null;
  return { x, y };
}
function buttonAt(e) {
  return buttons.find(b => e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h);
}

function selectUnit(u) {
  G.selected = u; G.mode = 'move';
  G.reach = reachable(u);
  sfx.select();
  say(u.name + ' selected. Move range shown.');
}

function cancelSelection() {
  if (G.mode === 'attack' || G.mode === 'skill') { G.mode = 'menu'; return; }
  if (G.selected && G.selected.moved && !G.selected.acted) { G.mode = 'menu'; return; }
  G.selected = null; G.mode = 'idle';
}

function clickTile(t) {
  if (G.phase !== 'player' || G.anim) return;
  const u = unitAt(t.x, t.y);
  if (G.mode === 'attack' || G.mode === 'skill') {
    if (u && G.targets.includes(u)) {
      const sel = G.selected;
      if (G.mode === 'skill') useSkill(sel, u); else doAttack(sel, u);
      G.queue.push({ t: 0.5, fn: () => { endUnit(sel); } });
      G.mode = 'idle'; G.selected = null;
    } else cancelSelection();
    return;
  }
  if (G.mode === 'menu') { cancelSelection(); return; }
  if (G.mode === 'move' && G.selected) {
    if (u === G.selected) { G.mode = 'menu'; return; }
    if (G.reach.has(key(t.x, t.y))) {
      const sel = G.selected;
      const path = pathTo(G.reach, t.x, t.y);
      sel.x = t.x; sel.y = t.y; sel.moved = true;
      animateMove(sel, path, () => {
        visitVillage(sel);
        springTrap(sel);
        checkEnd();
        if (G.screen === 'battle' && !sel.dead) G.mode = 'menu';
        else if (sel.dead) { G.selected = null; G.mode = 'idle'; }
      });
      return;
    }
    if (u && u.side === 'player' && !u.acted) { selectUnit(u); return; }
    cancelSelection(); return;
  }
  if (u && u.side === 'player' && !u.acted) selectUnit(u);
}

function pressButton(id) {
  sfx.select();
  if (id.startsWith('diff')) { G.difficulty = parseInt(id.slice(4), 10); return; }
  if (id === 'start') { newRun(G.difficulty); return; }
  if (id === 'daily') { dailyRun(); return; }
  if (id === 'endless') { endlessRun(); return; }
  if (id === 'codex') { G.screen = 'codex'; G.codexTab = 0; unlock('codex'); return; }
  if (id === 'codex-back') { G.screen = 'title'; return; }
  if (id.startsWith('codex')) { G.codexTab = parseInt(id.slice(5), 10); return; }
  if (id === 'continue') {
    const save = store.get('save', null);
    if (save) {
      G.difficulty = save.difficulty ?? 1;
      G.heroes = padHeroes(save.heroes); // v1 saves had five heroes
      G.score = save.score || 0;
      G.relics = Array.isArray(save.relics) ? save.relics : [];
      G.kills = 0; G.skillsUsed = 0; G.healed = 0; G.falls = 0; G.turnsTotal = 0;
      G.flanks = 0; G.poisons = 0; G.villages = 0;
      startChapter(Math.min(save.chapter, CHAPTERS.length - 1));
    }
    return;
  }
  if (id === 'next') { offerRelics(); return; }
  if (id.startsWith('relic')) { pickRelic(parseInt(id.slice(5), 10)); return; }
  if (id === 'again') { G.screen = 'title'; return; }
  if (id === 'endturn') { endTurn(); return; }
  if (id === 'menu-attack') { G.mode = 'attack'; G.targets = targetsInRange(G.selected, false); return; }
  if (id === 'menu-skill') {
    if (['cleric', 'paladin', 'skald', 'runeknight'].includes(G.selected.cls)) {
      const sel = G.selected; useSkill(sel, null);
      G.queue.push({ t: 0.5, fn: () => endUnit(sel) });
      G.mode = 'idle'; G.selected = null;
    } else { G.mode = 'skill'; G.targets = targetsInRange(G.selected, true); }
    return;
  }
  if (id === 'menu-wait') {
    const sel = G.selected; G.mode = 'idle';
    visitVillage(sel);
    endUnit(sel);
    return;
  }
}

cv.addEventListener('pointermove', e => {
  const b = buttonAt(e);
  G.hoverBtn = b ? b.id : null;
  G.hover = G.screen === 'battle' ? tileFromEvent(e) : null;
  if (G.hover) G.cursor = G.hover;
});
cv.addEventListener('pointerdown', e => {
  if (G.dialogue.length && G.dialogueIdx < G.dialogue.length) {
    G.dialogueIdx++; sfx.select(); return;
  }
  const b = buttonAt(e);
  if (b) { pressButton(b.id); return; }
  if (G.screen === 'battle') {
    const t = tileFromEvent(e);
    if (t) { G.cursor = t; clickTile(t); }
  }
});
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'm') { toast(sfx.toggleMute() ? '🔇 Sound off' : '🔊 Sound on'); return; }
  if (G.dialogue.length && G.dialogueIdx < G.dialogue.length && (k === 'enter' || k === ' ')) {
    G.dialogueIdx++; e.preventDefault(); return;
  }
  if (G.screen === 'codex' && k === 'escape') { G.screen = 'title'; return; }
  if (G.screen === 'title' && (k === 'enter' || k === ' ')) { newRun(G.difficulty); return; }
  if (G.screen === 'clear' && k === 'enter') { offerRelics(); return; }
  if (G.screen === 'relic' && ['1', '2', '3'].includes(k)) { pickRelic(parseInt(k, 10) - 1); return; }
  if (G.screen === 'end' && k === 'enter') { G.screen = 'title'; return; }
  if (G.screen !== 'battle') return;
  const dirs = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
  if (dirs[k]) {
    G.cursor = { x: clamp(G.cursor.x + dirs[k][0], 0, mapW() - 1), y: clamp(G.cursor.y + dirs[k][1], 0, mapH() - 1) };
    G.hover = G.cursor; e.preventDefault();
  } else if (k === 'enter' || k === ' ') { clickTile(G.cursor); e.preventDefault(); }
  else if (k === 'escape') cancelSelection();
  else if (k === 'e') endTurn();
  else if (k === 'tab') {
    const ready = alive('player').filter(u => !u.acted);
    if (ready.length) { const u = ready[0]; G.cursor = { x: u.x, y: u.y }; selectUnit(u); }
    e.preventDefault();
  } else if (k === '1' && G.mode === 'menu') pressButton('menu-attack');
  else if (k === '2' && G.mode === 'menu') pressButton('menu-skill');
  else if (k === '3' && G.mode === 'menu') pressButton('menu-wait');
});

// ---------- update loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  G.time += dt;
  if (G.bannerT > 0) G.bannerT -= dt;
  if (G.toastT > 0) G.toastT -= dt;
  G.shake *= Math.pow(0.001, dt); if (G.shake < 0.1) G.shake = 0;
  for (const u of G.units) { if (u.flash > 0) u.flash -= dt * 2.4; if (u.lunge > 0) u.lunge -= dt * 3.2; }
  floaters = floaters.filter(f => (f.t += dt) < 1.35);
  G.projectiles = G.projectiles.filter(p => (p.t += dt * 3.4) < 1);
  G.slashes = G.slashes.filter(s => (s.t += dt) < 0.45);
  particles = particles.filter(p => {
    p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 3.2 * dt;
    return p.t < p.life;
  });
  if (G.anim) {
    const a = G.anim;
    a.t += dt * 5.2;
    while (a.t >= 1 && a.i < a.path.length - 1) { a.i++; a.t -= 1; }
    const cur = a.path[a.i], nxt = a.path[Math.min(a.i + 1, a.path.length - 1)];
    a.u.px = cur.x + (nxt.x - cur.x) * Math.min(1, a.t);
    a.u.py = cur.y + (nxt.y - cur.y) * Math.min(1, a.t);
    if (a.i >= a.path.length - 1) {
      a.u.px = a.u.x; a.u.py = a.u.y;
      const done = a.done; G.anim = null;
      if (done) done();
    }
  } else if (G.queue.length) {
    G.queue[0].t -= dt;
    if (G.queue[0].t <= 0) { const q = G.queue.shift(); q.fn(); }
  }
  buttons = buttons.filter(b => b.id.startsWith('menu-'));
  if (G.screen === 'title') drawTitle();
  else if (G.screen === 'battle') drawBattle();
  else if (G.screen === 'clear') drawClear();
  else if (G.screen === 'relic') drawRelic();
  else if (G.screen === 'codex') drawCodex();
  else if (G.screen === 'end') drawEnd();
  if (G.screen === 'battle') drawDialogue();
  drawToast();
  requestAnimationFrame(frame);
}

// ---------- screenshot staging ----------
function stageShot() {
  G.heroes = freshHeroes();
  if (SHOT === 'start') { store.set('save', null); G.screen = 'title'; return; }
  if (SHOT === 'play') {
    // Chapter IX frost lake: ten heroes, ice, frostwitches, inspired banner
    G.difficulty = 1; G.score = 8940; G.kills = 71;
    G.relics = ['ember-sigil', 'hawk-eye', 'phoenix', 'storm-banner'];
    G.heroes.forEach(h => { h.level = 5; h.bonusHp = 18; h.bonusAtk = 6; h.bonusDef = 3; h.promoted = true; });
    startChapter(8);
    G.turn = 4;
    const pos = [[5, 5], [3, 6], [7, 6], [5, 7], [8, 5], [4, 4], [6, 5], [2, 6], [9, 6], [6, 4]];
    alive('player').forEach((u, i) => { u.x = u.px = pos[i][0]; u.y = u.py = pos[i][1]; });
    const foes = alive('enemy');
    foes[0].hp = 34; foes[5].hp = 22; foes[1].hp = 12;
    alive('player')[0].hp = 38; alive('player')[5].hp = 21;
    alive('player').forEach(u => { u.inspired = 2; });
    G.log = [];
    log('Objective: fell the boss.');
    log('Sigrid sings the War Song — the banner surges!');
    log('Torvald unleashes Rune Nova on 2 foes!');
    G.bannerT = 0; G.toastT = 0; G.combo = 2;
    G.selected = null; G.mode = 'idle';
    G.hover = { x: 5, y: 1 }; G.cursor = G.hover;
    floater(5, 0.4, 'CRIT -19', '#ffb02e', true);
    burst(5, 1, '#9ad1e8', 22, 2.2);
    G.projectiles.push({ x: 7, y: 5.6, tx: 5, ty: 0.6, t: 0.45, col: '#c99aff', magic: true });
    return;
  }
  if (SHOT === 'codex') { G.screen = 'codex'; G.codexTab = 0; return; }
  if (SHOT === 'deep') {
    // Final chapter: ten heroes against the enraged Warlord, dialogue shown
    G.difficulty = 1; G.score = 12480; G.kills = 108;
    G.relics = ['ember-sigil', 'ironwood', 'swift-boots', 'vamp-fang', 'war-drum', 'ember-crown'];
    G.heroes.forEach(h => { h.level = 6; h.bonusHp = 21; h.bonusAtk = 7; h.bonusDef = 3; h.promoted = true; });
    startChapter(10);
    G.turn = 5;
    const pos = [[5, 4], [3, 5], [7, 5], [5, 6], [8, 4], [4, 4], [6, 5], [2, 6], [9, 6], [6, 4]];
    alive('player').forEach((u, i) => { u.x = u.px = pos[i][0]; u.y = u.py = pos[i][1]; });
    const boss = alive('enemy').find(u => u.boss);
    boss.hp = 37; boss.enraged = true;
    alive('player')[0].hp = 40; alive('player')[4].hp = 24; alive('player')[5].hp = 26;
    alive('player').forEach(u => { u.inspired = 1; });
    alive('enemy')[10].poison = 2;
    G.log = [];
    log('Objective: fell the boss.');
    log('Vharok is enraged! ATK +3');
    log('Sigrid sings — the banner surges!');
    G.bannerT = 0; G.toastT = 0;
    selectUnit(alive('player')[2]);
    G.hover = { x: 5, y: 0 }; G.cursor = G.hover;
    floater(5, -0.4, '-15', '#ff6b5e', true);
    burst(5, 0, '#ffb02e', 22, 2.4);
    G.dialogue = chapterDialogue(10); G.dialogueIdx = 1;
    return;
  }
  if (SHOT === 'end') {
    G.score = 16920; G.kills = 118; G.turnsTotal = 74; G.falls = 2;
    G.skillsUsed = 26; G.healed = 212; G.flanks = 16; G.villages = 4;
    G.relics = ['ember-sigil', 'hawk-eye', 'phoenix', 'swift-boots', 'vamp-fang', 'war-drum', 'greedy-ledger', 'storm-banner', 'ember-crown'];
    G.report = [
      'Final Chapter cleared in 8 turns (+1240)',
      'Odile felled Vharok, the Ash Warlord (BOSS) in Final Chapter',
      'Side objective complete: Side: finish at or under par',
      'Chapter X cleared in 9 turns (+980)',
      'Nyx felled The Dread Lord (BOSS) in Chapter X',
    ];
    bestScore = Math.max(bestScore, G.score);
    G.screen = 'end'; G.result = { win: true, grade: 'S' };
    return;
  }
  G.screen = 'title';
}
stageShot();
requestAnimationFrame(frame);

// Test hook: lets the playtest harness drive a full campaign headlessly.
window.__ashen = {
  G, newRun, dailyRun, endlessRun, setupWave, startChapter, endTurn, alive,
  reachable, targetsInRange, forecast, doAttack, useSkill, clickTile,
  selectUnit, pressButton, pickRelic, offerRelics, checkEnd, chapterClear,
  pathTo, dist, sideMet, sideText,
};
