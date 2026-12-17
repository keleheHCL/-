/* ============================================================
   实体工厂：玩家、行人、警员、路线采样、WebAudio 合成音效
   （全部用代码生成，不加载任何外部资源）
   ============================================================ */

const view = { w: 1280, h: 720, dpr: 1 };
const cam = { x: 1000, y: 1000, zoom: 1.15 };

const game = {
  state: 'menu',            // menu | playing | paused | over
  time: 0,                  // 本局模拟时间（暂停时不走）
  animTime: 0,              // 环境动画时间（霓虹呼吸、警灯闪烁、菜单镜头）
  player: null,
  npcs: [],
  cops: [],
  particles: [],
  cash: 0,
  shownCash: 0,
  robs: 0,
  stars: 0,
  maxStars: 0,
  attackCd: 0,
  hideTimer: 0,
  inHideout: false,
  activeHideout: null,
  promptTarget: null,
  promptEmpty: null,
  promptKey: '',
  nextCopId: 1,
  nextNpcId: 1,
  policeRespawn: 0,
  shake: 0,
  shakeMag: 0,
  danger: 0,
  flowPlayerKey: '',
  muted: false,
  arrestingCop: null,
};

/* ---------------- 路线（折线）采样 ---------------- */
function makeRoute(points, closed = true) {
  const pts = points.map(p => Array.isArray(p) ? { x: p[0], y: p[1] } : { x: p.x, y: p.y });
  const cum = [0];
  let total = 0;
  const segCount = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < segCount; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    cum.push(total);
  }
  return { points: pts, closed, cum, total, segCount };
}
function sampleRoute(route, s) {
  let d = route.closed ? ((s % route.total) + route.total) % route.total : clamp(s, 0, route.total);
  let i = 0;
  while (i < route.segCount - 1 && route.cum[i + 1] < d) i++;
  const a = route.points[i], b = route.points[(i + 1) % route.points.length];
  const segLen = route.cum[i + 1] - route.cum[i];
  const t = segLen > 0 ? (d - route.cum[i]) / segLen : 0;
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), angle: Math.atan2(b.y - a.y, b.x - a.x) };
}
function wrapRouteS(s, route) {
  return ((s % route.total) + route.total) % route.total;
}

/* 行人环走的街区：内圈 3×3 个街区（它们的四周都是主干道） */
const RING_BLOCKS = [[1, 1], [1, 2], [1, 3], [2, 1], [2, 2], [2, 3], [3, 1], [3, 2], [3, 3]];
const NPC_ROUTES = RING_BLOCKS.map(([r, c]) => {
  const b = blockAt(r, c);
  const off = 16; // 贴着街区外沿、在道路最边上走（像人在路边溜达）
  return makeRoute([[b.x0 - off, b.y0 - off], [b.x1 + off, b.y0 - off], [b.x1 + off, b.y1 + off], [b.x0 - off, b.y1 + off]], true);
});

/* 0 星时巡逻警的固定大环线（全部位于道路中心线） */
const PATROL_ROUTES = [
  makeRoute([[770, 1190], [1610, 1190], [1610, 1610], [770, 1610]], true),
  makeRoute([[1190, 770], [1610, 770], [1610, 1190], [1190, 1190]], true),
];

/* ---------------- 玩家 / 行人工厂 ---------------- */
function makePlayer() {
  return {
    x: PLAYER_START.x, y: PLAYER_START.y, vx: 0, vy: 0, angle: 0,
    walkPhase: 0, moving: false, attackAnim: 0, dustTimer: 0,
    look: PLAYER_LOOK, scale: 1.22, radius: PLAYER_RADIUS,
  };
}

function randomWallet() {
  return 20 + Math.floor(Math.random() * 25) * 5; // $20 ~ $140，逢五
}

function buildNpc(rng, routeIndex, s, dir, speedOverride) {
  const route = NPC_ROUTES[routeIndex];
  const hat = rng() < 0.36;
  const look = {
    body: NPC_CLOTHES[Math.floor(rng() * NPC_CLOTHES.length)],
    bodyDark: '#2a2c40',
    skin: NPC_SKIN[Math.floor(rng() * NPC_SKIN.length)],
    hair: NPC_HAIR[Math.floor(rng() * NPC_HAIR.length)],
    hat,
    hatColor: hat ? NPC_HATS[Math.floor(rng() * NPC_HATS.length)] : null,
    pack: rng() < 0.28,
    packColor: rng() < 0.5 ? '#3a4763' : '#6a4b56',
    stripe: rng() < 0.35,
    badge: false,
  };
  const p = sampleRoute(route, s);
  const speed = speedOverride || (46 + Math.floor(rng() * 25));
  const dirAngle = dir > 0 ? p.angle : p.angle + Math.PI;
  const n = {
    id: 0, routeIndex, route, s: wrapRouteS(s, route), dir, speed,
    x: p.x, y: p.y, angle: dirAngle, moving: true, walkPhase: rng() * TAU,
    look, scale: 0.96 + rng() * 0.18,
    money: randomWallet(), refill: 0, panic: 0, bubble: 0, bubbleType: '',
  };
  return n;
}

function createNpcs() {
  const rng = mulberry32(0x0BADC0DE);
  const npcs = [];
  for (let ri = 0; ri < NPC_ROUTES.length; ri++) {
    const route = NPC_ROUTES[ri];
    for (let k = 0; k < 2; k++) {
      let s, dir, speed = 0;
      if (ri === 0 && k === 0) {
        // 开局站在玩家右上方的路边，让玩家一上来就看见「可以抢」的提示
        s = 348 + 348 + (734 - 605);
        dir = 1;
        speed = 46;
      } else if (ri === 0 && k === 1) {
        s = (348 + 348 + (734 - 605) + route.total * 0.46);
        dir = -1;
      } else {
        s = ((ri * 0.371 + k * 0.507 + rng() * 0.13) % 1) * route.total;
        dir = rng() < 0.5 ? 1 : -1;
      }
      const npc = buildNpc(rng, ri, s, dir, speed || undefined);
      npc.id = game.nextNpcId++;
      npcs.push(npc);
    }
  }
  return npcs;
}

/* ---------------- 警员工厂 ---------------- */
function createCop(x, y, status, extras = {}) {
  const seed = (x * 0.0137 + y * 0.0271 + game.nextCopId * 1.71) % TAU;
  const cop = {
    id: game.nextCopId++,
    x, y, angle: extras.angle ?? 0, status,
    tx: null, ty: null, direct: false, stuckT: 0,
    route: extras.route || null, s: extras.s || 0, dir: extras.dir || 1,
    fade: 1, retreatT: 0,
    speedMul: 0.96 + ((game.nextCopId * 7) % 5) * 0.02,
    seed, look: COP_LOOK, scale: 1.16, walkPhase: (game.nextCopId * 1.9) % TAU,
  };
  if (cop.route) {
    const p = sampleRoute(cop.route, cop.s);
    cop.x = p.x; cop.y = p.y; cop.angle = cop.dir > 0 ? p.angle : p.angle + Math.PI;
  }
  return cop;
}

/* 候选刷警点：沿八条主干道中心线、离路口一段距离处取点，方便让追兵从远处赶来 */
const SPAWN_POINTS = (() => {
  const pts = [];
  for (const rx of ROADS) {
    for (let y = 70; y <= 1930; y += 62) {
      let nearCross = false;
      for (const ry of ROADS) if (Math.abs(y - ry) < 100) nearCross = true;
      if (nearCross) continue;
      pts.push({ x: rx, y });
    }
  }
  for (const ry of ROADS) {
    for (let x = 70; x <= 1930; x += 62) {
      let nearCross = false;
      for (const rx of ROADS) if (Math.abs(x - rx) < 100) nearCross = true;
      if (nearCross) continue;
      pts.push({ x, y: ry });
    }
  }
  return pts.filter(p => !hitsObstacle(p.x, p.y, 16));
})();

const PATROL_SPAWN_FRACTIONS = [0.05, 0.42, 0.74, 0.91];

function spawnChaser() {
  const p = game.player;
  let candidates = [];
  for (const q of SPAWN_POINTS) {
    const d2 = dist2(q.x, q.y, p.x, p.y);
    if (d2 < 560 * 560) continue;
    let crowded = false;
    for (const c of game.cops) {
      if (c.status !== 'retreat' && dist2(q.x, q.y, c.x, c.y) < 46 * 46) { crowded = true; break; }
    }
    if (crowded) continue;
    candidates.push({ q, d2 });
  }
  if (candidates.length === 0) {
    // 玩家把警力引到地图中间时退而求其次：选离得最远的候选点
    let far = SPAWN_POINTS[0], farD = -1;
    for (const q of SPAWN_POINTS) {
      const d = dist2(q.x, q.y, p.x, p.y);
      if (d > farD) { farD = d; far = q; }
    }
    candidates.push({ q: far, d2: farD });
  }
  const pick = candidates[Math.floor(Math.random() * candidates.length)].q;
  const ang = Math.atan2(p.y - pick.y, p.x - pick.x) + (Math.random() - 0.5) * 0.8;
  const cop = createCop(pick.x, pick.y, 'chase', { angle: ang });
  // 增援落点的小红蓝闪光
  spawnSpawnRing(pick.x, pick.y);
  return cop;
}

function spawnPatrol(index) {
  const route = PATROL_ROUTES[index % PATROL_ROUTES.length];
  const p = game.player;
  let bestS = 0, bestD = -1;
  for (const f of PATROL_SPAWN_FRACTIONS) {
    const s = f * route.total;
    const sp = sampleRoute(route, s);
    const d = dist2(sp.x, sp.y, p.x, p.y);
    if (d > bestD) { bestD = d; bestS = s; }
  }
  return createCop(0, 0, 'patrol', { route, s: bestS, dir: index % 2 === 0 ? 1 : -1 });
}

/* ---------------- WebAudio 轻量合成音效（无外部音频） ---------------- */
const Sound = (() => {
  let ac = null;
  let muted = false;

  function ensure() {
    if (ac) {
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
    } catch (err) {
      ac = null;
    }
    return ac;
  }

  function tone(freq, opts = {}) {
    if (muted) return;
    const a = ensure();
    if (!a) return;
    try {
      const { end = freq, dur = 0.12, type = 'sine', vol = 0.05, delay = 0 } = opts;
      const t0 = a.currentTime + delay;
      const osc = a.createOscillator();
      const gain = a.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (end !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), t0 + dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + Math.min(0.018, dur * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(gain); gain.connect(a.destination);
      osc.start(t0); osc.stop(t0 + dur + 0.04);
    } catch (err) { /* 音效失败不影响游戏 */ }
  }

  return {
    ensure,
    setMuted(v) { muted = !!v; if (!muted) ensure(); },
    isMuted() { return muted; },
    ui() { tone(720, { end: 920, dur: 0.07, type: 'triangle', vol: 0.035 }); },
    start() {
      tone(392, { dur: 0.1, type: 'triangle', vol: 0.045 });
      tone(523.25, { dur: 0.12, type: 'triangle', vol: 0.045, delay: 0.08 });
      tone(783.99, { dur: 0.16, type: 'triangle', vol: 0.04, delay: 0.16 });
    },
    loot() {
      tone(660, { end: 920, dur: 0.085, type: 'triangle', vol: 0.055 });
      tone(990, { end: 1320, dur: 0.12, type: 'triangle', vol: 0.042, delay: 0.065 });
    },
    swing() { tone(240, { end: 110, dur: 0.09, type: 'sine', vol: 0.032 }); },
    empty() { tone(250, { end: 170, dur: 0.11, type: 'sine', vol: 0.03 }); },
    starUp(level) {
      const base = 150 + level * 14;
      tone(base, { end: base * 1.5, dur: 0.14, type: 'sawtooth', vol: 0.026 });
      tone(560 + level * 38, { dur: 0.1, type: 'square', vol: 0.017, delay: 0.08 });
      tone(690 + level * 42, { dur: 0.13, type: 'square', vol: 0.014, delay: 0.17 });
    },
    starDown() {
      tone(760, { end: 540, dur: 0.14, type: 'sine', vol: 0.045 });
      tone(540, { end: 400, dur: 0.14, type: 'sine', vol: 0.032, delay: 0.11 });
    },
    escape() {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, { dur: 0.17, type: 'sine', vol: 0.046, delay: i * 0.085 }));
    },
    arrest() {
      [493.88, 392, 329.63, 246.94].forEach((f, i) => tone(f, { dur: 0.17, type: 'triangle', vol: 0.06, delay: i * 0.115 }));
      // 两短一长的警笛
      tone(650, { end: 960, dur: 0.24, type: 'sawtooth', vol: 0.022, delay: 0.06 });
      tone(960, { end: 650, dur: 0.24, type: 'sawtooth', vol: 0.022, delay: 0.32 });
      tone(650, { end: 960, dur: 0.24, type: 'sawtooth', vol: 0.02, delay: 0.58 });
    },
  };
})();
