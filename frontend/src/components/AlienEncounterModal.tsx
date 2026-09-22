import { useState } from 'react';
import { useAppStore } from '../store/appStore';

export const AlienEncounterModal = () => {
  const alienEncounterPlanetId = useAppStore(s => s.alienEncounterPlanetId);
  const setAlienEncounterPlanetId = useAppStore(s => s.setAlienEncounterPlanetId);
  const planets = useAppStore(s => s.planets);

  if (!alienEncounterPlanetId) return null;

  const planet = planets.find(p => p.id === alienEncounterPlanetId);
  if (!planet) return null;

  return (
    <div className="absolute inset-0 z-[250] flex items-center justify-center pointer-events-auto bg-black">

      {/* 전체 화면 영상통화 컨테이너 */}
      <div className="relative w-full h-full overflow-hidden bg-black flex flex-col justify-between">

        {/* 1. 배경 외계인 홀로그램 이미지 (Full Screen) */}
        <img
          src="/alien_hologram.jpg"
          alt="Alien Native Video Call"
          className="absolute inset-0 w-full h-full object-contain opacity-90"
        />

        {/* 영상 송출 이펙트 (오버레이) */}
        <div className="absolute inset-0 bg-[linear-gradient(rgba(0,229,255,0.05)_1px,transparent_1px)] bg-[length:100%_4px] pointer-events-none z-10" />
        <div className="absolute inset-0 shadow-[inset_0_0_200px_rgba(0,229,255,0.6)] pointer-events-none z-10 mix-blend-screen" />

        {/* 2. 상단 UI (통화 상태, 타이머, 종료 버튼) */}
        <div className="relative z-20 flex justify-between items-start p-10 w-full pointer-events-none">
          {/* 좌측 상단: 상태표시 */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-4">
              <span className="w-4 h-4 rounded-full bg-red-500 animate-pulse shadow-[0_0_15px_rgba(239,68,68,0.8)]" />
              <span className="text-white  tracking-[0.2em] text-lg shadow-black drop-shadow-md">LIVE SECURE SIGNAL</span>
            </div>
            <p className="text-hologram-cyan  text-sm tracking-widest bg-black/40 px-3 py-1 rounded inline-block backdrop-blur-sm border border-hologram-cyan/30 mt-2">
              TARGET: {planet.name} NATIVE
            </p>
          </div>

          {/* 우측 상단: 타이머 및 종료 */}
          <div className="flex flex-col items-end gap-6 pointer-events-auto">
            <div className="text-white  tracking-widest text-2xl shadow-black drop-shadow-lg">
              00:03:42
            </div>
            <button
              onClick={() => setAlienEncounterPlanetId(null)}
              className="px-8 py-3 bg-red-500/20 border-2 border-red-500/50 text-red-100 hover:bg-red-500/40 hover:text-white transition  text-lg tracking-widest rounded-lg shadow-[0_0_20px_rgba(239,68,68,0.3)] backdrop-blur-md"
            >
              ✕ END CALL
            </button>
          </div>
        </div>

        {/* 3. 하단 UI (자막/대화 내역 및 마이크 조작부) */}
        <div className="relative z-20 w-full p-10 flex items-end justify-between pointer-events-none">

          {/* 좌측 하단: 대화 내역 (자막 느낌) */}
          <div className="w-[600px] flex flex-col gap-4">
            <div className="p-5 bg-black/60 border border-hologram-cyan/30 rounded-2xl backdrop-blur-md shadow-lg pointer-events-auto">
              <p className="text-hologram-cyan/70 text-xs  mb-2">SYSTEM_</p>
              <p className="text-hologram-cyan/90  text-base leading-relaxed">
                [{planet.name}] 행성의 원주민과 영상 교신이 연결되었습니다.
                이들에게 이 행성의 주요 개념을 파인만 기법으로 설명하십시오.
              </p>
            </div>

            <div className="p-6 bg-hologram-cyan/10 border-l-4 border-hologram-cyan rounded-r-2xl backdrop-blur-md shadow-lg pointer-events-auto">
              <p className="text-white/50 text-xs  mb-2">NATIVE</p>
              <p className="text-white text-xl font-light tracking-wide leading-relaxed drop-shadow-md">
                "저한테 지식을 설명해주세요!"
              </p>
            </div>
          </div>

          {/* 우측 하단/중앙: 마이크 입력부 */}
          <div className="flex flex-col items-center gap-6 pointer-events-auto bg-black/50 p-8 rounded-3xl border border-hologram-cyan/20 backdrop-blur-lg">
            <p className="text-white/60  text-sm tracking-widest">HOLD TO TRANSMIT AUDIO</p>

            <button
              className="w-32 h-32 rounded-full bg-hologram-cyan/10 border-4 border-hologram-cyan flex items-center justify-center text-hologram-cyan hover:bg-hologram-cyan hover:text-black hover:shadow-[0_0_50px_rgba(0,229,255,0.6)] transition-all active:scale-95 group relative"
            >
              {/* 애니메이션 물결 효과 */}
              <div className="absolute inset-0 rounded-full border-2 border-hologram-cyan animate-[ping_2s_cubic-bezier(0,0,0.2,1)_infinite] opacity-50" />
              <span className="text-6xl">🎤</span>
            </button>

            <div className="flex gap-2 items-center h-10 mt-2">
              <div className="w-1.5 h-4 bg-hologram-cyan/40 rounded-full animate-pulse" />
              <div className="w-1.5 h-8 bg-hologram-cyan/60 rounded-full animate-pulse" style={{ animationDelay: '0.1s' }} />
              <div className="w-1.5 h-5 bg-hologram-cyan/50 rounded-full animate-pulse" style={{ animationDelay: '0.2s' }} />
              <div className="w-1.5 h-10 bg-hologram-cyan/80 rounded-full animate-pulse" style={{ animationDelay: '0.3s' }} />
              <div className="w-1.5 h-6 bg-hologram-cyan/60 rounded-full animate-pulse" style={{ animationDelay: '0.4s' }} />
              <div className="w-1.5 h-4 bg-hologram-cyan/40 rounded-full animate-pulse" style={{ animationDelay: '0.5s' }} />
            </div>
          </div>

        </div>
      </div>
    </div>
  );
};
