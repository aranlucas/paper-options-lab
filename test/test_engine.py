import json
import subprocess
import sys
import tempfile
import unittest
from copy import deepcopy
from datetime import timedelta
from pathlib import Path

from options_lab.engine import Policy, compare, evaluate_pair, policy_from_dict, replay
from options_lab.fixtures import EXPIRY, SCENARIOS, START, fixture, iso
from options_lab.pricing import analytical
from options_lab.schema import InputError, load_json, timestamp, validate_dataset


class RiskTests(unittest.TestCase):
    def setUp(self):
        self.data = fixture("rally")
        self.snapshot = self.data["snapshots"][0]
        self.long = next(q for q in self.snapshot["contracts"] if q["id"] == "DEMO-call-100")
        self.short = next(q for q in self.snapshot["contracts"] if q["id"] == "DEMO-call-105")

    def pair(self, policy=None, qty=1):
        return evaluate_pair(self.long, self.short, self.snapshot, START, policy or Policy(), qty)

    def test_timestamp_utc_range_rejected_as_input_error(self):
        for value in ("0001-01-01T00:00:00+01:00", "9999-12-31T23:59:59-01:00"):
            with self.subTest(value=value), self.assertRaises(InputError):
                timestamp(value)
        self.assertEqual(timestamp("0001-01-01T01:00:00+01:00").isoformat(), "0001-01-01T00:00:00+00:00")
        self.assertEqual(timestamp("9999-12-31T22:59:59-01:00").isoformat(), "9999-12-31T23:59:59+00:00")

    def test_cli_rejects_timestamp_outside_utc_range(self):
        data = deepcopy(self.data)
        data["snapshots"][0]["as_of"] = "0001-01-01T00:00:00+01:00"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "input.json"
            path.write_text(json.dumps(data))
            result = subprocess.run([sys.executable, "-m", "options_lab", "validate", "--input", str(path)], capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 2)
        self.assertIn("Input rejected:", result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        self.assertEqual(result.stdout, "")

    def test_known_black_scholes_value_and_greek_units(self):
        call = analytical("call", 100, 100, 1, .2, .05, 0)
        put = analytical("put", 100, 100, 1, .2, .05, 0)
        self.assertAlmostEqual(call["price"], 10.45058357, places=7)
        self.assertAlmostEqual(put["price"], 5.57352602, places=7)
        self.assertAlmostEqual(call["delta"], .63683065, places=7)
        eps=.001
        higher=analytical("call",100+eps,100,1,.2,.05,0)
        lower=analytical("call",100-eps,100,1,.2,.05,0)
        self.assertAlmostEqual(call["delta"],(higher["price"]-lower["price"])/(2*eps),places=7)
        self.assertAlmostEqual(call["gamma"],(higher["delta"]-lower["delta"])/(2*eps),places=7)
        self.assertAlmostEqual(call["vega"], .3752403469, places=7)

    def test_defined_payoff_bounds_and_cost_accounting(self):
        c = self.pair()
        self.assertTrue(c["eligible"])
        self.assertAlmostEqual(c["max_loss"], c["debit"]+c["entry_fees"]+c["reserved_exit_fees"], places=2)
        self.assertAlmostEqual(c["expiry_max_profit"] + c["expiry_max_loss"], 500, places=2)
        self.assertEqual(c["slippage_cost"],4)
        for p in c["payoff"]:
            self.assertGreaterEqual(p["pnl"],-c["max_loss"])
            self.assertLessEqual(p["pnl"],c["expiry_max_profit"])
        point = next(p for p in c["payoff"] if abs(p["spot"]-c["break_even"])<.0001)
        self.assertAlmostEqual(point["pnl"],0,places=2)

    def test_multiplier_and_quantity_scale_every_dollar_and_greek(self):
        one=self.pair()
        self.long["multiplier"]=self.short["multiplier"]=10
        mini=self.pair(qty=2)
        self.assertAlmostEqual(mini["debit"],one["debit"]*.2,places=1)
        self.assertAlmostEqual(mini["greeks"]["delta"],one["greeks"]["delta"]*.2,places=5)
        self.assertEqual(mini["entry_fees"],2.6)
        self.short["multiplier"]=100
        self.assertIn("MISMATCH_MULTIPLIER",self.pair()["reasons"])

    def test_missing_stale_crossed_wide_and_size_fail_closed(self):
        mutations=[("bid",None,"MISSING_QUOTE"),("quote_at",iso(START-timedelta(minutes=3)),"STALE_QUOTE"),("bid",1000,"ZERO_OR_CROSSED_MARKET"),("ask",20,"WIDE_SPREAD"),("ask_size",0,"INSUFFICIENT_DISPLAYED_SIZE"),("volume",1,"LOW_LIQUIDITY"),("iv",None,"MISSING_IV"),("open_interest",None,"MISSING_LIQUIDITY")]
        for field,value,expected in mutations:
            with self.subTest(field=field,value=value):
                original=self.long[field];self.long[field]=value
                c=self.pair();self.assertFalse(c["eligible"]);self.assertIn(f"LONG:{expected}",c["reasons"])
                self.long[field]=original

    def test_spread_limits_are_inclusive_at_exact_decimal_prices(self):
        for bid, ask, wider in ((3.0, 3.6, 3.61), (.7, .9, .91)):
            with self.subTest(bid=bid, ask=ask):
                self.short.update(bid=bid, ask=ask)
                self.assertNotIn("SHORT:WIDE_SPREAD", self.pair()["reasons"])
                self.short["ask"] = wider
                self.assertIn("SHORT:WIDE_SPREAD", self.pair()["reasons"])

    def test_debit_equal_to_strike_width_is_rejected(self):
        policy = Policy(max_loss_per_position=1000)
        self.short.update(strike=101, bid=.17, ask=.18)
        self.long.update(bid=1.1, ask=1.13)
        self.assertEqual(self.pair(policy)["reasons"], ["INVALID_PACKAGE_PRICE"])
        self.long["ask"] = 1.12
        self.assertEqual(self.pair(policy)["debit"], 99)

    def test_break_even_is_absent_when_costs_exceed_the_strike_width(self):
        self.short.update(strike=101, bid=1, ask=1.05)
        self.long.update(bid=1.9, ask=1.95)
        candidate = self.pair()
        self.assertEqual(candidate["expiry_max_profit"], -.4)
        self.assertNotIn("break_even", candidate)
        self.assertTrue(all(point["pnl"] < 0 for point in candidate["payoff"]))

    def test_close_accepts_an_exactly_zero_package_exit(self):
        data = fixture("vol-crush")
        quotes = {q["id"]: q for q in data["snapshots"][1]["contracts"]}
        quotes["DEMO-call-105"].update(bid=.23, ask=.26)
        for bid, action in ((.3, "PAPER_CLOSED"), (.29, "PAPER_REJECTED")):
            with self.subTest(bid=bid):
                quotes["DEMO-call-100"].update(bid=bid, ask=.34)
                row = next(r for r in replay(data)["ledger"] if r.get("position_id") == "paper-001" and r["action"] != "PAPER_OPENED")
                self.assertEqual(row["action"], action)

    def test_trace_preserves_leg_age_missing_size_and_zero_size(self):
        self.long.update(quote_at=iso(START-timedelta(seconds=180)), ask_size=None)
        self.short["bid_size"] = 0
        candidate = self.pair(Policy(max_quote_age_seconds=90))
        self.assertEqual(candidate["decision_trace"], [
            {"reason": "LONG:STALE_QUOTE", "observed": 180, "limit": 90},
            {"reason": "LONG:INSUFFICIENT_DISPLAYED_SIZE", "observed": None, "limit": 1},
            {"reason": "SHORT:INSUFFICIENT_DISPLAYED_SIZE", "observed": 0, "limit": 1},
            {"reason": "ASYNCHRONOUS_LEGS", "observed": 180, "limit": 5},
        ])

    def test_trace_uses_reserved_loss_and_active_caps(self):
        self.assertEqual(self.pair()["decision_trace"], [])
        candidate = self.pair(Policy(max_loss_per_position=200, capital=150))
        self.assertEqual(candidate["reasons"], ["POSITION_RISK_LIMIT", "CAPITAL_LIMIT"])
        self.assertEqual(candidate["decision_trace"], [
            {"reason": "POSITION_RISK_LIMIT", "observed": 200.07, "limit": 200},
            {"reason": "CAPITAL_LIMIT", "observed": 200.07, "limit": 150},
        ])

    def test_timestamp_checks_and_stale_underlying(self):
        self.long["quote_at"]=iso(START+timedelta(seconds=1))
        self.assertIn("LONG:FUTURE_QUOTE_OR_LIQUIDITY",self.pair()["reasons"])
        self.long["quote_at"]=iso(START)
        self.long["liquidity_at"]=iso(START+timedelta(seconds=1))
        self.assertIn("LONG:FUTURE_QUOTE_OR_LIQUIDITY",self.pair()["reasons"])
        self.long["liquidity_at"]=iso(START)
        self.snapshot["spot_at"]=iso(START-timedelta(minutes=3))
        self.assertIn("LONG:STALE_UNDERLYING",self.pair()["reasons"])
        self.snapshot["spot_at"]=iso(START)
        self.snapshot["available_at"]=iso(START+timedelta(seconds=10))
        self.assertIn("LOOKAHEAD_OR_INVALID_AVAILABILITY",self.pair()["reasons"])
        self.assertEqual(compare(self.data,iso(START),snapshot_id="entry")["error"],"LOOKAHEAD_OR_INVALID_AVAILABILITY")

    def test_asynchronous_legs(self):
        self.long["quote_at"]=iso(START-timedelta(seconds=10))
        self.assertIn("ASYNCHRONOUS_LEGS",self.pair()["reasons"])

    def test_dte_and_trading_cutoff(self):
        self.long["last_trade_at"]=iso(START)
        self.assertIn("LONG:CONTRACT_NOT_TRADABLE",self.pair()["reasons"])
        self.long["last_trade_at"]=self.long["expires_at"]=iso(START+timedelta(days=2))
        self.assertIn("LONG:DTE_OUTSIDE_WINDOW",self.pair()["reasons"])

    def test_position_cash_quantity_delta_caps(self):
        for policy,code in ((Policy(max_loss_per_position=10),"POSITION_RISK_LIMIT"),(Policy(capital=10),"CAPITAL_LIMIT"),(Policy(max_abs_delta=.1),"DELTA_LIMIT")):
            self.assertIn(code,self.pair(policy)["reasons"])
        self.assertIn("QUANTITY_LIMIT",self.pair(qty=3)["reasons"])

    def test_portfolio_caps_and_no_partial_fills(self):
        result=replay(self.data,Policy(max_positions=1))
        self.assertEqual(sum(r["action"]=="PAPER_OPENED" for r in result["ledger"]),1)
        self.assertTrue(any("POSITION_COUNT_LIMIT" in r.get("reasons",[]) for r in result["ledger"]))
        self.assertTrue(any("PORTFOLIO_RISK_LIMIT" in r.get("reasons",[]) for r in replay(self.data,Policy(max_portfolio_risk=10))["ledger"]))
        self.assertTrue(any("PORTFOLIO_DELTA_LIMIT" in r.get("reasons",[]) for r in replay(self.data,Policy(max_abs_delta=10))["ledger"]))
        empty=replay(self.data,Policy(capital=1))
        self.assertEqual(empty["cash"],1)
        self.assertEqual(empty["realized_pnl"],0)
        self.assertEqual(empty["open_positions"],[])

    def test_settlement_value_not_spot_and_not_future_information(self):
        base=replay(self.data)
        changed=deepcopy(self.data);changed["settlements"][0]["value"]=1
        down=replay(changed)
        opened=lambda r:[row for row in r["ledger"] if row["action"]=="PAPER_OPENED"]
        self.assertEqual(opened(base),opened(down))
        self.assertNotEqual(base["realized_pnl"],down["realized_pnl"])
        self.assertEqual(base["cash"],round(Policy().capital+base["realized_pnl"],2))
        changed["settlements"][0]["available_at"]=iso(EXPIRY+timedelta(hours=1))
        pending=replay(changed)
        self.assertFalse(pending["complete"])
        self.assertIsNone(pending["equity"])
        self.assertGreater(pending["reserved_risk"],0)

    def test_equivalent_contract_offsets_preserve_saved_replay(self):
        path = Path(__file__).resolve().parent.parent / "fixtures" / "rally.json"
        data = load_json(path.read_text())
        expected = replay(data)
        short = next(q for q in data["snapshots"][0]["contracts"] if q["id"] == "DEMO-call-105")
        # The same 20:00 UTC instant as the other leg and the later snapshot.
        short["expires_at"] = short["last_trade_at"] = "2026-11-01T15:00:00-05:00"
        reopened = load_json(json.dumps(data))
        self.assertEqual(replay(reopened), expected)
        self.assertEqual(reopened, data)

    def test_compare_includes_legs_with_equivalent_contract_offsets(self):
        self.data["snapshots"] = [self.snapshot]
        self.short["expires_at"] = self.short["last_trade_at"] = "2026-11-01T15:00:00-05:00"
        candidates = compare(self.data, START)["candidates"]
        self.assertIn("DEMO-call-100|DEMO-call-105", [c["id"] for c in candidates if c["eligible"]])

    def test_changed_contract_instants_still_rejected(self):
        for field, seconds in (("expires_at", 1), ("last_trade_at", -1)):
            with self.subTest(field=field):
                self.short[field] = iso(EXPIRY + timedelta(seconds=seconds))
                self.assertIn(f"MISMATCH_{field.upper()}", self.pair()["reasons"])
                with self.assertRaisesRegex(InputError, "contract identity changed"):
                    validate_dataset(self.data)
                self.short[field] = iso(EXPIRY)

    def test_replay_cutoff_excludes_future_events_and_does_not_mutate_input(self):
        original = deepcopy(self.data)
        before = replay(self.data, through=iso(START))
        self.assertEqual(before["cash"], Policy().capital)
        self.assertEqual(before["open_positions"], [])
        self.assertEqual(before["realized_pnl"], 0)
        after_one = replay(self.data, through=iso(START + timedelta(seconds=1)))
        self.assertEqual(len(after_one["open_positions"]), 1)
        self.assertIsNone(after_one["equity"])
        self.assertGreater(after_one["reserved_risk"], 0)
        self.assertTrue(all(timestamp(row["at"]) <= START + timedelta(seconds=1) for row in after_one["ledger"]))
        self.assertEqual(self.data, original)

    def test_replay_cutoff_requires_available_official_settlement(self):
        before = replay(self.data, through=iso(EXPIRY + timedelta(seconds=29)))
        self.assertEqual(len(before["open_positions"]), 3)
        self.assertIsNone(before["equity"])
        self.assertEqual(before["realized_pnl"], 0)
        available = replay(self.data, through=iso(EXPIRY + timedelta(seconds=30)))
        self.assertTrue(available["complete"])
        self.assertEqual(available["open_positions"], [])
        self.assertEqual(available["cash"], replay(self.data)["cash"])
        self.assertEqual(sum(row["action"] == "PAPER_SETTLED" for row in available["ledger"]), 3)
        pending = replay(fixture("pending"), through=iso(EXPIRY + timedelta(days=1)))
        self.assertIsNone(pending["equity"])
        self.assertEqual(len(pending["open_positions"]), 3)
        self.assertGreater(pending["reserved_risk"], 0)
        self.assertEqual(pending["realized_pnl"], 0)

    def test_replay_cutoff_is_timezone_aware_and_equivalent_to_full_window(self):
        with self.assertRaises(InputError):
            replay(self.data, through="2026-10-02T14:00:00")
        full = replay(self.data)
        bounded = replay(self.data, through=self.data["events"][-1]["at"])
        self.assertEqual(full["ledger"], bounded["ledger"])
        self.assertEqual(full["cash"], bounded["cash"])
        self.assertEqual(full["reserved_risk"], bounded["reserved_risk"])

    def test_early_close_charges_both_sides_and_releases_risk(self):
        result=replay(fixture("vol-crush"))
        closed=[row for row in result["ledger"] if row["action"]=="PAPER_CLOSED"]
        self.assertEqual(len(closed),1)
        self.assertEqual(closed[0]["fees"],1.3)
        self.assertTrue(result["complete"])
        self.assertAlmostEqual(result["cash"]-Policy().capital,result["realized_pnl"],places=2)

    def test_fixture_payoff_and_ledger_invariants(self):
        for scenario in ("rally","selloff","flat","vol-crush","stale","missing","pending"):
            data=fixture(scenario)
            r=replay(data)
            for c in compare(data,iso(START))["candidates"]:
                if c.get("payoff"):
                    self.assertTrue(all(-c["max_loss"]<=p["pnl"]<=c["expiry_max_profit"] for p in c["payoff"]))
            for row in r["ledger"]:
                self.assertGreaterEqual(row["cash"],0)
                self.assertLessEqual(row["reserved_risk"],Policy().max_portfolio_risk)
                self.assertTrue(row["paper_only"])

    def test_saved_fixtures_reproduce_generator_exactly(self):
        root = Path(__file__).resolve().parent.parent / "fixtures"
        for name in SCENARIOS:
            saved = validate_dataset(load_json((root / f"{name}.json").read_text()))
            self.assertEqual(saved, fixture(name), name)

    def test_indicative_feed_rejected(self):
        self.data["source"].update(kind="imported",feed="indicative")
        self.assertEqual(compare(self.data,iso(START))["error"],"NON_EXECUTABLE_OR_UNKNOWN_FEED")
        self.assertFalse(any(r["action"]=="PAPER_OPENED" for r in replay(self.data)["ledger"]))

    def test_no_available_snapshot(self):
        self.assertEqual(compare(self.data,iso(START-timedelta(seconds=1)))["error"],"NO_AVAILABLE_CHAIN")

    def test_strict_input_validation(self):
        for mutate in (
            lambda d:d["snapshots"][0].update(spot=float("nan")),
            lambda d:d["snapshots"][0].update(as_of="2026-10-02T14:00:00"),
            lambda d:d["events"].reverse(),
            lambda d:d.update(broker_key="must reject"),
            lambda d:d["snapshots"][0]["contracts"].append(deepcopy(d["snapshots"][0]["contracts"][0])),
            lambda d:d["snapshots"][1]["contracts"][0].update(multiplier=10),
            lambda d:d["settlements"][0].update(method="stock_close"),
            lambda d:d["events"][0].update(action="submit_order"),
        ):
            data=deepcopy(self.data);mutate(data)
            with self.assertRaises(InputError):validate_dataset(data)
        with self.assertRaises(InputError):load_json('{"x": NaN}')
        for values in ({"max_positions":1.5},{"slippage_points":-1},{"capital":True},{"broker_url":"x"}):
            with self.assertRaises(InputError):policy_from_dict(values)


if __name__ == "__main__":
    unittest.main()
