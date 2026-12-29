export const editorId = "new-agent";

export const steps = ["Who it is", "What it does", "What it can use"] as const;

export const lastStep = steps.length - 1;

export const stepPanelId = (step: number) => `${editorId}-step-${step}`;

export const stepFocus = [
  `${editorId}-name`,
  `${editorId}-description`,
  stepPanelId(lastStep),
] as const;
