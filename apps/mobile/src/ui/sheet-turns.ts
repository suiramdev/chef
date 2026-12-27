const leaving = new Set<symbol>();
const waiting = new Set<() => void>();

export function holdTurn(): () => void {
  const sheet = Symbol("sheet");

  leaving.add(sheet);

  return () => {
    leaving.delete(sheet);

    if (leaving.size > 0) return;
    const ready = [...waiting];

    waiting.clear();

    for (const present of ready) present();
  };
}

export function takeTurn(present: () => void): () => void {
  if (leaving.size === 0) present();
  else waiting.add(present);

  return () => void waiting.delete(present);
}
