export interface AnalyzedSeam {
  readonly kind: "function" | "element";
  readonly address: string;
  readonly fingerprint: string;
  readonly place: string;
}

export interface Analysis {
  readonly seams: ReadonlyArray<AnalyzedSeam>;
  readonly gaps: ReadonlyArray<{ readonly place: string; readonly reason: string }>;
}

export function analyze(code: string, base: string, options?: { readonly jsx?: boolean }): Analysis;

export function rewrite(
  code: string,
  analysis: Analysis,
  runtime: string,
): { readonly code: string; readonly map: object } | undefined;
