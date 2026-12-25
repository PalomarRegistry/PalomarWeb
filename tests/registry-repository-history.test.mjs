import assert from "node:assert/strict";
import test from "node:test";
import { renderRegistryPage } from "../assets/registry-page.mjs";

test("clearing the repository preserves the old page and drops its cursor in one navigation", () => {
  const start = "https://palomar-registry.org/?repo=user/project&cursor=older&q=old";
  const visits = [start];
  const reads = [];
  function element() {
    return {
      setAttribute() {},
      replaceChildren() {},
      addEventListener(type, callback) { this[type] = callback; },
      append(...children) { this.children = children; },
    };
  }
  const filter = element();
  const query = element();
  const document = {
    getElementById: id => id === "repository-filter" ? filter : element(),
    createElement: element,
    querySelector: selector => selector === "#query" ? query :
      ["#entry-grid", "#status"].includes(selector) ? element() : null,
    querySelectorAll: () => [],
  };
  const window = {
    location: new URL(start),
    history: {
      pushState(_state, _title, url) { visits.push(url.href); window.location = url; },
      replaceState(_state, _title, url) { visits[visits.length - 1] = url.href; window.location = url; },
    },
    addEventListener() {},
    clearTimeout() {},
    setTimeout() {},
  };
  renderRegistryPage({
    document, window, renderRows() {},
    async loadResults(params) {
      reads.push(params.toString());
      return { entries: [], totals: { results: 0, projects: 0 } };
    },
  });
  query.value = "new";
  filter.children.at(-1).click();
  assert.deepEqual(visits, [start, "https://palomar-registry.org/?q=new"]);
  assert.deepEqual(reads, ["repo=user%2Fproject&cursor=older&q=old", "q=new"]);
  assert.equal(filter.hidden, true);
});
