import { create } from 'zustand';
import { ApiRequestError, requireApiSuccess } from '../utils/apiError.ts';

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
  moons: Moon[];
}

export const getDifficultyColor = (diff: number) => {
  if (diff === 1) return '#00e5ff';
  if (diff === 2) return '#00ff66';
  if (diff === 3) return '#ffea00';
  if (diff === 4) return '#ff9100';
  if (diff >= 5) return '#ff003c';
  return '#ffffff';
};

export interface LogEntry {
  id: string;
  date: string;
  title?: string;
  content: string;
}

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
  createdAt: string;
  updatedAt: string;
}
export interface Profile { id: string; name: string; createdAt: string }

interface AppState {
  isSidebarOpen: boolean;
  toggleSidebar: () => void;
  username: string | null;
  profileId: string | null;
  profiles: Profile[];
  loadProfiles: () => Promise<void>;
  selectProfile: (profile: Profile) => void;
  setUsername: (name: string) => Promise<void>;

  planets: Planet[];
  planetsLoadError: boolean;
  fetchPlanets: () => Promise<void>;
  addPlanet: (name: string, difficulty: number) => Promise<void>;
  updatePlanet: (id: string, name: string, difficulty: number) => Promise<void>;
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
  alienEncounterMoonId: string | null;
  setAlienEncounterMoonId: (id: string | null) => void;
  alienEncounterRecordId: string | null;
  setAlienEncounterRecordId: (id: string | null) => void;

  isDiaryOpen: boolean;
  setDiaryOpen: (open: boolean) => void;

  logs: LogEntry[]; // Remaining local for now
  addLog: (title: string, content: string) => void;
  updateLog: (id: string, title: string, content: string) => void;
  deleteLog: (id: string) => void;

  knowledgeRecords: KnowledgeRecord[];
  recordsLoadError: boolean;
  fetchRecords: () => Promise<void>;
  addKnowledgeRecord: (record: Omit<KnowledgeRecord, 'id' | 'createdAt' | 'updatedAt' | 'reviewStage'>) => Promise<void>;
  updateKnowledgeRecord: (id: string, record: Partial<Omit<KnowledgeRecord, 'id' | 'createdAt'>>) => Promise<void>;
  deleteKnowledgeRecord: (id: string) => Promise<void>;
}

const API_BASE = 'http://localhost:8001/api';

const sendMutation = async (url: string, options: RequestInit, fallback: string): Promise<void> => {
  const response = await fetch(url, options);
  await requireApiSuccess(response, fallback);
};

const loadStoredLogs = (): LogEntry[] => {
  const storedLogs = localStorage.getItem('cosmos_logs');
  if (!storedLogs) return [];

  try {
    const parsedLogs: unknown = JSON.parse(storedLogs);
    return Array.isArray(parsedLogs) ? parsedLogs as LogEntry[] : [];
  } catch {
    // A malformed value from a previous version must not prevent the renderer
    // from mounting. Keep the original value untouched for possible recovery.
    return [];
  }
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
    set({ username: profile.name, profileId: profile.id, planets: [], knowledgeRecords: [], planetsLoadError: false, recordsLoadError: false, selectedPlanetId: null, selectedMoonId: null, alienEncounterPlanetId: null, alienEncounterMoonId: null, alienEncounterRecordId: null });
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
  addPlanet: async (name, difficulty) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
    const { planets, fetchPlanets } = get();
    const radius = 5 + planets.length * 3 + Math.random() * 2;
    const planetData = {
      name,
      difficulty,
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
  },


  selectedPlanetId: null,
  setSelectedPlanetId: (id) => set({ selectedPlanetId: id }),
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
  alienEncounterMoonId: null,
  setAlienEncounterMoonId: (id) => set({ alienEncounterMoonId: id }),
  alienEncounterRecordId: null,
  setAlienEncounterRecordId: (id) => set({ alienEncounterRecordId: id }),
  isDiaryOpen: false,
  setDiaryOpen: (open) => set({ isDiaryOpen: open }),

  logs: loadStoredLogs(),
  addLog: (title, content) =>
    set((state) => {
      const newLog = { id: Date.now().toString(), date: new Date().toISOString(), title, content };
      const updatedLogs = [newLog, ...state.logs];
      localStorage.setItem('cosmos_logs', JSON.stringify(updatedLogs));
      return { logs: updatedLogs };
    }),
  updateLog: (id, title, content) =>
    set((state) => {
      const updatedLogs = state.logs.map(log => log.id === id ? { ...log, title, content } : log);
      localStorage.setItem('cosmos_logs', JSON.stringify(updatedLogs));
      return { logs: updatedLogs };
    }),
  deleteLog: (id) =>
    set((state) => {
      const updatedLogs = state.logs.filter(log => log.id !== id);
      localStorage.setItem('cosmos_logs', JSON.stringify(updatedLogs));
      return { logs: updatedLogs };
    }),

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
  updatePlanet: async (id, name, difficulty) => {
    const profileId = get().profileId;
    if (!profileId) throw new ApiRequestError('프로필을 선택한 뒤 다시 시도해 주세요.');
      await sendMutation(`${API_BASE}/planets/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': profileId },
        body: JSON.stringify({ name, difficulty })
      }, '행성을 수정하지 못했습니다. 다시 시도해 주세요.');
      await get().fetchPlanets();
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
  }
}));
