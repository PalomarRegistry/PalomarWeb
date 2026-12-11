import assert from "node:assert/strict";
import test from "node:test";

import {
  canonicalRepository,
  entryBadgeMarkdown,
  entryBadgeUrl,
  repositoryBadgeMarkdown,
  repositoryBadgeUrl,
  repositoryListUrl,
} from "../assets/badge-presentation.mjs";
import { repositoryLookupUrl, validateRepositoryLookup } from "../assets/security.mjs";

const ID = "PALOMAR-2026-11-20-000003";

test("entry badge Markdown names the production badge and entry page", () => {
  assert.equal(
    entryBadgeMarkdown(ID),
    `[![Palomar](https://data.palomar-registry.org/badges/${ID}.svg)](https://palomar-registry.org/entry.html?id=${ID})`,
  );
  assert.equal(
    entryBadgeUrl(ID, "http://127.0.0.1:4173/database/"),
    `http://127.0.0.1:4173/database/badges/${ID}.svg`,
  );
  assert.throws(() => entryBadgeMarkdown(`${ID}-v1`), /malformed/);
});

test("repository badges use the case-folded name and link to the filtered list", () => {
  assert.equal(
    repositoryBadgeMarkdown("Owner/My.Repo"),
    "[![Palomar](https://data.palomar-registry.org/badges/repo/owner/my.repo.svg)](https://palomar-registry.org/?repo=owner/my.repo)",
  );
  assert.equal(repositoryListUrl("owner/repo"), "https://palomar-registry.org/?repo=owner/repo");
  assert.equal(
    repositoryBadgeUrl("owner/repo", "https://data.example/"),
    "https://data.example/badges/repo/owner/repo.svg",
  );
});

test("only an exact owner/name is a repository", () => {
  assert.equal(canonicalRepository("Owner/Repo"), "owner/repo");
  for (const value of ["owner", "owner/repo/extra", "owner/..", "./repo", "own er/repo", "", null, "a/" + "b".repeat(200)]) {
    assert.equal(canonicalRepository(value), null, String(value));
  }
  assert.throws(() => repositoryBadgeMarkdown("owner/.."), /malformed/);
});

function lookup(total, rows = total, truncated = false) {
  return {
    schema_version: 2,
    repository: "owner/repo",
    registrations_total: total,
    truncated,
    registrations: Array.from({ length: rows }, () => ({})),
  };
}

test("a repository lookup yields its count only when its shape agrees", () => {
  assert.equal(
    repositoryLookupUrl("owner/repo", "https://data.example/").href,
    "https://data.example/repositories/owner/repo.json",
  );
  assert.throws(() => repositoryLookupUrl("Owner/repo", "https://data.example/"), /malformed/);
  assert.equal(validateRepositoryLookup(lookup(3), "owner/repo"), 3);
  assert.equal(validateRepositoryLookup(lookup(600, 500, true), "owner/repo"), 600);
  assert.throws(() => validateRepositoryLookup(lookup(3, 2), "owner/repo"), /disagree/);
  assert.throws(() => validateRepositoryLookup(lookup(1), "owner/other"), /another repository/);
  assert.throws(() => validateRepositoryLookup({ ...lookup(1), extra: 1 }, "owner/repo"));
  assert.throws(() => validateRepositoryLookup({ ...lookup(1), schema_version: 3 }, "owner/repo"));
});
