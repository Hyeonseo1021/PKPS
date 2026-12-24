import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { difficultyLabel, getDifficultyColor, useAppStore } from '../store/appStore';
import { API_BASE, profileHeaders } from '../utils/api';
import { readApiResponse, requestErrorMessage } from '../utils/apiError';
import {
  byKind, flightLog, kindLabel, MIN_FLIGHT_MS, RETURN_MS,
  type FoundSupply, type MoonCandidate, type ProbeReport, type ProbeRequest, type WeakFinding,
} from '../utils/exploration';

type Outcome = { report: ProbeReport } | { error: string };

async function explore(request: ProbeRequest, profileId: string | null): Promise<ProbeReport> {
  const body = request.kind === 'moons' ? { planetId: request.planetId }
    : request.kind === 'weak' ? { planetId: request.planetId, spots: request.spots }
    : { moonId: request.moonId, kinds: request.kinds };
  const res = await fetch(`${API_BASE}/exploration/${request.kind}`, {
    method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify(body),
  });
  const data = await readApiResponse<Record<string, unknown>>(res, '탐사선과 연락이 끊겼어요. 백엔드와 LM Studio를 확인해 주세요.');
  return { kind: request.kind, ...data } as ProbeReport;
}

/** The probe's trip: radio log while it is out, then the exploration report.
 *  Mounted once for the whole app, so a trip goes on whatever screen is open. */
export const ProbeMission = () => {
  const probe = useAppStore(s => s.probe);
  const profileId = useAppStore(s => s.profileId);
  const planets = useAppStore(s => s.planets);
  const probeReturning = useAppStore(s => s.probeReturning);
  const clearProbe = useAppStore(s => s.clearProbe);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [now, setNow] = useState(Date.now);
  const sent = useRef<number | null>(null);

  // One request per launch; the answer waits until the probe has been out a little while.
  useEffect(() => {
    if (!probe || sent.current === probe.launchedAt) return;
    sent.current = probe.launchedAt;
    const launchedAt = probe.launchedAt;
    void (async () => {
      let result: Outcome;
      try {
        result = { report: await explore(probe.request, profileId) };
      } catch (cause) {
        result = { error: requestErrorMessage(cause, '탐사선과 연락이 끊겼어요. 백엔드와 LM Studio를 확인해 주세요.') };
      }
      const wait = Math.max(0, launchedAt + MIN_FLIGHT_MS - Date.now());
      window.setTimeout(() => {
        if (useAppStore.getState().probe?.launchedAt !== launchedAt) return;
        setOutcome(result);
        if ('report' in result) probeReturning();
      }, wait);
    })();
  }, [probe, profileId, probeReturning]);

  useEffect(() => {
    if (!probe) return;
    const timer = window.setInterval(() => setNow(Date.now()), 400);
    return () => window.clearInterval(timer);
  }, [probe]);

  if (!probe) return null;
  const planet = planets.find(p => p.id === probe.request.planetId);
  const moon = probe.request.kind === 'supplies' ? planet?.moons.find(m => m.id === (probe.request as { moonId: string }).moonId) : undefined;
  const close = () => { setOutcome(null); clearProbe(); };

  const landed = probe.returningAt !== null && now - probe.returningAt >= RETURN_MS;
  if (outcome && 'report' in outcome && landed) {
    return <Report report={outcome.report} planetId={probe.request.planetId} moonId={moon?.id} onClose={close} />;
  }

  const lines = flightLog(probe.request, { planet: planet?.name ?? '', moon: moon?.name, moonCount: planet?.moons.length ?? 0 }, now - probe.launchedAt);
  const returning = probe.returningAt !== null;
  return (
    <div role="status" aria-live="polite" className="fixed bottom-6 right-6 z-[900] w-[min(92vw,32rem)] rounded-2xl border border-white/10 bg-panel/95 p-6 text-white shadow-2xl backdrop-blur-xl pointer-events-auto">
      <p className="flex items-center gap-2 text-base text-white/75">
        <span className={`h-2.5 w-2.5 rounded-full ${outcome && 'error' in outcome ? 'bg-danger' : 'animate-pulse bg-hologram-cyan'}`} />
        탐사선 {probe.request.kind === 'moons' ? '미개척 위성 탐사' : probe.request.kind === 'weak' ? '약점 탐사' : '보급품 탐사'}
      </p>
      <ol className="mt-4 flex flex-col gap-2 text-base leading-7 text-white/90">
        {lines.slice(-5).map(line => <li key={line}>› {line}</li>)}
        {returning && <li className="text-hologram-cyan">› 신호 수신! 탐사 보고서를 싣고 귀환 중</li>}
      </ol>
      {outcome && 'error' in outcome && (
        <div className="mt-4">
          <p role="alert" className="text-base text-danger">› 신호 두절: {outcome.error}</p>
          <div className="mt-3 flex justify-end gap-2">
            <button onClick={close} className="rounded-lg px-4 py-2 text-base text-white/70 hover:text-white">닫기</button>
            <button
              onClick={() => { const request = probe.request; close(); useAppStore.getState().launchProbe(request); }}
              className="rounded-lg border border-white/20 px-4 py-2 text-base text-white hover:bg-white/[0.06]"
            >
              다시 보내기
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

const MISSION: Record<ProbeReport['kind'], string> = { moons: '미개척 위성 탐사', weak: '약점 탐사', supplies: '보급품 탐사' };

type Stat = { label: string; value: string; tone?: 'alert' | 'ok' };

/** The report window, in the same style as the weekly report. Rendered on body above everything
 *  (the HUD buttons must not show through), with the actions in a footer that stays in view. */
const ReportFrame = ({ kind, target, headline, stats, actions, onClose, children }: {
  kind: ProbeReport['kind']; target: string; headline: string; stats: Stat[]; actions?: React.ReactNode; onClose: () => void; children: React.ReactNode;
}) => {
  const [received] = useState(() => new Date());
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const stamp = `${received.getMonth() + 1}월 ${received.getDate()}일 ${String(received.getHours()).padStart(2, '0')}:${String(received.getMinutes()).padStart(2, '0')} 귀환`;

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 p-4 text-white backdrop-blur-md pointer-events-auto">
      <div role="dialog" aria-modal="true" aria-label="탐사 보고서" className="flex max-h-[90vh] w-[min(56rem,94vw)] flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#070b16]/95 shadow-2xl">
        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-8">
          <p className="text-sm tracking-widest text-hologram-cyan/80">탐사 보고서 · {MISSION[kind]}</p>
          <h2 className="mt-1 text-3xl text-white">{headline}</h2>
          <p className="mt-2 text-white/60">{target} · {stamp}</p>
          {stats.length > 0 && (
            <div className="mt-6 grid grid-cols-2 gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5 sm:grid-cols-4">
              {stats.map(s => (
                <div key={s.label}>
                  <div className={`text-2xl ${s.tone === 'alert' ? 'text-rose-200' : s.tone === 'ok' ? 'text-hologram-cyan' : 'text-white'}`}>{s.value}</div>
                  <div className="mt-0.5 text-sm text-white/55">{s.label}</div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-6">{children}</div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-white/10 px-8 py-4">
          {actions}
          <button onClick={onClose} className="rounded-xl px-4 py-2.5 text-white/70 hover:text-white">닫기</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

/** A heading inside a report, like the weekly report's section titles. */
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mt-6 first:mt-0">
    <h3 className="mb-3 text-sm font-medium tracking-wide text-hologram-cyan">{title}</h3>
    {children}
  </section>
);

const card = 'rounded-2xl border border-white/10 bg-white/[0.03]';
const primary = 'rounded-xl bg-hologram-cyan px-5 py-2.5 font-medium text-black hover:bg-white disabled:opacity-30';

const Report = ({ report, planetId, moonId, onClose }: { report: ProbeReport; planetId: string; moonId?: string; onClose: () => void }) =>
  report.kind === 'moons'
    ? <MoonReport planet={report.planet} candidates={report.candidates} planetId={planetId} onClose={onClose} />
    : report.kind === 'weak'
      ? <WeakReport report={report} onClose={onClose} />
      : <SupplyReport report={report} moonId={moonId} onClose={onClose} />;

const MoonReport = ({ planet, candidates, planetId, onClose }: { planet: string; candidates: MoonCandidate[]; planetId: string; onClose: () => void }) => {
  const addMoon = useAppStore(s => s.addMoon);
  const [made, setMade] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const busy = useRef(false);
  const launch = async (c: MoonCandidate) => {
    if (busy.current || made.has(c.name)) return;
    busy.current = true;
    setError('');
    try {
      await addMoon(planetId, c.name, c.difficulty);
      setMade(s => new Set(s).add(c.name));
    } catch (cause) {
      setError(requestErrorMessage(cause, '위성을 띄우지 못했습니다.'));
    } finally {
      busy.current = false;
    }
  };
  const hardest = candidates.reduce((m, c) => Math.max(m, c.difficulty), 0);
  return (
    <ReportFrame
      kind="moons" target={planet} onClose={onClose}
      headline={candidates.length ? `미개척 위성 ${candidates.length}개 발견` : '새로 띄울 위성을 찾지 못했어요'}
      stats={[
        { label: '발견한 후보', value: String(candidates.length), tone: 'ok' },
        { label: '띄운 위성', value: String(made.size) },
        { label: '가장 높은 난이도', value: hardest ? String(hardest) : '-' },
        { label: '남은 후보', value: String(candidates.length - made.size) },
      ]}
    >
      <Section title="후보 주제">
        <p className="mb-3 text-sm text-white/65">마음에 드는 주제를 위성으로 띄우면 바로 기록을 쌓을 수 있어요.</p>
        {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
        <ul className="flex flex-col gap-2">
          {candidates.map(c => (
            <li key={c.name} className={`flex items-start gap-4 p-4 ${card}`}>
              <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: getDifficultyColor(c.difficulty) }} />
              <div className="min-w-0 flex-1">
                <p className="text-white">{c.name} <span className="ml-1 text-sm text-white/55">난이도 {c.difficulty} · {difficultyLabel(c.difficulty)}</span></p>
                {c.why && <p className="mt-1 text-sm leading-6 text-white/72">{c.why}</p>}
              </div>
              {made.has(c.name)
                ? <span className="shrink-0 pt-1 text-sm text-hologram-cyan">띄웠어요</span>
                : <button onClick={() => void launch(c)} className="shrink-0 rounded-lg bg-hologram-cyan px-3.5 py-1.5 text-sm font-medium text-black hover:bg-white">위성 띄우기</button>}
            </li>
          ))}
        </ul>
      </Section>
    </ReportFrame>
  );
};

const SupplyReport = ({ report, moonId, onClose }: { report: Extract<ProbeReport, { kind: 'supplies' }>; moonId?: string; onClose: () => void }) => {
  const profileId = useAppStore(s => s.profileId);
  const bumpSupplies = useAppStore(s => s.bumpSupplies);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(report.items.map(i => i.url)));
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const items = report.items.filter(i => picked.has(i.url));
    if (!moonId || items.length === 0 || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/exploration/box`, {
        method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ moonId, items }),
      });
      await readApiResponse<unknown>(res, '자료함에 담지 못했습니다.');
      setSaved(true);
      bumpSupplies();
    } catch (cause) {
      setError(requestErrorMessage(cause, '자료함에 담지 못했습니다. 백엔드 연결을 확인해 주세요.'));
    } finally {
      setSaving(false);
    }
  };
  const toggle = (item: FoundSupply) => setPicked(s => { const next = new Set(s); if (next.has(item.url)) next.delete(item.url); else next.add(item.url); return next; });
  const groups = byKind(report.items);

  return (
    <ReportFrame
      kind="supplies" target={report.moon} onClose={onClose}
      headline={report.items.length ? `보급품 ${report.items.length}개 확보` : '이번엔 보급품을 못 찾았어요'}
      stats={[
        { label: '확보한 자료', value: String(report.items.length), tone: 'ok' },
        { label: '자료 종류', value: String(groups.length) },
        { label: '못 찾은 종류', value: String(report.emptyKinds.length), tone: report.emptyKinds.length ? 'alert' : undefined },
        { label: '연락 끊긴 기지', value: String(report.failedSources.length), tone: report.failedSources.length ? 'alert' : undefined },
      ]}
      actions={report.items.length > 0 && (saved
        ? <span className="px-2 text-sm text-hologram-cyan">위성 자료함에 담았어요</span>
        : <button onClick={() => void save()} disabled={picked.size === 0 || saving || !moonId} className={primary}>{saving ? '담는 중…' : `자료함에 담기 (${picked.size})`}</button>)}
    >
      <p className="text-sm text-white/65">검색에서 실제로 찾은 자료만 실었어요. 담을 것만 고르세요.</p>
      {(report.emptyKinds.length > 0 || report.failedSources.length > 0) && (
        <p className="mt-2 text-xs text-white/55">
          {report.emptyKinds.length > 0 && `못 찾음: ${report.emptyKinds.map(kindLabel).join(', ')}  `}
          {report.failedSources.length > 0 && `연락 끊김: ${report.failedSources.join(', ')}`}
        </p>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      {report.items.length === 0 && <p className="mt-5 rounded-xl border border-dashed border-white/[0.12] px-4 py-6 text-sm text-white/70">위성 이름을 더 구체적으로 바꾸거나 다른 종류로 다시 보내 보세요.</p>}
      <div className="mt-5">
        {groups.map(group => (
          <Section key={group.kind} title={`${group.label} ${group.items.length}개`}>
            <ul className="flex flex-col gap-2">
              {group.items.map(item => (
                <li key={item.url} className={`flex gap-3 p-4 ${card}`}>
                  <input type="checkbox" checked={picked.has(item.url)} onChange={() => toggle(item)} disabled={saved} aria-label="자료함에 담기" className="mt-1.5 h-4 w-4 shrink-0 accent-[var(--accent)]" />
                  <div className="min-w-0">
                    <a href={item.url} target="_blank" rel="noreferrer" className="text-white underline decoration-white/25 underline-offset-4 hover:decoration-white">{item.title}</a>
                    <p className="mt-0.5 text-xs text-white/50">{[item.source, item.meta].filter(Boolean).join(' · ')}</p>
                    {(item.reason || item.summary) && <p className="mt-1.5 line-clamp-3 text-sm leading-6 text-white/72">{item.reason || item.summary}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        ))}
      </div>
    </ReportFrame>
  );
};

const WeakReport = ({ report, onClose }: { report: Extract<ProbeReport, { kind: 'weak' }>; onClose: () => void }) => {
  const openPractice = useAppStore(s => s.openPractice);
  const practise = () => {
    openPractice({
      kind: 'weak',
      recordIds: report.spots.filter(s => s.kind === 'record').map(s => s.id),
      termIds: report.spots.filter(s => s.kind === 'term').map(s => s.id),
    });
    onClose();
  };
  const noted = report.spots.filter(s => s.note).length;
  const roots = new Set(report.spots.flatMap(s => (s.roots ?? []).map(r => r.name))).size;
  const supplies = report.spots.reduce((n, s) => n + s.supplies.length, 0);
  return (
    <ReportFrame
      kind="weak" target={report.planet} onClose={onClose}
      headline={report.spots.length ? `약한 지점 ${report.spots.length}곳 분석 완료` : '약한 지점을 찾지 못했어요'}
      stats={[
        { label: '분석한 지점', value: String(report.spots.length), tone: report.spots.length ? 'alert' : undefined },
        { label: '보강 메모', value: `${noted}/${report.spots.length}`, tone: 'ok' },
        { label: '먼저 다질 개념', value: String(roots), tone: roots ? 'alert' : undefined },
        { label: '설명 자료', value: String(supplies) },
      ]}
      actions={report.spots.length > 0 && <button onClick={practise} className={primary}>이 약점들로 연습하기</button>}
    >
      <Section title="지점별 분석">
        <p className="mb-3 text-sm text-white/65">어디서 막혔는지 짚고, 확인 문제로 바로 점검해 보세요.</p>
        <ul className="flex flex-col gap-3">
          {report.spots.map((spot, i) => <WeakCard key={`${spot.kind}:${spot.id}`} spot={spot} no={i + 1} />)}
        </ul>
      </Section>
    </ReportFrame>
  );
};

const Label = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-white/50">{children}</p>;

const WeakCard = ({ spot, no }: { spot: WeakFinding; no: number }) => {
  const profileId = useAppStore(s => s.profileId);
  const bumpSupplies = useAppStore(s => s.bumpSupplies);
  const [shown, setShown] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const note = spot.note;
  const save = async () => {
    if (!spot.moonId || saved) return;
    setError('');
    try {
      const res = await fetch(`${API_BASE}/exploration/box`, {
        method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify({ moonId: spot.moonId, items: spot.supplies }),
      });
      await readApiResponse<unknown>(res, '자료함에 담지 못했습니다.');
      setSaved(true);
      bumpSupplies();
    } catch (cause) {
      setError(requestErrorMessage(cause, '자료함에 담지 못했습니다. 백엔드 연결을 확인해 주세요.'));
    }
  };
  const side = (spot.roots && spot.roots.length > 0) || note?.question || spot.supplies.length > 0;
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 pt-5">
        <span className="text-sm text-white/45">{no}</span>
        <span className="text-lg text-white">{spot.title}</span>
        <span className="text-xs text-white/50">{spot.kind === 'term' ? '용어' : '기록'}</span>
        <span className="flex flex-wrap gap-1.5">
          {spot.reasons.map(r => <span key={r} className="rounded-md bg-danger/10 px-2 py-0.5 text-xs text-danger">{r}</span>)}
        </span>
      </div>
      <div className={`grid gap-5 px-5 pb-5 pt-3 text-sm leading-6 ${side ? 'md:grid-cols-[1.15fr_1fr]' : ''}`}>
        <div className="flex flex-col gap-3">
          {note ? (
            <>
              {note.gap && <div><Label>막힌 지점</Label><p className="mt-1 text-white/90">{note.gap}</p></div>}
              {note.points.length > 0 && (
                <div>
                  <Label>핵심 정리</Label>
                  <ul className="mt-1 flex flex-col gap-1 text-white/85">
                    {note.points.map(p => <li key={p} className="flex gap-2"><span className="text-white/40">·</span><span>{p}</span></li>)}
                  </ul>
                </div>
              )}
              {note.hook && <div><Label>기억 고리</Label><p className="mt-1 text-hologram-cyan/95">{note.hook}</p></div>}
            </>
          ) : (
            <p className="text-white/60">이번엔 보강 메모를 받지 못했어요. 아래 연습으로 다시 점검해 보세요.</p>
          )}
        </div>
        {side && (
          <div className="flex flex-col gap-3">
            {spot.roots && spot.roots.length > 0 && (
              <div className="rounded-xl bg-danger/[0.08] px-3.5 py-3">
                <Label>먼저 다질 개념</Label>
                <p className="mt-1 text-white/90">{spot.roots.map(r => `${r.name} (이해도 ${r.mastery}%)`).join(', ')}</p>
              </div>
            )}
            {note?.question && (
              <div className="rounded-xl bg-white/[0.04] px-3.5 py-3">
                <Label>확인 문제</Label>
                <p className="mt-1 text-white">{note.question}</p>
                {shown
                  ? <p className="mt-2 border-t border-white/[0.08] pt-2 text-white/85"><span className="mr-2 text-xs text-white/50">정답</span>{note.answer}</p>
                  : <button onClick={() => setShown(true)} className="mt-2 text-sm text-white/65 underline underline-offset-4 hover:text-white">머릿속으로 답한 뒤 정답 보기</button>}
              </div>
            )}
            {spot.supplies.length > 0 && (
              <div>
                <Label>함께 볼 설명 자료</Label>
                <ul className="mt-1 flex flex-col gap-1">
                  {spot.supplies.map(item => (
                    <li key={item.url}>
                      <span className="mr-2 text-xs text-white/45">{kindLabel(item.kind)}</span>
                      <a href={item.url} target="_blank" rel="noreferrer" className="text-white/90 underline decoration-white/25 underline-offset-4 hover:decoration-white">{item.title}</a>
                    </li>
                  ))}
                </ul>
                {spot.moonId && (
                  saved
                    ? <p className="mt-1.5 text-xs text-hologram-cyan">위성 자료함에 담았어요</p>
                    : <button onClick={() => void save()} className="mt-1.5 text-xs text-white/65 underline underline-offset-4 hover:text-white">위성 자료함에 담기</button>
                )}
                {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
};
