// Ashen Banner — a complete turn-based tactics campaign in one canvas.
// Simulation state lives here; rendering reads it. No assets, no network.
import { TERRAIN, CLASSES, HEROES, CHAPTERS, ACHIEVEMENTS, RIVALS } from './data.js';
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
  screen: 'title', difficulty: 1, // 0 story 1 banner 2 ashen
  chapter: 0, turn: 1, phase: 'player',
  units: [], selected: null, mode: 'idle', // idle|move|menu|attack|skill
  reach: new Map(), targets: [], cursor: { x: 5, y: 7 }, hover: null,
  heroes: [], score: 0, kills: 0, skillsUsed: 0, healed: 0, falls: 0, turnsTotal: 0,
  banner: '', bannerT: 0, log: [], shake: 0, time: 0,
  anim: null, queue: [], waitT: 0, movedTiles: 0, chapterFalls: 0,
  result: null, toast: '', toastT: 0,
};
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
  return HEROES.map(h => ({ cls: h.cls, name: h.name, level: 1, xp: 0, bonusHp: 0, bonusAtk: 0, bonusDef: 0 }));
}

function makeUnit(cls, name, side, x, y, heroIdx = -1) {
  const c = CLASSES[cls];
  const hero = heroIdx >= 0 ? G.heroes[heroIdx] : null;
  const diffHp = side === 'enemy' ? [0.8, 1, 1.2][G.difficulty] : 1;
  const diffAtk = side === 'enemy' ? [-2, 0, 2][G.difficulty] : 0;
  const maxHp = Math.round((c.hp + (hero ? hero.bonusHp : 0)) * diffHp);
  return {
    cls, name, side, x, y, px: x, py: y, heroIdx,
    hp: maxHp, maxHp,
    atk: c.atk + diffAtk + (hero ? hero.bonusAtk : 0),
    def: c.def + (hero ? hero.bonusDef : 0),
    spd: c.spd, mov: c.mov, range: c.range, col: c.col, icon: c.icon,
    label: c.label, skill: c.skill, skillDesc: c.skillDesc, cdMax: c.cd || 0, cd: 0,
    healer: !!c.healer, boss: !!c.boss,
    acted: false, moved: false, stunned: 0, flash: 0, lunge: 0, dead: false, bob: rnd() * 6.28,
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

function startChapter(idx) {
  G.chapter = idx; G.turn = 1; G.phase = 'player'; G.chapterFalls = 0;
  G.selected = null; G.mode = 'idle'; G.queue = []; G.anim = null;
  const ch = chapter();
  G.units = ch.spawns.map((s, i) => makeUnit(G.heroes[i].cls, G.heroes[i].name, 'player', s[0], s[1], i));
  for (const e of ch.enemies) G.units.push(makeUnit(e[0], e[3] || CLASSES[e[0]].label, 'enemy', e[1], e[2]));
  G.screen = 'battle';
  banner(ch.title);
  log(ch.intro);
  say(ch.title + '. ' + ch.intro);
  store.set('save', { chapter: idx, heroes: G.heroes, score: G.score, difficulty: G.difficulty });
}

function newRun(diff) {
  G.difficulty = diff; G.heroes = freshHeroes();
  G.score = 0; G.kills = 0; G.skillsUsed = 0; G.healed = 0; G.falls = 0; G.turnsTotal = 0;
  startChapter(0);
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

function attackTiles(u, fromX = u.x, fromY = u.y) {
  const tiles = [];
  for (let x = 0; x < mapW(); x++) for (let y = 0; y < mapH(); y++) {
    const d = Math.abs(x - fromX) + Math.abs(y - fromY);
    if (d >= u.range[0] && d <= u.range[1]) tiles.push({ x, y });
  }
  return tiles;
}

function targetsInRange(u, skillMode = false) {
  const wantSide = u.healer && !skillMode ? 'player' : (u.side === 'player' ? 'enemy' : 'player');
  return G.units.filter(t => !t.dead && t.side === wantSide && t !== u &&
    dist(u, t) >= u.range[0] && dist(u, t) <= u.range[1] &&
    !(u.healer && !skillMode && t.hp >= t.maxHp));
}

// ---------- combat ----------
function forecast(att, def, skillMode = false) {
  const t = terrainAt(def.x, def.y);
  const terrDef = skillMode && att.cls === 'mage' ? 0 : (t ? t.def : 0);
  let dmg = Math.max(1, att.atk - def.def - terrDef);
  if (skillMode && att.cls === 'mage') dmg += 6;
  if (skillMode && att.cls === 'lancer') dmg += G.movedTiles * 2;
  if (skillMode && att.cls === 'knight') dmg += 2;
  const hit = clamp(92 - (t ? t.avo : 0) - Math.max(0, def.spd - att.spd) * 2, 45, 100);
  const crit = clamp(5 + (att.spd - def.spd) * 2, 2, 30);
  const canCounter = !def.healer && dist(att, def) >= def.range[0] && dist(att, def) <= def.range[1];
  const counter = canCounter ? Math.max(1, def.atk - att.def - (terrainAt(att.x, att.y)?.def || 0)) : 0;
  return { dmg, hit, crit, counter, canCounter };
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
  h.xp += amt;
  while (h.xp >= 100) {
    h.xp -= 100; h.level++;
    h.bonusHp += 3; h.bonusAtk += 1; if (h.level % 2 === 0) h.bonusDef += 1;
    u.maxHp += 3; u.hp += 3; u.atk += 1;
    floater(u.x, u.y - 0.6, 'LEVEL UP!', '#ffd94a', true);
    burst(u.x, u.y, '#ffd94a', 22, 2);
    sfx.level(); log(u.name + ' reached level ' + h.level + '!');
  }
}

function dealDamage(att, def, skillMode = false) {
  const f = forecast(att, def, skillMode);
  att.lunge = 1; att.lungeDir = { x: Math.sign(def.x - att.x), y: Math.sign(def.y - att.y) };
  if (rnd() * 100 > f.hit) {
    floater(def.x, def.y - 0.5, 'MISS', '#cfd6e4'); sfx.miss();
    log(att.name + ' missed ' + def.name + '.');
    return false;
  }
  const crit = rnd() * 100 < f.crit;
  const dmg = crit ? Math.round(f.dmg * 1.7) : f.dmg;
  def.hp -= dmg; def.flash = 1;
  floater(def.x, def.y - 0.5, (crit ? 'CRIT ' : '') + '-' + dmg, crit ? '#ffb02e' : '#ff6b5e', crit);
  burst(def.x, def.y, crit ? '#ffb02e' : '#e8e0d0', crit ? 26 : 14);
  G.shake = Math.max(G.shake, crit ? 7 : 3.5);
  if (crit) { sfx.crit(); if (att.side === 'player') unlock('crit'); } else sfx.hit();
  log(att.name + ' hits ' + def.name + ' for ' + dmg + (crit ? ' (critical!)' : '') + '.');
  if (skillMode && att.cls === 'knight' && def.hp > 0) { def.stunned = 1; floater(def.x, def.y - 1, 'STUNNED', '#9ad1ff'); }
  if (def.hp <= 0) killUnit(att, def);
  else gainXp(att, 12);
  return true;
}

function killUnit(att, def) {
  def.hp = 0; def.dead = true; def.flash = 1;
  burst(def.x, def.y, def.col, 30, 3);
  floater(def.x, def.y - 0.7, 'FALLEN', '#ffffff', true);
  sfx.death();
  log(def.name + ' has fallen!');
  if (def.side === 'enemy') {
    G.kills++; G.score += def.boss ? 500 : 60;
    gainXp(att, 34);
    if (def.boss) unlock('boss');
  } else {
    G.falls++; G.chapterFalls++; G.score = Math.max(0, G.score - 120);
  }
}

function healUnit(healer, target, amt) {
  const real = Math.min(amt, target.maxHp - target.hp);
  target.hp += real;
  floater(target.x, target.y - 0.5, '+' + real, '#7fe08a');
  burst(target.x, target.y, '#7fe08a', 14, 1.6);
  sfx.heal();
  if (healer.side === 'player') { G.healed += real; if (G.healed >= 40) unlock('medic'); gainXp(healer, 14); }
  log(healer.name + ' heals ' + target.name + ' for ' + real + '.');
}

function doAttack(att, def, skillMode = false) {
  if (att.healer && !skillMode) { healUnit(att, def, 10 + Math.floor(att.atk / 2)); return; }
  const hit = dealDamage(att, def, skillMode);
  if (skillMode && att.cls === 'archer') {
    for (const t of G.units.filter(u => !u.dead && u.side === 'enemy' && u !== def && dist(u, def) === 1)) {
      dealDamage(att, t, false);
    }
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
  if (u.side === 'player') { G.skillsUsed++; if (G.skillsUsed >= 5) unlock('skill'); }
  sfx.skill();
  floater(u.x, u.y - 0.8, u.skill.toUpperCase() + '!', '#ffd94a', true);
  if (u.cls === 'cleric') {
    for (const a of alive('player').filter(a => dist(a, u) <= 2)) healUnit(u, a, 12);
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
  if (alive('enemy').length === 0) { chapterClear(); return; }
  if (alive('player').length === 0) {
    G.screen = 'end'; G.result = { win: false };
    sfx.defeat(); store.set('save', null);
  }
}

function chapterClear() {
  const ch = chapter();
  const parBonus = G.turn <= ch.par ? 150 : Math.max(0, 150 - (G.turn - ch.par) * 40);
  const hpBonus = alive('player').reduce((s, u) => s + u.hp, 0) * 2;
  G.score += 200 + parBonus + hpBonus;
  G.turnsTotal += G.turn;
  if (G.chapter === 0) unlock('first-blood');
  if (G.chapterFalls === 0) unlock('flawless');
  if (G.turn <= ch.par) unlock('swift');
  sfx.victory();
  for (const u of alive('player')) burst(u.x, u.y, '#ffd94a', 18, 2.4);
  if (G.chapter >= CHAPTERS.length - 1) {
    const grade = G.score >= 2600 ? 'S' : G.score >= 2100 ? 'A' : G.score >= 1600 ? 'B' : G.score >= 1100 ? 'C' : 'D';
    if (grade === 'S') unlock('legend');
    if (G.score > bestScore) { bestScore = G.score; store.set('best', bestScore); }
    G.screen = 'end'; G.result = { win: true, grade };
    store.set('save', null);
  } else {
    G.screen = 'clear';
    G.result = { parBonus, hpBonus };
  }
}

function startPlayerPhase() {
  G.phase = 'player'; G.turn++;
  for (const u of alive('player')) {
    u.acted = false; u.moved = false;
    if (u.cd > 0) u.cd--;
    const t = terrainAt(u.x, u.y);
    if (t && t.heal && u.hp < u.maxHp) healUnit(u, u, t.heal);
    if (u.stunned > 0) { u.stunned--; u.acted = true; floater(u.x, u.y - 0.6, 'STUNNED', '#9ad1ff'); }
  }
  banner('Turn ' + G.turn + ' — Player Phase');
  checkEnd();
}

function endTurn() {
  if (G.phase !== 'player' || G.screen !== 'battle') return;
  G.selected = null; G.mode = 'idle'; G.phase = 'enemy';
  banner('Enemy Phase');
  for (const u of alive('enemy')) { u.acted = false; if (u.cd > 0) u.cd--; }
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
  // healer AI
  if (u.healer) {
    const hurt = alive('enemy').filter(a => a.hp < a.maxHp * 0.75).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (hurt && dist(u, hurt) <= u.range[1]) {
      healUnit(u, hurt, 10); u.acted = true;
      G.queue.push({ t: 0.55, fn: enemyStep }); return;
    }
  }
  // choose target: reachable tile minimizing distance, prefer weak targets in range
  const reach = reachable(u);
  let best = null;
  for (const tile of reach.values()) {
    for (const p of alive('player')) {
      const d = Math.abs(p.x - tile.x) + Math.abs(p.y - tile.y);
      const inRange = d >= u.range[0] && d <= u.range[1];
      const f = inRange ? forecast(u, p) : null;
      const value = inRange
        ? 1000 + f.dmg * 12 + (f.dmg >= p.hp ? 500 : 0) - f.counter * 4 - tile.cost
        : -d * 20 - tile.cost;
      if (!best || value > best.value) best = { tile, target: p, inRange, value };
    }
  }
  const finish = () => {
    if (best && best.inRange && !best.target.dead) doAttack(u, best.target);
    u.acted = true;
    G.queue.push({ t: 0.6, fn: () => { checkEnd(); if (G.screen === 'battle') enemyStep(); } });
  };
  if (best && (best.tile.x !== u.x || best.tile.y !== u.y)) {
    animateMove(u, pathTo(reach, best.tile.x, best.tile.y), finish);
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
  shadowText('ASHEN BANNER', W / 2, H * 0.15, Math.min(84, W * 0.09), '#ffe9c4');
  text('— TURN-BASED TACTICS —', W / 2, H * 0.15 + Math.min(58, W * 0.06), 17, '#ffb59a', 'center', '700', 'system-ui, sans-serif');
  text('Five heroes. Five chapters. One warlord to fell.', W / 2, H * 0.15 + Math.min(88, W * 0.09), 16, 'rgba(255,240,225,.92)', 'center', '400', 'Georgia, serif');
  // hero chips
  const chipW = Math.min(150, W / 5.6), chipH = 86, totalW = chipW * 5 + 40;
  HEROES.forEach((h, i) => {
    const x = W / 2 - totalW / 2 + i * (chipW + 10), y = H * 0.36;
    const c = CLASSES[h.cls];
    rr(x, y, chipW, chipH, 12); ctx.fillStyle = 'rgba(26,16,38,.78)'; ctx.fill();
    rr(x, y, chipW, chipH, 12); ctx.strokeStyle = c.col; ctx.lineWidth = 2; ctx.stroke();
    drawUnitFigure(x + chipW / 2, y + 34, 17, { cls: h.cls, col: c.col, icon: c.icon, side: 'player', flash: 0, bob: i, acted: false, dead: false, hp: c.hp, maxHp: c.hp, boss: false }, false);
    text(h.name, x + chipW / 2, y + 62, 13.5, '#fff');
    text(c.label + ' · ' + c.skill, x + chipW / 2, y + 78, 10.5, 'rgba(255,235,220,.75)', 'center', '400', 'system-ui, sans-serif');
  });
  const bw = Math.min(340, W * 0.8), bx = W / 2 - bw / 2;
  let by = H * 0.36 + chipH + 26;
  const diffs = [['Story', 'gentler foes'], ['Banner', 'the intended war'], ['Ashen', 'brutal']];
  diffs.forEach((d, i) => {
    const w3 = (bw - 16) / 3, x = bx + i * (w3 + 8);
    buttons.push({ id: 'diff' + i, x, y: by, w: w3, h: 46 });
    rr(x, by, w3, 46, 10);
    ctx.fillStyle = G.difficulty === i ? 'rgba(201,59,59,.92)' : 'rgba(40,26,56,.9)'; ctx.fill();
    rr(x, by, w3, 46, 10); ctx.strokeStyle = G.difficulty === i ? '#ffb59a' : '#7a629c'; ctx.stroke();
    text(d[0], x + w3 / 2, by + 16, 15, '#fff');
    text(d[1], x + w3 / 2, by + 33, 10.5, 'rgba(255,235,220,.8)', 'center', '400', 'system-ui, sans-serif');
  });
  by += 60;
  button('start', bx, by, bw, 58, '⚔  Begin the Campaign', 'Chapter I — The Burned Ford', true);
  const save = store.get('save', null);
  if (save && save.chapter > 0) button('continue', bx, by + 70, bw, 48, 'Continue — Chapter ' + (save.chapter + 1), 'score ' + save.score);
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
  } else if (u.cls === 'mage' || u.cls === 'cultist' || u.cls === 'cleric' || u.cls === 'acolyte') {
    ctx.strokeStyle = '#6e4a2a';
    ctx.beginPath(); ctx.moveTo(wx, r * 0.75); ctx.lineTo(wx + r * 0.12, -r * 0.95); ctx.stroke();
    ctx.fillStyle = u.cls === 'cleric' || u.cls === 'acolyte' ? '#ffe98a' : '#c99aff';
    ctx.save(); ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(wx + r * 0.13, -r * 1.02, r * 0.17, 0, 6.29); ctx.fill(); ctx.restore();
  } else if (u.cls === 'lancer') {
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
    drawUnitFigure(cx + lx, cy + ly - L.tile * 0.08, L.tile * (u.boss ? 0.44 : 0.36), u);
    if (u.stunned > 0) text('💫', cx + L.tile * 0.3, cy - L.tile * 0.48, 15, '#fff');
    if (u.side === 'player' && !u.acted && G.phase === 'player') {
      ctx.fillStyle = '#ffd94a';
      ctx.beginPath(); ctx.arc(cx + L.tile * 0.36, cy - L.tile * 0.42 + Math.sin(G.time * 4 + u.bob) * 2, 4.5, 0, 6.29); ctx.fill();
    }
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
  text(chapter().title, W / 2, 27, Math.min(20, W * 0.024), '#fff');
  text('Turn ' + G.turn + ' / par ' + chapter().par + '   ·   Score ' + G.score + '   ·   Foes ' + alive('enemy').length,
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
      text(f.canCounter ? 'Counter: ' + f.counter + ' dmg' : 'No counterattack', x + w / 2, y + 74, 13, 'rgba(255,235,220,.85)', 'center', '400', 'system-ui, sans-serif');
    }
    y += 104;
  }
  // squad strip
  text('YOUR BANNER', x, y + 8, 12, '#c9a44a', 'left', '800', 'system-ui, sans-serif'); y += 22;
  for (const u of G.units.filter(u => u.side === 'player')) {
    const dead = u.dead;
    rr(x, y, w, 34, 8); ctx.fillStyle = dead ? 'rgba(40,30,40,.6)' : 'rgba(30,19,44,.85)'; ctx.fill();
    ctx.fillStyle = dead ? '#666' : u.col; ctx.beginPath(); ctx.arc(x + 18, y + 17, 9, 0, 6.29); ctx.fill();
    text(u.icon, x + 18, y + 17, 11, '#fff', 'center', '800', 'system-ui, sans-serif');
    text(u.name + (dead ? ' — fallen' : ''), x + 34, y + 17, 13.5, dead ? '#999' : '#fff', 'left', '600', 'system-ui, sans-serif');
    if (!dead) {
      const bw = 74, frac = clamp(u.hp / u.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,.55)'; rr(x + w - bw - 10, y + 12, bw, 9, 4); ctx.fill();
      ctx.fillStyle = frac > 0.5 ? '#62c96a' : frac > 0.25 ? '#e8b84a' : '#e0564a';
      if (frac > 0) { rr(x + w - bw - 10, y + 12, bw * frac, 9, 4); ctx.fill(); }
      if (u.acted) text('done', x + w - bw - 16, y + 17, 11, 'rgba(255,235,220,.6)', 'right', '400', 'system-ui, sans-serif');
    }
    y += 40;
  }
  y += 6;
  if (G.phase === 'player') button('endturn', x, y, w, 50, 'End Turn  (E)', alive('player').filter(u => !u.acted).length + ' heroes ready', true);
  else { rr(x, y, w, 50, 12); ctx.fillStyle = 'rgba(66,26,30,.9)'; ctx.fill(); text('Enemy phase…', x + w / 2, y + 25, 17, '#ffb59a'); }
  y += 62;
  text('BATTLE LOG', x, y + 6, 12, '#c9a44a', 'left', '800', 'system-ui, sans-serif'); y += 20;
  ctx.font = '400 12.5px system-ui, sans-serif';
  for (const line of G.log.slice(0, 5)) { text('· ' + line, x, y + 8, 12.5, 'rgba(255,240,225,.82)', 'left', '400', 'system-ui, sans-serif'); y += 19; }
}

function drawActionMenu(L) {
  const u = G.selected;
  const { cx, cy } = tileXY(L, u.x, u.y);
  const items = [];
  const atkTargets = targetsInRange(u, false);
  items.push({ id: 'menu-attack', label: u.healer ? '✚ Heal' : '⚔ Attack', enabled: atkTargets.length > 0 });
  items.push({ id: 'menu-skill', label: '✦ ' + u.skill + (u.cd > 0 ? ' (' + u.cd + ')' : ''), enabled: u.cd === 0 && (u.cls === 'cleric' || targetsInRange(u, true).length > 0) });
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
    ['Chapter bonus', 200], ['Speed bonus', G.result.parBonus],
    ['Survivor bonus', G.result.hpBonus], ['Total score', G.score],
  ];
  rows.forEach((r, i) => {
    text(r[0], cx + 60, cy + 140 + i * 34, 16, 'rgba(255,240,225,.9)', 'left', '400', 'system-ui, sans-serif');
    text('' + r[1], cx + cw - 60, cy + 140 + i * 34, 16, '#fff', 'right', '800', 'system-ui, sans-serif');
  });
  text(G.heroes.map(h => h.name + ' Lv' + h.level).join('   ·   '), W / 2, cy + 292, 13.5, 'rgba(255,235,220,.85)', 'center', '400', 'system-ui, sans-serif');
  button('next', W / 2 - 170, cy + 312, 340, 52, 'March On — Chapter ' + (G.chapter + 2), CHAPTERS[G.chapter + 1].title.split('—')[1].trim(), true);
}

function drawEnd() {
  drawBackdrop();
  buttons = [];
  const win = G.result && G.result.win;
  shadowText(win ? 'THE BANNER RISES' : 'THE BANNER FALLS', W / 2, H * 0.16, Math.min(62, W * 0.07), win ? '#ffd94a' : '#e0564a');
  text(win ? 'Vharok is felled. The ford, the hollow and the ridge are free.' : 'Your heroes fell in ' + chapter().title + '. The ash keeps its warlord… this time.',
    W / 2, H * 0.16 + 52, 16.5, 'rgba(255,240,225,.94)', 'center', '400', 'Georgia, serif');
  if (win) {
    // grade medal
    const mx = W / 2, my = H * 0.38;
    ctx.save(); ctx.shadowColor = '#ffd94a'; ctx.shadowBlur = 34;
    const g = ctx.createRadialGradient(mx - 16, my - 16, 8, mx, my, 62);
    g.addColorStop(0, '#fff3c4'); g.addColorStop(0.6, '#ffd94a'); g.addColorStop(1, '#c9932a');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(mx, my, 58, 0, 6.29); ctx.fill(); ctx.restore();
    ctx.strokeStyle = '#8a6420'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(mx, my, 58, 0, 6.29); ctx.stroke();
    ctx.beginPath(); ctx.arc(mx, my, 47, 0, 6.29); ctx.stroke();
    shadowText(G.result.grade, mx, my + 2, 64, '#6e4d10');
    text('FINAL SCORE  ' + G.score + '   ·   BEST  ' + bestScore, W / 2, my + 92, 18, '#ffe9c4', 'center', '800', 'system-ui, sans-serif');
    text(G.kills + ' foes felled · ' + G.turnsTotal + ' turns · ' + G.falls + ' heroes fallen · ' + G.skillsUsed + ' skills · ' + G.healed + ' HP healed',
      W / 2, my + 120, 14, 'rgba(255,240,225,.85)', 'center', '400', 'system-ui, sans-serif');
    // ledger
    const rows = [...RIVALS, ['You — Ashen Banner', G.score]].sort((a, b) => b[1] - a[1]);
    const lw = Math.min(440, W * 0.88), lx = W / 2 - lw / 2; let ly = my + 148;
    rr(lx, ly, lw, rows.length * 30 + 44, 14); ctx.fillStyle = 'rgba(26,16,38,.88)'; ctx.fill();
    rr(lx, ly, lw, rows.length * 30 + 44, 14); ctx.strokeStyle = '#c9a44a'; ctx.stroke();
    text('🏆  HALL OF BANNERS', W / 2, ly + 22, 15, '#ffd94a', 'center', '800', 'system-ui, sans-serif');
    rows.forEach((r, i) => {
      const mine = r[0].startsWith('You');
      if (mine) { rr(lx + 8, ly + 38 + i * 30, lw - 16, 27, 8); ctx.fillStyle = 'rgba(201,59,59,.55)'; ctx.fill(); }
      text((i + 1) + '.  ' + r[0], lx + 26, ly + 52 + i * 30, 14.5, mine ? '#fff' : 'rgba(255,240,225,.88)', 'left', mine ? '800' : '400', 'system-ui, sans-serif');
      text('' + r[1], lx + lw - 26, ly + 52 + i * 30, 14.5, mine ? '#ffd94a' : '#fff', 'right', '800', 'system-ui, sans-serif');
    });
    button('again', W / 2 - 170, ly + rows.length * 30 + 62, 340, 52, '⚔  New Campaign', '', true);
  } else {
    text('Score ' + G.score + ' · ' + G.kills + ' foes felled', W / 2, H * 0.42, 18, '#ffe9c4', 'center', '700', 'system-ui, sans-serif');
    button('again', W / 2 - 170, H * 0.5, 340, 56, '⚔  Raise the Banner Again', '', true);
  }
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
      animateMove(sel, path, () => { if (G.screen === 'battle') G.mode = 'menu'; });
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
  if (id === 'continue') {
    const save = store.get('save', null);
    if (save) {
      G.difficulty = save.difficulty ?? 1; G.heroes = save.heroes; G.score = save.score || 0;
      G.kills = 0; G.skillsUsed = 0; G.healed = 0; G.falls = 0; G.turnsTotal = 0;
      startChapter(save.chapter);
    }
    return;
  }
  if (id === 'next') { startChapter(G.chapter + 1); return; }
  if (id === 'again') { G.screen = 'title'; return; }
  if (id === 'endturn') { endTurn(); return; }
  if (id === 'menu-attack') { G.mode = 'attack'; G.targets = targetsInRange(G.selected, false); return; }
  if (id === 'menu-skill') {
    if (G.selected.cls === 'cleric') {
      const sel = G.selected; useSkill(sel, null);
      G.queue.push({ t: 0.5, fn: () => endUnit(sel) });
      G.mode = 'idle'; G.selected = null;
    } else { G.mode = 'skill'; G.targets = targetsInRange(G.selected, true); }
    return;
  }
  if (id === 'menu-wait') { const sel = G.selected; G.mode = 'idle'; endUnit(sel); return; }
}

cv.addEventListener('pointermove', e => {
  const b = buttonAt(e);
  G.hoverBtn = b ? b.id : null;
  G.hover = G.screen === 'battle' ? tileFromEvent(e) : null;
  if (G.hover) G.cursor = G.hover;
});
cv.addEventListener('pointerdown', e => {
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
  if (G.screen === 'title' && (k === 'enter' || k === ' ')) { newRun(G.difficulty); return; }
  if (G.screen === 'clear' && k === 'enter') { startChapter(G.chapter + 1); return; }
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
  else if (G.screen === 'end') drawEnd();
  drawToast();
  requestAnimationFrame(frame);
}

// ---------- screenshot staging ----------
function stageShot() {
  G.heroes = freshHeroes();
  if (SHOT === 'start') { G.screen = 'title'; return; }
  if (SHOT === 'play') {
    G.difficulty = 1; G.score = 640; G.kills = 6;
    startChapter(1);
    G.turn = 3;
    const pos = [[4, 5], [3, 6], [6, 6], [5, 7], [7, 5]];
    alive('player').forEach((u, i) => { u.x = u.px = pos[i][0]; u.y = u.py = pos[i][1]; });
    const foes = alive('enemy');
    foes[0].hp = 9; foes[1].hp = 14; foes[6].hp = 26;
    alive('player')[0].hp = 21;
    log('Wren hits Brigand for 8.');
    log('Odile hits Cultist for 11 (critical!).');
    G.bannerT = 0;
    selectUnit(alive('player')[0]);
    G.hover = { x: 4, y: 3 }; G.cursor = G.hover;
    floater(6, 1.4, 'CRIT -11', '#ffb02e', true);
    burst(6, 2, '#c99aff', 18, 2);
    return;
  }
  if (SHOT === 'deep') {
    G.difficulty = 1; G.score = 1980; G.kills = 31;
    G.heroes.forEach(h => { h.level = 4; h.bonusHp = 9; h.bonusAtk = 3; h.bonusDef = 1; });
    startChapter(4);
    G.turn = 4;
    const pos = [[5, 4], [3, 5], [7, 5], [5, 6], [8, 4]];
    alive('player').forEach((u, i) => { u.x = u.px = pos[i][0]; u.y = u.py = pos[i][1]; });
    const boss = alive('enemy').find(u => u.boss);
    boss.hp = 38;
    alive('player')[0].hp = 24; alive('player')[4].hp = 17;
    log('Vharok, the Ash Warlord, looms over the fort.');
    G.bannerT = 0;
    selectUnit(alive('player')[2]);
    G.hover = { x: 5, y: 0 }; G.cursor = G.hover;
    floater(5, -0.4, '-9', '#ff6b5e', true);
    burst(5, 0, '#ffb02e', 20, 2.4);
    return;
  }
  if (SHOT === 'end') {
    G.score = 2740; G.kills = 41; G.turnsTotal = 31; G.falls = 1; G.skillsUsed = 9; G.healed = 64;
    bestScore = Math.max(bestScore, G.score);
    G.screen = 'end'; G.result = { win: true, grade: 'S' };
    return;
  }
  G.screen = 'title';
}
stageShot();
requestAnimationFrame(frame);

// Test hook: lets the playtest harness drive a full campaign headlessly.
window.__ashen = { G, newRun, startChapter, endTurn, alive, reachable, targetsInRange, doAttack, useSkill, clickTile, selectUnit, pressButton };
