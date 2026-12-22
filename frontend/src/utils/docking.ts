// Docking: the steps of a process, shuffled, to be docked in order.

export interface DockingMission { recordId: string; title: string; moonId: string; process: string; steps: string[] }

/** The step indexes in a shuffled order that is never the right order already. */
export function shuffledOrder(count: number, rand: () => number = Math.random): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  if (count < 2) return order;
  for (let tries = 0; tries < 20; tries++) {
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    if (order.some((v, i) => v !== i)) return order;
  }
  return order.slice(1).concat(order[0]);
}

/** 1~5 for the note's review schedule from the docking errors. */
export const dockingScore = (errors: number) => (errors === 0 ? 5 : errors === 1 ? 4 : errors <= 3 ? 3 : 2);
export const dockingPassed = (errors: number) => errors <= 1;
