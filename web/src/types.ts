export type { Scenario, Source, Dataset, Candidate, LedgerRow, Analysis } from "./parse-data";

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

export const usd = (n?: number | null) =>
  n === null || n === undefined ? "—" : currency.format(n);

export const num = (n?: number | null, digits = 2) =>
  n === null || n === undefined ? "—" : n.toFixed(digits);

export const reason = (code: string) => code.toLowerCase().replaceAll("_", " ").replace(":", ": ");
