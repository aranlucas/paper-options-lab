import { useCallback, useEffect, useRef, useState } from "react";
import useSWRImmutable from "swr/immutable";
import { apiError, parseAnalysis, parseDataset, parseScenarios } from "./parse-data";
import type { Analysis, Dataset, Scenario } from "./types";

export type Controls = {
  quantity: number;
  max_loss_per_position: number;
  max_portfolio_risk: number;
  max_positions: number;
  fee_per_contract: number;
  slippage_points: number;
};

const defaults: Controls = {
  quantity: 1,
  max_loss_per_position: 500,
  max_portfolio_risk: 1500,
  max_positions: 3,
  fee_per_contract: 0.65,
  slippage_points: 0.02,
};

type Result = { status: "loading" | "idle" } | { status: "ready"; analysis: Analysis };

type PendingRequests = { fixture?: AbortController; comparison?: AbortController };

function replaceRequest(pending: PendingRequests, kind: keyof PendingRequests) {
  pending[kind]?.abort();
  const controller = new AbortController();
  pending[kind] = controller;

  return controller.signal;
}

async function fetchFixture(name: string, signal: AbortSignal) {
  const response = await fetch(`/api/fixture/${name}`, { signal });

  if (!response.ok) {
    throw new Error("Unable to load scenario");
  }

  return parseDataset(await response.text());
}

async function fetchCatalog(url: string) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error("Unable to load scenarios");
  }

  return parseScenarios(await response.text());
}

async function fetchAnalysis(
  dataset: Dataset,
  at: string,
  { quantity, ...policy }: Controls,
  signal: AbortSignal,
) {
  const response = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataset, at, quantity, policy }),
    signal,
  });

  const text = await response.text();

  if (!response.ok) {
    throw new Error(apiError(text, "Analysis failed"));
  }

  return parseAnalysis(text);
}

async function readDataset(file: File) {
  if (file.size > 2 * 1024 * 1024) {
    throw new Error("JSON file exceeds the 2 MiB limit.");
  }

  return parseDataset(await file.text());
}

const initialScenario = "rally";

export function useWorkspace() {
  const [scenario, setScenario] = useState(initialScenario);
  const [dataset, setDataset] = useState<Dataset>();
  // The last file that parsed, so choosing it again restores it after a rejected replacement.
  const [imported, setImported] = useState<Dataset>();
  const [at, setAt] = useState("");
  const [controls, setControls] = useState(defaults);
  const [result, setResult] = useState<Result>({ status: "loading" });
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");

  const { data: scenarios = [] } = useSWRImmutable<Scenario[], Error>(
    "/api/scenarios",
    fetchCatalog,
    {
      shouldRetryOnError: false,
      onError: (failure) => setError(failure.message),
    },
  );

  const requests = useRef<PendingRequests>({});

  const startAnalysis = useCallback(
    (data: Dataset, time: string, values: Controls, signal: AbortSignal) => {
      async function load() {
        const analysis = await fetchAnalysis(data, time, values, signal);

        if (!signal.aborted) {
          const { candidates } = analysis.comparison;
          setSelected(candidates.find((c) => c.eligible)?.id ?? candidates[0]?.id ?? "");
          setResult({ status: "ready", analysis });
        }
      }

      load().catch((failure) => {
        if (!signal.aborted) {
          setError(failure instanceof Error ? failure.message : "Unable to analyze data");
          setResult({ status: "idle" });
        }
      });
    },
    [],
  );

  const loadFixture = useCallback(
    (name: string, previousTime: string, values: Controls) => {
      const fixture = replaceRequest(requests.current, "fixture");
      const comparison = replaceRequest(requests.current, "comparison");

      async function load() {
        const data = await fetchFixture(name, fixture);

        if (fixture.aborted) {
          return;
        }

        const time = data.snapshots[0].as_of;
        setDataset(data);

        if (comparison.aborted) {
          // An input edit cancels automatic comparison, but the downloaded fixture is still usable.
          setAt((current) => (current === previousTime ? time : current));

          return;
        }

        setAt(time);
        startAnalysis(data, time, values, comparison);
      }

      load().catch((failure) => {
        if (!fixture.aborted) {
          setResult({ status: "idle" });
          setError(failure instanceof Error ? failure.message : "Unable to load scenario");
        }
      });
    },
    [startAnalysis],
  );

  useEffect(() => {
    const pending = requests.current;
    loadFixture(initialScenario, "", defaults);

    return () => {
      pending.fixture?.abort();
      pending.comparison?.abort();
    };
  }, [loadFixture]);

  function invalidate() {
    requests.current.comparison?.abort();
    setResult({ status: "idle" });
    setError("Inputs changed. Compare again to apply the new limits.");
  }

  function change(key: keyof Controls, value: string) {
    invalidate();
    setControls((previous) => ({ ...previous, [key]: Number(value) }));
  }

  function changeTime(time: string) {
    invalidate();
    setAt(time);
  }

  function compare() {
    if (dataset) {
      setResult({ status: "loading" });
      setError("");
      startAnalysis(dataset, at, controls, replaceRequest(requests.current, "comparison"));
    }
  }

  function selectScenario(name: string) {
    setScenario(name);
    setDataset(undefined);
    setError("");
    setResult({ status: "loading" });

    if (name === "imported" && imported) {
      requests.current.fixture?.abort();
      const time = imported.snapshots[0].as_of;
      setDataset(imported);
      setAt(time);
      startAnalysis(imported, time, controls, replaceRequest(requests.current, "comparison"));

      return;
    }

    loadFixture(name, at, controls);
  }

  function importFile(input: File) {
    requests.current.fixture?.abort();
    const signal = replaceRequest(requests.current, "comparison");
    setResult({ status: "idle" });

    async function load() {
      const data = await readDataset(input);

      if (signal.aborted) {
        return;
      }

      const time = data.snapshots[0].as_of;
      setScenario("imported");
      setImported(data);
      setDataset(data);
      setAt(time);
      setError("");
      setResult({ status: "loading" });
      startAnalysis(data, time, controls, signal);
    }

    load().catch((failure) => {
      if (!signal.aborted) {
        setError(failure instanceof Error ? failure.message : "Invalid JSON import");
        // Leave no scenario selected, so choosing any dataset again is a real change.
        setScenario("");
        setDataset(undefined);
      }
    });
  }

  return {
    scenarios,
    scenario,
    dataset,
    imported,
    at,
    controls,
    analysis: result.status === "ready" ? result.analysis : undefined,
    loading: result.status === "loading",
    selected,
    setSelected,
    error,
    selectScenario,
    change,
    changeTime,
    compare,
    importFile,
  };
}
