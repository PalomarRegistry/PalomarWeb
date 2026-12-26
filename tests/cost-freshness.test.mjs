import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_STALE_AFTER_HOURS,
  costFreshness,
  describeAge,
  markCostFreshness,
} from "../assets/cost-freshness.js";

const generated = "2026-12-01T22:33:55.747229Z";
const at = (iso) => Date.parse(iso);

test("a page within the limit is fresh", () => {
  const freshness = costFreshness(generated, at("2026-12-03T10:33:00Z"));
  assert.equal(freshness.stale, false);
  assert.equal(freshness.message, "");
});

test("a page past 36 hours is stale and says how old it is", () => {
  assert.equal(DEFAULT_STALE_AFTER_HOURS, 36);
  const freshness = costFreshness(generated, at("2026-12-06T13:00:00Z"));
  assert.equal(freshness.stale, true);
  assert.match(freshness.message, /^Stale: these figures are 4 days old\./);
});

test("the page's own limit is honoured and a bad one falls back", () => {
  const now = at("2026-12-02T12:00:00Z");
  assert.equal(costFreshness(generated, now, 12).stale, true);
  assert.equal(costFreshness(generated, now, Number.NaN).stale, false);
  assert.equal(costFreshness(generated, now, 0).stale, false);
});

test("an unreadable timestamp is not guessed at", () => {
  assert.equal(costFreshness("yesterday", Date.now()), null);
});

test("ages read naturally", () => {
  assert.equal(describeAge(0), "0 hours");
  assert.equal(describeAge(60 * 60 * 1000), "1 hour");
  assert.equal(describeAge(47.9 * 60 * 60 * 1000), "47 hours");
  assert.equal(describeAge(50 * 60 * 60 * 1000), "2 days");
});

function fakeDocument(datetime, staleAfterHours = "36") {
  const added = [];
  const classes = new Set();
  const time = { getAttribute: (name) => (name === "datetime" ? datetime : null) };
  const notice = {
    dataset: { staleAfterHours },
    classList: { add: (name) => classes.add(name) },
    querySelector: (selector) => (selector === "time[datetime]" ? time : null),
    prepend: (...nodes) => added.unshift(...nodes),
  };
  return {
    added,
    classes,
    getElementById: (id) => (id === "cost-generated" ? notice : null),
    createElement: (tag) => ({
      tag,
      attributes: {},
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
    }),
  };
}

test("a stale page gets a visible alert in its generated line", () => {
  const document = fakeDocument(generated);
  const result = markCostFreshness(document, at("2026-12-06T13:00:00Z"));
  assert.equal(result.stale, true);
  assert.ok(document.classes.has("stale"));
  const [warning] = document.added;
  assert.equal(warning.className, "cost-stale");
  assert.equal(warning.attributes.role, "alert");
  assert.match(warning.textContent, /^Stale:/);
});

test("a fresh page is left alone", () => {
  const document = fakeDocument(generated);
  markCostFreshness(document, at("2026-12-02T01:00:00Z"));
  assert.equal(document.added.length, 0);
  assert.equal(document.classes.size, 0);
});
