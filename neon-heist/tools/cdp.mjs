// 轻量 CDP 控制器：用 Edge 无头模式真实加载游戏、发键盘事件、截图（仅开发测试用）
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// 测试脚本只用到无头 Edge（Windows 默认路径；可用环境变量 EDGE_PATH 覆盖）。
export const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export class Session {
  constructor(wsUrl, proc, profile) {
    this.wsUrl = wsUrl; this.proc = proc; this.profile = profile;
    this.nextId = 1; this.pending = new Map(); this.events = [];
    this.errors = []; this.console = []; this.listeners = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => { this.ws.addEventListener('open', res, { once: true }); this.ws.addEventListener('error', rej, { once: true }); });
    this.ws.addEventListener('message', ev => this.onMessage(ev));
    await this.send('Runtime.enable');
    await this.send('Page.enable');
    await this.send('Log.enable');
  }
  onMessage(ev) {
    let msg; try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id); this.pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      this.errors.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map(a => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ');
      this.console.push({ type: msg.params.type, text });
      if (msg.params.type === 'error') this.errors.push('console.error: ' + text);
    } else if (msg.method === 'Log.entryAdded') {
      const e = msg.params.entry;
      if (e.level === 'error') this.errors.push('log: ' + e.text + ' ' + (e.url || ''));
    }
    const arr = this.listeners.get(msg.method);
    if (arr) { for (const fn of arr.splice(0)) fn(msg.params); }
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  waitEvent(method, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const arr = this.listeners.get(method) || [];
      const timer = setTimeout(() => reject(new Error('timeout waiting ' + method)), timeout);
      arr.push(p => { clearTimeout(timer); resolve(p); });
      this.listeners.set(method, arr);
    });
  }
  async goto(url) {
    const loaded = this.waitEvent('Page.loadEventFired');
    await this.send('Page.navigate', { url });
    await loaded;
    await sleep(350);
  }
  async eval(expression, awaitPromise = true) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error('eval failed: ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text));
    }
    return r.result.value;
  }
  async screenshot(name) {
    const r = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const outDir = path.join(here, '..', 'screenshots', '_test'); fs.mkdirSync(outDir, { recursive: true });
    const file = path.join(outDir, name.endsWith('.png') ? name : name + '.png');
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }
  async viewport(width, height, dpr = 1) {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
    await sleep(250);
  }
  async keyDown(code, key, vk) {
    await this.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
  async keyUp(code, key, vk) {
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
  async press(code, key, vk, holdMs = 40) {
    await this.keyDown(code, key, vk);
    await sleep(holdMs);
    await this.keyUp(code, key, vk);
  }
  async click(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
  async close() {
    try { this.ws.close(); } catch {}
    if (this.proc && this.proc.pid) {
      try { spawnSync('taskkill', ['/PID', String(this.proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
    }
    await sleep(250);
    try { fs.rmSync(this.profile, { recursive: true, force: true }); } catch {}
  }
}

export async function launch({ width = 1440, height = 900, port = 9333, name = 'run' } = {}) {
  const profile = path.join(os.tmpdir(), `neon-heist-cdp-${name}-${Date.now()}`);
  fs.mkdirSync(profile, { recursive: true });
  const proc = spawn(EDGE, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`, '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--disable-features=msEdgeFirstRunExperience', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--force-device-scale-factor=1', 'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  let target = null;
  for (let i = 0; i < 80; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find(t => t.type === 'page');
      if (target) break;
    } catch {}
    await sleep(150);
  }
  if (!target) {
    try { spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
    throw new Error('Edge remote debugging did not start');
  }
  const s = new Session(target.webSocketDebuggerUrl, proc, profile);
  await s.connect();
  return s;
}
