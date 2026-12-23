import { describe, expect, it } from "vitest";
import { apiError, parseAnalysis, parseDataset, parseScenarios } from "@/parse-data";
import analysis from "@test/fixtures/analysis.json";
import rally from "../fixtures/rally.json";
import volCrush from "../fixtures/vol-crush.json";

describe("dataset boundary", () => {
  it("preserves the volatility crush dataset, including the early close event", () => {
    expect(parseDataset(JSON.stringify(volCrush))).toEqual(volCrush);
  });

  it("rejects unsupported versions", () => {
    expect(() => parseDataset(JSON.stringify({ ...rally, schema_version: 2 }))).toThrow(
      "schema_version",
    );
  });

  it("rejects empty snapshots before UI state can use the first timestamp", () => {
    expect(() => parseDataset(JSON.stringify({ ...rally, snapshots: [] }))).toThrow("snapshots");
  });

  it("rejects wrong snapshot types", () => {
    expect(() =>
      parseDataset(
        JSON.stringify({ ...rally, snapshots: [{ id: "entry", as_of: false, spot: "100" }] }),
      ),
    ).toThrow("as_of");
  });
});

describe("analysis boundary", () => {
  it("preserves the complete server report, including provenance and policy metadata", () => {
    expect(parseAnalysis(JSON.stringify(analysis))).toEqual(analysis);
  });

  it("accepts incomplete settlement reports with null equity", () => {
    const report = { ...analysis, replay: { ...analysis.replay, complete: false, equity: null } };

    expect(parseAnalysis(JSON.stringify(report))).toEqual(report);
  });

  it("accepts a missing observation but rejects an unrenderable limit", () => {
    const comparison = analysis.comparison;

    const reportWithLimit = (limit: string | boolean) => {
      const entry = { reason: "SHORT:MISSING_QUOTE", observed: null, limit };

      const candidate = {
        ...comparison.candidates[0],
        eligible: false,
        reasons: [entry.reason],
        decision_trace: [entry],
      };

      return { ...analysis, comparison: { ...comparison, candidates: [candidate] } };
    };

    const report = reportWithLimit("bid and ask required");

    expect(parseAnalysis(JSON.stringify(report))).toEqual(report);
    expect(() => parseAnalysis(JSON.stringify(reportWithLimit(false)))).toThrow("limit");
  });

  it("rejects malformed candidate arrays", () => {
    const report = { ...analysis, comparison: { ...analysis.comparison, candidates: [false] } };

    expect(() => parseAnalysis(JSON.stringify(report))).toThrow("candidates");
  });

  it("rejects an error response in place of a report", () => {
    expect(() => parseAnalysis('{"error":"invalid data"}')).toThrow("comparison");
  });

  it("rejects unrenderable ledger entries", () => {
    const report = { ...analysis, replay: { ...analysis.replay, ledger: [{ at: false }] } };

    expect(() => parseAnalysis(JSON.stringify(report))).toThrow("ledger");
  });
});

describe("API error boundary", () => {
  it("preserves the server's textual error", () => {
    expect(apiError('{"error":"dataset rejected"}', "Analysis failed")).toBe("dataset rejected");
  });

  it.each(["not JSON", "{}", "null"])("uses a safe fallback for %s", (text) => {
    expect(apiError(text, "Analysis failed")).toBe("Analysis failed");
  });
});

describe("original JSON property preservation", () => {
  it("retains dataset properties named __proto__ for authoritative backend validation", () => {
    const key = "__proto__";
    const extra = { [key]: { marker: "must reach the server" } };

    const payloads = [
      { ...rally, ...extra },
      { ...rally, source: { ...rally.source, ...extra } },
      { ...rally, snapshots: [{ ...rally.snapshots[0], ...extra }] },
    ];

    for (const payload of payloads) {
      const text = JSON.stringify(payload);
      expect(parseDataset(text)).toEqual(payload);
    }
  });

  it("retains analysis properties named __proto__ at every parsed level", () => {
    const key = "__proto__";
    const extra = { [key]: { marker: "must survive report export" } };

    const payloads = [
      { ...analysis, ...extra },
      { ...analysis, comparison: { ...analysis.comparison, ...extra } },
      {
        ...analysis,
        comparison: {
          ...analysis.comparison,
          source: { ...analysis.comparison.source, ...extra },
        },
      },
      {
        ...analysis,
        comparison: {
          ...analysis.comparison,
          candidates: [{ ...analysis.comparison.candidates[0], ...extra }],
        },
      },
      { ...analysis, replay: { ...analysis.replay, ...extra } },
      {
        ...analysis,
        replay: { ...analysis.replay, ledger: [{ ...analysis.replay.ledger[0], ...extra }] },
      },
    ];

    for (const payload of payloads) {
      const text = JSON.stringify(payload);
      expect(parseAnalysis(text)).toEqual(payload);
    }
  });
});

describe("scenario catalog", () => {
  it("accepts new scenario IDs and labels without a dashboard release", () => {
    expect(
      parseScenarios(
        '{"scenarios":[{"id":"new-scenario","label":"New scenario"}],"paper_only":true}',
      ),
    ).toEqual([{ id: "new-scenario", label: "New scenario" }]);
  });

  it("rejects labels that cannot render as text", () => {
    expect(() => parseScenarios('{"scenarios":[{"id":"new-scenario","label":{}}]}')).toThrow(
      "label",
    );
  });
});
