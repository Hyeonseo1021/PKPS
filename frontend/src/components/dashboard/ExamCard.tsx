import { useState } from 'react';
import { useAppStore, type Planet } from '../../store/appStore';
import { requestErrorMessage } from '../../utils/apiError';
import { dDay, examStatus } from '../../utils/exam';

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Exam mode on a subject: set a date, see D-day and the pace needed to finish reviews before it. */
export const ExamCard = ({ planet, now }: { planet: Planet; now: number }) => {
  const records = useAppStore(s => s.knowledgeRecords);
  const terms = useAppStore(s => s.terms);
  const setExam = useAppStore(s => s.setExam);
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(planet.examDate ?? '');
  const [name, setName] = useState(planet.examName ?? '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const status = examStatus(planet, records, terms, now);

  const save = async (examDate: string | null) => {
    setBusy(true);
    setNote('');
    try {
      const moved = await setExam(planet.id, examDate, name.trim());
      setEditing(false);
      setNote(examDate
        ? (moved > 0 ? `시험 뒤로 잡혀 있던 복습 ${moved}개를 시험 전으로 당겼어요.` : '시험 날짜를 저장했어요.')
        : '시험 날짜를 지웠어요. 복습 간격이 원래대로 돌아가요.');
    } catch (cause) {
      setNote(requestErrorMessage(cause, '시험 날짜를 저장하지 못했습니다.'));
    } finally {
      setBusy(false);
    }
  };

  if (editing || !status) {
    if (!editing) {
      return (
        <button onClick={() => { setEditing(true); setNote(''); }} className="rounded-xl border border-dashed border-white/15 py-3 text-base text-white/78 transition-colors hover:border-white/30 hover:text-white">
          시험 날짜 정하기
          {note && <span className="mt-1 block text-sm text-white/65">{note}</span>}
        </button>
      );
    }
    return (
      <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
        <p className="text-base text-white/85">시험 날짜를 정하면 이 과목의 복습이 모두 시험 전으로 맞춰져요.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input value={name} onChange={event => setName(event.target.value)} placeholder="중간고사" maxLength={60}
            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-transparent px-3 py-2 text-base text-white placeholder:text-white/45 focus:border-hologram-cyan/60 focus:outline-none" />
          <input type="date" value={date} min={localToday()} onChange={event => setDate(event.target.value)}
            className="rounded-lg border border-white/15 bg-transparent px-3 py-2 text-base text-white [color-scheme:dark] focus:border-hologram-cyan/60 focus:outline-none" />
        </div>
        <div className="mt-3 flex justify-end gap-2">
          {planet.examDate && (
            <button onClick={() => void save(null)} disabled={busy} className="mr-auto rounded-lg px-3 py-2 text-base text-danger hover:bg-danger/10 disabled:opacity-40">시험 지우기</button>
          )}
          <button onClick={() => setEditing(false)} disabled={busy} className="rounded-lg px-3 py-2 text-base text-white/72 hover:text-white disabled:opacity-40">취소</button>
          <button onClick={() => void save(date)} disabled={busy || !/^\d{4}-\d{2}-\d{2}$/.test(date)} className="rounded-lg bg-hologram-cyan px-4 py-2 text-base font-medium text-black hover:bg-white disabled:opacity-40">
            {busy ? '맞추는 중…' : '저장'}
          </button>
        </div>
        {note && <p className="mt-2 text-base text-white/72">{note}</p>}
      </div>
    );
  }

  const past = status.daysLeft < 0;
  return (
    <div className={`rounded-2xl border p-4 ${past ? 'border-white/[0.06] bg-black/20' : 'border-warning/30 bg-warning/[0.06]'}`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-white">{status.name} <span className={past ? 'text-white/65' : 'text-warning'}>{dDay(status.daysLeft)}</span></p>
        <button onClick={() => { setDate(planet.examDate ?? ''); setName(planet.examName ?? ''); setEditing(true); setNote(''); }} className="text-xs text-white/65 hover:text-white">바꾸기</button>
      </div>
      <p className="mt-1 text-base text-white/72">
        {past ? '시험이 끝났어요. 날짜를 지우거나 다음 시험으로 바꿔 주세요.'
          : status.daysLeft === 0 ? '오늘이 시험이에요. 마지막으로 약한 것만 훑어봐요.'
            : status.remaining > 0 ? `시험 전까지 복습 ${status.remaining}개 · 하루 약 ${status.perDay}개` : '시험 전 복습을 다 끝냈어요.'}
      </p>
      {note && <p className="mt-2 text-sm text-white/65">{note}</p>}
    </div>
  );
};
