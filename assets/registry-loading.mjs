import { loadSettledBounded } from "./loading.mjs";
import {
  databaseBaseFor,
  entryRecordUrl,
  recentRendersUrl,
  recentUrl,
  repositoryLookupUrl,
  selectAvailabilityUrl,
  selectDatabaseUrl,
  selectRenderBase,
  subjectHeadUrl,
  subjectPageUrl,
  subjectYearUrl,
  tombstoneUrl,
  validateAvailability,
  validateEntry,
  validateRecent,
  validateQueryPage,
  validateRecentRenders,
  validateRepositoryLookup,
  validateSubjectHead,
  validateSubjectPage,
  validateSubjectYear,
  validateTombstone,
  validateVersions,
  versionsUrl,
} from "./security.mjs";

const AVAILABILITY_TIMEOUT_MS = 30_000;

/**
 * Bind registry transport and entry loading to the current page environment.
 *
 * Security owns endpoint and document validation, loading.mjs owns bounded
 * concurrency, and entry-pages.mjs owns route state. This boundary composes
 * those contracts into the reads shared by the app's page controllers.
 */
export function createRegistryLoader({
  fetch,
  location,
  warn = () => {},
  availabilityTimeoutMs = AVAILABILITY_TIMEOUT_MS,
  recentRendersTimeoutMs = AVAILABILITY_TIMEOUT_MS,
}) {
  function dataSource() {
    const databaseBase = databaseBaseFor(
      selectDatabaseUrl(location.href, location.search),
    );
    const renderBase = selectRenderBase(location.href, location.search, databaseBase);
    const availabilityUrl = selectAvailabilityUrl(
      location.href,
      location.search,
      databaseBase,
    );
    return { databaseBase, renderBase, availabilityUrl };
  }

  async function fetchJson(url, { signal } = {}) {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      const error = new Error(`${response.status} ${response.statusText}`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  async function fetchAvailability(url, { signal } = {}) {
    return validateAvailability(await fetchJson(url, { signal }));
  }

  // Page controllers can need the same manifest. Share a successful bounded
  // read, but never make one temporary failure or timeout the page's answer
  // for the rest of its lifetime.
  const availabilityLoads = new Map();
  function loadAvailabilityBounded(url) {
    const key = url.href;
    if (!availabilityLoads.has(key)) {
      const loading = loadSettledBounded(
        [url],
        (selected, signal) => fetchAvailability(selected, { signal }),
        { concurrency: 1, timeoutMs: availabilityTimeoutMs },
      ).then(([loaded]) => {
        if (loaded.status === "fulfilled") return loaded.value;
        // A missing manifest is a stable absence for this page load. A
        // timeout, transport error, or invalid document may recover, so only
        // those outcomes are evicted and retried by the next consumer.
        if (loaded.reason?.status !== 404) {
          availabilityLoads.delete(key);
          warn(
            `Source availability is unavailable: ` +
              `${loaded.reason?.message || String(loaded.reason)}`,
          );
        }
        return null;
      });
      availabilityLoads.set(key, loading);
    }
    return availabilityLoads.get(key);
  }

  async function loadRecent(databaseBase) {
    return validateRecent(await fetchJson(recentUrl(databaseBase)));
  }

  async function loadResults(parameters, { signal } = {}) {
    const { databaseBase } = dataSource();
    const url = new URL("api/v1/results", databaseBase);
    for (const name of ["q", "arxiv", "msc", "trust", "order", "from", "to", "repo", "cursor"]) {
      if (parameters.has(name)) url.searchParams.set(name, parameters.get(name));
    }
    const response = await fetch(url, { signal });
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Registry returned no response body");
    let size = 0;
    const chunks = [];
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > 512 * 1024) {
        await reader.cancel();
        throw new Error("Registry response exceeds its byte limit");
      }
      chunks.push(next.value);
    }
    const raw = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { raw.set(chunk, offset); offset += chunk.length; }
    let value;
    try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)); }
    catch { throw new Error(`Registry returned an invalid response (HTTP ${response.status})`); }
    if (!response.ok) {
      const error = new Error(typeof value.message === "string" ? value.message.slice(0, 512) : "Registry is temporarily unavailable");
      error.status = response.status;
      error.code = value.error;
      throw error;
    }
    return validateQueryPage(value);
  }

  /**
   * One classification code's front page, and the archive behind it.
   *
   * Three reads rather than one, because no document here lists every page of
   * a code: the head names years, a year names days and their page ranges, and
   * the page a row is on is a pure function of its identifier. A directory of
   * pages would be rewritten whenever the code changed, and a code can hold a
   * sizeable fraction of the registry.
   */
  async function loadSubjectHead(kind, code, { signal } = {}) {
    const { databaseBase } = dataSource();
    return validateSubjectHead(
      await fetchJson(subjectHeadUrl(kind, code, databaseBase), { signal }),
      kind,
      code,
    );
  }

  async function loadSubjectYear(kind, code, expected, { signal } = {}) {
    const { databaseBase } = dataSource();
    return validateSubjectYear(
      await fetchJson(subjectYearUrl(kind, code, expected.year, databaseBase), { signal }),
      expected,
      kind,
      code,
    );
  }

  async function loadSubjectPage(kind, code, day, page, { signal } = {}) {
    const { databaseBase } = dataSource();
    return validateSubjectPage(
      await fetchJson(subjectPageUrl(kind, code, day, page, databaseBase), { signal }),
      kind,
      code,
      day,
      page,
    );
  }

  // One read per page however many previews are asked for, and none at all if
  // none is. The same bargain as the availability manifest: share a successful
  // read, but never let one temporary failure become this page's answer for the
  // rest of its lifetime. An absent document is a stable absence — a release
  // that has not published one yet — and previews stay off until a reload.
  const renderLoads = new Map();
  function loadRecentRenders(databaseBase) {
    const url = recentRendersUrl(databaseBase);
    const key = url.href;
    if (!renderLoads.has(key)) {
      const loading = loadSettledBounded(
        [url],
        async (selected, signal) => validateRecentRenders(await fetchJson(selected, { signal })),
        { concurrency: 1, timeoutMs: recentRendersTimeoutMs },
      ).then(([loaded]) => {
        if (loaded.status === "fulfilled") return loaded.value;
        throw loaded.reason;
      })
        .catch((error) => {
          if (error?.status !== 404) {
            renderLoads.delete(key);
            warn(`Render previews are unavailable: ${error?.message || String(error)}`);
          }
          return null;
        });
      renderLoads.set(key, loading);
    }
    return renderLoads.get(key);
  }

  async function loadEntry(id, requestedVersion) {
    const { databaseBase, renderBase, availabilityUrl } = dataSource();
    // The versions of this one result, not the whole registry. Reading a
    // whole-registry index here meant fetching every record ever registered to
    // render one page, and paying for it again every time anyone else published.
    let versions = [];
    try {
      versions = validateVersions(await fetchJson(versionsUrl(id, databaseBase)), id).entries;
    } catch (error) {
      // Absent means no active version of this result, which is either an
      // unknown identifier or one withdrawn entirely. Both are answered below,
      // by the tombstone if there is one and by "not found" if there is not.
      if (error.status !== 404) throw error;
    }
    const currentVersion = versions.length ? versions.at(-1).version : null;
    const version = requestedVersion ?? currentVersion;
    const summary = versions.find((item) => item.version === version);
    if (!summary) {
      if (requestedVersion === null || requestedVersion === undefined) {
        throw new Error("entry not found");
      }
      try {
        const tombstone = validateTombstone(
          await fetchJson(tombstoneUrl(id, requestedVersion, databaseBase)),
          id,
          requestedVersion,
        );
        return { tombstone };
      } catch (error) {
        if (error.status === 404) throw new Error("entry not found");
        throw error;
      }
    }
    // Availability is ancillary health information for active content. Start
    // its bounded read in parallel with the immutable entry record, but return
    // that verified record without awaiting it. Unknown and withdrawn records
    // make no availability request because they have no source controls.
    const availabilityPromise = loadAvailabilityBounded(availabilityUrl);
    const canonicalUrl = entryRecordUrl(summary, databaseBase);
    const entry = validateEntry(await fetchJson(canonicalUrl), summary);
    return {
      entry,
      canonicalUrl,
      renderBase,
      versions,
      currentVersion,
      availabilityPromise,
      databaseBase,
    };
  }

  /**
   * How many active results a repository holds, or null when that cannot be
   * told. Ancillary: it decides only whether to offer a repository badge.
   */
  async function loadRepositoryEntries(repository) {
    try {
      const { databaseBase } = dataSource();
      return validateRepositoryLookup(
        await fetchJson(repositoryLookupUrl(repository, databaseBase)),
        repository,
      );
    } catch (error) {
      if (error?.status !== 404) {
        warn(`Repository lookup is unavailable: ${error?.message || String(error)}`);
      }
      return null;
    }
  }

  return {
    dataSource,
    loadRepositoryEntries,
    loadResults,
    fetchJson,
    loadAvailabilityBounded,
    loadRecent,
    loadRecentRenders,
    loadEntry,
    loadSubjectHead,
    loadSubjectYear,
    loadSubjectPage,
  };
}
