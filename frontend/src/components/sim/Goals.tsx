import { useState } from 'react';
import { useAppStore, type KnowledgeRecord } from '../../store/appStore';
import { API_BASE, profileHeaders } from '../../utils/api';
import { readApiResponse, requestErrorMessage } from '../../utils/apiError';
import { scoreFromResults } from '../../utils/practice';
import { labNote, noteForSim, simIdOf, type LabReport } from '../../utils/sim';
import { quiet } from './lab';

interface Goal { id: string; title: string; hint: string }

/** One thing to try at a time. */
export function GoalLine({ goals, reached, held }: { goals: Goal[]; reached: string[]; held?: (id: string) => string }) {
  const [skipped, setSkipped] = useState(0);
  const left = goals.filter(g => !reached.includes(g.id));
  const goal = left[skipped % Math.max(1, left.length)];
  if (!goal) return <p className="text-white/70">해 볼 만한 일을 모두 해냈어요.</p>;
  return (
    <p className="min-w-0 text-white/70"><span className="text-white/50">해 볼까요?</span> <span className="text-white" title={goal.hint}>{goal.title}</span> <span className="text-hologram-cyan">{held?.(goal.id)}</span> <button onClick={() => setSkipped(n => n + 1)} className={quiet}>다른 것</button></p>
  );
}

export function GoalList({ goals, reached }: { goals: Goal[]; reached: string[] }) {
  return (
    <>
      <h2 className="mb-3 text-white/70">해 볼 만한 일 {reached.length}/{goals.length}</h2>
      <ul className="mb-4 space-y-2 text-sm leading-6">
        {goals.map(goal => {
          const done = reached.includes(goal.id);
          return <li key={goal.id} className={done ? '' : 'text-white/60'}><span className={done ? 'text-success' : 'text-white/40'}>{done ? '✓' : '○'}</span> {goal.title}{!done && <span className="block pl-5 text-white/45">{goal.hint}</span>}</li>;
        })}
      </ul>
    </>
  );
}

export function EventList({ log }: { log: { at: number; id: string; text: string }[] }) {
  return (
    <>
      <h2 className="mb-2 mt-7 text-white/70">있었던 일</h2>
      <ol className="custom-scrollbar max-h-44 space-y-1.5 overflow-y-auto text-sm leading-6 text-white/70">
        {log.length === 0 && <li>아직 없어요.</li>}
        {log.map((line, i) => <li key={log.length - i}>{line.text}</li>)}
      </ol>
    </>
  );
}

/** Keeps what was brought about as a note, or adds the result to the note the moon already has. Asks for the moon if the lab was opened without one. */
export function KeepNote({ scope, report }: { scope: { moonId?: string; recordId?: string }; report: LabReport }) {
  const profileId = useAppStore(s => s.profileId);
  const fetchRecords = useAppStore(s => s.fetchRecords);
  const fetchStudyStats = useAppStore(s => s.fetchStudyStats);
  const planets = useAppStore(s => s.planets);
  const earlier = useAppStore(s => s.knowledgeRecords.find(r => simIdOf(r) === report.sim.id)?.moonId);
  const [picked, setPicked] = useState('');
  const moonId = scope.moonId ?? (picked || earlier || '');
  const [saved, setSaved] = useState<{ goals: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reached = report.reached.length;
  if (reached === 0) return <p className="text-sm leading-6 text-white/55">하나라도 이루면 알게 된 것을 기록으로 남길 수 있어요.</p>;

  const post = (path: string, body: unknown) => fetch(`${API_BASE}/${path}`, { method: 'POST', headers: profileHeaders(profileId, true), body: JSON.stringify(body) });
  const keep = async () => {
    setBusy(true); setError('');
    try {
      const old = noteForSim(useAppStore.getState().knowledgeRecords, report.sim, moonId, scope.recordId);
      const id = old?.id ?? (await readApiResponse<KnowledgeRecord>(await post('records/', labNote(report, moonId)), '기록을 저장하지 못했어요. 다시 시도해 주세요.')).id;
      // Listed at once, so that pressing again after a failure below adds to this note.
      await fetchRecords();
      const reviewed = await post('practice/record-result', { recordId: id, score: scoreFromResults(reached, report.goals.length) });
      if (!reviewed.ok) throw new Error('review');
      setSaved({ goals: reached, text: old ? '위성에 있던 같은 실험의 기록에 결과를 더했어요.' : '기록으로 남겼어요.' });
    } catch (cause) {
      setError(requestErrorMessage(cause, '기록으로 남기지 못했어요. 백엔드 연결을 확인한 뒤 다시 눌러 주세요.'));
    }
    setBusy(false);
    void fetchRecords(); void fetchStudyStats();
  };

  const done = saved?.goals === reached;
  if (!scope.moonId && !planets.some(p => p.moons.length > 0)) return <p className="text-sm leading-6 text-white/55">행성에 위성을 만들면 알게 된 것을 기록으로 남길 수 있어요.</p>;
  return (
    <div>
      {!scope.moonId && !done && (
        <select aria-label="기록을 남길 위성" value={moonId} onChange={e => setPicked(e.target.value)} className="mb-3 w-full rounded-xl border border-white/15 bg-[#101d24] px-4 py-2 text-sm text-white outline-none focus:border-hologram-cyan">
          <option value="" disabled>어느 위성에 남길까요?</option>
          {planets.map(p => p.moons.map(m => <option key={m.id} value={m.id}>{p.name} · {m.name}</option>))}
        </select>
      )}
      {done ? <p className="text-sm text-white/70" role="status">{saved?.text}</p>
        : <button onClick={() => void keep()} disabled={busy || !moonId} className="w-full rounded-xl border border-hologram-cyan/50 px-4 py-2 text-sm hover:bg-hologram-cyan/10 disabled:opacity-50">{busy ? '저장하는 중…' : `알게 된 것 ${reached}가지 기록하기`}</button>}
      {error && <p className="mt-2 text-sm text-rose-200" role="alert">{error}</p>}
    </div>
  );
}
