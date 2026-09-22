import { create } from 'zustand';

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
  createdAt: string;
  updatedAt: string;
}

interface AppState {
  isSidebarOpen: boolean;
  toggleSidebar: () => void;
  username: string | null;
  setUsername: (name: string) => void;
  
  planets: Planet[];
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
  
  isDiaryOpen: boolean;
  setDiaryOpen: (open: boolean) => void;
  
  logs: LogEntry[]; // Remaining local for now
  addLog: (title: string, content: string) => void;
  updateLog: (id: string, title: string, content: string) => void;
  deleteLog: (id: string) => void;
  
  knowledgeRecords: KnowledgeRecord[];
  fetchRecords: () => Promise<void>;
  addKnowledgeRecord: (record: Omit<KnowledgeRecord, 'id' | 'createdAt' | 'updatedAt' | 'reviewStage'>) => Promise<void>;
  updateKnowledgeRecord: (id: string, record: Partial<Omit<KnowledgeRecord, 'id' | 'createdAt'>>) => Promise<void>;
  deleteKnowledgeRecord: (id: string) => Promise<void>;
}

const API_BASE = 'http://localhost:8001/api';

export const useAppStore = create<AppState>((set, get) => ({
  isSidebarOpen: false,
  toggleSidebar: () => set((state) => ({ isSidebarOpen: !state.isSidebarOpen })),
  
  username: localStorage.getItem('cosmos_username'),
  setUsername: (name) => {
    localStorage.setItem('cosmos_username', name);
    set({ username: name });
  },
  
  planets: [],
  fetchPlanets: async () => {
    try {
      const res = await fetch(`${API_BASE}/planets/`);
      const data = await res.json();
      set({ planets: data });
    } catch (e) {
      console.error(e);
    }
  },
  addPlanet: async (name, difficulty) => {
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
    try {
      await fetch(`${API_BASE}/planets/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(planetData)
      });
      await fetchPlanets();
    } catch (e) {
      console.error(e);
    }
  },
  deletePlanet: async (id) => {
    try {
      await fetch(`${API_BASE}/planets/${id}`, { method: 'DELETE' });
      const { fetchPlanets, fetchRecords } = get();
      await fetchPlanets();
      await fetchRecords();
    } catch (e) {
      console.error(e);
    }
  },
  
  addMoon: async (planetId, name, difficulty) => {
    const { planets, fetchPlanets } = get();
    const planet = planets.find(p => p.id === planetId);
    if (!planet) return;
    const radius = 1.5 + planet.moons.length * 0.8;
    const moonData = {
      name,
      difficulty,
      color: getDifficultyColor(difficulty),
      orbitRadius: radius,
      orbitSpeed: 0.1 + Math.random() * 0.15,
      initialAngle: Math.random() * Math.PI * 2
    };
    try {
      await fetch(`${API_BASE}/moons/${planetId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(moonData)
      });
      await fetchPlanets();
    } catch (e) {
      console.error(e);
    }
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
  isDiaryOpen: false,
  setDiaryOpen: (open) => set({ isDiaryOpen: open }),
  
  logs: JSON.parse(localStorage.getItem('cosmos_logs') || '[]'),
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
  fetchRecords: async () => {
    try {
      const res = await fetch(`${API_BASE}/records/`);
      const data = await res.json();
      set({ knowledgeRecords: data });
    } catch (e) {
      console.error(e);
    }
  },
  addKnowledgeRecord: async (record) => {
    const recordData = {
      ...record,
      reviewStage: 0
    };
    try {
      await fetch(`${API_BASE}/records/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(recordData)
      });
      const { fetchRecords } = get();
      await fetchRecords();
    } catch (e) {
      console.error(e);
    }
  },
  updatePlanet: async (id, name, difficulty) => {
      console.log('Update planet not implemented on backend yet', id, name, difficulty);
  },
  updateMoon: async (planetId, moonId, name, difficulty) => {
      console.log('Update moon not implemented on backend yet', planetId, moonId, name, difficulty);
  },
  deleteMoon: async (planetId, moonId) => {
      console.log('Delete moon not implemented on backend yet', planetId, moonId);
  },
  updateKnowledgeRecord: async (id, record) => {
      console.log('Update record not implemented on backend yet', id, record);
  },
  deleteKnowledgeRecord: async (id) => {
      console.log('Delete record not implemented on backend yet', id);
  }
}));
