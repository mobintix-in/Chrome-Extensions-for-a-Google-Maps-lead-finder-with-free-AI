# MapsLead — Google Maps Data Scraper

A Manifest V3 Chrome extension that scrapes business listings from Google Maps search results and exports them to Excel (`.xlsx`) or `.csv`.

## Install (unpacked)

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and select this project folder.
3. Open [Google Maps](https://maps.google.com) — the **MapsLead** panel appears directly over the map. Click the toolbar icon to show/hide it, or **—** to minimize.

## Features

- **Google Maps Scraper**: Extracts Business Name, Category, Rating, Review count, Phone, Website, Address, Opening Hours, Price Level, and Maps URL.
- **Deep Scan & Incremental Scraping**: Opens each listing's detail panel to capture phone numbers, websites, and review counts, with a **Skip already-scanned** option.
- **Export**: Download scraped data as `.xlsx` (Excel) or `.csv`.

## Architecture

| File | Role |
| --- | --- |
| `src/content/overlay.js` | Shadow DOM scraper panel on Google Maps |
| `src/content/scraper.js` | Feed scroller + detail-pane deep scanner |
| `src/background/service_worker.js` | Toolbar icon panel toggle |
| `src/lib/xlsx.js` | Zero-dependency OOXML `.xlsx` generator |
