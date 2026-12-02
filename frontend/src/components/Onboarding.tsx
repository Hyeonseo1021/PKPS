import { useEffect, useState } from 'react';
import { useAppStore } from '../store/appStore';

export const Onboarding = () => {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const { profiles, loadProfiles, selectProfile, setUsername } = useAppStore();
  useEffect(() => { void loadProfiles().catch(() => setError('Unable to load local save slots.')); }, [loadProfiles]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    try {
      setError('');
      await setUsername(name.trim());
    } catch {
      setError('프로필을 만들지 못했습니다. 백엔드 연결을 확인해 주세요.');
    }
  };
  return <div className="absolute inset-0 z-[200] flex items-center justify-center bg-space-black"><div className="w-[420px] rounded-2xl border border-neon-blue bg-white/5 p-8 shadow-neon-glow backdrop-blur-md"><h1 className="mb-2 text-center text-2xl font-bold text-white">PILOT PROFILES</h1><p className="mb-6 text-center text-sm text-white/60">Choose a local save slot or create one.</p>{profiles.map((profile) => <button key={profile.id} onClick={() => selectProfile(profile)} className="mb-2 w-full rounded border border-white/15 px-4 py-3 text-left text-white hover:border-neon-blue">{profile.name}</button>)}<form onSubmit={submit} className="mt-4 flex gap-2"><input value={name} onChange={(event) => setName(event.target.value)} placeholder="New pilot" className="min-w-0 flex-1 border-b-2 border-neon-blue bg-transparent p-2 text-white outline-none"/><button className="border border-neon-blue px-4 text-white">CREATE</button></form>{error && <p className="mt-3 text-sm text-red-300">{error}</p>}</div></div>;
};
