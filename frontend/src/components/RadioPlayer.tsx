import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import { isTermDue } from '../utils/practice';
import { buildPlaylist, introLines, outroLines, segmentLines, termLines, type RadioItem, type RadioLine, type RadioSegment } from '../utils/radio';
import { getReviewDueType } from '../utils/reviewSchedule';
import { isMemo } from '../utils/records';
import { pickVoice } from '../utils/voice';

const RATES = [0.9, 1, 1.15];

/** A few bars that move while the radio speaks. */
const Waves = ({ on }: { on: boolean }) => (
  <span className="flex h-5 items-end gap-0.5" aria-hidden="true">
    {[0.5, 1, 0.7, 0.9, 0.4].map((h, i) => (
      <span key={i} className={`w-1 rounded-full bg-hologram-cyan/80 ${on ? 'animate-pulse' : ''}`} style={{ height: `${(on ? h : 0.25) * 100}%`, animationDelay: `${i * 120}ms` }} />
    ))}
  </span>
);

function Player({ onClose }: { onClose: () => void }) {
  const profileId = useAppStore(s => s.profileId);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  // The show is fixed when it starts.
  const [items] = useState<RadioItem[]>(() => {
    const s = useAppStore.getState();
    const now = Date.now();
    const notes = s.knowledgeRecords.filter(r => !isMemo(r));
    return buildPlaylist(notes.filter(r => getReviewDueType(r, now) !== null), s.terms.filter(t => isTermDue(t, now)), notes, s.planets);
  });
  // -1: the opening, items.length: the closing.
  const [item, setItem] = useState(-1);
  const [line, setLine] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [rate, setRate] = useState(1);
  const [minimized, setMinimized] = useState(false);
  const [segments, setSegments] = useState<Record<string, RadioSegment | { error: string }>>({});
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => ('speechSynthesis' in window ? window.speechSynthesis.getVoices() : []));
  const token = useRef(0);
  const listened = useRef(0);
  const lastTick = useRef<number | null>(null);
  const requested = useRef(new Set<string>());

  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const update = () => setVoices(synth.getVoices());
    synth.addEventListener('voiceschanged', update);
    return () => { synth.removeEventListener('voiceschanged', update); synth.cancel(); };
  }, []);

  // Each note's segment, fetched for the current note and the next one.
  const load = useCallback((index: number) => {
    const target = items[index];
    if (!target || target.kind !== 'record' || requested.current.has(target.id)) return;
    requested.current.add(target.id);
    fetch(`${API_BASE}/radio/segment`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ recordId: target.id }) })
      .then(res => readApiResponse<RadioSegment>(res, '방송 원고를 받지 못했어요.'))
      .then(seg => setSegments(s => ({ ...s, [target.id]: seg })))
      .catch(cause => setSegments(s => ({ ...s, [target.id]: { error: requestErrorMessage(cause, '방송 원고를 받지 못했어요.') } })));
  }, [items, profileId]);
  useEffect(() => { load(Math.max(0, item)); load(item + 1); }, [item, load]);

  const current = item >= 0 && item < items.length ? items[item] : null;
  const segment = current?.kind === 'record' ? segments[current.id] : undefined;
  const firstNote = items.findIndex(i => i.kind === 'record');
  const lines: RadioLine[] | null = useMemo(() =>
    item < 0 ? introLines(items)
      : item >= items.length ? outroLines()
        : current!.kind === 'term' ? termLines(current!)
          : segment && 'recap' in segment ? segmentLines(segment, item === firstNote)
            : null, [item, items, current, segment, firstNote]);
  const failed = segment && 'error' in segment ? segment.error : '';

  const next = useCallback(() => {
    token.current += 1;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setLine(0);
    setItem(i => Math.min(items.length, i + 1));
  }, [items.length]);

  // Speak the current line; when it ends, wait its pause and go on.
  useEffect(() => {
    if (!playing || !lines || !('speechSynthesis' in window)) return;
    const spoken = lines[line];
    if (!spoken) return;
    const last = line >= lines.length - 1;
    const mine = ++token.current;
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(spoken.text);
    u.lang = spoken.lang;
    const voice = pickVoice(voices, spoken.lang);
    if (voice) u.voice = voice;
    u.rate = rate;
    let timer: number | undefined;
    const after = () => {
      if (token.current !== mine) return;
      timer = window.setTimeout(() => {
        if (token.current !== mine) return;
        // After the last line: on to the next item, or the show is over.
        if (!last) setLine(l => l + 1);
        else if (item < items.length) next();
        else setPlaying(false);
      }, spoken.pauseMs / rate);
    };
    u.onend = after;
    u.onerror = after;
    synth.speak(u);
    return () => { if (timer !== undefined) window.clearTimeout(timer); };
  }, [playing, lines, line, item, items.length, rate, voices, next]);

  // A note whose script could not come is skipped after a moment.
  useEffect(() => {
    if (!failed || !playing) return;
    const id = window.setTimeout(next, 2500);
    return () => window.clearTimeout(id);
  }, [failed, playing, next]);

  // Listening time, counted while playing.
  useEffect(() => {
    if (!playing) { lastTick.current = null; return; }
    lastTick.current = Date.now();
    const id = window.setInterval(() => {
      const now = Date.now();
      if (lastTick.current !== null) listened.current += (now - lastTick.current) / 1000;
      lastTick.current = now;
    }, 1000);
    return () => window.clearInterval(id);
  }, [playing]);

  const pause = () => {
    token.current += 1;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setPlaying(false);
  };

  const close = useCallback(() => {
    token.current += 1;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    // A minute or more of listening goes to today's study time (no questions counted).
    const seconds = Math.round(listened.current);
    if (seconds >= 60) {
      void fetch(`${API_BASE}/practice/session`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ total: 0, correct: 0, seconds }) })
        .then(() => fetchStudyStats()).catch(() => undefined);
    }
    onClose();
  }, [profileId, fetchStudyStats, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !minimized) close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, minimized]);

  const title = item < 0 ? '오프닝' : item >= items.length ? '마무리' : current!.kind === 'record' ? current!.title : `용어 퀴즈 · ${current!.planet}`;
  const position = item < 0 ? '시작' : item >= items.length ? '끝' : `${item + 1} / ${items.length}`;
  const controls = (
    <div className="flex items-center gap-2">
      {playing
        ? <button onClick={pause} className="rounded-xl bg-white/10 px-4 py-2 text-white hover:bg-white/15">일시정지</button>
        : <button onClick={() => { if (item >= items.length) { setItem(-1); setLine(0); } setPlaying(true); }} className="rounded-xl bg-hologram-cyan px-4 py-2 font-medium text-black hover:bg-white">재생</button>}
      <button onClick={next} disabled={item >= items.length} className="rounded-xl px-3 py-2 text-white/70 hover:text-white disabled:opacity-30">다음</button>
    </div>
  );

  if (items.length === 0) {
    return (
      <div className="fixed inset-0 z-[715] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm" onClick={onClose}>
        <div className="w-[min(30rem,94vw)] rounded-3xl border border-white/10 bg-[#070b16]/95 p-7 text-white shadow-2xl" onClick={e => e.stopPropagation()}>
          <p className="text-sm tracking-widest text-hologram-cyan/80">우주 라디오</p>
          <p className="mt-2 text-xl">방송할 기록이 아직 없어요.</p>
          <p className="mt-2 text-white/60">기록을 남기면 복습할 차례가 된 내용으로 방송을 꾸며 드려요.</p>
          <div className="mt-6 flex justify-end"><button onClick={onClose} className="rounded-xl px-4 py-2.5 text-white/70 hover:text-white">닫기</button></div>
        </div>
      </div>
    );
  }

  if (minimized) {
    return (
      <div className="fixed bottom-6 left-6 z-[715] flex w-[min(26rem,90vw)] items-center gap-3 rounded-2xl border border-white/10 bg-[#070b16]/95 px-4 py-3 text-white shadow-2xl pointer-events-auto">
        <Waves on={playing} />
        <button onClick={() => setMinimized(false)} className="min-w-0 flex-1 text-left">
          <p className="text-xs text-hologram-cyan/80">우주 라디오 · {position}</p>
          <p className="truncate text-sm text-white/90">{title}</p>
        </button>
        {controls}
        <button onClick={close} aria-label="라디오 끄기" className="rounded-lg px-2 py-1 text-white/50 hover:text-white">끄기</button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[715] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm" onClick={() => setMinimized(true)}>
      <div className="custom-scrollbar max-h-[90vh] w-[min(46rem,96vw)] overflow-y-auto rounded-3xl border border-white/10 bg-[#070b16]/95 p-8 text-white shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="flex items-center gap-3 text-sm tracking-widest text-hologram-cyan/80"><Waves on={playing} />우주 라디오 · 오늘의 복습 방송</p>
            <h2 className="mt-2 text-3xl">{title}</h2>
            <p className="mt-1 text-white/55">{position}{current && current.planet ? ` · ${current.planet}` : ''}</p>
          </div>
          <div className="flex shrink-0 gap-1">
            <button onClick={() => setMinimized(true)} className="rounded-xl px-3 py-2 text-white/70 hover:text-white">작게 보기</button>
            <button onClick={close} className="rounded-xl px-3 py-2 text-white/70 hover:text-white">끄기</button>
          </div>
        </div>

        <section className="mt-6 min-h-[12rem] rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          {!lines && !failed && <p className="animate-pulse text-white/60">방송 원고를 준비하는 중이에요…</p>}
          {failed && <p className="text-rose-200">{failed} 이 꼭지는 건너뛸게요.</p>}
          {lines && (
            <ul className="space-y-3">
              {lines.map((l, i) => (
                <li key={i} className={`leading-7 transition-colors ${i === line ? 'text-white' : i < line ? 'text-white/45' : 'text-white/25'} ${l.kind === 'question' ? 'font-medium' : ''} ${l.kind === 'host' ? 'text-sm' : 'text-lg'}`}>
                  {l.kind === 'question' && <span className="mr-2 text-sm text-hologram-cyan">질문</span>}
                  {l.kind === 'answer' && <span className="mr-2 text-sm text-emerald-300">답</span>}
                  {l.kind === 'term' && <span className="mr-2 text-sm text-emerald-300">용어</span>}
                  {/* The answer stays hidden until it is read. */}
                  {(l.kind === 'answer' || l.kind === 'term') && i > line ? '…' : l.text}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          {controls}
          <div className="flex items-center gap-1 text-sm">
            <span className="mr-1 text-white/50">빠르기</span>
            {RATES.map(r => (
              <button key={r} onClick={() => setRate(r)} className={`rounded-lg px-2.5 py-1 ${rate === r ? 'bg-white/10 text-white' : 'text-white/55 hover:text-white'}`}>{r}×</button>
            ))}
          </div>
        </div>
        <p className="mt-3 text-xs text-white/40">창 밖을 누르거나 '작게 보기'를 누르면 듣는 동안 다른 화면을 쓸 수 있어요. 1분 넘게 들으면 오늘 공부 시간에 더해져요.</p>
      </div>
    </div>
  );
}

/** Space radio, from the HUD. */
export const RadioPlayer = () => {
  const open = useAppStore(s => s.radioOpen);
  const setOpen = useAppStore(s => s.setRadioOpen);
  if (!open) return null;
  return createPortal(<Player onClose={() => setOpen(false)} />, document.body);
};
