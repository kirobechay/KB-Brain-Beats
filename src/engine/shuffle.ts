export function shuffleBag<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const bag = items.slice();
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const swap = bag[i] as T;
    bag[i] = bag[j] as T;
    bag[j] = swap;
  }
  return bag;
}

export interface BagState<T> {
  remaining: T[];
  history: T[];
}

export function emptyBag<T>(): BagState<T> {
  return { remaining: [], history: [] };
}

export function takeNext<T>(state: BagState<T>, all: readonly T[], rng: () => number = Math.random): { state: BagState<T>; item: T | null } {
  if (all.length === 0) return { state, item: null };
  let remaining = state.remaining.filter((item) => all.includes(item));
  if (remaining.length === 0) {
    const last = state.history[state.history.length - 1];
    const nextBag = shuffleBag(all, rng);
    if (all.length > 1 && nextBag[0] === last) {
      const first = nextBag.shift() as T;
      nextBag.push(first);
    }
    remaining = nextBag;
  }
  const item = remaining[0] as T;
  return {
    state: { remaining: remaining.slice(1), history: [...state.history, item] },
    item,
  };
}
