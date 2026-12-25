import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { OrbitMapPanel } from './OrbitMapPanel';
import { useAppStore } from '../../store/appStore';
import { AddSubjectModal } from '../AddSubjectModal';
import { ConfirmModal } from '../ConfirmModal';
import { requestErrorMessage } from '../../utils/apiError';
import { getReviewDueType } from '../../utils/reviewSchedule';
import { isTermDue } from '../../utils/practice';
import { GlossaryPanel } from '../GlossaryPanel';
import { ExpressionPanel } from '../ExpressionPanel';
import { DEFAULT_LANGUAGE } from '../../utils/languages';
import { ExamCard } from './ExamCard';
import { ProbeLaunchModal } from '../ProbeLaunchModal';
import { ActionGroup, ActionTile } from '../ActionTiles';

export const MainPlanetDashboard = () => {
  const selectedPlanetId = useAppStore(s => s.selectedPlanetId);
  const setSelectedPlanetId = useAppStore(s => s.setSelectedPlanetId);
  const planet = useAppStore(s => s.planets.find(p => p.id === selectedPlanetId));
  const addMoon = useAppStore(s => s.addMoon);
  const updatePlanet = useAppStore(s => s.updatePlanet);
  const deletePlanet = useAppStore(s => s.deletePlanet);
  const knowledgeRecords = useAppStore(s => s.knowledgeRecords) || [];
  const recordsLoadError = useAppStore(s => s.recordsLoadError);
  const terms = useAppStore(s => s.terms);
  const openPractice = useAppStore(s => s.openPractice);
  const openDefense = useAppStore(s => s.openDefense);
  const [wordsOpen, setWordsOpen] = useState<'glossary' | 'expressions' | null>(null);

  const [showAddMoon, setShowAddMoon] = useState(false);
  const [showProbe, setShowProbe] = useState(false);
  const probeOut = useAppStore(s => s.probe !== null);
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

  const foreign = (planet.language ?? DEFAULT_LANGUAGE) !== DEFAULT_LANGUAGE;
  const planetMoonIds = planet.moons.map(m => m.id);
  const allPlanetRecords = knowledgeRecords.filter(r => planetMoonIds.includes(r.moonId));
  // Memos don't count toward understanding.
  const planetRecords = allPlanetRecords.filter(r => r.sourceType !== 'Memo');
  const totalRecords = allPlanetRecords.length;
  const dueCount = planetRecords.filter(record => getReviewDueType(record, now) !== null).length;
  const planetTerms = terms.filter(term => term.planetId === planet.id);
  const planetTermCount = planetTerms.length;
  const dueTermCount = planetTerms.filter(term => isTermDue(term, now)).length;
  const averageUnderstanding = planetRecords.length > 0
    ? Math.round(planetRecords.reduce((sum, record) => sum + record.understandingLevel, 0) / planetRecords.length)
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
      <div className="absolute right-8 top-8 bottom-8 w-[540px] p-8 pointer-events-auto flex flex-col bg-[#05080d]/90 backdrop-blur-2xl border border-white/10 rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.5)] z-40 font-sans transition-all duration-500">

        {/* 헤더 영역 */}
        <div className="flex justify-between items-start mb-8 pb-5 border-b border-white/10">
          <div>
            <h1 className="text-4xl font-normal text-white">
              {planet.name}
            </h1>
          </div>
          <div className="flex gap-2 mt-1">
            <button
              onClick={() => setShowEditPlanet(true)}
              className="px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white/78 hover:bg-white/10 hover:text-white transition-all text-sm"
            >
              수정
            </button>
            <button
              onClick={() => {
                if (totalRecords > 0 || planetTermCount > 0) {
                  setShowDeleteConfirm(true);
                } else {
                  void handleDeletePlanet().catch(cause => setOperationError(requestErrorMessage(cause, '행성을 삭제하지 못했습니다. 백엔드 연결을 확인해 주세요.')));
                }
              }}
              disabled={isDeleting}
              className="px-4 py-2.5 rounded-xl bg-danger/10 border border-danger/20 text-danger hover:bg-danger/20 hover:text-danger hover:border-danger/40 transition-all text-sm"
            >
              삭제
            </button>
          </div>
        </div>

        {operationError && <p role="alert" className="mb-4 rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{operationError}</p>}

        {/* 스크롤 가능한 콘텐츠 영역 */}
        <div className="flex flex-col gap-4 flex-1 overflow-y-auto custom-scrollbar pr-1">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-4">
              <p className="text-base text-white/65">위성</p>
              <p className="mt-1 text-4xl text-white">{planet.moons.length}</p>
            </div>
            <button
              onClick={() => openPractice({ kind: 'planet', planetId: planet.id })}
              className="rounded-2xl border border-white/[0.06] bg-black/20 p-4 text-left transition-colors hover:border-white/25"
            >
              <p className="text-base text-white/65">복습 대기</p>
              <p className="mt-1 text-4xl text-white">{recordsLoadError ? '—' : dueCount + dueTermCount}</p>
            </button>
            <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-4">
              <p className="text-base text-white/65">이해도</p>
              <p className="mt-1 text-4xl text-white">{recordsLoadError || averageUnderstanding === null ? '—' : `${averageUnderstanding}%`}</p>
            </div>
          </div>

          <button
            onClick={() => openPractice({ kind: 'planet', planetId: planet.id })}
            className="rounded-xl bg-hologram-cyan py-3.5 text-lg font-medium text-black transition-colors hover:bg-white"
          >
            이 과목 연습하기
          </button>

          <ActionGroup label="게임·탐사" large>
            <ActionTile large title="소행성 방어전" onClick={() => openDefense(planet.id)} />
            <ActionTile large title={probeOut ? '탐사 중이에요' : '탐사선 보내기'} onClick={() => setShowProbe(true)} disabled={probeOut} />
          </ActionGroup>

          <ExamCard key={planet.id} planet={planet} now={now} />

          <ActionGroup label="단어" large>
            <ActionTile large title={`용어장 ${planetTermCount}`} onClick={() => setWordsOpen('glossary')} wide={!foreign} />
            {foreign && <ActionTile large title="표현 노트" onClick={() => setWordsOpen('expressions')} />}
          </ActionGroup>

          <section>
            <h3 className="mb-2 text-base text-white/55">위성 {planet.moons.length}</h3>
            <div className="rounded-2xl border border-white/5 bg-black/20">
              <OrbitMapPanel />
              <button
                onClick={() => setShowAddMoon(true)}
                className="mx-5 mb-5 w-[calc(100%-2.5rem)] rounded-2xl border border-dashed border-white/20 py-3 text-base text-white/80 transition-colors hover:border-white/35 hover:bg-white/[0.05] hover:text-white"
              >
                + 새로운 위성 띄우기
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* 모달 컴포넌트들 */}
      {wordsOpen && createPortal(
        <div className="fixed inset-0 z-[880] flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm pointer-events-auto" onClick={() => setWordsOpen(null)}>
          <div className="flex max-h-[88vh] w-[min(52rem,94vw)] flex-col rounded-3xl border border-white/10 bg-[#070b16]/95 p-8 text-white shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-1 rounded-xl bg-black/30 p-1">
                {(foreign ? ['glossary', 'expressions'] as const : ['glossary'] as const).map(id => (
                  <button key={id} onClick={() => setWordsOpen(id)} className={`rounded-lg px-4 py-2 text-base transition-colors ${wordsOpen === id ? 'bg-white/[0.1] text-white' : 'text-white/65 hover:text-white'}`}>
                    {id === 'glossary' ? `${planet.name} 용어장 ${planetTermCount}` : '표현 노트'}
                  </button>
                ))}
              </div>
              <button onClick={() => setWordsOpen(null)} className="rounded-xl px-4 py-2 text-white/70 hover:text-white">닫기</button>
            </div>
            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto pr-1">
              {wordsOpen === 'expressions' && foreign
                ? <ExpressionPanel key={planet.id} planetId={planet.id} language={planet.language} />
                : <GlossaryPanel planetId={planet.id} />}
            </div>
          </div>
        </div>,
        document.body,
      )}
      {showProbe && <ProbeLaunchModal planetId={planet.id} onClose={() => setShowProbe(false)} />}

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
          showLanguage
          initialLanguage={planet.language}
          showSurface
          initialSurface={planet.surfaceKind ?? null}
          onClose={() => setShowEditPlanet(false)}
          onSubmit={(name, difficulty, language, surface) => updatePlanet(planet.id, name, difficulty, language, surface)}
        />
      )}

      {showDeleteConfirm && (
        <ConfirmModal
          title="행성 삭제"
          message={`이 행성을 지우면 안의 위성과 기록 ${totalRecords}개, 용어 ${planetTermCount}개도 함께 지워지고 되돌릴 수 없어요. 지울까요?`}
          confirmText="행성 삭제"
          cancelText="취소"
          isDestructive={true}
          onConfirm={handleDeletePlanet}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
    </>
  );
};
