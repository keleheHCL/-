// 多尺寸布局检查与截图
import { launch, sleep } from './cdp.mjs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(here, '..', 'neon-heist.html');
const sizes = [
  { name: '1920x1080', w: 1920, h: 1080, dpr: 1 },
  { name: '1366x768', w: 1366, h: 768, dpr: 1 },
  { name: '1280x720', w: 1280, h: 720, dpr: 1 },
  { name: '1024x768', w: 1024, h: 768, dpr: 1 },
  { name: '820x1180', w: 820, h: 1180, dpr: 1 },
  { name: '390x844', w: 390, h: 844, dpr: 2 },
  { name: '360x740', w: 360, h: 740, dpr: 2 },
];
const s = await launch({ width: 1440, height: 900, port: 9337, name: 'responsive' });
let failures = 0;
try {
  for (const sz of sizes) {
    await s.goto('about:blank');
    await s.goto(pathToFileURL(outPath).href);
    await s.viewport(sz.w, sz.h, sz.dpr);
    await sleep(450);
    const layout = await s.eval(`(() => {
      const q = id => document.getElementById(id);
      const rect = el => { const r = el.getBoundingClientRect(); return { left:+r.left.toFixed(1), top:+r.top.toFixed(1), right:+r.right.toFixed(1), bottom:+r.bottom.toFixed(1), w:+r.width.toFixed(1), h:+r.height.toFixed(1) }; };
      const start = q('startScreen'); const card = start.querySelector('.start-card'); const btn = q('startBtn');
      const before = { card: rect(card), btn: rect(btn), scrollH: start.scrollHeight, clientH: start.clientHeight, docW: document.documentElement.scrollWidth, vw: innerWidth, vh: innerHeight, cols: getComputedStyle(card).gridTemplateColumns };
      btn.scrollIntoView({ block: 'nearest' });
      const afterScroll = { btn: rect(btn), scrollTop: start.scrollTop };
      btn.scrollIntoView({ block: 'start' });
      const bottomShot = rect(card);
      start.scrollTop = start.scrollHeight;
      return before;
    })()`);
    const startShot = await s.screenshot(`40-start-${sz.name}`);
    await s.eval('document.getElementById("startScreen").scrollTop = 0');
    // click start via direct invocation to avoid coordinate issues after scrolling
    await s.eval('document.getElementById("startBtn").click()');
    await sleep(450);
    const hud = await s.eval(`(() => {
      const R = el => { const r = el.getBoundingClientRect(); return { l:+r.left.toFixed(0), t:+r.top.toFixed(0), r:+r.right.toFixed(0), b:+r.bottom.toFixed(0) }; };
      const overlap = (a,b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
      const cash = R(document.querySelector('.cash-card')); const wanted = R(document.getElementById('wantedCard')); const mini = R(document.querySelector('.minimap')); const prompt = R(document.getElementById('prompt')); const ctrl = R(document.querySelector('.controls-hint')); const banner = R(document.getElementById('banner'));
      const cp = getComputedStyle(document.querySelector('.controls-hint')).display;
      const visible = document.getElementById('prompt').classList.contains('visible');
      return { cash, wanted, mini, prompt, ctrl, banner, promptVisible: visible, promptText: document.getElementById('prompt').textContent, overlaps: { cashWanted: overlap(cash,wanted), promptMini: visible && overlap(prompt,mini), ctrlMini: cp!=='none' && overlap(ctrl,mini), ctrlPrompt: cp!=='none' && visible && overlap(ctrl,prompt), cashMini: overlap(cash,mini), wantedMini: overlap(wanted,mini) }, docW: document.documentElement.scrollWidth, vw: innerWidth, zoom: __NEON_HEIST__.snapshot.camera.zoom };
    })()`);
    const playShot = await s.screenshot(`41-play-${sz.name}`);
    // For narrow sizes, also scroll the start overlay to bottom and capture what the user sees
    let startBottomShot = null;
    if (layout.scrollH > layout.clientH + 2) startBottomShot = null;
    const bad = [];
    if (layout.card.right > layout.vw + 0.5 || layout.card.left < -0.5) bad.push('card horizontal overflow');
    if (layout.docW > layout.vw + 1) bad.push('doc horizontal overflow');
    if (!hud.overlaps) bad.push('hud overlap check crashed');
    for (const [k, v] of Object.entries(hud.overlaps)) if (v) bad.push('hud overlap ' + k);
    if (bad.length) failures++;
    console.log(`${bad.length ? 'FAIL' : 'PASS'}  ${sz.name}  startCard=${layout.card.w}x${layout.card.h} fitsH=${layout.scrollH <= layout.clientH} promptVisible=${hud.promptVisible} overlaps=${JSON.stringify(hud.overlaps)} zoom=${hud.zoom} ${bad.join('; ')}`);
    if (bad.length) console.log('   layout=', JSON.stringify(layout), 'hud=', JSON.stringify(hud));
    // save one bottom-scrolled mobile start shot separately
    if (sz.name === '390x844' || sz.name === '1280x720') {
      await s.eval('document.querySelector(".start-wrap").scrollIntoView({block:"end"})');
    }
  }
  // dedicated mobile start screenshots: top & bottom scrolled
  await s.goto('about:blank'); await s.goto(pathToFileURL(outPath).href); await s.viewport(390, 844, 2); await sleep(500);
  await s.screenshot('42-start-mobile-top');
  await s.eval('document.getElementById("startScreen").scrollTop = document.getElementById("startScreen").scrollHeight');
  await sleep(200);
  await s.screenshot('43-start-mobile-bottom');
  console.log('ERRORS:', JSON.stringify(s.errors));
  console.log(failures === 0 ? 'ALL RESPONSIVE CHECKS PASSED' : failures + ' RESPONSIVE CHECKS FAILED');
  if (failures) process.exitCode = 2;
} finally { await s.close(); }
