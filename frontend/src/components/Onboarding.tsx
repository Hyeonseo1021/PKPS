import { useState } from 'react';
import { useAppStore } from '../store/appStore';

export const Onboarding = () => {
  const [name, setName] = useState('');
  const setUsername = useAppStore(s => s.setUsername);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim()) setUsername(name.trim());
  };

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-space-black z-[200]" style={({ WebkitAppRegion: 'drag' } as any)}>
      <form onSubmit={onSubmit} className="flex flex-col items-center p-8 bg-white/5 backdrop-blur-md rounded-2xl border border-neon-blue shadow-neon-glow" style={({ WebkitAppRegion: 'no-drag' } as any)}>
        <h2 className="text-2xl font-bold text-white mb-6">항성의 이름을 지어주세요</h2>
        <input 
          value={name} 
          onChange={e => setName(e.target.value)} 
          placeholder="예: 현서"
          className="bg-transparent border-b-2 border-neon-blue text-center text-xl text-white outline-none mb-6 pb-2"
          autoFocus
        />
        <button type="submit" className="px-6 py-2 border border-neon-blue rounded hover:bg-neon-blue hover:text-black text-white font-bold transition">
          시작하기
        </button>
      </form>
    </div>
  );
};
