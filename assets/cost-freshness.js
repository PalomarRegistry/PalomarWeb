// The cost page is generated once a day by a private job and published here as
// static HTML. When that job fails the page keeps its last numbers, which look
// exactly as current as fresh ones. This compares the page's generation time
// with the reader's clock and says so plainly once it is too old.

const HOUR_MS = 60 * 60 * 1000;
export const DEFAULT_STALE_AFTER_HOURS = 36;

/** Whole hours, or days past two days, as a reader would say them. */
export function describeAge(ageMs) {
  const hours = Math.max(0, Math.floor(ageMs / HOUR_MS));
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.floor(hours / 24);
  return `${days} days`;
}

/**
 * Freshness of a page generated at `generatedAt` (an ISO-8601 string) when read
 * at `now` (milliseconds). Returns null for an unreadable timestamp.
 */
export function costFreshness(generatedAt, now, staleAfterHours = DEFAULT_STALE_AFTER_HOURS) {
  const generated = Date.parse(generatedAt);
  if (!Number.isFinite(generated)) return null;
  const limit = Number.isFinite(staleAfterHours) && staleAfterHours > 0
    ? staleAfterHours
    : DEFAULT_STALE_AFTER_HOURS;
  const ageMs = now - generated;
  const stale = ageMs > limit * HOUR_MS;
  return {
    stale,
    age: describeAge(ageMs),
    message: stale
      ? `Stale: these figures are ${describeAge(ageMs)} old. The daily refresh ` +
        "has not succeeded since, so they may not reflect current costs."
      : "",
  };
}

export function markCostFreshness(document, now) {
  const notice = document.getElementById("cost-generated");
  const time = notice?.querySelector("time[datetime]");
  if (!notice || !time) return null;
  const freshness = costFreshness(
    time.getAttribute("datetime"),
    now,
    Number(notice.dataset.staleAfterHours),
  );
  if (!freshness?.stale) return freshness;
  notice.classList.add("stale");
  const warning = document.createElement("strong");
  warning.className = "cost-stale";
  warning.setAttribute("role", "alert");
  warning.textContent = freshness.message;
  notice.prepend(warning, " ");
  return freshness;
}

if (typeof document !== "undefined") {
  markCostFreshness(document, Date.now());
}
