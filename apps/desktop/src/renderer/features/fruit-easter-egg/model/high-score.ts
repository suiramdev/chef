const key = "chef:fruit-easter-egg:best";

export function readBest() {
  const value = Number(localStorage.getItem(key));

  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function recordBest(score: number) {
  if (score <= readBest()) return false;
  localStorage.setItem(key, String(score));

  return true;
}
