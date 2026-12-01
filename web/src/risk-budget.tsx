import type { Controls } from "./use-workspace";

type RiskBudgetProps = {
  controls: Controls;
  at: string;
  loading: boolean;
  disabled: boolean;
  change: (key: keyof Controls, value: string) => void;
  onTimeChange: (time: string) => void;
  onCompare: () => void;
};

export default function RiskBudget({
  controls,
  at,
  loading,
  disabled,
  change,
  onTimeChange,
  onCompare,
}: RiskBudgetProps) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onCompare();
      }}
      className="risk-controls"
    >
      <div className="section-title">
        <h2>Risk budget</h2>
        <span>Local screening rules</span>
      </div>
      <div className="control-grid">
        <label>
          Max loss / position ($)
          <input
            required
            type="number"
            min="1"
            max="100000"
            value={controls.max_loss_per_position}
            onChange={(e) => change("max_loss_per_position", e.target.value)}
          />
        </label>
        <label>
          Portfolio risk cap ($)
          <input
            required
            type="number"
            min="1"
            max="100000"
            value={controls.max_portfolio_risk}
            onChange={(e) => change("max_portfolio_risk", e.target.value)}
          />
        </label>
        <label>
          Position limit
          <input
            required
            type="number"
            min="1"
            max="20"
            step="1"
            value={controls.max_positions}
            onChange={(e) => change("max_positions", e.target.value)}
          />
        </label>
        <label>
          Screen quantity
          <input
            required
            type="number"
            min="1"
            max="100"
            step="1"
            value={controls.quantity}
            onChange={(e) => change("quantity", e.target.value)}
          />
        </label>
        <label>
          Fee / contract ($)
          <input
            required
            type="number"
            min="0"
            max="100"
            step=".01"
            value={controls.fee_per_contract}
            onChange={(e) => change("fee_per_contract", e.target.value)}
          />
        </label>
        <label>
          Slippage / leg (points)
          <input
            required
            type="number"
            min="0"
            max="10"
            step=".01"
            value={controls.slippage_points}
            onChange={(e) => change("slippage_points", e.target.value)}
          />
        </label>
      </div>
      <div className="decision-row">
        <label>
          Decision time (ISO-8601, UTC)
          <input
            required
            aria-label="Decision time"
            value={at}
            onChange={(e) => onTimeChange(e.target.value)}
          />
        </label>
        <button className="primary" type="submit" disabled={disabled}>
          {loading ? "Computing locally…" : "Compare & replay"}
        </button>
      </div>
    </form>
  );
}
