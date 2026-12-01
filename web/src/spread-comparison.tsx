import { useState } from "react";
import Inspector from "./inspector";
import SpreadTable from "./spread-table";
import type { Analysis } from "./types";

type SpreadComparisonProps = {
  comparison?: Analysis["comparison"];
  loading: boolean;
  selected: string;
  onSelect: (id: string) => void;
};

export default function SpreadComparison({
  comparison,
  loading,
  selected,
  onSelect,
}: SpreadComparisonProps) {
  const [kind, setKind] = useState("all");
  const [showRejected, setShowRejected] = useState(false);
  const candidates = comparison?.candidates ?? [];

  const visible = candidates.filter(
    (c) => (kind === "all" || c.kind === kind) && (showRejected || c.eligible),
  );

  const chosen = visible.find((c) => c.id === selected) ?? visible[0];

  return (
    <section className="comparison-section">
      <div className="comparison-main">
        <div className="section-title">
          <div>
            <h2>Spread comparison</h2>
            <p className="muted">Sorted by reserved maximum loss. No expected-return ranking.</p>
          </div>
          <div className="counts">
            <span>{comparison?.eligible_count ?? 0} eligible</span>
            <span>{comparison?.rejected_count ?? 0} rejected</span>
          </div>
        </div>
        <div className="filters">
          <div className="segmented" aria-label="Option type">
            {["all", "call", "put"].map((k) => (
              <button
                type="button"
                key={k}
                onClick={() => setKind(k)}
                aria-pressed={kind === k}
                className={kind === k ? "active" : ""}
              >
                {k === "all" ? "All spreads" : `${k === "call" ? "Call" : "Put"} spreads`}
              </button>
            ))}
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={showRejected}
              onChange={(e) => setShowRejected(e.target.checked)}
            />
            Show rejected
          </label>
        </div>
        {loading ? (
          <div className="loading" role="status">
            Validating quotes and calculating bounded risks…
          </div>
        ) : (
          <SpreadTable candidates={visible} selected={chosen?.id ?? ""} onSelect={onSelect} />
        )}
        <p className="fine table-foot">
          Buy at ask + slippage; sell at bid − slippage. Limits: 7–60 DTE, 120s quotes, ≥100 OI, ≥10
          volume, ≤25% bid/ask spread. Maximum 2 spreads per position.
        </p>
      </div>
      <Inspector candidate={loading ? undefined : chosen} spot={comparison?.spot ?? 100} />
    </section>
  );
}
