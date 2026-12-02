import { useEffect, useRef, useState } from 'react';
import { OrbitMapPanel } from './OrbitMapPanel';
import { useAppStore } from '../../store/appStore';
import { AddSubjectModal } from '../AddSubjectModal';
import { ConfirmModal } from '../ConfirmModal';
import { requestErrorMessage } from '../../utils/apiError';
import { getReviewDueType } from '../../utils/reviewSchedule';

export const MainPlanetDashboard = () => {
  const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
  const setSelectedPlanetId = useAppStore(s => s.setSelectedPlanetId);
  const planet = useAppStore(s => s.planets.find(p => p.id === selectedPlanetId));
  const addMoon = useAppStore(s => s.addMoon);
  const updatePlanet = useAppStore(s => s.updatePlanet);
  const deletePlanet = useAppStore(s => s.deletePlanet);
  const knowledgeRecords = useAppStore(s => s.knowledgeRecords) || [];
  const recordsLoadError = useAppStore(s => s.recordsLoadError);

  const [showAddMoon, setShowAddMoon] = useState(false);
  const [showEditPlanet, setShowEditPlanet] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [operationError, setOperationError] = useState('');
  const [now, setNow] = useState(Date.now);
  const deleteInFlight = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!planet) return null;

  const planetMoonIds = planet.moons.map(m => m.id);
  const planetRecords = knowledgeRecords.filter(r => planetMoonIds.includes(r.moonId));
  const totalRecords = planetRecords.length;
  const dueCount = planetRecords.filter(record => getReviewDueType(record, now) !== null).length;
  const averageUnderstanding = totalRecords > 0
    ? Math.round(planetRecords.reduce((sum, record) => sum + record.understandingLevel, 0) / totalRecords)
    : null;

  const handleDeletePlanet = async () => {
    if (deleteInFlight.current) return;
    deleteInFlight.current = true;
    setIsDeleting(true);
    setOperationError('');
    try {
      await deletePlanet(planet.id);
      setSelectedPlanetId(null);
      setShowDeleteConfirm(false);
    } finally {
      deleteInFlight.current = false;
      setIsDeleting(false);
    }
  };

  return (
    <>
      {/* 우측 플로팅 패널 (여백을 주고 라운드 처리) */}
      <div className="absolute right-8 top-8 bottom-8 w-[420px] p-8 pointer-events-auto flex flex-col bg-white/5 backdrop-blur-2xl border border-white/10 rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.5)] z-40 font-sans transition-all duration-500">

        {/* 헤더 영역 */}
        <div className="flex justify-between items-start mb-8 pb-5 border-b border-white/10">
          <div>
            <h1 className="text-2xl font-light tracking-[0.15em] text-white/90 uppercase">
              {planet.name}
            </h1>
            <span className="text-white/40 font-medium text-xs tracking-[0.16em] block mt-2">
              행성 관리
            </span>
          </div>
          <div className="flex gap-2 mt-1">
            <button
              onClick={() => setShowEditPlanet(true)}
              className="px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white/60 hover:bg-white/10 hover:text-white transition-all text-xs tracking-[0.16em]"
            >
              수정
            </button>
            <button
              onClick={() => {
                if (totalRecords > 0) {
                  setShowDeleteConfirm(true);
                } else {
                  void handleDeletePlanet().catch(cause => setOperationError(requestErrorMessage(cause, '행성을 삭제하지 못했습니다. 백엔드 연결을 확인해 주세요.')));
                }
              }}
              disabled={isDeleting}
              className="px-4 py-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 hover:bg-red-500/20 hover:text-red-300 hover:border-red-500/40 transition-all text-xs tracking-[0.16em]"
            >
              삭제
            </button>
          </div>
        </div>

        {operationError && <p role="alert" className="mb-4 rounded-xl border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{operationError}</p>}

        {/* 스크롤 가능한 콘텐츠 영역 */}
        <div className="flex flex-col gap-5 flex-1 overflow-y-auto custom-scrollbar pr-1">

          {/* 주요 통계 위젯 (상단 2개 분할) */}
          <div className="flex gap-4">
            <div className="flex-1 bg-black/20 border border-white/5 p-5 rounded-2xl flex flex-col justify-between">
              <p className="text-white/40 text-xs tracking-[0.16em] mb-3 font-medium">학습 위성</p>
              <p className="text-3xl font-light text-white/90 mt-1">
                {planet.moons.length} <span className="text-xs text-white/30 tracking-[0.16em] font-medium">개</span>
              </p>
            </div>

            <div className="flex-1 bg-red-950/20 border border-red-500/10 p-5 rounded-2xl flex flex-col justify-between">
              <p className="text-red-400/60 text-xs tracking-[0.16em] mb-3 font-medium">복습 대기</p>
              <p className="text-3xl font-light text-red-400/90 mt-1">
                {recordsLoadError ? '—' : dueCount}<span className="text-xs text-red-400/40 tracking-[0.16em] ml-1">개</span>
              </p>
            </div>
          </div>

          {/* 종합 이해도 위젯 */}
          <div className="bg-[#00e5ff]/5 border border-[#00e5ff]/10 p-5 rounded-2xl">
            <p className="text-[#00e5ff]/60 text-xs tracking-[0.16em] mb-3 font-medium">전체 이해도</p>
            <div className="flex items-end gap-5 mt-1">
              <p className="text-4xl font-light text-[#00e5ff]">
                {recordsLoadError || averageUnderstanding === null ? '—' : averageUnderstanding}<span className="text-sm text-[#00e5ff]/50 ml-1">{recordsLoadError || averageUnderstanding === null ? '' : '%'}</span>
              </p>
              <div className="flex-1 h-1.5 bg-white/5 rounded-full overflow-hidden mb-2.5">
                <div className="h-full bg-[#00e5ff] shadow-[0_0_12px_rgba(0,229,255,0.6)] rounded-full transition-all duration-1000" style={{ width: `${recordsLoadError ? 0 : averageUnderstanding ?? 0}%` }} />
              </div>
            </div>
          </div>

          {/* 궤도맵 및 위성 추가 버튼 */}
          <div className="flex-1 min-h-[280px] relative mt-2 bg-black/20 border border-white/5 rounded-2xl overflow-hidden">
            <OrbitMapPanel />

            <button
              onClick={() => setShowAddMoon(true)}
              className="absolute bottom-5 right-5 flex items-center gap-3 px-6 py-3 rounded-full bg-[#00e5ff]/10 backdrop-blur-md border border-[#00e5ff]/30 hover:bg-[#00e5ff]/20 hover:border-[#00e5ff]/60 transition-all duration-300 shadow-[0_0_15px_rgba(0,229,255,0.1)] hover:shadow-[0_0_25px_rgba(0,229,255,0.2)] group"
            >
              <span className="text-[#00e5ff] text-lg font-light group-hover:scale-110 transition-transform">+</span>
                <span className="text-[#00e5ff] text-sm font-medium tracking-[0.12em] pt-0.5 group-hover:text-white transition-colors">
                새로운 위성 띄우기
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* 모달 컴포넌트들 */}
      {showAddMoon && (
        <AddSubjectModal
          title="새로운 위성(지식) 띄우기"
          placeholder="소분류명"
          onClose={() => setShowAddMoon(false)}
          onSubmit={(name, difficulty) => addMoon(planet.id, name, difficulty)}
        />
      )}

      {showEditPlanet && (
        <AddSubjectModal
          title="행성 정보 수정"
          placeholder="행성명"
          initialName={planet.name}
          initialDifficulty={planet.difficulty}
          onClose={() => setShowEditPlanet(false)}
          onSubmit={(name, difficulty) => updatePlanet(planet.id, name, difficulty)}
        />
      )}

      {showDeleteConfirm && (
        <ConfirmModal
          title="행성계 삭제 경고"
          message={`이 행성을 삭제하면 포함된 위성들과 총 ${totalRecords}개의 지식 노드가 영구적으로 파괴됩니다. 정말 삭제하시겠습니까?`}
          confirmText="DESTROY PLANET"
          cancelText="ABORT"
          isDestructive={true}
          onConfirm={handleDeletePlanet}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
    </>
  );
};
