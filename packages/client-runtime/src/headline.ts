type Phrases = readonly [string, ...string[]];

const morning: Phrases = [
  "What's for breakfast",
  "What are we cooking this morning",
  "What's brewing this morning",
];

const lunch: Phrases = [
  "What's on the lunch menu",
  "What are we cooking for lunch",
  "What's the dish of the day",
];

const afternoon: Phrases = [
  "What are we cooking this afternoon",
  "What's in the oven this afternoon",
  "Time for a little snack",
];

const evening: Phrases = [
  "What's for dinner",
  "What are we cooking tonight",
  "What's on the menu tonight",
];

const night: Phrases = [
  "Fancy a midnight snack",
  "What are we cooking this late",
  "What's still simmering",
];

function phrasesAt(hour: number) {
  if (hour < 5 || hour >= 22) return night;
  if (hour < 11) return morning;
  if (hour < 14) return lunch;
  if (hour < 18) return afternoon;

  return evening;
}

export function pickHeadline(now: Date, random: number) {
  const phrases = phrasesAt(now.getHours());

  return phrases[Math.floor(random * phrases.length)] ?? phrases[0];
}
