import { useEffect, useState } from 'react';
import { useAppStore } from '../../store/appStore';
import { getReviewDueType } from '../../utils/reviewSchedule';

export const DailyTaskPanel = () => {
  const knowledgeRecords = useAppStore(s => s.knowledgeRecords);
  const setSelectedMoonId = useAppStore(s => s.setSelectedMoonId);
  const setSelectedPlanetId = useAppStore(s => s.setSelectedPlanetId);
  const setAlienEncounterPlanetId = useAppStore(s => s.setAlienEncounterPlanetId);
  const setAlienEncounterMoonId = useAppStore(s => s.setAlienEncounterMoonId);
  const setAlienEncounterRecordId = useAppStore(s => s.setAlienEncounterRecordId);
  const planets = useAppStore(s => s.planets);
  const dataLoadError = useAppStore(s => s.planetsLoadError || s.recordsLoadError);
  const [now, setNow] = useState(Date.now);

  // Update time every minute
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(interval);
  }, []);

  const getDueTasks = () => {
    const tasks: any[] = [];

    knowledgeRecords.forEach(record => {
      const dueType = getReviewDueType(record, now);
      if (!dueType) return;
      const stage = record.reviewStage || 0;
      const planet = planets.find(p => p.moons.some(m => m.id === record.moonId));
      tasks.push({
        ...record,
        planetName: planet?.name || 'Unknown Planet',
        stageName: dueType === 'scheduled' ? 'SCHEDULED REVIEW' : ['10분 후 복습', '1일 후 복습', '1주 후 복습', '1달 후 복습'][stage],
        stageNum: stage
      });
    });

    return tasks.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  };

  const dueTasks = getDueTasks();

  const handleTaskClick = (moonId: string, recordId: string, planetId: string | undefined) => {
    if (planetId) {
      setSelectedPlanetId(planetId);
      setAlienEncounterPlanetId(planetId);
    }
    setAlienEncounterRecordId(recordId);
    setAlienEncounterMoonId(moonId);
    setSelectedMoonId(moonId);
  };

  const launchCometQuiz = () => {
    if (knowledgeRecords.length === 0) return;
    const record = knowledgeRecords[Math.floor(Math.random() * knowledgeRecords.length)];
    const planet = planets.find(p => p.moons.some(moon => moon.id === record.moonId));
    if (planet) setAlienEncounterPlanetId(planet.id);
    setAlienEncounterRecordId(record.id);
    setAlienEncounterMoonId(record.moonId);
    setSelectedMoonId(record.moonId);
  };

  const totalArchives = knowledgeRecords.length;
  const avgIntegrity = totalArchives > 0
    ? Math.round(knowledgeRecords.reduce((sum, r) => sum + r.understandingLevel, 0) / totalArchives)
    : 0;
  const masteryCount = knowledgeRecords.filter(r => (r.reviewStage || 0) >= 4).length;
  const masteryPercentage = totalArchives > 0 ? Math.round((masteryCount / totalArchives) * 100) : 0;

  const isSidebarOpen = useAppStore(s => s.isSidebarOpen);

  return (
    <>
      {/* 관제 패널 본체 */}
      <div
        className={`absolute left-0 top-10 bottom-10 pointer-events-auto flex flex-col bg-space-panel/95 backdrop-blur-3xl border-r border-hologram-cyan/30 shadow-[20px_0_50px_rgba(0,0,0,0.9)] z-40 w-[450px] transition-transform duration-500 ease-out ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex-1 flex flex-col p-8 opacity-100 transition-opacity duration-300 delay-150 h-full w-full">
          <div className="flex justify-between items-start mb-6 pb-4 border-b border-hologram-cyan/30">
            <h1 className="text-hologram-cyan text-lg font-bold tracking-widest">DAILY TASKS</h1>
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar pr-2 flex flex-col gap-8">

            <button
              onClick={launchCometQuiz}
              disabled={dataLoadError || knowledgeRecords.length === 0}
              className="w-full rounded-xl border border-orange-400/50 bg-orange-500/10 p-5 text-left transition hover:border-orange-300 hover:bg-orange-500/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold tracking-widest text-orange-300">☄ COMET COLLISION ALERT</span>
                <span className="text-xs text-orange-200/70">RAPID RECALL</span>
              </div>
              <p className="mt-2 text-sm text-white/70">A comet is approaching. Explain a random archive before impact.</p>
            </button>

            {/* PROGRESS METRICS */}
            {dataLoadError ? (
              <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-5 text-sm text-red-100">
                학습 진행 정보를 불러오지 못했습니다.
              </div>
            ) : (
            <div className="bg-black/60 border border-hologram-cyan/40 p-5 rounded-xl shadow-[inset_0_0_20px_rgba(0,229,255,0.1)]">
              <h2 className="text-hologram-cyan text-sm  tracking-widest mb-4 flex items-center gap-2">
                <span className="w-2 h-2 bg-hologram-cyan rounded-full"></span> LEARNING PROGRESS
              </h2>
              <div className="grid grid-cols-2 gap-4 mb-5">
                <div className="bg-white/5 p-3 rounded border border-white/10">
                  <p className="text-hologram-cyan/70 text-[10px]  tracking-widest mb-1">TOTAL ARCHIVES</p>
                  <p className="text-3xl font-light text-white">{totalArchives}</p>
                </div>
                <div className="bg-white/5 p-3 rounded border border-white/10">
                  <p className="text-hologram-cyan/70 text-[10px]  tracking-widest mb-1">AVG INTEGRITY</p>
                  <p className="text-3xl font-light text-hologram-cyan">{avgIntegrity}<span className="text-sm">%</span></p>
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[10px]  text-hologram-cyan mb-2 font-bold">
                  <span>MASTERY (LEVEL 4+)</span>
                  <span>{masteryPercentage}%</span>
                </div>
                <div className="w-full h-3 bg-black/80 rounded-full overflow-hidden border border-hologram-cyan/30">
                  <div className="h-full bg-hologram-cyan shadow-[0_0_10px_#00e5ff] transition-all duration-1000 relative" style={{ width: `${masteryPercentage}%` }}>
                    <div className="absolute top-0 right-0 bottom-0 w-4 bg-white/30 skew-x-[45deg] animate-[pulse_2s_infinite]" />
                  </div>
                </div>
              </div>
            </div>
            )}

            {/* REVIEW TASKS */}
            <div className="flex flex-col gap-4">
              <h2 className="text-hologram-cyan text-sm  tracking-widest mb-2 flex items-center gap-2">
                <span className="text-xl">👽</span> TODAY'S MISSIONS (Feynman Test)
              </h2>
              {dataLoadError ? (
                <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-5 text-sm text-red-100">
                  복습 목록을 불러오지 못했습니다.
                </div>
              ) : dueTasks.length === 0 ? (
                <div className="text-center text-white/50 text-sm p-8 border border-dashed border-hologram-cyan/30 rounded-xl bg-hologram-cyan/5">
                  현재 복습할 과제가 없습니다.<br /><span className="text-xs mt-2 block  text-hologram-cyan/50">SYSTEM OPTIMAL</span>
                </div>
              ) : (
                dueTasks.map(task => (
                  <div
                    key={task.id}
                    onClick={() => {
                      const planet = planets.find(p => p.moons.some(m => m.id === task.moonId));
                      handleTaskClick(task.moonId, task.id, planet?.id);
                    }}
                    className="bg-hologram-cyan/10 border-2 border-hologram-cyan/30 p-5 rounded-xl cursor-pointer hover:bg-hologram-cyan/20 hover:border-hologram-cyan hover:shadow-[0_0_15px_rgba(0,229,255,0.3)] transition-all group relative overflow-hidden shrink-0"
                  >
                    <div className="absolute top-0 right-0 p-4 opacity-20 group-hover:opacity-40 group-hover:scale-125 transition-all text-4xl group-hover:rotate-12">
                      {task.stageNum === 0 ? '🕒' : task.stageNum === 1 ? '☀️' : task.stageNum === 2 ? '📅' : '🌙'}
                    </div>
                    <div className="flex justify-between items-center mb-3">
                      <span className="text-xs  font-bold tracking-widest px-3 py-1 rounded bg-hologram-cyan text-black shadow-[0_0_10px_rgba(0,229,255,0.5)]">
                        {task.stageName}
                      </span>
                      <span className="text-white/70  text-xs truncate max-w-[150px] bg-black/40 px-2 py-1 rounded border border-white/10">
                        {task.planetName}
                      </span>
                    </div>
                    <h3 className="text-white text-lg font-bold mb-2 truncate group-hover:text-hologram-cyan transition-colors">{task.title}</h3>
                    <p className="text-white/80 text-sm line-clamp-2 leading-relaxed">{task.summary || task.content}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};


