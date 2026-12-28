import { create } from 'zustand';
import { ApiRequestError, readApiResponse, requireApiSuccess } from '../utils/apiError.ts';
import { API_BASE } from '../utils/api.ts';
import { DEFAULT_LANGUAGE } from '../utils/languages.ts';
import type { ProbeRequest } from '../utils/exploration.ts';
import type { ConceptGraph } from '../utils/concepts.ts';
import type { Capsule } from '../utils/capsules.ts';
import type { AlignmentPair } from '../utils/alignment.ts';
import { hasLocalData, importedKey, localAchievements, localRecords, recordsImportedKey, type Achievements, type CounterKey } from '../utils/achievements.ts';
import type { Run } from '../utils/race.ts';
import type { Totals } from '../utils/confidence.ts';
import type { SpaceEvent } from '../utils/spaceEvents';
import type { PlanetKind } from '../utils/planetSurface';

export type RecordTarget = { id: string; moonId: string; planetId: string };

export interface Moon {
  id: string;
  name: string;
  difficulty: number;
  orbitRadius: number;
  orbitSpeed: number;
  initialAngle: number;
  color: string;
}

export interface Planet {
  id: string;
  name: string;
  difficulty: number;
  orbitRadius: number;
  orbitSpeed: number;
  initialAngle: number;
  color: string;
  /** Study language code (see utils/languages.ts). Missing on older planets, which read as Korean. */
  language?: string;
  moons: Moon[];
  /** Exam mode: reviews in this subject are kept before this date (YYYY-MM-DD). */
  examDate?: string | null;
  /** The kind of world drawn for it; null lets its id decide. */
  surfaceKind?: PlanetKind | null;
  examName?: string | null;
}

/** Words for difficulty 1-5, as on the slider when making a planet or moon. */
export const difficultyLabel = (diff: number) => ['쉬움', '보통', '어려움', '매우 어려움', '최고'][Math.min(5, Math.max(1, Math.round(diff))) - 1];

export const getDifficultyColor = (diff: number) => {
  // Starlight palette, livelier since 12/16: blue -> green -> yellow -> orange -> rose.
  if (diff === 1) return '#7fb2ff';
  if (diff === 2) return '#7fd6a0';
  if (diff === 3) return '#f0d36e';
  if (diff === 4) return '#f2a66c';
  if (diff >= 5) return '#ff7f93';
  return '#ffffff';
};

export interface KnowledgeRecord {
  id: string;
  moonId: string;
  title: string;
  summary: string;
  content: string;
  tags: string[];
  understandingLevel: number;
  reviewStage?: number;
  sourceType?: string;
  sourceMetadata?: string;
  nextReviewDate?: string | null;
  interval?: number;
  easeFactor?: number;
  /** Wrong in practice and not answered right since: how many times, and the last time. */
  missCount?: number | null;
  missedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface Profile { id: string; name: string; createdAt: string }

/** Glossary entry. Belongs to a planet (subject); has its own flashcard review schedule. */
export interface Term {
  id: string;
  planetId: string;
  term: string;
  definition: string;
  example?: string;
  moonId?: string | null;
  sourceRecordId?: string | null;
  reviewStage?: number;
  interval?: number;
  easeFactor?: number;
  nextReviewDate?: string | null;
  missCount?: number | null;
  missedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
export type TermDraft = { term: string; definition: string; example?: string; moonId?: string | null; sourceRecordId?: string | null };
export type FlashGrade = 'again' | 'hard' | 'good' | 'easy';

/** One local calendar day of study (practice items, calls, recalls). */
export interface StudyDay { date: string; items: number; correct: number; sessions: number; seconds: number }
export interface StudyStats { today: string; days: StudyDay[]; streak: number; todayItems: number }

/** What a practice session draws from. */
export type PracticeScope =
  | { kind: 'today' }
  | { kind: 'planet'; planetId: string }
  | { kind: 'moon'; moonId: string }
  | { kind: 'record'; recordId: string }
  | { kind: 'event'; event: SpaceEvent }
  /** Weak spots picked in the sidebar (see utils/weakSpots.ts), weakest first. */
  | { kind: 'weak'; recordIds: string[]; termIds: string[] };

interface AppState {
  isSidebarOpen: boolean;
  toggleSidebar: () => void;
  username: string | null;
  profileId: string | null;
  profiles: Profile[];
  loadProfiles: () => Promise<void>;
  selectProfile: (profile: Profile) => void;
  /** Renames the current profile (the name shown on the sun). */
  renameProfile: (name: string) => Promise<void>;
  /** Leaves the current profile and shows the profile picker. */
  switchProfile: () => void;
  /** Deletes every planet, moon, record and review log of the current profile. */
  resetUniverse: () => Promise<void>;
  setUsername: (name: string) => Promise<void>;

  planets: Planet[];
  planetsLoadError: boolean;
  fetchPlanets: () => Promise<void>;
  addPlanet: (name: string, difficulty: number, language?: string, surfaceKind?: PlanetKind | 'auto') => Promise<void>;
  updatePlanet: (id: string, name: string, difficulty: number, language?: string, surfaceKind?: PlanetKind | 'auto') => Promise<void>;
  /** Sets (or clears, with null) a subject's exam; returns how many reviews were moved before it. */
  setExam: (planetId: string, examDate: string | null, examName: string) => Promise<number>;
  deletePlanet: (id: string) => Promise<void>;
  addMoon: (planetId: string, name: string, difficulty: number) => Promise<void>;
  updateMoon: (planetId: string, moonId: string, name: string, difficulty: number) => Promise<void>;
  deleteMoon: (planetId: string, moonId: string) => Promise<void>;

  selectedPlanetId: string | null;
  setSelectedPlanetId: (id: string | null) => void;
  selectedMoonId: string | null;
  setSelectedMoonId: (id: string | null) => void;
  knowledgeComposerMoonId: string | null;
  openKnowledgeComposer: (moonId: string) => void;
  closeKnowledgeComposer: () => void;
  alienEncounterPlanetId: string | null;
  setAlienEncounterPlanetId: (id: string | null) => void;
  /** Ends any call and closes planet, moon and sidebar views, back to the solar system. */
  returnToMainScreen: () => void;
  alienEncounterMoonId: string | null;
  setAlienEncounterMoonId: (id: string | null) => void;
  alienEncounterRecordId: string | null;
  setAlienEncounterRecordId: (id: string | null) => void;

  isDiaryOpen: boolean;
  setDiaryOpen: (open: boolean) => void;


  terms: Term[];
  fetchTerms: () => Promise<void>;
  addTerm: (planetId: string, draft: TermDraft) => Promise<void>;
  updateTerm: (id: string, draft: Partial<TermDraft>) => Promise<void>;
  deleteTerm: (id: string) => Promise<void>;
  reviewTerm: (id: string, grade: FlashGrade) => Promise<void>;
  /** AI suggestions from a record; nothing is saved until addTerm. */
  extractTerms: (recordId: string) => Promise<TermDraft[]>;

  studyStats: StudyStats | null;
  fetchStudyStats: () => Promise<void>;

  practiceScope: PracticeScope | null;
  openPractice: (scope: PracticeScope) => void;
  closePractice: () => void;

  /** The concept map (ontology): every concept and relation, loaded with the rest of the library. */
  conceptGraph: ConceptGraph | null;
  fetchConceptGraph: () => Promise<void>;
  /** The concept page open over everything, or null. */
  openConceptId: string | null;
  openConcept: (id: string | null) => void;
  /** The constellation (concept map) screen. */
  constellationOpen: boolean;
  weeklyOpen: boolean;
  focusOpen: boolean;
  radioOpen: boolean;
  crewScope: { moonId: string; recordId?: string } | null;
  capsules: Capsule[];
  fetchCapsules: () => Promise<void>;
  capsuleBuryFor: string | null;
  setCapsuleBuryFor: (recordId: string | null) => void;
  capsuleVaultOpen: boolean;
  badgeCaseOpen: boolean;
  /** What the medals count, kept on the profile (see utils/achievements.ts). */
  achievements: Achievements | null;
  fetchAchievements: () => Promise<void>;
  countAchievement: (key: CounterKey) => Promise<void>;
  addConfidence: (totals: Totals) => Promise<void>;
  addBadges: (earned: Record<string, string>) => Promise<void>;
  setDefenseBest: (planetId: string, score: number) => Promise<void>;
  loadRace: (key: string) => Promise<Run | null>;
  saveRace: (key: string, run: Run) => Promise<void>;
  repairScope: { moonId: string; recordId?: string } | null;
  /** The simulation lab: its list, or (with simId) one simulation straight away. */
  /** Without a moon when opened from the main screen; the moon is asked for when a note is kept. */
  simScope: { moonId?: string; recordId?: string; simId?: string } | null;
  openSim: (scope: { moonId?: string; recordId?: string; simId?: string }) => void;
  closeSim: () => void;
  alignmentPair: AlignmentPair | null;
  openAlignment: (pair: AlignmentPair) => void;
  closeAlignment: () => void;
  openRepair: (scope: { moonId: string; recordId?: string }) => void;
  closeRepair: () => void;
  setBadgeCaseOpen: (open: boolean) => void;
  setCapsuleVaultOpen: (open: boolean) => void;
  openCrew: (scope: { moonId: string; recordId?: string }) => void;
  closeCrew: () => void;
  setFocusOpen: (open: boolean) => void;
  setRadioOpen: (open: boolean) => void;
  setWeeklyOpen: (open: boolean) => void;
  setConstellationOpen: (open: boolean) => void;

  /** Asteroid defence (glossary mini game) on this planet, or null. */
  defensePlanetId: string | null;
  openDefense: (planetId: string) => void;
  closeDefense: () => void;

  /** The probe out exploring (unexplored moons or supplies); one at a time. */
  probe: { request: ProbeRequest; launchedAt: number; returningAt: number | null } | null;
  launchProbe: (request: ProbeRequest) => void;
  probeReturning: () => void;
  clearProbe: () => void;
  /** Goes up whenever supplies are added to a moon's box, so open boxes load again. */
  suppliesVersion: number;
  bumpSupplies: () => void;

  /** A space event on the main screen (comet, black hole, eclipse, meteor shower). */
  activeEvent: SpaceEvent | null;
  setActiveEvent: (event: SpaceEvent | null) => void;
  acceptEvent: () => void;

  /** Presentation practice on a moon's notes, optionally starting from one record. */
  talkScope: { moonId: string; recordId?: string } | null;
  openTalk: (scope: { moonId: string; recordId?: string }) => void;
  closeTalk: () => void;

  /** A record opened from search or "related records"; the notebook shows it once per request. */
  recordRequest: { id: string; nonce: number } | null;
  /** With `force`, opens even while a record is being written (the notebook already asked). */
  openRecord: (target: RecordTarget, options?: { force?: boolean }) => void;
  /** True while the notebook has a record open for writing; openRecord then waits for an answer. */
  recordDraftOpen: boolean;
  setRecordDraftOpen: (open: boolean) => void;
  /** A record someone tried to open while a draft was open; the notebook asks what to do. */
  pendingRecordOpen: RecordTarget | null;
  setPendingRecordOpen: (target: RecordTarget | null) => void;
  isSearchOpen: boolean;
  setSearchOpen: (open: boolean) => void;

  knowledgeRecords: KnowledgeRecord[];
  recordsLoadError: boolean;
  fetchRecords: () => Promise<void>;
  addKnowledgeRecord: (record: Omit<KnowledgeRecord, 'id' | 'createdAt' | 'updatedAt' | 'reviewStage'>) => Promise<void>;
  updateKnowledgeRecord: (id: string, record: Partial<Omit<KnowledgeRecord, 'id' | 'createdAt'>>) => Promise<void>;
  deleteKnowledgeRecord: (id: string) => Promise<void>;
}


const sendMutation = async (url: string, options: RequestInit, fallback: string): Promise<void> => {
  const response = await fetch(url, options);
  await requireApiSuccess(response, fallback);
};

export const useAppStore = create<AppState>((set, get) => ({
  isSidebarOpen: false,
  toggleSidebar: () => set((state) => ({ isSidebarOpen: !state.isSidebarOpen })),

  username: localStorage.getItem('cosmos_username'),
  profileId: localStorage.getItem('cosmos_profile_id'),
  profiles: [],
  loadProfiles: async () => {
    const response = await fetch(`${API_BASE}/profiles/`);
    if (!response.ok) throw new Error('Failed to load profiles');
    const profiles = await response.json() as Profile[];
    set({ profiles });
    const { profileId, username, selectProfile } = get();
    if (!profileId && username) {
      const matches = profiles.filter(profile => profile.name === username);
      if (matches.length === 1) selectProfile(matches[0]);
    }
  },
  selectProfile: (profile) => {
    localStorage.setItem('cosmos_username', profile.name);
    localStorage.setItem('cosmos_profile_id', profile.id);
    set({ username: profile.name, profileId: profile.id, planets: [], knowledgeRecords: [], terms: [], capsules: [], achievements: null, conceptGraph: null, openConceptId: null, studyStats: null, practiceScope: null, planetsLoadError: false, recordsLoadError: false, selectedPlanetId: null, selectedMoonId: null, alienEncounterPlanetId: null, alienEncounterMoonId: null, alienEncounterRecordId: null });
  },
  renameProfile: async (name) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    await sendMutation(`${API_BASE}/profiles/${profileId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    }, '이름을 바꾸지 못했습니다. 다시 시도해 주세요.');
    localStorage.setItem('cosmos_username', name);
    set({ username: name });
  },
  switchProfile: () => {
    // Clear the name too, or loadProfiles would pick this profile again automatically.
    localStorage.removeItem('cosmos_profile_id');
    localStorage.removeItem('cosmos_username');
    set({ profileId: null, username: null, planets: [], knowledgeRecords: [], terms: [], capsules: [], achievements: null, conceptGraph: null, openConceptId: null, studyStats: null, practiceScope: null, selectedPlanetId: null, selectedMoonId: null, alienEncounterPlanetId: null, alienEncounterMoonId: null, alienEncounterRecordId: null, isSidebarOpen: false });
  },
  resetUniverse: async () => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    await sendMutation(`${API_BASE}/profiles/${profileId}/universe`, { method: 'DELETE' }, '태양계를 초기화하지 못했습니다. 백엔드 연결을 확인해 주세요.');
    set({ selectedPlanetId: null, selectedMoonId: null, alienEncounterPlanetId: null, alienEncounterMoonId: null, alienEncounterRecordId: null, isSidebarOpen: false });
    set({ conceptGraph: null, capsules: [] });
    await Promise.all([get().fetchPlanets(), get().fetchRecords(), get().fetchTerms()]);
    void get().fetchConceptGraph(); void get().fetchCapsules(); void get().fetchStudyStats();
  },
  setUsername: async (name) => {
    const response = await fetch(`${API_BASE}/profiles/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    if (!response.ok) throw new Error('Failed to create local profile');
    const profile = await response.json() as { id: string; name: string };
    localStorage.setItem('cosmos_username', name);
    localStorage.setItem('cosmos_profile_id', profile.id);
    set({ username: profile.name, profileId: profile.id });
  },

  planets: [],
  planetsLoadError: false,
  fetchPlanets: async () => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      const res = await fetch(`${API_BASE}/planets/`, { headers: { 'X-Profile-Id': profileId } });
      if (!res.ok) throw new Error(`Failed to load planets (${res.status})`);
      const data: unknown = await res.json();
      if (!Array.isArray(data) || data.some(planet => !planet || !Array.isArray(planet.moons))) {
        throw new Error('Invalid planets response');
      }
      if (get().profileId === profileId) set({ planets: data as Planet[], planetsLoadError: false });
    } catch (e) {
      console.error(e);
      if (get().profileId === profileId) set({ planetsLoadError: true });
    }
  },
  addPlanet: async (name, difficulty, language = DEFAULT_LANGUAGE, surfaceKind = 'auto') => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    const { planets, fetchPlanets } = get();
    const radius = 5 + planets.length * 3 + Math.random() * 2;
    const planetData = {
      name,
      difficulty,
      language,
      surfaceKind: surfaceKind === 'auto' ? null : surfaceKind,
      color: getDifficultyColor(difficulty),
      orbitRadius: radius,
      orbitSpeed: 0.02 + Math.random() * 0.03,
      initialAngle: Math.random() * Math.PI * 2
    };
      await sendMutation(`${API_BASE}/planets/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
        body: JSON.stringify(planetData)
      }, '행성을 추가하지 못했습니다. 다시 시도해 주세요.');
      await fetchPlanets();
  },
  deletePlanet: async (id) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
      await sendMutation(`${API_BASE}/planets/${id}`, { method: 'DELETE', headers: { 'X-Profile-Id': profileId } }, '행성을 삭제하지 못했습니다. 다시 시도해 주세요.');
      const { fetchPlanets, fetchRecords } = get();
      await fetchPlanets();
      await fetchRecords();
      // Cards, concepts and capsules that hung on what was deleted are gone or changed too.
      void get().fetchTerms(); void get().fetchConceptGraph(); void get().fetchCapsules();
  },

  addMoon: async (planetId, name, difficulty) => {
    const { planets, fetchPlanets, profileId } = get();
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    const planet = planets.find(p => p.id === planetId);
    if (!planet) throw new ApiRequestError('행성을 찾을 수 없습니다. 다시 선택해 주세요.');
    const radius = 1.5 + planet.moons.length * 0.8;
    const moonData = {
      name,
      difficulty,
      color: getDifficultyColor(difficulty),
      orbitRadius: radius,
      orbitSpeed: 0.1 + Math.random() * 0.15,
      initialAngle: Math.random() * Math.PI * 2
    };
      await sendMutation(`${API_BASE}/moons/${planetId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
        body: JSON.stringify(moonData)
      }, '위성을 추가하지 못했습니다. 다시 시도해 주세요.');
      await fetchPlanets();
  },

  updateMoon: async (planetId, moonId, name, difficulty) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
      await sendMutation(`${API_BASE}/moons/${planetId}/${moonId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
        body: JSON.stringify({ name, difficulty })
      }, '위성을 수정하지 못했습니다. 다시 시도해 주세요.');
      await get().fetchPlanets();
  },

  deleteMoon: async (planetId, moonId) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
      await sendMutation(`${API_BASE}/moons/${planetId}/${moonId}`, {
        method: 'DELETE', headers: { 'X-Profile-Id': profileId }
      }, '위성을 삭제하지 못했습니다. 다시 시도해 주세요.');
      const { fetchPlanets, fetchRecords } = get();
      await fetchPlanets();
      await fetchRecords();
      // Cards, concepts and capsules that hung on what was deleted are gone or changed too.
      void get().fetchTerms(); void get().fetchConceptGraph(); void get().fetchCapsules();
  },


  selectedPlanetId: null,
  setSelectedPlanetId: (id) => set(id ? { selectedPlanetId: id, isSidebarOpen: false } : { selectedPlanetId: id }),
  selectedMoonId: null,
  setSelectedMoonId: (id) => set({ selectedMoonId: id }),
  knowledgeComposerMoonId: null,
  openKnowledgeComposer: (moonId) => set({
    selectedMoonId: moonId,
    knowledgeComposerMoonId: moonId
  }),
  closeKnowledgeComposer: () => set({ knowledgeComposerMoonId: null }),
  alienEncounterPlanetId: null,
  setAlienEncounterPlanetId: (id) => set({ alienEncounterPlanetId: id }),
  returnToMainScreen: () => set({
    alienEncounterPlanetId: null,
    alienEncounterMoonId: null,
    alienEncounterRecordId: null,
    selectedPlanetId: null,
    selectedMoonId: null,
    knowledgeComposerMoonId: null,
    isSidebarOpen: false,
  }),
  alienEncounterMoonId: null,
  setAlienEncounterMoonId: (id) => set({ alienEncounterMoonId: id }),
  alienEncounterRecordId: null,
  setAlienEncounterRecordId: (id) => set({ alienEncounterRecordId: id }),
  isDiaryOpen: false,
  setDiaryOpen: (open) => set({ isDiaryOpen: open }),

  knowledgeRecords: [],
  recordsLoadError: false,
  fetchRecords: async () => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      const res = await fetch(`${API_BASE}/records/`, { headers: { 'X-Profile-Id': profileId } });
      if (!res.ok) throw new Error(`Failed to load records (${res.status})`);
      const data: unknown = await res.json();
      if (!Array.isArray(data)) throw new Error('Invalid records response');
      if (get().profileId === profileId) set({ knowledgeRecords: data as KnowledgeRecord[], recordsLoadError: false });
    } catch (e) {
      console.error(e);
      if (get().profileId === profileId) set({ recordsLoadError: true });
    }
  },
  terms: [],
  fetchTerms: async () => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      const res = await fetch(`${API_BASE}/terms/`, { headers: { 'X-Profile-Id': profileId } });
      const data = await readApiResponse<unknown>(res, '용어장을 불러오지 못했습니다.');
      if (Array.isArray(data) && get().profileId === profileId) set({ terms: data as Term[] });
    } catch (error) {
      console.error(error);
    }
  },
  addTerm: async (planetId, draft) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    await sendMutation(`${API_BASE}/terms/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
      body: JSON.stringify({ planetId, ...draft }),
    }, '용어를 저장하지 못했습니다. 다시 시도해 주세요.');
    await get().fetchTerms();
  },
  updateTerm: async (id, draft) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    await sendMutation(`${API_BASE}/terms/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
      body: JSON.stringify(draft),
    }, '용어를 수정하지 못했습니다. 다시 시도해 주세요.');
    await get().fetchTerms();
  },
  deleteTerm: async (id) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    await sendMutation(`${API_BASE}/terms/${id}`, { method: 'DELETE', headers: { 'X-Profile-Id': profileId } }, '용어를 지우지 못했습니다. 다시 시도해 주세요.');
    set({ terms: get().terms.filter(term => term.id !== id) });
  },
  reviewTerm: async (id, grade) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    const res = await fetch(`${API_BASE}/terms/${id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
      body: JSON.stringify({ grade }),
    });
    const updated = await readApiResponse<Term>(res, '카드 결과를 저장하지 못했습니다.');
    set({ terms: get().terms.map(term => (term.id === id ? updated : term)) });
  },
  extractTerms: async (recordId) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    const res = await fetch(`${API_BASE}/terms/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
      body: JSON.stringify({ recordId }),
    });
    const data = await readApiResponse<unknown>(res, '용어를 뽑지 못했습니다. LM Studio 서버를 확인해 주세요.');
    if (!Array.isArray(data)) throw new ApiRequestError('AI가 용어 목록을 올바르게 보내지 않았습니다.');
    return data as TermDraft[];
  },

  studyStats: null,
  fetchStudyStats: async () => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      const res = await fetch(`${API_BASE}/practice/stats?days=140`, { headers: { 'X-Profile-Id': profileId } });
      const stats = await readApiResponse<StudyStats>(res, '학습 기록을 불러오지 못했습니다.');
      if (get().profileId === profileId) set({ studyStats: stats });
    } catch (error) {
      console.error(error);
    }
  },

  practiceScope: null,
  openPractice: (scope) => set({ practiceScope: scope, isSidebarOpen: false }),
  closePractice: () => set({ practiceScope: null }),

  conceptGraph: null,
  fetchConceptGraph: async () => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      const res = await fetch(`${API_BASE}/concepts/`, { headers: { 'X-Profile-Id': profileId } });
      const graph = await readApiResponse<ConceptGraph>(res, '개념 지도를 불러오지 못했습니다.');
      if (get().profileId === profileId) set({ conceptGraph: graph });
    } catch {
      // The map is an extra; the rest of the app works without it.
    }
  },
  openConceptId: null,
  openConcept: (id) => set({ openConceptId: id }),
  constellationOpen: false,
  weeklyOpen: false,
  focusOpen: false,
  radioOpen: false,
  crewScope: null,
  capsules: [],
  fetchCapsules: async () => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      const res = await fetch(`${API_BASE}/capsules/`, { headers: { 'X-Profile-Id': profileId } });
      const data = await readApiResponse<Capsule[]>(res, '시간 캡슐을 불러오지 못했습니다.');
      if (get().profileId === profileId) set({ capsules: data });
    } catch {
      // Capsules are an extra; the rest of the app works without them.
    }
  },
  capsuleBuryFor: null,
  setCapsuleBuryFor: (recordId) => set({ capsuleBuryFor: recordId }),
  capsuleVaultOpen: false,
  badgeCaseOpen: false,
  achievements: null,
  fetchAchievements: async () => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      // Once per profile on this computer: bring over what local storage kept before.
      let imported = true;
      try { imported = localStorage.getItem(importedKey(profileId)) === '1'; } catch { imported = true; }
      if (!imported) {
        const local = localAchievements(profileId, key => { try { return localStorage.getItem(key); } catch { return null; } });
        if (hasLocalData(local)) {
          const res = await fetch(`${API_BASE}/achievements/import`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId }, body: JSON.stringify(local) });
          await readApiResponse(res, '예전 훈장 기록을 옮기지 못했습니다.');
        }
        try { localStorage.setItem(importedKey(profileId), '1'); } catch { /* asked again next time */ }
      }
      // Once more for the defence bests and race rounds, which moved to the profile later.
      let recordsDone = true;
      try { recordsDone = localStorage.getItem(recordsImportedKey(profileId)) === '1'; } catch { recordsDone = true; }
      if (!recordsDone) {
        let keys: string[] = [];
        try { keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? ''); } catch { keys = []; }
        const { defense, races } = localRecords(profileId, keys, key => { try { return localStorage.getItem(key); } catch { return null; } });
        if (Object.keys(defense).length || Object.keys(races).length) {
          const res = await fetch(`${API_BASE}/achievements/import`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId }, body: JSON.stringify({ defense, races }) });
          await readApiResponse(res, '예전 방어전·레이스 기록을 옮기지 못했습니다.');
        }
        try { localStorage.setItem(recordsImportedKey(profileId), '1'); } catch { /* asked again next time */ }
      }
      const res = await fetch(`${API_BASE}/achievements/`, { headers: { 'X-Profile-Id': profileId } });
      const data = await readApiResponse<Achievements>(res, '훈장 기록을 불러오지 못했습니다.');
      if (get().profileId === profileId) set({ achievements: data });
    } catch {
      // Medals are an extra; the rest of the app works without them.
    }
  },
  countAchievement: async (key) => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      const res = await fetch(`${API_BASE}/achievements/count`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId }, body: JSON.stringify({ key, by: 1 }) });
      const data = await readApiResponse<Achievements>(res, '기록하지 못했습니다.');
      if (get().profileId === profileId) set({ achievements: data });
    } catch { /* a missed count only delays a medal */ }
  },
  addConfidence: async (totals) => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      const res = await fetch(`${API_BASE}/achievements/confidence`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId }, body: JSON.stringify(totals) });
      const data = await readApiResponse<Achievements>(res, '확신도 기록을 저장하지 못했습니다.');
      if (get().profileId === profileId) set({ achievements: data });
    } catch { /* the gauge shows this round anyway */ }
  },
  addBadges: async (earned) => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      const res = await fetch(`${API_BASE}/achievements/badges`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId }, body: JSON.stringify({ earned }) });
      const data = await readApiResponse<Achievements>(res, '훈장을 저장하지 못했습니다.');
      if (get().profileId === profileId) set({ achievements: data });
    } catch { /* tried again on the next change */ }
  },
  setDefenseBest: async (planetId, score) => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      const res = await fetch(`${API_BASE}/achievements/defense`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId }, body: JSON.stringify({ planetId, score }) });
      const data = await readApiResponse<Achievements>(res, '최고 기록을 저장하지 못했습니다.');
      if (get().profileId === profileId) set({ achievements: data });
    } catch { /* the screen showed it anyway */ }
  },
  loadRace: async (key) => {
    const profileId = get().profileId;
    if (!profileId) return null;
    try {
      const res = await fetch(`${API_BASE}/achievements/race?key=${encodeURIComponent(key)}`, { headers: { 'X-Profile-Id': profileId } });
      return (await readApiResponse<{ run: Run | null }>(res, '지난 기록을 불러오지 못했습니다.')).run;
    } catch { return null; }
  },
  saveRace: async (key, run) => {
    const profileId = get().profileId;
    if (!profileId) return;
    try {
      const res = await fetch(`${API_BASE}/achievements/race`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId }, body: JSON.stringify({ key, run }) });
      await readApiResponse(res, '레이스 기록을 저장하지 못했습니다.');
    } catch { /* the next round races the one before */ }
  },
  repairScope: null,
  simScope: null,
  openSim: (scope) => set({ simScope: scope, isSidebarOpen: false }),
  closeSim: () => set({ simScope: null }),
  alignmentPair: null,
  openAlignment: (pair) => set({ alignmentPair: pair, isSidebarOpen: false }),
  closeAlignment: () => set({ alignmentPair: null }),
  openRepair: (scope) => set({ repairScope: scope, isSidebarOpen: false }),
  closeRepair: () => set({ repairScope: null }),
  setBadgeCaseOpen: (open) => set({ badgeCaseOpen: open, isSidebarOpen: false }),
  setCapsuleVaultOpen: (open) => set({ capsuleVaultOpen: open, isSidebarOpen: false }),
  openCrew: (scope) => set({ crewScope: scope, isSidebarOpen: false }),
  closeCrew: () => set({ crewScope: null }),
  setFocusOpen: (open) => set({ focusOpen: open, isSidebarOpen: false }),
  setRadioOpen: (open) => set({ radioOpen: open, isSidebarOpen: false }),
  setWeeklyOpen: (open) => set({ weeklyOpen: open }),
  setConstellationOpen: (open) => set({ constellationOpen: open, isSidebarOpen: false }),
  defensePlanetId: null,
  openDefense: (planetId) => set({ defensePlanetId: planetId, isSidebarOpen: false }),
  closeDefense: () => set({ defensePlanetId: null }),
  probe: null,
  launchProbe: (request) => set(state => (state.probe ? {} : { probe: { request, launchedAt: Date.now(), returningAt: null } })),
  probeReturning: () => set(state => (state.probe ? { probe: { ...state.probe, returningAt: Date.now() } } : {})),
  clearProbe: () => set({ probe: null }),
  suppliesVersion: 0,
  bumpSupplies: () => set(state => ({ suppliesVersion: state.suppliesVersion + 1 })),

  activeEvent: null,
  setActiveEvent: (event) => set({ activeEvent: event }),
  acceptEvent: () => set(state => (state.activeEvent
    ? { practiceScope: { kind: 'event', event: state.activeEvent }, activeEvent: null, isSidebarOpen: false }
    : {})),

  talkScope: null,
  openTalk: (scope) => set({ talkScope: scope, isSidebarOpen: false }),
  closeTalk: () => set({ talkScope: null }),

  recordRequest: null,
  openRecord: ({ id, moonId, planetId }, options) => set(state => (state.recordDraftOpen && !options?.force
    ? { pendingRecordOpen: { id, moonId, planetId }, isSearchOpen: false }
    : {
    pendingRecordOpen: null,
    talkScope: null,
    selectedPlanetId: planetId,
    selectedMoonId: moonId,
    recordRequest: { id, nonce: (state.recordRequest?.nonce ?? 0) + 1 },
    isSidebarOpen: false,
    isDiaryOpen: false,
    practiceScope: null,
    isSearchOpen: false,
  })),
  recordDraftOpen: false,
  setRecordDraftOpen: (open) => set({ recordDraftOpen: open }),
  pendingRecordOpen: null,
  setPendingRecordOpen: (target) => set({ pendingRecordOpen: target }),
  isSearchOpen: false,
  setSearchOpen: (open) => set({ isSearchOpen: open }),

  addKnowledgeRecord: async (record) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    const recordData = {
      ...record,
      reviewStage: 0
    };
      await sendMutation(`${API_BASE}/records/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
        body: JSON.stringify(recordData)
      }, '기록을 저장하지 못했습니다. 다시 시도해 주세요.');
      const { fetchRecords } = get();
      await fetchRecords();
  },
  updatePlanet: async (id, name, difficulty, language, surfaceKind) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
      await sendMutation(`${API_BASE}/planets/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
        body: JSON.stringify({ name, difficulty, ...(language ? { language } : {}), ...(surfaceKind ? { surfaceKind } : {}) })
      }, '행성을 수정하지 못했습니다. 다시 시도해 주세요.');
      await get().fetchPlanets();
  },
  setExam: async (planetId, examDate, examName) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    const res = await fetch(`${API_BASE}/planets/${planetId}/exam`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
      body: JSON.stringify({ examDate, examName: examName || null }),
    });
    const { moved } = await readApiResponse<{ moved: number }>(res, '시험 날짜를 저장하지 못했습니다.');
    await Promise.all([get().fetchPlanets(), get().fetchRecords(), get().fetchTerms()]);
    return moved;
  },
  updateKnowledgeRecord: async (id, record) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
      await sendMutation(`${API_BASE}/records/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
        body: JSON.stringify(record)
      }, '기록을 수정하지 못했습니다. 다시 시도해 주세요.');
      const { fetchRecords } = get();
      await fetchRecords();
  },
  deleteKnowledgeRecord: async (id) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
      await sendMutation(`${API_BASE}/records/${id}`, { method: 'DELETE', headers: { 'X-Profile-Id': profileId } }, '기록을 삭제하지 못했습니다. 다시 시도해 주세요.');
      const { fetchRecords } = get();
      await fetchRecords();
      void get().fetchConceptGraph(); void get().fetchCapsules();
  }
}));
