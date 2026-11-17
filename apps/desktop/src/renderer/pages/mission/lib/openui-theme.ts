import { defaultDarkTheme, defaultLightTheme, type Theme } from "@openuidev/react-ui";
import { Schema } from "effect";

const isText = Schema.is(Schema.String);

const openuiTypeface = '"Inter", sans-serif';

const openuiAccent = /oklch\(0\.546 0\.215 262\.881 \/ ([\d.]+)\)/;

const accentTokens = /^(textBrand|interactiveAccent|borderAccent)/;

const chefAccent = (alpha: number) =>
  alpha === 1
    ? "var(--primary)"
    : `color-mix(in oklch, var(--primary) ${Math.round(alpha * 100)}%, transparent)`;

// SAFETY: OpenUI bakes its typeface into every composite text token and its blue into the accent tokens; swapping only those keeps its spacing, contrast and alpha steps while generated UI reads in Chef's font and primary color.
function chefTheme(base: Theme): Theme {
  return Object.fromEntries(
    Object.entries(base).flatMap(([token, value]) => {
      if (!isText(value)) return [];

      if (value.includes(openuiTypeface))
        return [[token, value.replaceAll(openuiTypeface, "var(--font-sans)")]];

      const alpha = accentTokens.test(token) ? openuiAccent.exec(value)?.[1] : undefined;

      return alpha === undefined ? [] : [[token, chefAccent(Number(alpha))]];
    }),
  );
}

export const chefLightTheme = chefTheme(defaultLightTheme);

export const chefDarkTheme = chefTheme(defaultDarkTheme);
