import { useRef } from "react";
import Ledger from "./ledger";
import RiskBudget from "./risk-budget";
import SpreadComparison from "./spread-comparison";
import type { Analysis, Dataset } from "./types";
import { num, reason } from "./types";
import { useWorkspace } from "./use-workspace";

function download(name: string, data: Dataset | Analysis | undefined) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );

  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const file = useRef<HTMLInputElement>(null);

  const {
    scenarios,
    scenario,
    dataset,
    imported,
    at,
    controls,
    analysis,
    selected,
    setSelected,
    error,
    loading,
    selectScenario,
    change,
    changeTime,
    compare,
    importFile,
  } = useWorkspace();

  const comparison = analysis?.comparison;

  return (
    <>
      <a className="skip-link" href="#research-workspace">
        Skip to research inputs
      </a>
      <header className="header">
        <a className="brand" href="/" aria-label="Paper Options Lab home">
          <svg width="29" height="29" viewBox="0 0 29 29" aria-hidden="true">
            <path
              d="M3 22V9h8v10h7V5h8"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
          </svg>
          <span>Paper Options Lab</span>
        </a>
        <div className="header-actions">
          <span className="paper-status">
            <i />
            Paper only · execution absent
          </span>
          <button type="button" className="import" onClick={() => file.current?.click()}>
            Import chain JSON
          </button>
          <input
            ref={file}
            className="sr-only"
            type="file"
            accept=".json,application/json"
            aria-label="Import option-chain dataset"
            onChange={(e) => {
              const f = e.target.files?.[0];

              if (f) {
                importFile(f);
              }

              e.target.value = "";
            }}
          />
        </div>
      </header>
      <main id="research-workspace" tabIndex={-1}>
        <div className="title-row">
          <div>
            <h1>Compare defined-risk spreads.</h1>
            <p>
              Understand the risk before the outcome. Synthetic scenarios, not historical returns.
            </p>
          </div>
          <a className="text-link" href="#research">
            Research &amp; limits <span aria-hidden="true">↗</span>
          </a>
        </div>
        <section className="workspace-controls" aria-label="Research inputs">
          <label>
            Dataset
            <select
              aria-label="Dataset"
              value={scenario}
              onChange={(e) => selectScenario(e.target.value)}
            >
              {scenarios.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
              {scenario === "" && (
                <option value="" disabled>
                  Choose a dataset
                </option>
              )}
              {imported && <option value="imported">Imported · {imported.source.name}</option>}
            </select>
          </label>
          <div className="dataset-meta">
            <strong>
              {dataset?.source.kind === "synthetic"
                ? "Synthetic · DEMO-INDEX"
                : "Imported · unverified"}
            </strong>
            <span>
              European cash-settled debit verticals ·{" "}
              {comparison?.spot ? num(comparison.spot) : "—"} spot
            </span>
          </div>
          <button
            type="button"
            className="secondary"
            disabled={!dataset}
            onClick={() => download(`paper-options-${scenario}.json`, dataset)}
          >
            Export dataset
          </button>
        </section>
        <RiskBudget
          controls={controls}
          at={at}
          loading={loading}
          disabled={loading || !dataset}
          change={change}
          onTimeChange={changeTime}
          onCompare={compare}
        />
        {error && (
          <div className="error" role="alert">
            {error.startsWith("Inputs changed")
              ? error
              : `Input rejected: ${error}. Correct the input or load another scenario.`}
          </div>
        )}
        {comparison?.error && (
          <div className="error" role="alert">
            Comparison rejected: {reason(comparison.error)}. No eligible result is available.
          </div>
        )}
        <SpreadComparison
          comparison={comparison}
          loading={loading}
          selected={selected}
          onSelect={setSelected}
        />
        {analysis && <Ledger replay={analysis.replay} />}
        {analysis && (
          <details className="rejection-log">
            <summary>Rejection log · {comparison?.rejected_count ?? 0} screened spreads</summary>
            <ul>
              {analysis.comparison.candidates
                .filter((c) => !c.eligible)
                .map((c) => (
                  <li key={c.id}>
                    <strong>
                      {c.kind} {c.long_strike}/{c.short_strike}
                    </strong>{" "}
                    — {c.reasons.map(reason).join("; ")}
                  </li>
                ))}
            </ul>
            <button
              type="button"
              className="secondary"
              onClick={() => download("paper-options-report.json", analysis)}
            >
              Export report
            </button>
          </details>
        )}
        <section className="research" id="research">
          <div>
            <h2>A research tool with a hard boundary.</h2>
            <p>
              The only positions here are entries in a local paper ledger. This app has no broker
              client, keys, trading adapter, order-routing code, or external inference.
            </p>
            <a className="text-link" href="/research.md" target="_blank" rel="noreferrer">
              Read the research brief ↗
            </a>
          </div>
          <div>
            <h3>What the model cannot tell you</h3>
            <p>
              Displayed quotes do not guarantee simultaneous fills. Black–Scholes–Merton Greeks
              assume European exercise, continuous yield and constant volatility. Volatility smiles,
              queues, market impact, margin, taxes, and early assignment are outside the model.
            </p>
            <p>
              American-style and physical delivery contracts are rejected. Settlement requires an
              explicit official cash value, never an underlying closing bar. Missing settlement
              keeps risk reserved.
            </p>
            <p>
              Imported quotes, IVs, contract metadata, entitlements and licensing must be verified
              independently. Synthetic P&amp;L illustrates mechanics; it is not evidence of a
              profitable strategy.
            </p>
          </div>
        </section>
        <footer>
          <span>Deterministic rules. Explicit assumptions. Paper only.</span>
          <span>QuantLib pricing · Local computation</span>
        </footer>
      </main>
    </>
  );
}
