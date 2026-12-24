import { type ReactNode, useEffect, useState } from 'react';
import { useAppStore } from '../store/appStore';
import { AddSubjectModal } from './AddSubjectModal';
import { DailyDiary } from './DailyDiary';
import { SettingsModal } from './SettingsModal';
import { SearchPalette } from './SearchPalette';
import { SpaceEventLayer } from './SpaceEventLayer';
import { FeatureGuide } from './FeatureGuide';

const barButton = 'flex h-9 items-center rounded-xl px-3.5 text-sm text-white/80 transition-colors hover:bg-white/[0.07] hover:text-white';

export const HUD = ({ children }: { children: ReactNode }) => {
  const addPlanet = useAppStore(s => s.addPlanet);
  const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
  const selectedMoonId = useAppStore(s => s.selectedMoonId);
  const alienEncounterPlanetId = useAppStore(s => s.alienEncounterPlanetId);
  const alienEncounterMoonId = useAppStore(s => s.alienEncounterMoonId);
  const isSidebarOpen = useAppStore(s => s.isSidebarOpen);
  const toggleSidebar = useAppStore(s => s.toggleSidebar);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  const practiceScope = useAppStore(s => s.practiceScope);
  const talkScope = useAppStore(s => s.talkScope);
  const setSearchOpen = useAppStore(s => s.setSearchOpen);
  const setConstellationOpen = useAppStore(s => s.setConstellationOpen);
  const setWeeklyOpen = useAppStore(s => s.setWeeklyOpen);
  const setFocusOpen = useAppStore(s => s.setFocusOpen);
  const setRadioOpen = useAppStore(s => s.setRadioOpen);
  const username = useAppStore(s => s.username);
  const planetCount = useAppStore(s => s.planets.length);
  const setTimelapseOpen = useAppStore(s => s.setTimelapseOpen);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const setBadgeCaseOpen = useAppStore(s => s.setBadgeCaseOpen);
  const arrivedCapsules = useAppStore(s => s.capsules.filter(c => c.due).length);
  const setCapsuleVaultOpen = useAppStore(s => s.setCapsuleVaultOpen);
  // No search while speaking into the microphone (alien call or presentation).
  const inCall = Boolean(alienEncounterPlanetId || alienEncounterMoonId || talkScope);

  // Ctrl+K (Cmd+K on Mac) opens search from anywhere except while speaking.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !inCall) {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inCall, setSearchOpen]);
  const isOverlayOpen = Boolean(selectedPlanetId || selectedMoonId || alienEncounterPlanetId || alienEncounterMoonId || practiceScope || talkScope);
  const hudOpacity = isOverlayOpen ? 'opacity-0 pointer-events-none' : 'opacity-100';

  return (
    <div className="relative w-screen h-screen box-border overflow-hidden bg-base font-sans">
      {/* 3D Scene / Content */}
      <div className="absolute inset-0 z-0 pointer-events-auto">
        {children}
      </div>

      {/* Top Drag Region */}
      {/* Leaves the top-left corner free in the planet view: a drag region there would swallow clicks on "행성 화면 나가기". */}
      <div className={`absolute top-0 ${selectedPlanetId ? 'left-64' : 'left-0'} right-0 h-8 z-[200] pointer-events-auto`} style={{ WebkitAppRegion: 'drag' } as any} />

      {/* --- CLEAN MINIMAL SCIFI HUD --- */}
      <div inert={isOverlayOpen} className={`absolute inset-0 z-50 pointer-events-none transition-all duration-700 ${hudOpacity}`}>

        {/* 1. TOP LEFT: 사이드바 & 상태창 (깔끔한 라운드 박스) */}
        <div className={`absolute top-6 left-6 flex items-center gap-4 ${selectedPlanetId ? 'pointer-events-none' : 'pointer-events-auto'}`}>
          <button
            onClick={toggleSidebar}
            className="w-12 h-12 flex flex-col justify-center items-center gap-1.5 rounded-2xl bg-white/5 backdrop-blur-md border border-white/10 hover:border-hologram-cyan/50 transition-all duration-300 group"
          >
            <span className={`w-5 h-[2px] bg-white/80 group-hover:bg-hologram-cyan transition-all duration-300 ${isSidebarOpen ? 'rotate-45 translate-y-[8px]' : ''}`}></span>
            <span className={`w-5 h-[2px] bg-white/80 group-hover:bg-hologram-cyan transition-all duration-300 ${isSidebarOpen ? 'opacity-0' : ''}`}></span>
            <span className={`w-5 h-[2px] bg-white/80 group-hover:bg-hologram-cyan transition-all duration-300 ${isSidebarOpen ? '-rotate-45 -translate-y-[8px]' : ''}`}></span>
          </button>

          <div className="h-12 px-5 flex items-center gap-4 rounded-2xl bg-white/5 backdrop-blur-md border border-white/10 text-sm">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-hologram-cyan animate-pulse"></span>
              <span className="text-white/90">{username ? `${username}의 우주` : '나의 우주'} <span className="text-white/50">· 행성 {planetCount}개</span></span>
            </div>
          </div>
          {arrivedCapsules > 0 && (
            <button
              onClick={() => setCapsuleVaultOpen(true)}
              className="h-12 px-5 flex items-center gap-2 rounded-2xl bg-hologram-cyan/10 backdrop-blur-md border border-hologram-cyan/40 text-sm text-white hover:border-hologram-cyan/80 transition-all duration-300"
            >
              <span className="w-2 h-2 rounded-full bg-hologram-cyan animate-pulse"></span>
              시간 캡슐 {arrivedCapsules}개 도착
            </button>
          )}
        </div>

        {/* 2. TOP RIGHT: 설정 (창 최소화·닫기는 맨 위 오른쪽의 기본 창 버튼) */}
        <div className={`absolute top-14 right-6 flex items-center gap-3 ${selectedPlanetId ? 'pointer-events-none' : 'pointer-events-auto'}`} style={{ WebkitAppRegion: 'no-drag' } as any}>
          {/* One bar in groups: find · go somewhere · look back · help and settings. */}
          <div className="flex h-12 items-center gap-0.5 rounded-2xl border border-white/10 bg-white/5 px-1.5 backdrop-blur-md">
            <button onClick={() => setSearchOpen(true)} className={barButton}>
              검색 <kbd className="ml-1.5 rounded-md border border-white/10 px-1.5 text-xs text-white/50">Ctrl K</kbd>
            </button>
            <span className="mx-1 h-5 w-px bg-white/10" aria-hidden="true" />
            <button onClick={() => setFocusOpen(true)} className={barButton}>집중 항해</button>
            <button onClick={() => setRadioOpen(true)} className={barButton}>우주 라디오</button>
            <button onClick={() => setConstellationOpen(true)} className={barButton}>지식 별자리</button>
            <span className="mx-1 h-5 w-px bg-white/10" aria-hidden="true" />
            <div className="relative">
              <button onClick={() => setArchiveOpen(open => !open)} aria-expanded={archiveOpen} className={`${barButton} ${archiveOpen ? 'bg-white/[0.08] text-white' : ''}`}>
                기록실 <span className="ml-1 text-white/45" aria-hidden="true">▾</span>
              </button>
              {archiveOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setArchiveOpen(false)} aria-hidden="true" />
                  <div className="absolute right-0 top-12 z-20 w-60 rounded-2xl border border-white/10 bg-[#070b16]/95 p-1.5 shadow-2xl">
                    {([
                      ['훈장', '받은 훈장과 다음 목표', () => setBadgeCaseOpen(true)],
                      ['주간 보고서', '지난 7일 요약과 다음 주 항로', () => setWeeklyOpen(true)],
                      ['우주 타임랩스', '태양계가 자라 온 과정', () => setTimelapseOpen(true)],
                    ] as const).map(([name, desc, open]) => (
                      <button key={name} onClick={() => { setArchiveOpen(false); open(); }} className="block w-full rounded-xl px-3.5 py-2.5 text-left hover:bg-white/[0.07]">
                        <span className="block text-sm text-white/92">{name}</span>
                        <span className="block text-xs text-white/50">{desc}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            <span className="mx-1 h-5 w-px bg-white/10" aria-hidden="true" />
            <button onClick={() => setShowGuide(true)} title="기능 안내" aria-label="기능 안내" className={`${barButton} w-9 justify-center px-0`}>?</button>
            <button onClick={() => setShowSettings(true)} className={barButton}>설정</button>
          </div>
        </div>

        {/* 3. BOTTOM CENTER: 메인 액션 버튼 (미니멀 캡슐 형태) */}
        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 pointer-events-auto">
          <button
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-3 h-14 px-8 rounded-full bg-hologram-cyan/10 backdrop-blur-md border border-hologram-cyan/30 hover:bg-hologram-cyan/20 hover:border-hologram-cyan/80 transition-all duration-300 shadow-[0_0_15px_rgba(var(--accent-rgb),0.1)] hover:shadow-[0_0_25px_rgba(var(--accent-rgb),0.2)] group"
          >
            <span className="text-hologram-cyan text-xl font-normal mb-0.5 group-hover:scale-110 transition-transform">+</span>
            <span className="text-hologram-cyan text-md font-medium pt-0.5 group-hover:text-white transition-colors">
              새로운 행성 추가
            </span>
          </button>
        </div>

      </div>

      {/* Modals & Overlays */}
      {showGuide && <FeatureGuide onClose={() => setShowGuide(false)} />}
      {showAddModal && (
        <AddSubjectModal
          title="행성 추가"
          placeholder="행성명"
          showLanguage
          onClose={() => setShowAddModal(false)}
          showSurface
          onSubmit={(name, difficulty, language, surface) => addPlanet(name, difficulty, language, surface)}
        />
      )}

      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
      <SpaceEventLayer hidden={isOverlayOpen} />
      <SearchPalette />

      <DailyDiary />
    </div>
  );
};
