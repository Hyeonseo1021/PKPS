import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { countForBadges, voyagesKey } from '../utils/badges';
import {
  clockText, creditSeconds, distanceText, DURATIONS, flown, MIN_CREDIT_SECONDS, pause, resume, startClock, voyageLog, type Clock,
} from '../utils/focusVoyage';

type Phase = 'setup' | 'flight' | 'done';
interface Plan { planetId: string | null; moonId: string | null; destination: string; minutes: number; goal: string }

/** Stars rushing past: a cheap 2D warp field, slowed right down while paused. */
function Warp({ paused }: { paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pausedRef = useRef(paused);
  useEffect(() => { pausedRef.current = paused; }, [paused]);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const N = 420;
    const xs = new Float32Array(N), ys = new Float32Array(N), zs = new Float32Array(N);
    let seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < N; i++) { xs[i] = rand() * 2 - 1; ys[i] = rand() * 2 - 1; zs[i] = rand(); }
    let speed = 0.12, last = performance.now(), frame = 0;
    const draw = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      const target = pausedRef.current ? 0.01 : 0.12;
      speed += (target - speed) * Math.min(1, dt * 2);
      const w = el.width = el.clientWidth * devicePixelRatio, h = el.height = el.clientHeight * devicePixelRatio;
      const cx = w / 2, cy = h / 2, scale = Math.max(w, h) * 0.5;
      ctx.fillStyle = '#03050c'; ctx.fillRect(0, 0, w, h);
      ctx.lineCap = 'round';
      for (let i = 0; i < N; i++) {
        const z0 = zs[i];
        let z = z0 - speed * dt;
        if (z <= 0.02) { xs[i] = rand() * 2 - 1; ys[i] = rand() * 2 - 1; z = 1; zs[i] = z; continue; }
        zs[i] = z;
        const px = cx + (xs[i] / z) * scale * 0.35, py = cy + (ys[i] / z) * scale * 0.35;
        const qx = cx + (xs[i] / z0) * scale * 0.35, qy = cy + (ys[i] / z0) * scale * 0.35;
        const a = Math.min(1, (1 - z) * 1.4);
        ctx.strokeStyle = `rgba(${190 + Math.round(60 * (1 - z))},220,255,${a})`;
        ctx.lineWidth = (1 - z) * 2.4 * devicePixelRatio + 0.4;
        ctx.beginPath(); ctx.moveTo(qx, qy); ctx.lineTo(px, py); ctx.stroke();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={canvas} className="absolute inset-0 h-full w-full" />;
}

/** A short two-note chime on landing. */
function chime() {
  try {
    const ac = new AudioContext();
    [660, 880].forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = f; o.type = 'sine';
      const t = ac.currentTime + i * 0.22;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 1);
    });
    setTimeout(() => void ac.close(), 1600);
  } catch { /* no sound */ }
}

/** Focus voyage: pick where to fly and for how long, then focus while the ship crosses space. */
export const FocusVoyage = () => {
  const open = useAppStore(s => s.focusOpen);
  const setOpen = useAppStore(s => s.setFocusOpen);
  const planets = useAppStore(s => s.planets);
  const profileId = useAppStore(s => s.profileId);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  const setSelectedPlanetId = useAppStore(s => s.setSelectedPlanetId);
  const setSelectedMoonId = useAppStore(s => s.setSelectedMoonId);

  const [phase, setPhase] = useState<Phase>('setup');
  const [planetId, setPlanetId] = useState<string | null>(null);
  const [moonId, setMoonId] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<number>(25);
  const [goal, setGoal] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const [now, setNow] = useState(0);
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<{ flownMs: number; finished: boolean; saved: boolean; error: string | null } | null>(null);
  const ended = useRef(false);

  const planet = planets.find(p => p.id === planetId) ?? null;
  const totalMs = (plan?.minutes ?? 0) * 60_000;
  const flownMs = clock ? flown(clock, now) : 0;
  const paused = clock?.runningSince === null;

  const close = useCallback(() => {
    setOpen(false);
    setPhase('setup'); setPlan(null); setClock(null); setResult(null); setAsking(false);
  }, [setOpen]);

  const finish = useCallback(async (finished: boolean, at: number) => {
    if (ended.current || !clock) return;
    ended.current = true;
    const ms = Math.min(flown(clock, at), totalMs);
    setClock(c => (c ? pause(c, at) : c));
    setPhase('done'); setAsking(false);
    setResult({ flownMs: ms, finished, saved: false, error: null });
    if (finished) {
      chime();
      if (profileId) countForBadges(voyagesKey(profileId));
      try {
        if (document.hidden || !document.hasFocus()) new Notification('집중 항해 완료', { body: `${plan?.destination ?? '목적지'}에 도착했어요. ${plan?.minutes ?? 0}분 집중했어요.` });
      } catch { /* notifications off */ }
    }
    const seconds = creditSeconds(ms);
    if (!seconds) return;
    try {
      const res = await fetch(`${API_BASE}/practice/session`, {
        method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ total: 0, correct: 0, seconds }),
      });
      await readApiResponse(res, '학습 기록을 저장하지 못했습니다.');
      setResult(r => (r ? { ...r, saved: true } : r));
      void fetchStudyStats();
    } catch (cause) {
      setResult(r => (r ? { ...r, error: requestErrorMessage(cause, '학습 기록을 저장하지 못했습니다.') } : r));
    }
  }, [clock, totalMs, plan, profileId, fetchStudyStats]);

  // The flight clock: tick, and land once the time is flown.
  useEffect(() => {
    if (phase !== 'flight' || !clock) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (flown(clock, t) >= totalMs) void finish(true, t);
    }, 250);
    return () => window.clearInterval(id);
  }, [phase, clock, totalMs, finish]);

  // The remaining time in the window title, so it shows on the taskbar.
  useEffect(() => {
    if (phase !== 'flight') return;
    const before = document.title;
    document.title = `${clockText(totalMs - flownMs)}${paused ? ' (멈춤)' : ''} · 집중 항해`;
    return () => { document.title = before; };
  }, [phase, totalMs, flownMs, paused]);

  const togglePause = useCallback(() => {
    const t = Date.now();
    setNow(t);
    setClock(c => (c ? (c.runningSince === null ? resume(c, t) : pause(c, t)) : c));
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (phase === 'flight') {
        if (e.key === 'Escape') { e.preventDefault(); setAsking(a => !a); }
        else if (e.key === ' ' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); togglePause(); }
      } else if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, phase, togglePause, close]);

  const launch = useCallback(() => {
    const moon = planet?.moons.find(m => m.id === moonId);
    const t = Date.now();
    ended.current = false;
    setPlan({ planetId, moonId, destination: moon ? moon.name : planet ? planet.name : '깊은 우주', minutes, goal: goal.trim() });
    setClock(startClock(t)); setNow(t); setResult(null); setAsking(false);
    setPhase('flight');
    try { if (Notification.permission === 'default') void Notification.requestPermission(); } catch { /* none */ }
  }, [planet, planetId, moonId, minutes, goal]);

  const goThere = useCallback(() => {
    if (!plan?.planetId) return close();
    close();
    setSelectedPlanetId(plan.planetId);
    if (plan.moonId) setSelectedMoonId(plan.moonId);
  }, [plan, close, setSelectedPlanetId, setSelectedMoonId]);

  if (!open) return null;

  const chip = (on: boolean) => `rounded-xl border px-4 py-2 text-sm transition ${on ? 'border-hologram-cyan/70 bg-hologram-cyan/15 text-white' : 'border-white/12 text-white/75 hover:border-white/30 hover:text-white'}`;

  return createPortal(
    <div className="fixed inset-0 z-[860] bg-[#03050c] text-white">
      {phase !== 'setup' && <Warp paused={phase === 'done' || paused} />}

      {phase === 'setup' && (
        <div className="flex h-full items-center justify-center p-6">
          <div className="w-[min(40rem,94vw)] rounded-3xl border border-white/10 bg-white/[0.03] p-8">
            <p className="text-sm tracking-widest text-hologram-cyan/80">집중 항해</p>
            <h2 className="mt-1 text-3xl">어디로, 얼마나 날아갈까요?</h2>
            <p className="mt-2 text-white/60">항해하는 동안에는 한 가지에만 집중해요. 끝나면 공부 시간이 학습 기록에 쌓여요.</p>

            <h3 className="mt-6 text-sm text-white/55">목적지</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className={chip(planetId === null)} onClick={() => { setPlanetId(null); setMoonId(null); }}>정하지 않음</button>
              {planets.map(p => (
                <button key={p.id} className={chip(planetId === p.id)} onClick={() => { setPlanetId(p.id); setMoonId(null); }}>{p.name}</button>
              ))}
            </div>
            {planet && planet.moons.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button className={chip(moonId === null)} onClick={() => setMoonId(null)}>행성 전체</button>
                {planet.moons.map(m => <button key={m.id} className={chip(moonId === m.id)} onClick={() => setMoonId(m.id)}>{m.name}</button>)}
              </div>
            )}

            <h3 className="mt-6 text-sm text-white/55">항해 시간</h3>
            <div className="mt-2 flex gap-2">
              {DURATIONS.map(d => <button key={d} className={chip(minutes === d)} onClick={() => setMinutes(d)}>{d}분</button>)}
            </div>

            <h3 className="mt-6 text-sm text-white/55">이번 항해에서 할 일 (선택)</h3>
            <input
              value={goal} maxLength={80} onChange={e => setGoal(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') launch(); }}
              placeholder="예: 역전파 강의 2강 보고 정리하기"
              className="mt-2 w-full rounded-xl border border-white/12 bg-black/30 px-4 py-3 text-white placeholder:text-white/30 focus:border-hologram-cyan/60 focus:outline-none"
            />

            <div className="mt-8 flex justify-end gap-3">
              <button onClick={close} className="rounded-xl px-5 py-2.5 text-white/70 hover:text-white">닫기</button>
              <button onClick={launch} className="rounded-xl bg-hologram-cyan/20 px-6 py-2.5 text-white hover:bg-hologram-cyan/30">출발</button>
            </div>
          </div>
        </div>
      )}

      {phase === 'flight' && plan && (
        <div className="relative flex h-full flex-col items-center justify-center p-6">
          <p className="text-lg text-white/70">{plan.destination} 항로</p>
          {plan.goal && <p className="mt-2 max-w-xl text-center text-xl text-white/90">{plan.goal}</p>}
          <div className="mt-6 font-light tabular-nums text-[7rem] leading-none tracking-tight">{clockText(totalMs - flownMs)}</div>
          {paused && <p className="mt-3 text-hologram-cyan">멈춤 · Space로 다시 출발</p>}
          <div className="mt-8 h-1.5 w-[min(36rem,80vw)] overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-hologram-cyan/80 transition-[width] duration-300" style={{ width: `${Math.min(100, (flownMs / totalMs) * 100)}%` }} />
          </div>
          <p className="mt-3 text-white/55">{distanceText(flownMs)} 비행 · 전체 {plan.minutes}분</p>

          <div className="absolute bottom-24 left-1/2 w-[min(36rem,88vw)] -translate-x-1/2 space-y-1.5 text-base text-white/70">
            {voyageLog(flownMs, totalMs, plan.destination).slice(-3).map(line => <p key={line}>{line}</p>)}
          </div>

          <div className="absolute bottom-8 flex gap-3">
            <button onClick={togglePause} className="rounded-xl border border-white/15 bg-black/30 px-5 py-2.5 text-white/85 hover:bg-white/[0.06]">{paused ? '다시 출발 (Space)' : '잠깐 멈춤 (Space)'}</button>
            <button onClick={() => setAsking(true)} className="rounded-xl border border-white/15 bg-black/30 px-5 py-2.5 text-white/70 hover:text-white">귀환</button>
          </div>

          {asking && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/60">
              <div className="w-[min(26rem,90vw)] rounded-2xl border border-white/10 bg-[#0a0f1c] p-6">
                <p className="text-lg">항해를 여기서 끝낼까요?</p>
                <p className="mt-2 text-sm text-white/60">
                  {creditSeconds(flownMs) ? `지금까지 ${Math.round(flownMs / 60000)}분은 학습 기록에 남아요.` : `${MIN_CREDIT_SECONDS / 60}분이 안 돼서 기록에는 남지 않아요.`}
                </p>
                <div className="mt-5 flex justify-end gap-3">
                  <button onClick={() => setAsking(false)} className="rounded-xl px-4 py-2 text-white/80 hover:text-white">계속 항해</button>
                  <button onClick={() => void finish(false, Date.now())} className="rounded-xl bg-white/10 px-4 py-2 hover:bg-white/15">끝내기</button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {phase === 'done' && plan && result && (
        <div className="relative flex h-full items-center justify-center p-6">
          <div className="w-[min(32rem,92vw)] rounded-3xl border border-white/10 bg-[#070b16]/90 p-8 backdrop-blur">
            <p className="text-sm tracking-widest text-hologram-cyan/80">항해 일지</p>
            <h2 className="mt-1 text-3xl">{result.finished ? `${plan.destination} 도착` : '중간 귀환'}</h2>
            <p className="mt-3 text-lg text-white/85">{Math.round(result.flownMs / 60000)}분 집중 · {distanceText(result.flownMs)} 비행</p>
            {plan.goal && <p className="mt-2 text-white/65">할 일: {plan.goal}</p>}
            <p className="mt-4 text-sm text-white/55">
              {result.error ?? (creditSeconds(result.flownMs) === 0 ? '1분이 안 돼서 학습 기록에는 남기지 않았어요.' : result.saved ? '학습 기록에 공부 시간을 더했어요.' : '학습 기록에 저장하는 중…')}
            </p>
            <div className="mt-7 flex flex-wrap justify-end gap-3">
              <button onClick={close} className="rounded-xl px-4 py-2.5 text-white/70 hover:text-white">닫기</button>
              <button onClick={() => { setPhase('setup'); setResult(null); setClock(null); }} className="rounded-xl border border-white/15 px-4 py-2.5 text-white/85 hover:bg-white/[0.06]">한 번 더</button>
              {plan.planetId && (
                <button onClick={goThere} className="rounded-xl bg-hologram-cyan/20 px-5 py-2.5 hover:bg-hologram-cyan/30">
                  {plan.moonId ? '위성에 기록 남기러 가기' : '행성으로 가기'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
};
