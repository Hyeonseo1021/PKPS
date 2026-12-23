import { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/appStore';

/** Profile picker: each profile is its own solar system. */
export const Onboarding = () => {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const creating = useRef(false);
  const { profiles, loadProfiles, selectProfile, setUsername } = useAppStore();
  useEffect(() => { void loadProfiles().catch(() => setError('프로필 목록을 불러오지 못했습니다. 백엔드 연결을 확인해 주세요.')); }, [loadProfiles]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || creating.current) return;  // a second Enter must not make a second profile
    creating.current = true;
    try {
      setError('');
      await setUsername(name.trim());
    } catch {
      setError('프로필을 만들지 못했습니다. 백엔드 연결을 확인해 주세요.');
    } finally {
      creating.current = false;
    }
  };

  return (
    <div className="absolute inset-0 z-[200] flex items-center justify-center bg-base">
      <div className="w-[min(92vw,30rem)] rounded-2xl border border-white/10 bg-panel p-8">
        <h1 className="text-2xl text-white">어느 태양계로 갈까요?</h1>
        <p className="mt-2 text-sm text-white/70">프로필마다 행성과 기록이 따로 저장돼요.</p>

        {profiles.length > 0 && (
          <ul className="mt-6 flex flex-col gap-1.5">
            {profiles.map(profile => (
              <li key={profile.id}>
                <button
                  onClick={() => selectProfile(profile)}
                  className="flex w-full items-center justify-between rounded-xl border border-white/[0.08] px-4 py-3 text-left text-white transition-colors hover:border-white/25 hover:bg-white/[0.04]"
                >
                  <span>{profile.name}</span>
                  <span className="text-xs text-white/55">{new Date(profile.createdAt).toLocaleDateString()} 시작</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={submit} className="mt-6 border-t border-white/[0.07] pt-6">
          <label htmlFor="new-profile" className="text-sm text-white/78">새 태양계 만들기</label>
          <div className="mt-2 flex gap-2">
            <input
              id="new-profile"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="태양에 붙일 이름"
              maxLength={80}
              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/20 px-3.5 py-2.5 text-white outline-none placeholder:text-white/45 focus:border-white/30"
            />
            <button disabled={!name.trim()} className="rounded-lg bg-hologram-cyan px-4 text-sm font-medium text-black transition-colors hover:bg-white disabled:opacity-30">만들기</button>
          </div>
        </form>
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      </div>
    </div>
  );
};
