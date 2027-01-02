export const locale = "en-US";

export const currency = {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
} as const;

const dollars = new Intl.NumberFormat(locale, currency);

export function costLabel(cost: number) {
  return cost > 0 && cost < 0.0001 ? "<$0.0001" : dollars.format(cost);
}
