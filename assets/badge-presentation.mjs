import {
  CLIPBOARD_RESET_DELAY_MS,
  createClipboard,
} from "./clipboard.mjs";
import { DEFAULT_DATABASE } from "./security.mjs";

/**
 * README badges are pasted into other people's repositories, so their
 * Markdown always names the production origins, whatever data source this
 * page happens to be reading. Only the preview follows the selected source.
 */
const BADGE_DATA_BASE = DEFAULT_DATABASE;
const BADGE_SITE_BASE = "https://palomar-registry.org/";
const ID_RE = /^PALOMAR-\d{4}-\d{2}-\d{2}-\d{6}$/;
const REPOSITORY_RE = /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/;

/**
 * The comparison key for a GitHub owner/name: lowercased, exactly two
 * segments, neither a navigation segment. `null` for anything else.
 */
export function canonicalRepository(value) {
  if (typeof value !== "string" || value.length > 200) return null;
  const lowered = value.toLowerCase();
  if (!REPOSITORY_RE.test(lowered)) return null;
  if (lowered.split("/").some((part) => part === "." || part === "..")) return null;
  return lowered;
}

function requireId(id) {
  if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("badge ID is malformed");
  return id;
}

function requireRepository(repository) {
  const canonical = canonicalRepository(repository);
  if (canonical === null) throw new Error("badge repository is malformed");
  return canonical;
}

/** The registry list filtered to one source repository. */
export function repositoryListUrl(repository) {
  // Written out rather than built with URLSearchParams, which would encode the
  // slash; every character the grammar admits is already safe in a query.
  return `${BADGE_SITE_BASE}?repo=${requireRepository(repository)}`;
}

export function entryBadgeUrl(id, base = BADGE_DATA_BASE) {
  return new URL(`badges/${requireId(id)}.svg`, base).href;
}

export function repositoryBadgeUrl(repository, base = BADGE_DATA_BASE) {
  return new URL(`badges/repo/${requireRepository(repository)}.svg`, base).href;
}

export function entryBadgeMarkdown(id) {
  return `[![Palomar](${entryBadgeUrl(id)})](${BADGE_SITE_BASE}entry.html?id=${requireId(id)})`;
}

export function repositoryBadgeMarkdown(repository) {
  return `[![Palomar](${repositoryBadgeUrl(repository)})](${repositoryListUrl(repository)})`;
}

/** Bind the README badge box to an entry page. */
export function createBadgePresentation({ document, navigator, window, localListUrl }) {
  const { announce, copyText } = createClipboard({ document, navigator, window });

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function snippet(labelText, markdown, previewUrl, copyLabel) {
    const item = el("div", "badge-snippet");
    const top = el("div", "badge-snippet-top");
    const preview = el("img", "badge-preview");
    preview.src = previewUrl;
    preview.alt = "";
    preview.height = 20;
    preview.decoding = "async";
    preview.setAttribute("aria-hidden", "true");
    // A preview is a courtesy; the Markdown is the content.
    preview.addEventListener("error", () => { preview.hidden = true; });
    const copy = el("button", "citation-copy badge-copy", "Copy Markdown");
    copy.type = "button";
    copy.setAttribute("aria-label", copyLabel);
    const status = el("span", "visually-hidden badge-status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    top.append(el("span", "badge-label", labelText), preview, copy);
    const block = el("pre", "citation-bibtex badge-markdown");
    block.tabIndex = 0;
    block.append(el("code", "", markdown));
    item.append(top, block, status);

    let resetTimer;
    copy.addEventListener("click", async () => {
      const copied = await copyText(markdown);
      window.clearTimeout(resetTimer);
      copy.classList.toggle("copied", copied);
      copy.textContent = copied ? "Copied!" : "Copy failed";
      announce(status, copied ? `Copied ${labelText.toLowerCase()} Markdown.` : "Could not copy the Markdown.");
      resetTimer = window.setTimeout(() => {
        copy.classList.remove("copied");
        copy.textContent = "Copy Markdown";
        status.textContent = "";
      }, CLIPBOARD_RESET_DELAY_MS);
    });
    return item;
  }

  /**
   * The box itself. `repositoryEntries` resolves to how many active results
   * the entry's repository holds, or null when that is unknown; the
   * repository badge is offered only when it is more than one, since with one
   * it is the entry badge again.
   */
  function badgeSection(entry, { databaseBase, repositoryEntries = Promise.resolve(null) } = {}) {
    const section = el("section", "entry-badge");
    section.setAttribute("aria-labelledby", "badge-heading");
    const heading = el("div", "section-heading");
    const title = el("div");
    const titleHeading = el("h2", "", "README badge");
    titleHeading.id = "badge-heading";
    title.append(el("div", "eyebrow", "Badge"), titleHeading);
    heading.append(title);
    section.append(
      heading,
      el(
        "p",
        "citation-intro",
        "Paste this Markdown into a README to link to this registration. The badge shows the latest registered version, and says if the entry is withdrawn.",
      ),
      snippet(
        "Entry badge",
        entryBadgeMarkdown(entry.id),
        entryBadgeUrl(entry.id, databaseBase),
        "Copy entry badge Markdown",
      ),
    );
    const repository = canonicalRepository(entry.source?.repository);
    if (repository !== null) {
      void Promise.resolve(repositoryEntries).then((count) => {
        if (!Number.isSafeInteger(count) || count < 2) return;
        const intro = el("p", "citation-intro badge-repository-intro");
        const list = el("a", "", `${count} entries from ${repository}`);
        list.href = localListUrl(repository).href;
        intro.append(
          "This repository has ",
          list,
          ". This badge counts them and links to that list.",
        );
        section.append(
          intro,
          snippet(
            "Repository badge",
            repositoryBadgeMarkdown(repository),
            repositoryBadgeUrl(repository, databaseBase),
            "Copy repository badge Markdown",
          ),
        );
      }, () => {});
    }
    return section;
  }

  return { badgeSection };
}
