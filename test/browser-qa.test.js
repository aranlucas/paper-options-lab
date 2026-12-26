import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** @param {import("playwright-core").Page} page */
export default async function browserQA(page) {
  /** @type {string[]} */
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  /**
   * @param {boolean} value
   * @param {string} label
   */
  // oxlint-disable-next-line unicorn/consistent-function-scoping
  const check = (value, label) => {
    if (!value) {
      throw new Error(label);
    }
  };

  await page.goto("http://127.0.0.1:8792");
  await page.getByText("6 eligible", { exact: true }).waitFor({ state: "visible" });
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.getByRole("button", { name: "Call spreads", exact: true }).click();
  check((await page.locator(".spread-table tbody tr").count()) === 3, "Call filter");
  await page
    .getByRole("button", { name: "Call 100 / 105 1 spread · ×100 · Nov 1", exact: true })
    .click();
  check(
    await page.getByRole("heading", { name: "Call 100 / 105", exact: true }).isVisible(),
    "Spread inspector",
  );
  check(
    await page
      .locator(".detail-sub")
      .innerText()
      .then((t) => t.includes("European cash settlement")),
    "Exercise and settlement metadata",
  );
  const before = await page.locator(".scenario-readout").innerText();
  await page.getByRole("slider", { name: "Hypothetical settlement value" }).focus();
  await page.keyboard.press("ArrowRight");
  check((await page.locator(".scenario-readout").innerText()) !== before, "Payoff slider");
  await page.getByLabel("Show rejected", { exact: true }).check();
  check((await page.locator(".spread-table tbody tr").count()) > 3, "Rejected toggle");

  await page.getByRole("button", { name: /^Call 95 \/ 105 / }).click();
  check(
    await page.getByRole("heading", { name: "Why it was rejected" }).isVisible(),
    "Rejection inspector",
  );
  const reasons = page.locator(".inspector .reasons");
  check(
    (await reasons.innerText()).includes("Observed $516.41 · Limit $500"),
    "Reserved loss trace",
  );
  await page.getByRole("button", { name: "Put spreads", exact: true }).click();
  await page.getByRole("button", { name: /^Put 100 \/ 85 / }).click();
  check(
    (await reasons.innerText()).includes("Observed missing · Limit bid and ask required"),
    "Missing quote trace",
  );
  await page.getByRole("button", { name: "Call spreads", exact: true }).click();
  await page.getByLabel("Max loss / position ($)", { exact: true }).fill("50");
  check(
    (await page.getByRole("alert").innerText()) ===
      "Inputs changed. Compare again to apply the new limits.",
    "Invalidates old risk results",
  );
  check((await page.locator(".spread-table tbody tr").count()) === 1, "Clears old candidates");
  await page.getByRole("button", { name: "Compare & replay", exact: true }).click();
  await page.getByText("0 eligible", { exact: true }).waitFor({ state: "visible" });
  check(
    await page
      .locator(".ledger tbody")
      .innerText()
      .then((t) => !t.includes("opened")),
    "Risk budget blocks paper opens",
  );
  await page.getByLabel("Max loss / position ($)", { exact: true }).fill("500");
  await page.getByRole("button", { name: "Compare & replay", exact: true }).click();
  await page.getByText("6 eligible", { exact: true }).waitFor({ state: "visible" });
  await page.getByLabel("Dataset", { exact: true }).selectOption("pending");
  await page
    .getByText("Settlement or close pending", { exact: true })
    .waitFor({ state: "visible" });
  check(
    await page
      .locator(".provenance")
      .innerText()
      .then((t) => t.includes("Equity is unreported")),
    "Unresolved equity withheld",
  );
  await page.getByLabel("Dataset", { exact: true }).selectOption("stale");
  await page.getByText("0 eligible", { exact: true }).waitFor({ state: "visible" });
  check(
    await page
      .locator(".ledger tbody")
      .innerText()
      .then((t) => t.includes("stale quote")),
    "Stale data fails closed",
  );
  await page
    .locator("input[type=file]")
    .setInputFiles(fileURLToPath(new URL("../fixtures/rally.json", import.meta.url)));
  await page.getByText("6 eligible", { exact: true }).waitFor({ state: "visible" });
  check(
    (await page.getByLabel("Dataset", { exact: true }).inputValue()) === "imported",
    "Local JSON import",
  );
  await page.getByLabel("Show rejected", { exact: true }).uncheck();
  await page.getByRole("button", { name: "All spreads", exact: true }).click();
  await page
    .getByRole("button", { name: "Call 100 / 105 1 spread · ×100 · Nov 1", exact: true })
    .click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export dataset", exact: true }).click();
  const download = await downloadPromise;
  check(download.suggestedFilename().endsWith(".json"), "Dataset export");
  await page.getByLabel("Dataset", { exact: true }).selectOption("rally");
  await page.getByText("6 eligible", { exact: true }).waitFor({ state: "visible" });
  await page
    .getByRole("button", { name: "Call 100 / 105 1 spread · ×100 · Nov 1", exact: true })
    .click();
  const slider = page.getByRole("slider", { name: "Hypothetical settlement value" });
  const initialSettlement = await slider.inputValue();
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await page
    .getByRole("button", { name: "Call 95 / 100 1 spread · ×100 · Nov 1", exact: true })
    .click();
  check(
    (await slider.inputValue()) === initialSettlement,
    "New candidate resets the payoff slider",
  );

  await page.locator("input[type=file]").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"schema_version":1,"snapshots":[]}'),
  });
  await page.getByRole("alert").waitFor({ state: "visible" });
  check(
    await page.getByRole("button", { name: "Compare & replay", exact: true }).isDisabled(),
    "Invalid imports cannot be analyzed",
  );
  const dataset = page.getByLabel("Dataset", { exact: true });
  check((await dataset.inputValue()) !== "rally", "Rejected import leaves Rally selectable");
  await dataset.selectOption("rally");
  await page.getByText("6 eligible", { exact: true }).waitFor();
  check(!(await page.getByRole("alert").count()), "Reselecting Rally clears the import error");

  const file = page.locator("input[type=file]");
  const invalid = { name: "retry.json", mimeType: "application/json", buffer: Buffer.from("{") };
  await file.setInputFiles(invalid);
  await page.getByRole("alert").waitFor();
  check(!(await page.locator(".ledger").count()), "Rejected import hides the previous ledger");
  await file.setInputFiles({
    ...invalid,
    buffer: await readFile(new URL("../fixtures/stale.json", import.meta.url)),
  });
  await page.getByText("0 eligible", { exact: true }).waitFor();
  check((await dataset.inputValue()) === "imported", "Corrected file replaces the rejected import");
  check(!(await page.getByRole("alert").count()), "Successful retry clears the import error");
  await file.setInputFiles(invalid);
  await page.getByRole("alert").waitFor();
  await dataset.selectOption("imported");
  await page.getByText("0 eligible", { exact: true }).waitFor();
  check(
    (await page.locator(".ledger tbody").innerText()).includes("stale quote"),
    "The last valid import can be restored after a failed replacement",
  );
  await page.getByLabel("Dataset", { exact: true }).selectOption("flat");
  await page.getByText("6 eligible", { exact: true }).waitFor({ state: "visible" });

  await page.route("**/api/analyze", (route) =>
    route.fulfill({
      status: 400,
      contentType: "application/json",
      body: '{"error":{"unexpected":"shape"}}',
    }),
  );
  await page.getByRole("button", { name: "Compare & replay", exact: true }).click();
  await page.getByRole("alert").waitFor({ state: "visible" });
  check(
    (await page.getByRole("alert").innerText()) ===
      "Input rejected: Analysis failed. Correct the input or load another scenario.",
    "Nontext API errors use a safe fallback",
  );
  check(
    (await page.locator(".spread-table tbody tr").count()) === 1,
    "Failed analysis clears old candidates",
  );
  await page.unroute("**/api/analyze");

  await page.route("**/api/analyze", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: '{"comparison":{"candidates":[false]}}',
    }),
  );
  await page.getByRole("button", { name: "Compare & replay", exact: true }).click();
  await page.getByRole("alert").waitFor({ state: "visible" });
  check(
    !(await page.locator(".ledger").count()),
    "Malformed successful responses cannot reach the ledger",
  );
  await page.unroute("**/api/analyze");
  await page.getByRole("button", { name: "Compare & replay", exact: true }).click();
  await page.getByText("6 eligible", { exact: true }).waitFor({ state: "visible" });
  check(
    await page.locator(".ledger").isVisible(),
    "A valid response recovers after a malformed response",
  );
  await page.getByLabel("Dataset", { exact: true }).selectOption("rally");
  await page.getByText("6 eligible", { exact: true }).waitFor({ state: "visible" });
  await page
    .getByRole("button", { name: "Call 100 / 105 1 spread · ×100 · Nov 1", exact: true })
    .click();
  check(
    (await slider.inputValue()) === initialSettlement,
    "Reloaded scenario initializes settlement from spot",
  );

  await page.screenshot({
    path: fileURLToPath(new URL("../output/playwright/desktop.png", import.meta.url)),
    fullPage: false,
  });
  await page.screenshot({
    path: fileURLToPath(new URL("../output/playwright/desktop-full.png", import.meta.url)),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  check(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    "Mobile page overflow",
  );
  await page.screenshot({
    path: fileURLToPath(new URL("../output/playwright/mobile.png", import.meta.url)),
  });
  await page.locator(".inspector").scrollIntoViewIfNeeded();
  await page.screenshot({
    path: fileURLToPath(new URL("../output/playwright/mobile-payoff.png", import.meta.url)),
  });
  check(
    await page.getByRole("slider", { name: "Hypothetical settlement value" }).isVisible(),
    "Mobile payoff",
  );
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.evaluate(() => window.scrollTo(0, 0));
  check(errors.length === 0, `Browser errors: ${errors.join("; ")}`);

  return { passed: true, checks: 24, desktop: "1440×1050", mobile: "390×844", pageErrors: errors };
}
