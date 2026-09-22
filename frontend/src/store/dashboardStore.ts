import { create } from 'zustand';

interface DashboardState {
  planetName: string;
  progress: number;
  asteroids: number;
  satellites: Array<{ id: string; name: string; status: string }>;
}

export const useDashboardStore = create<DashboardState>(() => ({
  planetName: '프로그래밍',
  progress: 75,
  asteroids: 2,
  satellites: [
    { id: '1', name: '자료구조', status: '안전' },
    { id: '2', name: '알고리즘', status: '위험' },
    { id: '3', name: '네트워크', status: '안전' },
  ],
}));
