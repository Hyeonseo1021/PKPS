import { useEffect, useRef, useState } from 'react';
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

const Report = ({ report, planetId, moonId, onClose }: { report: ProbeReport; planetId: string; moonId?: string; onClose: () => void }) => (
  <div className="fixed inset-0 z-[950] flex items-center justify-center bg-black/75 backdrop-blur-md pointer-events-auto">
    <div role="dialog" aria-label="탐사 보고서" className="custom-scrollbar max-h-[88vh] w-[min(94vw,46rem)] overflow-y-auto rounded-2xl border border-white/10 bg-panel p-7 shadow-2xl">
      <p className="font-mono text-sm text-hologram-cyan">탐사 보고서</p>
      {report.kind === 'moons'
        ? <MoonReport planet={report.planet} candidates={report.candidates} planetId={planetId} />
        : report.kind === 'weak'
          ? <WeakReport report={report} onPractise={onClose} />
          : <SupplyReport report={report} moonId={moonId} />}
      <div className="mt-6 flex justify-end">
        <button onClick={onClose} className="rounded-lg border border-white/15 px-5 py-2 text-sm text-white/85 hover:bg-white/[0.06]">보고서 닫기</button>
      </div>
    </div>
  </div>
);

const MoonReport = ({ planet, candidates, planetId }: { planet: string; candidates: MoonCandidate[]; planetId: string }) => {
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
  return (
    <>
      <h2 className="mt-1 text-2xl text-white">{planet}에서 미개척 위성 {candidates.length}개 발견</h2>
      <p className="mt-2 text-sm text-white/65">마음에 드는 주제를 위성으로 띄우면 바로 기록을 쌓을 수 있어요.</p>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      <ul className="mt-5 flex flex-col gap-2">
        {candidates.map(c => (
          <li key={c.name} className="flex items-start gap-4 rounded-xl border border-white/[0.08] p-4">
            <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: getDifficultyColor(c.difficulty) }} />
            <div className="min-w-0 flex-1">
              <p className="text-white">{c.name} <span className="ml-1 text-sm text-white/55">난이도 {c.difficulty} · {difficultyLabel(c.difficulty)}</span></p>
              {c.why && <p className="mt-1 text-sm leading-6 text-white/72">{c.why}</p>}
            </div>
            {made.has(c.name)
              ? <span className="shrink-0 pt-1 text-sm text-hologram-cyan">띄웠어요 ✓</span>
              : <button onClick={() => void launch(c)} className="shrink-0 rounded-lg bg-hologram-cyan px-3.5 py-1.5 text-sm font-medium text-black hover:bg-white">위성 띄우기</button>}
          </li>
        ))}
      </ul>
    </>
  );
};

const SupplyReport = ({ report, moonId }: { report: Extract<ProbeReport, { kind: 'supplies' }>; moonId?: string }) => {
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

  return (
    <>
      <h2 className="mt-1 text-2xl text-white">{report.moon} 보급품 {report.items.length}개</h2>
      <p className="mt-2 text-sm text-white/65">검색에서 실제로 찾은 자료만 실었어요. 담을 것만 고르세요.</p>
      {(report.emptyKinds.length > 0 || report.failedSources.length > 0) && (
        <p className="mt-2 text-sm text-white/55">
          {report.emptyKinds.length > 0 && `이번엔 못 찾음: ${report.emptyKinds.map(kindLabel).join(', ')}. `}
          {report.failedSources.length > 0 && `연락이 안 된 기지: ${report.failedSources.join(', ')}`}
        </p>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      {report.items.length === 0 && <p className="mt-6 rounded-xl border border-dashed border-white/[0.12] px-4 py-6 text-sm text-white/70">이번 탐사에서는 쓸 만한 보급품을 못 찾았어요. 위성 이름을 더 구체적으로 바꾸거나 다른 종류로 다시 보내 보세요.</p>}
      {byKind(report.items).map(group => (
        <section key={group.kind} className="mt-5">
          <h3 className="text-sm text-white/65">{group.label}</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {group.items.map(item => (
              <li key={item.url} className="flex gap-3 rounded-xl border border-white/[0.08] p-4">
                <input type="checkbox" checked={picked.has(item.url)} onChange={() => toggle(item)} disabled={saved} aria-label="자료함에 담기" className="mt-1.5 h-4 w-4 shrink-0 accent-[var(--accent)]" />
                <div className="min-w-0">
                  <a href={item.url} target="_blank" rel="noreferrer" className="text-white underline decoration-white/25 underline-offset-4 hover:decoration-white">{item.title}</a>
                  <p className="mt-0.5 text-xs text-white/50">{[item.source, item.meta].filter(Boolean).join(' · ')}</p>
                  {(item.reason || item.summary) && <p className="mt-1.5 line-clamp-3 text-sm leading-6 text-white/72">{item.reason || item.summary}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {report.items.length > 0 && (
        <div className="mt-5 flex justify-end">
          {saved
            ? <span className="text-sm text-hologram-cyan">위성 자료함에 담았어요 ✓</span>
            : <button onClick={() => void save()} disabled={picked.size === 0 || saving || !moonId} className="rounded-lg bg-hologram-cyan px-5 py-2 text-sm font-medium text-black hover:bg-white disabled:opacity-30">
                {saving ? '담는 중…' : `자료함에 담기 (${picked.size})`}
              </button>}
        </div>
      )}
    </>
  );
};

const WeakReport = ({ report, onPractise }: { report: Extract<ProbeReport, { kind: 'weak' }>; onPractise: () => void }) => {
  const openPractice = useAppStore(s => s.openPractice);
  const practise = () => {
    openPractice({
      kind: 'weak',
      recordIds: report.spots.filter(s => s.kind === 'record').map(s => s.id),
      termIds: report.spots.filter(s => s.kind === 'term').map(s => s.id),
    });
    onPractise();
  };
  return (
    <>
      <h2 className="mt-1 text-2xl text-white">{report.planet}의 약한 지점 {report.spots.length}곳 보강</h2>
      <p className="mt-2 text-sm text-white/65">어디서 막혔는지 짚고, 확인 문제로 바로 점검해 보세요.</p>
      <ul className="mt-5 flex flex-col gap-3">
        {report.spots.map(spot => <WeakCard key={`${spot.kind}:${spot.id}`} spot={spot} />)}
      </ul>
      {report.spots.length > 0 && (
        <div className="mt-5 flex justify-end">
          <button onClick={practise} className="rounded-lg bg-hologram-cyan px-5 py-2 text-sm font-medium text-black hover:bg-white">이 약점들로 연습하기</button>
        </div>
      )}
    </>
  );
};

const WeakCard = ({ spot }: { spot: WeakFinding }) => {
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
  return (
    <li className="rounded-xl border border-white/[0.08] p-5">
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-lg text-white">{spot.title}</span>
        <span className="text-sm text-white/50">{spot.kind === 'term' ? '용어' : '기록'}</span>
        {spot.reasons.map(r => <span key={r} className="rounded-md bg-danger/10 px-2 py-0.5 text-xs text-danger">{r}</span>)}
      </p>
      {spot.roots && spot.roots.length > 0 && (
        <p className="mt-3 rounded-lg bg-danger/[0.08] px-3 py-2 text-sm text-white/85">
          <span className="mr-2 text-danger/90">먼저 다질 개념</span>
          {spot.roots.map(r => `${r.name} (이해도 ${r.mastery}%)`).join(', ')}
        </p>
      )}
      {note ? (
        <div className="mt-3 flex flex-col gap-2 text-sm leading-6">
          {note.gap && <p className="text-white/85"><span className="mr-2 text-white/50">막힌 지점</span>{note.gap}</p>}
          {note.points.length > 0 && (
            <ul className="ml-1 flex flex-col gap-1 text-white/85">
              {note.points.map(p => <li key={p}>· {p}</li>)}
            </ul>
          )}
          {note.hook && <p className="text-hologram-cyan/90"><span className="mr-2 text-white/50">기억 고리</span>{note.hook}</p>}
          {note.question && (
            <div className="mt-1 rounded-lg bg-white/[0.04] px-3 py-2.5">
              <p className="text-white"><span className="mr-2 text-white/50">확인 문제</span>{note.question}</p>
              {shown
                ? <p className="mt-1.5 text-white/80"><span className="mr-2 text-white/50">정답</span>{note.answer}</p>
                : <button onClick={() => setShown(true)} className="mt-1.5 text-sm text-white/65 underline underline-offset-4 hover:text-white">머릿속으로 답한 뒤 정답 보기</button>}
            </div>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm text-white/60">이번엔 보강 메모를 받지 못했어요. 아래 연습으로 다시 점검해 보세요.</p>
      )}
      {spot.supplies.length > 0 && (
        <div className="mt-4 border-t border-white/[0.06] pt-3">
          <p className="text-xs text-white/55">함께 볼 설명 자료</p>
          <ul className="mt-1.5 flex flex-col gap-1">
            {spot.supplies.map(item => (
              <li key={item.url} className="text-sm">
                <span className="mr-2 text-white/45">{kindLabel(item.kind)}</span>
                <a href={item.url} target="_blank" rel="noreferrer" className="text-white/90 underline decoration-white/25 underline-offset-4 hover:decoration-white">{item.title}</a>
              </li>
            ))}
          </ul>
          {spot.moonId && (
            saved
              ? <p className="mt-2 text-xs text-hologram-cyan">위성 자료함에 담았어요 ✓</p>
              : <button onClick={() => void save()} className="mt-2 text-xs text-white/65 underline underline-offset-4 hover:text-white">위성 자료함에 담기</button>
          )}
          {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
        </div>
      )}
    </li>
  );
};
