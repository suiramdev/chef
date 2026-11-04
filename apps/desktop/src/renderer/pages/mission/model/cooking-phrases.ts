import { useEffect, useState } from "react";

export const cookingPhrases = [
  "Simmering",
  "Sautéing",
  "Flambéing",
  "Julienning",
  "Brunoising",
  "Chiffonading",
  "Deglazing",
  "Reducing",
  "Emulsifying",
  "Caramelizing",
  "Braising",
  "Blanching",
  "Poaching",
  "Searing",
  "Basting",
  "Marinating",
  "Brining",
  "Kneading",
  "Proofing",
  "Folding",
  "Whisking",
  "Tempering",
  "Clarifying",
  "Zesting",
  "Mincing",
  "Dicing",
  "Seasoning",
  "Glazing",
  "Infusing",
  "Fermenting",
  "Smoking",
  "Confiting",
  "Sous-viding",
  "Torching",
  "Plating",
  "Garnishing",
  "Tasting",
  "Stirring the pot",
  "Preheating the oven",
  "Sharpening knives",
  "Prepping the mise en place",
  "Letting it rest",
  "Reducing the sauce",
  "Folding in the egg whites",
  "Waiting for the soufflé",
  "Skimming the stock",
  "Proving the dough",
  "Building the roux",
  "Whipping up something",
  "Adjusting the seasoning",
  "Firing table four",
  "Yes, chef",
] as const;

const phraseStride = 7;
const idlePhraseInterval = 6000;

export function cookingPhrase(key: string, turn = 0) {
  let hash = 0;

  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) | 0;

  return `${cookingPhrases[(Math.abs(hash) + turn * phraseStride) % cookingPhrases.length]}…`;
}

export function useCookingPhrase(key: string, active: boolean, steps: number) {
  const [idleTurns, setIdleTurns] = useState(0);

  useEffect(() => {
    if (!active) return;

    const timer = setInterval(() => setIdleTurns((current) => current + 1), idlePhraseInterval);

    return () => clearInterval(timer);
  }, [active, steps]);

  return cookingPhrase(key, steps + idleTurns);
}
