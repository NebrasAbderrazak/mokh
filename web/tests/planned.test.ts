import test from "node:test";
import assert from "node:assert/strict";
import { datesAround, onlyQuestion, safeToSearch } from "../src/lib/ai/planned.ts";

const trip = { from: "2027-06-10", to: "2027-06-13" };
test("how far each dated fact is from the plan", () => {
  const a = datesAround(["The lease ends on 20 June 2027", "Exam on 2027-06-12", "Car check due 1 June 2027", "Met Lina on 3 May 2020", "Birthday 4 July"], trip, "2027-05-01");
  assert.equal(a.days, 4);
  assert.equal(a.today_to_first_day, "40 days");
  assert.equal(a.after_the_end["3 months"], "2027-09-13");
  assert.deepEqual(a.dated_facts.map((f) => f.day), ["2027-06-12", "2027-06-20", "2027-06-01"]); // the past and a day without a year are left out
  assert.deepEqual(a.dated_facts[1], { fact: "The lease ends on 20 June 2027", day: "2027-06-20", is: "7 days after the last day of the plan" });
  assert.equal(a.dated_facts[2].is, "9 days before the first day of the plan");
  assert.equal(datesAround(["Lease ends 14 August 2027"], trip, "2027-05-01").dated_facts[0].is, "62 days (2 months 1 day) after the last day of the plan");
});
test("only the subject goes out to the internet", () => {
  const facts = ["Lease ends 20 June 2027"];
  assert.equal(onlyQuestion("Your lease ends six weeks after. Rule: how long is the notice for a lease?"), "how long is the notice for a lease?");
  assert.equal(onlyQuestion("How long is the notice for a lease?"), "How long is the notice for a lease?");
  assert.ok(safeToSearch("notice period for ending a lease in 2027", "Sami", facts));
  assert.ok(safeToSearch("same day delivery rules", "Sam", facts));
  for (const bad of ["can Sami end a lease early", "lease ending 20 June 2027", "rules for contract 88213907", "is my lease valid"]) assert.ok(!safeToSearch(bad, "Sami", facts), bad);
});
