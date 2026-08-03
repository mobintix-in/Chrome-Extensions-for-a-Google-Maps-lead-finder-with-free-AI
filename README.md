# MapsLead — Google Maps lead finder with free AI

A Manifest V3 Chrome extension that scrapes business listings from a Google Maps search and
qualifies them with a free model via OpenRouter.

## Install (unpacked)

1. Open `chrome://extensions` and turn on **Developer mode** (top right).

   ![Step 1 - Enable Developer Mode](assets/1.png)

2. Click **Load unpacked** and select this project folder.

   ![Step 2 - Select Extension Directory](assets/2.png)

3. Verify that the **MapsLead** extension appears in your installed extensions list.

   ![Step 3 - Extension Loaded](assets/3.png)

4. Open [Google Maps](https://maps.google.com) — the panel appears directly over the map. The toolbar icon shows/hides it.

   ![Step 4 - MapsLead Panel on Google Maps](assets/4.png)


## Get a free OpenRouter key

1. Sign up at <https://openrouter.ai>, then create a key at <https://openrouter.ai/keys>
2. Paste it into the panel's **⚙ Settings**
3. Pick a model — the dropdown is fetched live from OpenRouter and filtered to `:free`
   variants, so it never goes stale (currently things like DeepSeek V3, Llama 3.3 70B,
   Gemma 3, Qwen3)
4. Fill in **What you sell / ideal customer**. This one field drives both the scoring and
   the outreach drafts — a vague offer produces vague scores

## Use

1. Search Google Maps normally: `dentists in Austin`, `plumbers near Denver`
2. **Lead data** tab → **Scrape this map**. The grid fills in as it goes, showing how many
   leads carry each field (Phone 12, Website 9, …) — that's your extraction summary.
3. **⬇ Export** writes a real `.xlsx`. **Results** tab → **AI: score & rank** first if you
   want the fit score, reason and outreach angle included as columns.

The panel is draggable by its header, has a dark mode (◐), and remembers your leads across
page reloads.

**Deep scan** (on by default) opens each listing and reads its detail panel. Keep it on:
the Maps results feed renders only name, rating, category and a short address — **phone,
website and review count exist nowhere but the detail panel**. It costs ~2s per listing,
and it's the difference between a list of names and a list you can actually call.

## How it fits together

| File                               | Role                                                                 |
| ---------------------------------- | -------------------------------------------------------------------- |
| `src/content/overlay.js`           | The panel. Injected into Maps, lives in a Shadow DOM.                |
| `src/content/scraper.js`           | Scrolls the feed, parses cards, opens each listing for contact data. |
| `src/lib/xlsx.js`                  | Writes the Excel file — hand-rolled ZIP + OOXML, no dependencies.    |
| `src/background/service_worker.js` | Routes messages, batches leads for AI scoring.                       |
| `src/lib/openrouter.js`            | OpenRouter calls: model list, scoring, outreach, Q&A.                |

Design decisions worth knowing:

- **In-page overlay, not a popup.** A popup closes the moment you click back onto the map,
  which would kill a scrape in progress.
- **Shadow DOM.** Google Maps ships aggressive global CSS that would otherwise restyle every
  button and input in the panel.
- **All content scripts share one JS realm**, so `scraper.js` is wrapped in an IIFE and
  exposes only `globalThis.__mapsLead`. Without that, its `SEL`/`sleep` consts collide with
  the overlay's.
- **The `.xlsx` writer stores entries uncompressed.** Excel accepts STORED zip entries, which
  means no deflate implementation and no bundled SheetJS (extension CSP blocks CDN scripts).
- **Leads are batched 12-at-a-time into one AI request.** Free models cap out around 20
  requests/minute; one request per lead would hit the limit before you finished a page.

## Things that will bite you

**Google rotates its class names.** Every field has an `aria`/`data-item-id` fallback behind
the fast class selector, but a big enough Maps redesign will still break extraction. If leads
start coming back empty, the selectors in `SEL` at the top of `scraper.js` are the place to
look — the `data-item-id` ones (used in the detail panel) are historically the most durable.

**Rate limits.** Free OpenRouter models allow roughly 20 requests/minute and ~50/day, which
rises to ~1000/day once you've bought any credits at all. The client retries on 429 with
backoff, but 200 leads will take a while on a free key.

**Scraping Maps at volume is against Google's Terms of Service**, and hammering it will get
your IP rate-limited or soft-blocked. The delays in the scroll and deep-scan loops are load
bearing — don't tighten them.

**The API key is stored in `chrome.storage.local`** — plaintext, readable by anyone with
access to your Chrome profile. Fine for a personal key, not something to ship to users as-is.

## Verified against live Maps

Loaded unpacked and driven end to end against a real `dentists in Austin` search
(Chrome for Testing 149): panel injects and renders over Maps, scrape returns every field for
every lead (name, category, rating, review count, phone, website, address), and **Export
produces a valid workbook** — unzipped, all five OOXML parts present, XML parses, ratings and
review counts land as real numbers rather than text. Service worker clean, no runtime errors.
The AI layer was tested against fenced, reordered, truncated and garbage model output.

The one thing still unproven: **a live OpenRouter call** — no API key was available here, so
the AI request/response was exercised against a stubbed network, not the real endpoint.

Two notes if you automate this yourself:

- **Branded Chrome 137+ silently ignores `--load-extension` under automation** — no error,
  the extension just never appears. Use Chrome for Testing / Chromium to drive it. Loading
  by hand via **Load unpacked** in normal Chrome is unaffected.
- **The `.W4Efsd` info row is nested inside itself.** A plain `querySelectorAll` returns both
  the wrapper and its children, and the wrapper concatenates address and opening hours into
  one unusable string (`"…Brodie Ln Ste 130Open, Closes 4 pm"`). `parseCard` keeps leaf rows
  only — don't "simplify" that filter away.
