/**
 * Opt-in local benchmark for the visible Electron app.
 *
 * Requires Vite on 127.0.0.1:5173 and the API on 127.0.0.1:8001.
 * Run: npx electron scripts/benchmark-performance.mjs
 * Creates and deletes an isolated test profile.
 */
import { app, BrowserWindow } from 'electron';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mkdirSync } from 'node:fs';

const api = process.env.PKPS_API_URL ?? 'http://127.0.0.1:8001/api';
const frontend = process.env.PKPS_FRONTEND_URL ?? 'http://127.0.0.1:5173/';
const sampleMs = Number(process.env.PKPS_PERF_SAMPLE_MS ?? 8000);
const width = Number(process.env.PKPS_PERF_WIDTH ?? 2560);
const height = Number(process.env.PKPS_PERF_HEIGHT ?? 1440);

const userData = path.join(tmpdir(), `pkps-perf-${process.pid}`);
mkdirSync(userData, { recursive: true });
app.setPath('userData', userData);
app.on('window-all-closed', () => {});

async function request(method, endpoint, body, profileId) {
  const response = await fetch(api + endpoint, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(profileId ? { 'X-Profile-Id': profileId } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`${method} ${endpoint}: HTTP ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : response.json();
}

async function waitForRenderer(window, expression, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await window.webContents.executeJavaScript(expression)) return;
    await delay(250);
  }
  throw new Error(`Renderer did not reach expected state: ${expression}`);
}

async function measure(window, label) {
  const cpu = [];
  const timer = setInterval(() => {
    const processes = app.getAppMetrics();
    cpu.push({
      total: processes.reduce((sum, process) => sum + process.cpu.percentCPUUsage, 0),
      renderer: processes.filter(process => process.type === 'Tab').reduce((sum, process) => sum + process.cpu.percentCPUUsage, 0),
      gpu: processes.filter(process => process.type === 'GPU').reduce((sum, process) => sum + process.cpu.percentCPUUsage, 0),
    });
  }, 500);

  let frames;
  try {
    frames = await window.webContents.executeJavaScript(`
      new Promise(resolve => {
        const start = performance.now();
        const firstDraw = window.__pkpsPerf.drawCalls;
        const intervals = [];
        let last = start;
        function frame(now) {
          intervals.push(now - last);
          last = now;
          if (now - start >= ${sampleMs}) {
            intervals.sort((a, b) => a - b);
            resolve({
              durationMs: now - start,
              frames: intervals.length,
              p95FrameMs: intervals[Math.floor(intervals.length * 0.95)] ?? 0,
              webglDrawCalls: window.__pkpsPerf.drawCalls - firstDraw,
            });
          } else {
            requestAnimationFrame(frame);
          }
        }
        requestAnimationFrame(frame);
      })
    `);
  } finally {
    clearInterval(timer);
  }

  const average = key => cpu.length
    ? cpu.reduce((sum, sample) => sum + sample[key], 0) / cpu.length
    : 0;
  return {
    label,
    fps: +(frames.frames * 1000 / frames.durationMs).toFixed(1),
    p95FrameMs: +frames.p95FrameMs.toFixed(1),
    webglDrawCallsPerSecond: +(frames.webglDrawCalls * 1000 / frames.durationMs).toFixed(1),
    cpuPercent: +average('total').toFixed(1),
    rendererCpuPercent: +average('renderer').toFixed(1),
    gpuCpuPercent: +average('gpu').toFixed(1),
    cpuSamples: cpu.length,
  };
}

async function run() {
  let profileId;
  let window;
  try {
    console.log('Electron ready; creating isolated benchmark data');
    const profile = await request('POST', '/profiles/', { name: `PKPS performance ${process.pid}` });
    profileId = profile.id;
    const planet = await request('POST', '/planets/', {
      name: 'Performance planet', difficulty: 2, orbitRadius: 5,
      orbitSpeed: 0.03, initialAngle: 1, color: '#22ccff',
    }, profileId);
    const moon = await request('POST', `/moons/${planet.id}`, {
      name: 'Performance moon', difficulty: 2, orbitRadius: 2,
      orbitSpeed: 0.15, initialAngle: 1, color: '#22ccff',
    }, profileId);
    await request('POST', '/records/', {
      moonId: moon.id, title: 'Water cycle', summary: 'Water moves through evaporation, condensation and rain.',
      content: 'Sunlight heats water. It evaporates, condenses into clouds, and returns as precipitation.',
      tags: ['benchmark'], understandingLevel: 50,
    }, profileId);

    window = new BrowserWindow({
      width, height, frame: false, show: true, backgroundColor: '#010103',
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
    });
    await window.loadURL(frontend);
    console.log('Benchmark window loaded');
    await window.webContents.executeJavaScript(`import('/src/store/appStore.ts').then(({ useAppStore }) => useAppStore.getState().selectProfile(${JSON.stringify(profile)}))`);
    await waitForRenderer(window, 'document.querySelector("canvas") !== null');
    await waitForRenderer(window, `import('/src/store/appStore.ts').then(({ useAppStore }) => useAppStore.getState().planets.some(p => p.id === ${JSON.stringify(planet.id)}))`);

    await window.webContents.executeJavaScript(`
      (() => {
        const perf = { drawCalls: 0 };
        window.__pkpsPerf = perf;
        const prototype = WebGL2RenderingContext.prototype;
        for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
          const original = prototype[name];
          prototype[name] = function (...args) {
            perf.drawCalls++;
            return original.apply(this, args);
          };
        }
      })()
    `);

    await delay(1500);
    console.log('Measuring normal scene');
    const normal = await measure(window, 'normal scene');
    await window.webContents.executeJavaScript(`
      import('/src/store/appStore.ts').then(({ useAppStore }) => {
        const state = useAppStore.getState();
        state.setSelectedPlanetId(${JSON.stringify(planet.id)});
        state.setSelectedMoonId(${JSON.stringify(moon.id)});
        state.setAlienEncounterMoonId(${JSON.stringify(moon.id)});
      })
    `);
    await waitForRenderer(window, 'document.body.innerText.includes("LIVE SECURE SIGNAL")');
    await delay(1500);
    console.log('Measuring self-check overlay');
    const encounter = await measure(window, 'self-check overlay');

    await window.webContents.executeJavaScript(`
      import('/src/store/appStore.ts').then(({ useAppStore }) => {
        const state = useAppStore.getState();
        state.setAlienEncounterMoonId(null);
        state.setAlienEncounterPlanetId(null);
        state.setSelectedMoonId(null);
        state.setSelectedPlanetId(null);
      })
    `);
    await delay(1500);
    console.log('Measuring returned scene');
    const returned = await measure(window, 'returned scene');
    const viewport = await window.webContents.executeJavaScript('({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio })');
    console.log(JSON.stringify({ sampleMs, viewport, results: [normal, encounter, returned] }));
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (window && !window.isDestroyed()) window.destroy();
    if (profileId) {
      try {
        await request('DELETE', `/profiles/${profileId}`);
        console.log('Temporary profile deleted');
      } catch (error) {
        console.error('Temporary profile cleanup failed:', error);
        process.exitCode = 1;
      }
    }
    app.quit();
  }
}

app.whenReady().then(run).catch(error => {
  console.error(error);
  app.quit();
});
