import test from "node:test";
import assert from "node:assert/strict";
import { datesIn, exactQuote, hasDate, numbersIn, quotedIn, strayDates, strayMoney, workOut } from "../src/lib/ai/printed.ts";

const PAGE = `MEMBERSHIP AGREEMENT
3. Term. The minimum term is 12 months from 16 February 2026.
4. Renewal. Unless cancelled in writing at least 30 days before the end of the term, this agreement renews for a further 12 months.
5. Fees. The monthly fee is 89.000 TND. An annual "facility fee" of 1,200.50 TND is due (5% late charge).`;
const rule = { base_date: "2026-02-16", base_is: "start" as const, plus_months: 12, plus_days: 0, minus_months: 0, minus_days: 30, quotes: ["12 months from 16 February 2026", "at least 30 days before the end of the term"] };

test("a quote has to be printed, word for word", () => {
  assert.equal(exactQuote(PAGE, "unless CANCELLED in writing"), "Unless cancelled in writing");
  assert.equal(exactQuote(PAGE, "renews for a further 12 months"), "renews for a further 12 months.");
  assert.equal(exactQuote(PAGE, "Unless cancelled … renews for a further 12 months"), "Unless cancelled … renews for a further 12 months.");
  assert.equal(exactQuote(PAGE, "renews for a further 24 months"), null);
  assert.equal(exactQuote(PAGE, "you may cancel at any time"), null);
  assert.equal(exactQuote(PAGE, "renews for a further 12 months … The minimum term"), null, "pieces have to be in order");
  assert.equal(exactQuote("wheat, hazelnuts (9%), salt", "hazelnuts (9%"), "hazelnuts (9%)");
  assert.equal(exactQuote(PAGE, "  "), null);
  assert.deepEqual(quotedIn('It says "you may cancel at any time" and is "fine".'), ["you may cancel at any time"]);
});
test("dates are found however they are written", () => {
  for (const [t, d] of [["le 16 février 2026", "2026-02-16"], ["February 16th, 2026", "2026-02-16"], ["16/02/2026", "2026-02-16"], ["2026-02-16", "2026-02-16"], ["16 février", "2026-02-16"], ["16.02.26", "2026-02-16"], ["١٦ فبراير ٢٠٢٦", "2026-02-16"], ["16 de febrero de 2026", "2026-02-16"], ["1er mars 2027", "2027-03-01"]]) assert.ok(hasDate(datesIn(t), d), t);
  assert.ok(!hasDate(datesIn(PAGE), "2026-02-17"));
  assert.deepEqual(strayDates("Cancel by 16 January 2027, not 20 January 2027.", new Set(["2027-01-16"])), ["2027-01-20"]);
  assert.deepEqual(strayDates("Cancel by 16 January.", new Set(["2027-01-16"])), []);
  assert.equal(datesIn("30 days before, 12 months, 89.000 TND, call 71 234 567").size, 0);
});
test("the day is worked out here, and only from what is printed", () => {
  assert.equal(workOut(PAGE, rule)?.date, "2027-01-16");
  assert.equal(workOut(PAGE, { ...rule, base_is: "day", plus_months: 0, minus_days: 30 })?.date, "2026-01-17");
  assert.equal(workOut(PAGE, { ...rule, base_date: "2026-02-15" }), null, "a start that isn't printed");
  assert.equal(workOut(PAGE, { ...rule, quotes: ["at least 60 days before the end"] }), null, "a made-up quote");
  assert.equal(workOut("From 31 January 2027, notice of 1 month.", { ...rule, base_date: "2027-01-31", base_is: "day", plus_months: 1, minus_days: 0, quotes: ["notice of 1 month"] })?.date, "2027-02-28");
  assert.equal(workOut("From 16/02/2026 for 24 months, 2 weeks notice.", { ...rule, plus_months: 24, minus_days: 14, quotes: ["for 24 months, 2 weeks notice"] })?.date, "2028-02-01");
  assert.equal(workOut("From 16/02/2026 for 24 months.", { ...rule, plus_months: 36, minus_days: 0, quotes: ["for 24 months."] }), null, "a count that isn't printed");
});
test("amounts have to be printed or known", () => {
  assert.ok(numbersIn("89.000 TND").has(89) && numbersIn("1 200,50").has(1200.5) && numbersIn("1,200.50").has(1200.5));
  assert.deepEqual(strayMoney("It costs 89 TND a month and 1200.5 TND a year.", numbersIn(PAGE), "TND"), []);
  assert.deepEqual(strayMoney("That is 1068 TND, 5% or 30 days.", numbersIn(PAGE), "TND"), [1068]);
  assert.deepEqual(strayMoney("€45 more", numbersIn(PAGE), "EUR"), [45]);
});
