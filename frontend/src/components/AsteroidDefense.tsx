import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { buildDeck, GROUND, newGame, shoot, SHIELD, step, type Game, type GameEvent, type Rock } from '../utils/asteroidGame';
import { DEFAULT_LANGUAGE, getStudyLanguage } from '../utils/languages';
import { useAlienVoice } from '../utils/voice';

type Phase = 'ready' | 'play' | 'paused' | 'over';
type Mode = 'read' | 'listen';
type Laser = { x: number; y: number; t: number };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; color: string };
type Float = { text: string; x: number; y: number; t: number; life: number; color: string };

const today = () => new Date().toLocaleDateString('sv-SE');
const bestKey = (planetId: string) => `pkps-defense-best-${planetId}`;
const readBest = (planetId: string) => { try { return Number(localStorage.getItem(bestKey(planetId))) || 0; } catch { return 0; } };
const STARS = Array.from({ length: 140 }, (_, i) => ({ x: (i * 0.6180339) % 1, y: (i * 0.4142135) % 1, r: 0.4 + ((i * 7) % 10) / 9, s: 0.004 + ((i * 13) % 10) / 1500 }));

/** Wraps text into at most two lines that fit `width`, the second ending in "…" if cut. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const ch of text.replace(/\s+/g, ' ')) {
    if (ctx.measureText(line + ch).width > width && line) {
      lines.push(line.trim());
      line = ch.trimStart();
      if (lines.length === 2) break;
    } else line += ch;
  }
  if (lines.length < 2 && line) lines.push(line.trim());
  if (lines.length === 2 && lines.join('').length < text.replace(/\s+/g, '').length) {
    let last = lines[1];
    while (last && ctx.measureText(last + '…').width > width) last = last.slice(0, -1);
    lines[1] = last + '…';
  }
  return lines;
}

/** Asteroid defence: a planet's glossary terms fall as asteroids; type the term to shoot it down. */
export const AsteroidDefense = () => {
  const planetId = useAppStore(s => s.defensePlanetId);
  const planet = useAppStore(s => s.planets.find(p => p.id === s.defensePlanetId));
  const terms = useAppStore(s => s.terms);
  const profileId = useAppStore(s => s.profileId);
  const close = useAppStore(s => s.closeDefense);
  const fetchTerms = useAppStore(s => s.fetchTerms);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);

  const foreign = (planet?.language ?? DEFAULT_LANGUAGE) !== DEFAULT_LANGUAGE;
  const { speak, stop } = useAlienVoice(getStudyLanguage(planet?.language).speechTag, { pitch: 1, rate: 0.9 });
  const planetTerms = terms.filter(t => t.planetId === planetId);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const game = useRef<Game | null>(null);
  const fx = useRef({ lasers: [] as Laser[], sparks: [] as Spark[], floats: [] as Float[], flash: 0, shake: 0 });
  const started = useRef(0);
  const [phase, setPhase] = useState<Phase>('ready');
  const [mode, setMode] = useState<Mode>('read');
  const [typed, setTyped] = useState('');
  const [missFlash, setMissFlash] = useState(0);
  const [best, setBest] = useState(() => (planetId ? readBest(planetId) : 0));
  const [summary, setSummary] = useState<{ score: number; hits: number; shots: number; bestCombo: number; won: boolean; missed: { prompt: string; answer: string }[]; newBest: boolean } | null>(null);
  const [saveError, setSaveError] = useState('');
  const phaseRef = useRef(phase);
  const modeRef = useRef(mode);
  const finished = useRef<Game | null>(null);
  useEffect(() => { phaseRef.current = phase; modeRef.current = mode; }, [phase, mode]);

  const start = () => {
    if (!planetId) return;
    game.current = newGame(buildDeck(planetTerms, today()));
    fx.current = { lasers: [], sparks: [], floats: [], flash: 0, shake: 0 };
    started.current = Date.now();
    setSummary(null);
    setSaveError('');
    setTyped('');
    setPhase('play');
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const finish = useCallback(async (g: Game) => {
    if (!planetId || finished.current === g) return;
    finished.current = g;
    phaseRef.current = 'over';
    stop();
    const results = Object.entries(g.results);
    const missedIds = new Set(results.filter(([, ok]) => !ok).map(([id]) => id));
    const missed = planetTerms.filter(t => missedIds.has(t.id)).map(t => ({ prompt: t.definition, answer: t.term }));
    const newBest = g.score > readBest(planetId);
    if (newBest) { try { localStorage.setItem(bestKey(planetId), String(g.score)); } catch { /* best score is a nicety */ } setBest(g.score); }
    setSummary({ score: g.score, hits: g.hits, shots: g.shots, bestCombo: g.bestCombo, won: g.over === 'won', missed, newBest });
    setPhase('over');
    if (results.length === 0) return;
    try {
      const outcomes = results.map(([id, correct]) => ({ kind: 'term', id, correct }));
      const res = await fetch(`${API_BASE}/practice/outcomes`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ outcomes }) });
      await readApiResponse(res, '틀린 용어를 저장하지 못했습니다.');
      const session = await fetch(`${API_BASE}/practice/session`, {
        method: 'POST', headers: profileHeaders(profileId, true),
        body: JSON.stringify({ total: results.length, correct: results.filter(([, ok]) => ok).length, seconds: Math.min(86_400, Math.round((Date.now() - started.current) / 1000)) }),
      });
      await readApiResponse(session, '학습 기록을 저장하지 못했습니다.');
      await Promise.all([fetchTerms(), fetchStudyStats()]);
    } catch (cause) {
      setSaveError(requestErrorMessage(cause, '결과를 저장하지 못했습니다. 백엔드 연결을 확인해 주세요.'));
    }
  }, [planetId, planetTerms, profileId, fetchTerms, fetchStudyStats, stop]);

  // Effects for what happened, in field coordinates (0..1).
  const react = useCallback((events: GameEvent[]) => {
    const f = fx.current;
    for (const e of events) {
      if (e.kind === 'spawn' && modeRef.current === 'listen') speak(e.rock.answer);
      if (e.kind === 'hit') {
        f.lasers.push({ x: e.rock.x, y: e.rock.y, t: 0 });
        for (let i = 0; i < 26; i++) {
          const a = Math.random() * Math.PI * 2, v = 0.08 + Math.random() * 0.25;
          f.sparks.push({ x: e.rock.x, y: e.rock.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.6 + Math.random() * 0.5, color: i % 3 ? '#ffd38a' : '#9fe8ff' });
        }
        f.floats.push({ text: `+${e.points}`, x: e.rock.x, y: e.rock.y - 0.05, t: 0, life: 1.1, color: '#9fe8ff' });
      }
      if (e.kind === 'impact') {
        f.flash = 1;
        f.shake = 0.5;
        for (let i = 0; i < 30; i++) {
          const a = -Math.PI * Math.random(), v = 0.1 + Math.random() * 0.3;
          f.sparks.push({ x: e.rock.x, y: GROUND, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.6, color: '#ff9a6a' });
        }
        f.floats.push({ text: `정답: ${e.rock.answer}`, x: e.rock.x, y: GROUND - 0.08, t: 0, life: 2.6, color: '#ffb59a' });
      }
    }
  }, [speak]);

  // The loop reads the latest handlers through refs, so it is not restarted on every keystroke.
  const reactRef = useRef(react);
  const finishRef = useRef(finish);
  useEffect(() => { reactRef.current = react; finishRef.current = finish; }, [react, finish]);

  // The game loop and the drawing.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !planet) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let frame = 0;
    let last = performance.now();
    const color = planet.color || '#7fb2ff';

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const dpr = window.devicePixelRatio || 1;
      const W = canvas.clientWidth, H = canvas.clientHeight;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const g = game.current;
      const f = fx.current;

      if (g && phaseRef.current === 'play') {
        reactRef.current(step(g, dt));
        if (g.over) void finishRef.current(g);
      }
      // Effects age even while paused would look odd; only in play.
      const live = phaseRef.current === 'play' ? dt : 0;
      f.lasers = f.lasers.filter(l => (l.t += live) < 0.22);
      f.sparks = f.sparks.filter(s => { s.x += s.vx * live; s.y += s.vy * live; s.vy += 0.25 * live; return (s.life -= live) > 0; });
      f.floats = f.floats.filter(fl => (fl.t += live) < fl.life);
      // The red flash and the shake fade even after the game has ended.
      f.flash = Math.max(0, f.flash - dt * 2.2);
      f.shake = Math.max(0, f.shake - dt);

      const sx = f.shake ? (Math.random() - 0.5) * 14 * f.shake : 0;
      const sy = f.shake ? (Math.random() - 0.5) * 14 * f.shake : 0;
      ctx.save();
      ctx.translate(sx, sy);

      // Sky and drifting stars.
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#05060a');
      sky.addColorStop(1, '#0b1020');
      ctx.fillStyle = sky;
      ctx.fillRect(-20, -20, W + 40, H + 40);
      const t = now / 1000;
      for (const s of STARS) {
        const y = ((s.y + t * s.s) % 1) * H;
        ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 1.3 + s.x * 40);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(s.x * W, y, s.r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;

      // The planet, its shield and the cannon.
      const groundY = GROUND * H;
      const R = W * 0.95;
      const cx = W / 2, cy = groundY + R * 0.985;
      const body = ctx.createRadialGradient(cx, cy - R * 0.9, R * 0.1, cx, cy, R);
      body.addColorStop(0, color);
      body.addColorStop(1, '#0a0b0d');
      ctx.fillStyle = body;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = color; ctx.globalAlpha = 0.5; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, R + 2, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      const shield = g ? g.shield : SHIELD;
      if (shield > 0) {
        ctx.globalAlpha = 0.12 + 0.1 * shield + 0.05 * Math.sin(t * 3);
        ctx.strokeStyle = '#7fe7ff'; ctx.lineWidth = 2 + shield * 2;
        ctx.beginPath(); ctx.arc(cx, cy, R + 26, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      }
      if (f.flash) { ctx.globalAlpha = f.flash * 0.45; ctx.fillStyle = '#ff6b4a'; ctx.fillRect(-20, -20, W + 40, H + 40); }
      ctx.globalAlpha = 1;
      const gunX = cx, gunY = cy - R - 4;
      ctx.fillStyle = '#d9dee8';
      ctx.beginPath(); ctx.arc(gunX, gunY, 14, Math.PI, 0); ctx.fill();

      // Lasers.
      for (const l of f.lasers) {
        ctx.globalAlpha = 1 - l.t / 0.22;
        ctx.strokeStyle = '#9fe8ff'; ctx.lineWidth = 4; ctx.shadowColor = '#7fe7ff'; ctx.shadowBlur = 18;
        ctx.beginPath(); ctx.moveTo(gunX, gunY - 10); ctx.lineTo(l.x * W, l.y * H); ctx.stroke();
        ctx.shadowBlur = 0;
      }
      ctx.globalAlpha = 1;

      // Asteroids with what to answer above them.
      ctx.font = '600 17px "Pretendard", "Noto Sans KR", system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const rocks: Rock[] = g ? g.rocks : [];
      for (const r of rocks) {
        const x = r.x * W, y = r.y * H, size = Math.max(26, Math.min(W, H) * 0.042);
        const danger = Math.max(0, (r.y - GROUND * 0.6) / (GROUND * 0.4));
        ctx.save();
        ctx.translate(x, y); ctx.rotate(t * r.spin);
        const rockFill = ctx.createRadialGradient(-size * 0.3, -size * 0.3, 2, 0, 0, size * 1.1);
        rockFill.addColorStop(0, '#a79a8c'); rockFill.addColorStop(1, '#3d342d');
        ctx.fillStyle = rockFill;
        ctx.beginPath();
        r.shape.forEach((k, i) => { const a = (i / r.shape.length) * Math.PI * 2; const px = Math.cos(a) * size * k, py = Math.sin(a) * size * k; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath(); ctx.arc(size * 0.25, size * 0.1, size * 0.18, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        // Flame trail behind it.
        ctx.globalAlpha = 0.5;
        const trail = ctx.createLinearGradient(x, y - size * 3, x, y);
        trail.addColorStop(0, 'rgba(255,140,80,0)'); trail.addColorStop(1, `rgba(255,${160 - danger * 80},90,0.8)`);
        ctx.fillStyle = trail;
        ctx.beginPath(); ctx.moveTo(x - size * 0.5, y - size * 0.4); ctx.lineTo(x, y - size * 3.2); ctx.lineTo(x + size * 0.5, y - size * 0.4); ctx.fill();
        ctx.globalAlpha = 1;
        // Label.
        const label = modeRef.current === 'listen' ? ['소리를 듣고 쓰세요 (Tab: 다시 듣기)'] : wrap(ctx, r.prompt, 300);
        const lw = Math.max(...label.map(s => ctx.measureText(s).width)) + 28;
        const lh = label.length * 24 + 14;
        // Above the rock, but kept on screen while it is still coming in from the top.
        const ly = Math.max(12, y - size - 18 - lh);
        ctx.fillStyle = `rgba(10,12,20,0.82)`;
        ctx.strokeStyle = danger > 0.5 ? '#ff8a6a' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.roundRect(x - lw / 2, ly, lw, lh, 10); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#f2f3f5';
        label.forEach((s, i) => ctx.fillText(s, x, ly + 19 + i * 24));
      }

      // Sparks and floating text.
      for (const s of f.sparks) { ctx.globalAlpha = Math.min(1, s.life * 1.6); ctx.fillStyle = s.color; ctx.fillRect(s.x * W - 2, s.y * H - 2, 4, 4); }
      ctx.font = '700 20px system-ui, sans-serif';
      for (const fl of f.floats) {
        ctx.globalAlpha = Math.max(0, Math.min(1, 1.6 * (1 - fl.t / fl.life)));
        ctx.fillStyle = fl.color;
        ctx.fillText(fl.text, Math.min(Math.max(fl.x * W, 120), W - 120), fl.y * H - fl.t * 30);
      }
      ctx.globalAlpha = 1;

      // Score, streak, shield and what is left.
      if (g) {
        ctx.textAlign = 'left'; ctx.font = '700 26px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
        ctx.fillText(g.score.toLocaleString(), 32, 70);
        ctx.font = '500 16px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillText(g.combo > 1 ? `연속 ${g.combo}` : `남은 소행성 ${g.queue.length + g.rocks.length}`, 32, 100);
        ctx.textAlign = 'right'; ctx.fillText('실드', W - 32 - SHIELD * 26, 70);
        for (let i = 0; i < SHIELD; i++) {
          ctx.fillStyle = i < g.shield ? '#7fe7ff' : 'rgba(255,255,255,0.15)';
          ctx.beginPath(); ctx.arc(W - 44 - i * 26, 70, 9, 0, Math.PI * 2); ctx.fill();
        }
        ctx.textAlign = 'center';
      }
      ctx.restore();
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [planet]);

  // Esc pauses; Tab replays the word in listening mode.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (phaseRef.current === 'play') setPhase('paused');
        else if (phaseRef.current === 'paused') { setPhase('play'); requestAnimationFrame(() => inputRef.current?.focus()); }
        else close();
      }
      if (e.key === 'Tab' && phaseRef.current === 'play' && modeRef.current === 'listen') {
        e.preventDefault();
        const lowest = [...(game.current?.rocks ?? [])].sort((a, b) => b.y - a.y)[0];
        if (lowest) speak(lowest.answer);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, speak]);

  useEffect(() => () => stop(), [stop]);

  if (!planet) return null;
  const fire = () => {
    const g = game.current;
    if (!g || phase !== 'play' || !typed.trim()) return;
    const event = shoot(g, typed);
    react([event]);
    if (event.kind === 'miss') setMissFlash(n => n + 1);
    setTyped('');
    if (g.over) void finish(g);
  };
  const enough = planetTerms.filter(t => t.term.trim() && t.definition.trim()).length >= 3;

  return (
    <div className="fixed inset-0 z-[700] bg-black pointer-events-auto" onMouseDown={() => phase === 'play' && requestAnimationFrame(() => inputRef.current?.focus())}>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      {phase === 'play' && (
        <div className="absolute bottom-[3.5vh] left-1/2 w-[min(90vw,30rem)] -translate-x-1/2">
          <input
            key={missFlash}
            ref={inputRef}
            autoFocus
            value={typed}
            onChange={e => setTyped(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); fire(); } }}
            placeholder={mode === 'listen' ? '들은 단어를 쓰고 Enter' : '뜻에 맞는 용어를 쓰고 Enter'}
            className={`w-full rounded-2xl border bg-black/70 px-5 py-4 text-center text-xl text-white outline-none backdrop-blur placeholder:text-white/45 ${missFlash ? 'defense-miss' : ''} border-white/25 focus:border-hologram-cyan`}
            autoComplete="off"
            spellCheck={false}
          />
          <p className="mt-2 text-center text-sm text-white/50">Esc 일시정지</p>
        </div>
      )}

      {phase === 'ready' && (
        <Panel>
          <p className="text-sm text-white/60">{planet.name} 방어 기지</p>
          <h2 className="mt-1 text-3xl text-white">소행성 방어전</h2>
          <p className="mt-4 leading-7 text-white/80">
            용어의 뜻을 단 소행성이 행성으로 떨어져요. 맞는 용어를 쓰고 Enter를 누르면 레이저로 깨져요.
            행성에 부딪히면 실드가 하나 줄고, 그 용어는 약점에 들어가요. 실드는 {SHIELD}개예요.
          </p>
          <p className="mt-2 text-sm text-white/60">약점과 복습할 차례인 용어가 먼저 떨어져요. 뒤로 갈수록 빨라져요.{best > 0 && ` 최고 기록 ${best.toLocaleString()}점.`}</p>
          {foreign && (
            <div className="mt-5 flex gap-2">
              {(['read', 'listen'] as const).map(m => (
                <button key={m} onClick={() => setMode(m)} className={`flex-1 rounded-xl border px-4 py-3 text-left text-sm transition-colors ${mode === m ? 'border-hologram-cyan/60 bg-white/[0.06] text-white' : 'border-white/[0.12] text-white/70 hover:text-white'}`}>
                  {m === 'read' ? '뜻 보고 쏘기' : '듣고 쏘기 (소리로 나오는 단어 받아쓰기)'}
                </button>
              ))}
            </div>
          )}
          {!enough && <p className="mt-5 text-sm text-danger">용어장에 용어가 3개 이상 있어야 시작할 수 있어요.</p>}
          <div className="mt-6 flex justify-end gap-3">
            <button onClick={close} className="rounded-lg px-4 py-2 text-white/70 hover:text-white">나가기</button>
            <button onClick={start} disabled={!enough} className="rounded-lg bg-hologram-cyan px-6 py-2 font-medium text-black hover:bg-white disabled:opacity-30">방어 시작</button>
          </div>
        </Panel>
      )}

      {phase === 'paused' && (
        <Panel>
          <h2 className="text-2xl text-white">일시정지</h2>
          <div className="mt-6 flex justify-end gap-3">
            <button onClick={() => { const g = game.current; if (g && Object.keys(g.results).length) { g.over = 'lost'; void finish(g); } else close(); }} className="rounded-lg px-4 py-2 text-white/70 hover:text-white">그만하기</button>
            <button onClick={() => { setPhase('play'); requestAnimationFrame(() => inputRef.current?.focus()); }} className="rounded-lg bg-hologram-cyan px-6 py-2 font-medium text-black hover:bg-white">계속</button>
          </div>
        </Panel>
      )}

      {phase === 'over' && summary && (
        <Panel>
          <p className="text-sm text-white/60">{planet.name} 방어 기지</p>
          <h2 className="mt-1 text-3xl text-white">{summary.won ? '방어 성공!' : '실드가 무너졌어요'}</h2>
          <p className="mt-4 text-5xl text-white tabular-nums">{summary.score.toLocaleString()}<span className="ml-2 text-lg text-white/60">점</span></p>
          {summary.newBest && <p className="mt-1 text-hologram-cyan">최고 기록!</p>}
          <p className="mt-3 text-white/75">명중 {summary.hits} · 쏜 횟수 {summary.shots} · 최고 연속 {summary.bestCombo}</p>
          {summary.missed.length > 0 && (
            <div className="mt-5">
              <p className="text-sm text-white/65">부딪힌 용어 (약점에 들어갔어요)</p>
              <ul className="custom-scrollbar mt-2 flex max-h-56 flex-col gap-1.5 overflow-y-auto">
                {summary.missed.map(m => (
                  <li key={m.answer} className="rounded-lg border border-white/[0.08] px-3 py-2">
                    <span className="text-white">{m.answer}</span>
                    <span className="ml-2 text-sm text-white/65">{m.prompt}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {saveError && <p role="alert" className="mt-3 text-sm text-danger">{saveError}</p>}
          <div className="mt-6 flex justify-end gap-3">
            <button onClick={close} className="rounded-lg px-4 py-2 text-white/70 hover:text-white">나가기</button>
            <button onClick={start} className="rounded-lg bg-hologram-cyan px-6 py-2 font-medium text-black hover:bg-white">다시 하기</button>
          </div>
        </Panel>
      )}
    </div>
  );
};

const Panel = ({ children }: { children: React.ReactNode }) => (
  <div className="absolute inset-0 flex items-center justify-center bg-black/45 backdrop-blur-[2px]">
    <div role="dialog" className="w-[min(92vw,34rem)] rounded-2xl border border-white/10 bg-panel/95 p-7 shadow-2xl">{children}</div>
  </div>
);
