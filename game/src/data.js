// Ashen Banner — campaign data: terrain, unit classes, chapters, achievements.
// Terrain codes in maps: . plain  F forest  H hill  W water  # wall  T fort  B bridge
export const TERRAIN = {
  '.': { name: 'Plain', cost: 1, def: 0, avo: 0, col: '#7fae56', col2: '#6f9c4a' },
  F: { name: 'Forest', cost: 2, def: 1, avo: 20, col: '#4e7d3a', col2: '#40682f' },
  H: { name: 'Hill', cost: 2, def: 1, avo: 10, col: '#a08b57', col2: '#8d7a4a' },
  W: { name: 'River', cost: 99, def: 0, avo: 0, col: '#3d7ea6', col2: '#32708f' },
  '#': { name: 'Wall', cost: 99, def: 0, avo: 0, col: '#6b6f7a', col2: '#585c66' },
  T: { name: 'Fort', cost: 1, def: 2, avo: 15, heal: 4, col: '#b09a6a', col2: '#9a855a' },
  B: { name: 'Bridge', cost: 1, def: 0, avo: 0, col: '#9a7b52', col2: '#866a45' },
  S: { name: 'Ash', cost: 1, def: 0, avo: 0, col: '#8a7f78', col2: '#776c65' },
};

export const CLASSES = {
  knight: { label: 'Knight', icon: '♞', hp: 34, atk: 12, def: 6, spd: 5, mov: 4, range: [1, 1], col: '#4a7fc9', skill: 'Shield Bash', skillDesc: 'Strike + stun 1 turn', cd: 3 },
  archer: { label: 'Archer', icon: '➶', hp: 24, atk: 11, def: 3, spd: 8, mov: 5, range: [2, 2], col: '#58a05c', skill: 'Volley', skillDesc: 'Hit target + neighbours', cd: 3 },
  mage: { label: 'Mage', icon: '✦', hp: 22, atk: 14, def: 2, spd: 6, mov: 4, range: [1, 2], col: '#9a5fc0', skill: 'Meteor', skillDesc: 'Heavy magic, ignores terrain', cd: 4 },
  cleric: { label: 'Cleric', icon: '✚', hp: 25, atk: 8, def: 3, spd: 7, mov: 5, range: [1, 2], col: '#d8b84a', skill: 'Radiance', skillDesc: 'Heal all allies in 2 tiles', cd: 3, healer: true },
  lancer: { label: 'Lancer', icon: '♜', hp: 29, atk: 13, def: 4, spd: 9, mov: 6, range: [1, 1], col: '#c96a4a', skill: 'Charge', skillDesc: '+dmg per tile moved', cd: 3 },
  brigand: { label: 'Brigand', icon: '⚔', hp: 22, atk: 9, def: 3, spd: 6, mov: 5, range: [1, 1], col: '#a03d3d' },
  cultist: { label: 'Cultist', icon: '☾', hp: 18, atk: 11, def: 2, spd: 6, mov: 4, range: [1, 2], col: '#6e3d8f' },
  crossbow: { label: 'Crossbow', icon: '➹', hp: 20, atk: 10, def: 3, spd: 5, mov: 4, range: [2, 3], col: '#8f5a3d' },
  brute: { label: 'Brute', icon: '♟', hp: 34, atk: 12, def: 5, spd: 3, mov: 4, range: [1, 1], col: '#7a4a3d' },
  acolyte: { label: 'Acolyte', icon: '✚', hp: 20, atk: 6, def: 2, spd: 7, mov: 5, range: [1, 2], col: '#b04a6e', healer: true },
  warlord: { label: 'Ash Warlord', icon: '♛', hp: 56, atk: 15, def: 7, spd: 7, mov: 5, range: [1, 2], col: '#5c1f2e', boss: true },
};

export const HEROES = [
  { cls: 'knight', name: 'Ser Brann' },
  { cls: 'archer', name: 'Wren' },
  { cls: 'mage', name: 'Odile' },
  { cls: 'cleric', name: 'Mother Sable' },
  { cls: 'lancer', name: 'Cass' },
];

// Each chapter: map rows (12 wide), player spawns, enemy roster [cls, x, y, name?]
export const CHAPTERS = [
  {
    title: 'Chapter I — The Burned Ford', par: 6,
    intro: 'Brigands hold the ford. Take it back.',
    map: [
      '....FF......',
      '..F....HH...',
      '.....WW..F..',
      '.FF..WW.....',
      '.....BB..H..',
      '..H..WW.....',
      '.....WW.FF..',
      '.F...WW.....',
      '....FF...T..',
    ],
    spawns: [[1, 7], [2, 8], [0, 8], [1, 6], [3, 7]],
    enemies: [
      ['brigand', 7, 4], ['brigand', 8, 6], ['crossbow', 9, 3],
      ['brigand', 6, 2], ['cultist', 10, 5], ['brigand', 10, 8],
    ],
  },
  {
    title: 'Chapter II — Thorns of the Hollow', par: 7,
    intro: 'Cultists nest in the hollow. Burn them out.',
    map: [
      'FF....FF..FF',
      'F..HH....F..',
      '...H..TT....',
      '.FF....##.F.',
      '....FF......',
      '..F....HH.F.',
      '.....FF.....',
      '.HH....FF...',
      '....F....FF.',
    ],
    spawns: [[5, 8], [4, 8], [6, 8], [5, 7], [3, 8]],
    enemies: [
      ['cultist', 6, 2], ['brigand', 4, 3], ['crossbow', 8, 3],
      ['brigand', 7, 5], ['cultist', 3, 5], ['acolyte', 6, 1],
      ['brute', 5, 2], ['brigand', 9, 6],
    ],
  },
  {
    title: 'Chapter III — The Sunken Causeway', par: 7,
    intro: 'One bridge, a wall of spears. Push through.',
    map: [
      'WWWW....WWWW',
      'WW..F..F..WW',
      'W....TT....W',
      'WW..####..WW',
      '.W........W.',
      'WW..F..F..WW',
      'WWW.BBBB.WWW',
      'WW........WW',
      'W..F....F..W',
    ],
    spawns: [[5, 8], [4, 8], [6, 8], [5, 7], [7, 8]],
    enemies: [
      ['brigand', 5, 4], ['brigand', 6, 4], ['crossbow', 4, 2],
      ['crossbow', 7, 2], ['cultist', 5, 1], ['brute', 6, 3],
      ['acolyte', 6, 1], ['brigand', 3, 4], ['brigand', 8, 4],
    ],
  },
  {
    title: 'Chapter IV — Ashfall Ridge', par: 8,
    intro: 'The ridge burns. Hold the high ground.',
    map: [
      'SS..HH..SS..',
      '.S.H..H..S.F',
      '..HH.TT.HH..',
      'F...HH...F..',
      '..S......S..',
      '.F..####..F.',
      '....#..#....',
      '.HH......HH.',
      '....F..F....',
    ],
    spawns: [[5, 8], [4, 8], [6, 8], [5, 7], [3, 7]],
    enemies: [
      ['brute', 5, 3], ['cultist', 4, 2], ['cultist', 7, 2],
      ['crossbow', 2, 3], ['crossbow', 9, 3], ['brigand', 3, 4],
      ['brigand', 8, 4], ['acolyte', 6, 1], ['brute', 6, 3],
      ['brigand', 5, 0],
    ],
  },
  {
    title: 'Final Chapter — The Ash Warlord', par: 9,
    intro: 'End the war. Fell the Warlord.',
    map: [
      'S...TTTT...S',
      '..F.T..T.F..',
      '....####....',
      '.FF......FF.',
      '....HH.HH...',
      '..F......F..',
      '.S..F..F..S.',
      '....F..F....',
      '..F......F..',
    ],
    spawns: [[5, 8], [4, 8], [6, 8], [5, 7], [7, 8]],
    enemies: [
      ['warlord', 5, 0, 'Vharok, the Ash Warlord'], ['brute', 4, 1],
      ['brute', 7, 1], ['cultist', 3, 3], ['cultist', 8, 3],
      ['crossbow', 2, 4], ['crossbow', 9, 4], ['acolyte', 6, 0],
      ['brigand', 4, 4], ['brigand', 7, 4],
    ],
  },
];

export const ACHIEVEMENTS = [
  { id: 'first-blood', name: 'First Blood', desc: 'Win Chapter I' },
  { id: 'flawless', name: 'Flawless Banner', desc: 'Clear a chapter with no falls' },
  { id: 'crit', name: 'Critical Eye', desc: 'Land a critical hit' },
  { id: 'skill', name: 'Banner Arts', desc: 'Use 5 skills in one run' },
  { id: 'medic', name: 'Field Medic', desc: 'Heal 40 HP in one run' },
  { id: 'swift', name: 'Swift Campaign', desc: 'Clear a chapter at or under par' },
  { id: 'boss', name: 'Warlord Slayer', desc: 'Fell Vharok' },
  { id: 'legend', name: 'Legend of the Banner', desc: 'Finish with an S grade' },
];

export const RIVALS = [
  ['General Mira Voss', 2480], ['Captain Ilya Ren', 2210],
  ['The Hollow Saint', 1965], ['Sera of the Ford', 1720],
  ['Old Tam Wick', 1490], ['Pell the Scout', 1215],
];
