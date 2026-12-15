/**
 * Runs on https://www.google.com/maps/*
 *
 * Two-phase extraction:
 *   1. FEED PASS  - scroll the results list, read each card. Fast, no navigation.
 *   2. DEEP PASS  - for records still missing a phone or website, open the listing
 *                   and read the detail panel. Slow (~2s each) but that's where the
 *                   contactable data lives.
 *
 * Google ships obfuscated class names that rotate every few months, so every field
 * has a structural or aria-based fallback behind the fast class selector.
 */

// All content scripts of an extension share one JS realm, so everything here is wrapped
// to keep names like SEL/sleep from colliding with overlay.js. The overlay drives the
// scraper through the __mapsLead handle exported at the bottom.
(() => {
const SEL = {
  feed: 'div[role="feed"]',
  // The card anchor carries the business name in aria-label and the place URL in href.
  cardLink: 'a[href*="/maps/place/"]',
  endOfList: '.PbZDve, .HlvSq',
  // Detail panel is a <main> whose aria-label is the place name.
  detailPane: 'div[role="main"][aria-label]',
  backButton: 'button[aria-label="Back"], button[jsaction*="back"]'
};

let running = false;
let abortRequested = false;
let onProgress = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const txt = (el) => (el ? el.textContent.trim() : '');

function progress(stage, done, total, note = '') {
  // A content script can't receive its own runtime message, so the overlay (same realm)
  // gets progress through a callback instead.
  if (onProgress) onProgress({ stage, done, total, note });
}

/** Wait until predicate() is truthy, or bail after timeout. */
async function waitFor(predicate, { timeout = 8000, interval = 120 } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (abortRequested) return null;
    const value = predicate();
    if (value) return value;
    await sleep(interval);
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Phase 1: scroll + read the feed                                     */
/* ------------------------------------------------------------------ */

async function autoScrollFeed(maxResults) {
  const feed = document.querySelector(SEL.feed);
  if (!feed) throw new Error('No results feed found. Run a search on Google Maps first (e.g. "dentists in Austin").');

  let stagnantRounds = 0;
  let lastCount = 0;

  while (!abortRequested) {
    const cards = feed.querySelectorAll(SEL.cardLink);
    if (cards.length >= maxResults) break;

    // Google renders "You've reached the end of the list." when exhausted.
    if (feed.querySelector(SEL.endOfList)) break;

    feed.scrollTo({ top: feed.scrollHeight, behavior: 'instant' });
    await sleep(900);

    const count = feed.querySelectorAll(SEL.cardLink).length;
    progress('scroll', count, maxResults, `Loading results… ${count} found`);

    // Maps lazy-loads in bursts; give it a few idle rounds before declaring the end.
    stagnantRounds = count === lastCount ? stagnantRounds + 1 : 0;
    lastCount = count;
    if (stagnantRounds >= 4) break;
  }

  return [...document.querySelectorAll(`${SEL.feed} ${SEL.cardLink}`)].slice(0, maxResults);
}

/** Text of an hours row ("Open · Closes 6 pm", "Closed · Opens 9 am Wed"). */
const HOURS_ROW = /^(open|clos|temporarily|permanently|24\s*hours)/i;

function getSearchQuery() {
  const input = document.querySelector('input#searchboxinput, input[name="q"]');
  if (input?.value) return input.value.trim();
  const match = location.pathname.match(/\/maps\/search\/([^/]+)/);
  return match ? decodeURIComponent(match[1].replace(/\+/g, ' ')) : '';
}

/**
 * Read one feed card.
 *
 * The feed gives us name, rating, category and a short address — and nothing else.
 * Review count, phone and website are NOT rendered here (verified against live Maps),
 * so they stay empty and the deep pass fills them in.
 */
function parseCard(link, searchQuery = '') {
  const card = link.closest('div[jsaction]') || link.parentElement;
  const name = link.getAttribute('aria-label') || txt(card.querySelector('.qBF1Pd'));
  if (!name) return null;

  // The star label is just "4.9 stars" — it carries no review count.
  const starAria = card.querySelector('span[role="img"][aria-label*="star" i]')?.getAttribute('aria-label') || '';
  const rating = parseFloat(starAria) || parseFloat(txt(card.querySelector('.MW4etd'))) || null;

  // .W4Efsd matches BOTH a wrapper row and the rows nested inside it, and the wrapper
  // concatenates address + opening hours into one unusable string. Keep only leaves.
  const leafRows = [...card.querySelectorAll('.W4Efsd')]
    .filter((el) => !el.querySelector('.W4Efsd'))
    .map(txt)
    .filter(Boolean);

  const infoRow = leafRows.find((r) => r.includes('·') && !HOURS_ROW.test(r)) || '';
  const hoursRow = leafRows.find((r) => HOURS_ROW.test(r)) || '';
  const priceMatch = leafRows.join(' ').match(/(\$+|€+|£+)/);
  // Segments can be empty ("Dentist ·  · 1700 S 1st St"), so drop blanks after splitting.
  const parts = infoRow.split('·').map((s) => s.trim()).filter(Boolean);

  return {
    name,
    placeUrl: link.href,
    rating,
    reviews: null,
    category: parts[0] || '',
    address: parts.slice(1).join(', '),
    phone: '',
    website: '',
    hours: hoursRow,
    priceLevel: priceMatch ? priceMatch[1] : '',
    searchQuery,
    scrapedAt: new Date().toISOString(),
    crmStatus: 'New',
    // Stable id so a re-scrape of the same area dedupes cleanly.
    id: link.href.split('/place/')[1]?.split('/')[0] || name
  };
}

/* ------------------------------------------------------------------ */
/* Phase 2: open each listing for phone / website                      */
/* ------------------------------------------------------------------ */

/** Matches the review-count label, e.g. "864 reviews" / "1,204 reviews". */
const REVIEW_COUNT = /^([\d,]+)\s+review/i;

function parseDetailPane(pane) {
  const phoneBtn = pane.querySelector('button[data-item-id^="phone:tel:"]');
  const websiteEl = pane.querySelector('a[data-item-id="authority"]');
  const addressBtn = pane.querySelector('button[data-item-id="address"]');

  // Want the "864 reviews" span. Match the shape, not just the word: the rating-breakdown
  // rows ("5 stars, 821 reviews") and the "Reviews for <name>" button also contain it.
  const reviewAria = [...pane.querySelectorAll('span[aria-label*="review" i]')]
    .map((s) => s.getAttribute('aria-label') || '')
    .find((a) => REVIEW_COUNT.test(a)) || '';
  const reviewMatch = reviewAria.match(REVIEW_COUNT);
  const starAria = pane.querySelector('span[aria-label*="star" i]')?.getAttribute('aria-label') || '';

  const hoursBtn = pane.querySelector('div[aria-label*="Hours" i], button[data-item-id="oh"]');
  const hoursAria = hoursBtn?.getAttribute('aria-label') || '';

  return {
    phone: phoneBtn?.getAttribute('data-item-id')?.replace('phone:tel:', '') || '',
    website: websiteEl?.href || '',
    address: addressBtn?.getAttribute('aria-label')?.replace(/^Address:\s*/i, '').trim() || '',
    category: txt(pane.querySelector('button[jsaction*="category"]')),
    reviews: reviewMatch ? Number(reviewMatch[1].replace(/,/g, '')) : null,
    rating: parseFloat(starAria) || null,
    hours: hoursAria ? hoursAria.replace(/^Hours:\s*/i, '').split(';')[0].trim() : ''
  };
}

/**
 * The detail pane is a second role="main" alongside the results list. Identify it by
 * name rather than by position, so a slow-loading pane can never be confused with the
 * previous listing's (both are in the DOM during the transition).
 */
function findPane(name) {
  const norm = (s) => (s || '').trim().toLowerCase();
  const target = norm(name);

  return (
    [...document.querySelectorAll('div[role="main"]')].find((m) => {
      const label = norm(m.getAttribute('aria-label')) || norm(txt(m.querySelector('h1')));
      if (!label || !target) return false;
      // Long names get truncated in one place but not the other, so match on a prefix.
      return label === target || target.startsWith(label.slice(0, 10)) || label.startsWith(target.slice(0, 10));
    }) || null
  );
}

async function backToFeed() {
  document.querySelector(SEL.backButton)?.click();
  await waitFor(() => document.querySelector(`${SEL.feed} ${SEL.cardLink}`), { timeout: 8000 });
  await sleep(300); // Let the feed settle before the next click.
}

async function enrich(lead) {
  // One retry: a click that lands while Maps is still re-rendering the feed is a no-op,
  // which used to drop the listing silently with no phone and no website.
  for (let attempt = 0; attempt < 2 && !abortRequested; attempt++) {
    const link = [...document.querySelectorAll(`${SEL.feed} ${SEL.cardLink}`)].find(
      (a) => a.href === lead.placeUrl
    );
    if (!link) return lead;

    link.scrollIntoView({ block: 'center' });
    await sleep(150);
    link.click();

    // Wait for the pane to be both *this place* and actually populated — the header
    // renders well before the phone/website rows stream in.
    const pane = await waitFor(
      () => {
        const p = findPane(lead.name);
        return p && p.querySelector('[data-item-id]') ? p : null;
      },
      { timeout: 12000 }
    );

    if (pane) {
      // The rating/review block streams in a beat after the action buttons, so waiting on
      // [data-item-id] alone reads it too early and loses the review count. Bounded, because
      // a place with no reviews never renders this at all.
      await waitFor(
        () =>
          [...pane.querySelectorAll('span[aria-label*="review" i]')].some((s) =>
            REVIEW_COUNT.test(s.getAttribute('aria-label') || '')
          ),
        { timeout: 2500 }
      );

      const detail = parseDetailPane(pane);
      lead.phone = lead.phone || detail.phone;
      lead.website = lead.website || detail.website;
      lead.address = detail.address || lead.address;
      lead.category = lead.category || detail.category;
      lead.reviews = lead.reviews ?? detail.reviews;
      lead.rating = lead.rating ?? detail.rating;
      lead.hours = lead.hours || detail.hours;
      await backToFeed();
      return lead;
    }

    await backToFeed();
  }
  return lead;
}

/* ------------------------------------------------------------------ */

async function scrape({ maxResults = 60, deepScan = true, skipIds = [] }, progressCb = null) {
  if (running) return { ok: false, error: 'A scrape is already running.' };
  running = true;
  abortRequested = false;
  onProgress = progressCb;
  const skipSet = new Set(skipIds);

  try {
    const searchQuery = getSearchQuery();
    const links = await autoScrollFeed(maxResults);

    const seen = new Set();
    const leads = [];
    for (const link of links) {
      const lead = parseCard(link, searchQuery);
      if (lead && !seen.has(lead.id)) {
        seen.add(lead.id);
        leads.push(lead);
      }
    }
    progress('feed', leads.length, leads.length, `${leads.length} businesses found`);

    if (deepScan) {
      const toEnrich = leads.filter((l) => !skipSet.has(l.id));
      // The feed carries no phone, website or review count, so every new lead needs the pane.
      for (let i = 0; i < toEnrich.length; i++) {
        if (abortRequested) break;
        progress('deep', i + 1, toEnrich.length, `Opening ${toEnrich[i].name} (${i + 1}/${toEnrich.length})`);
        await enrich(toEnrich[i]);
      }
    }

    return { ok: true, leads, partial: abortRequested };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    running = false;
    abortRequested = false;
    onProgress = null;
  }
}

globalThis.__mapsLead = {
  scrape,
  stop: () => {
    abortRequested = true;
  },
  isRunning: () => running
};

// Kept so the scrape can also be driven from outside the page (e.g. the service worker).
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'START_SCRAPE') {
    scrape(msg.options || {}).then(sendResponse);
    return true; // async response
  }
  if (msg.type === 'STOP_SCRAPE') {
    abortRequested = true;
    sendResponse({ ok: true });
  }
  return false;
});
})();
