import { ghostShare, timeText, type Run } from '../utils/race';

const Ship = ({ ghost }: { ghost?: boolean }) => (
  <svg viewBox="0 0 28 16" className="h-4 w-7" aria-hidden="true">
    <path d="M2 8 L10 3 L22 3 L27 8 L22 13 L10 13 Z" fill={ghost ? 'rgba(255,255,255,0.12)' : 'rgba(var(--accent-rgb),0.85)'}
      stroke={ghost ? 'rgba(255,255,255,0.55)' : 'white'} strokeWidth="1.2" strokeDasharray={ghost ? '2 2' : undefined} />
  </svg>
);

/** Me against the last round: two ships on a track, the ghost following its old timeline. */
export function RaceTrack({ ghost, share, seconds }: { ghost: Run; share: number; seconds: number }) {
  const ghostAt = ghostShare(ghost, seconds);
  const lead = share - ghostAt;
  return (
    <div className="mx-10 mt-3">
      <div className="relative h-9">
        <div className="absolute left-0 right-0 top-1/2 h-px bg-white/[0.08]" />
        <div className="absolute top-0 -translate-x-1/2 transition-[left] duration-500" style={{ left: `${ghostAt * 100}%` }}><Ship ghost /></div>
        <div className="absolute bottom-0 -translate-x-1/2 transition-[left] duration-300" style={{ left: `${share * 100}%` }}><Ship /></div>
      </div>
      <p className="text-xs text-white/50">
        과거의 나 ({ghost.at.slice(5, 10).replace('-', '/')}, {ghost.correct}/{ghost.total} · {timeText(ghost.seconds)})
        {' · '}{Math.abs(lead) < 0.04 ? '나란히 달리는 중' : lead > 0 ? '내가 앞서는 중' : '유령이 앞서는 중'}
      </p>
    </div>
  );
}
