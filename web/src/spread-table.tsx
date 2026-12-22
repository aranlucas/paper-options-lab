import ScrollableTable from "./scrollable-table";
import type { Candidate } from "./types";
import { num, reason, usd } from "./types";

type SpreadTableProps = {
  candidates: Candidate[];
  selected: string;
  onSelect: (id: string) => void;
};

const columns = ["Spread", "Max risk", "Debit", "Δ units", "Screen"];

export default function SpreadTable({ candidates, selected, onSelect }: SpreadTableProps) {
  return (
    <ScrollableTable className="spread-table" label="Spread comparison table" columns={columns}>
      {candidates.map((c) => {
        const spread = `${c.kind === "call" ? "Call" : "Put"} ${c.long_strike} / ${c.short_strike}`;
        const details = `${c.quantity} spread · ×${c.multiplier} · ${new Date(c.expires_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;

        return (
          <tr key={c.id} className={c.id === selected ? "selected" : ""}>
            <td>
              <button
                type="button"
                className="row-select"
                onClick={() => onSelect(c.id)}
                aria-pressed={c.id === selected}
                aria-label={`${spread} ${details}`}
              >
                <strong>{spread}</strong>
                <span>{details}</span>
              </button>
            </td>
            <td className="mono">{usd(c.max_loss)}</td>
            <td className="mono">{usd(c.debit)}</td>
            <td className="mono">{num(c.greeks?.delta, 1)}</td>
            <td>
              {c.eligible ? (
                <span className="status eligible">Eligible</span>
              ) : (
                <span className="status rejected" title={c.reasons.map(reason).join("; ")}>
                  Rejected · {c.reasons.length}
                </span>
              )}
            </td>
          </tr>
        );
      })}
      {!candidates.length && (
        <tr>
          <td colSpan={5} className="empty">
            No spreads match this view. Change the filter or inspect the data error.
          </td>
        </tr>
      )}
    </ScrollableTable>
  );
}
