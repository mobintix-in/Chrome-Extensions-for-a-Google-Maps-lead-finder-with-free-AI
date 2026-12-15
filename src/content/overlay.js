/**
 * MapsLead — In-page Shadow DOM Google Maps data scraper panel.
 */
(() => {
  const HOST_ID = 'mapslead-host';
  if (document.getElementById(HOST_ID)) return;

  let leads = [];
  let busy = false;
  let minimized = false;
  const opts = { maxResults: 60, deepScan: true, skipExisting: true };

  const GROUPS = [
    {
      title: 'Business',
      items: [
        { key: 'name', icon: '🏢', label: 'Name' },
        { key: 'category', icon: '🏷️', label: 'Category' },
        { key: 'hours', icon: '🕒', label: 'Hours' }
      ]
    },
    {
      title: 'Contact',
      items: [
        { key: 'phone', icon: '📞', label: 'Phone' },
        { key: 'website', icon: '🌐', label: 'Website' }
      ]
    },
    {
      title: 'Reputation',
      items: [
        { key: 'rating', icon: '⭐', label: 'Rating' },
        { key: 'reviews', icon: '💬', label: 'Review count' }
      ]
    },
    {
      title: 'Location',
      items: [
        { key: 'address', icon: '📍', label: 'Address' },
        { key: 'placeUrl', icon: '🗺️', label: 'Maps link' }
      ]
    }
  ];

  const filled = (key) => leads.filter((l) => l[key] !== '' && l[key] !== null && l[key] !== undefined).length;

  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }

  .panel {
    position: fixed; top: 76px; right: 20px; width: 620px; max-height: 82vh;
    display: flex; flex-direction: column;
    background: #fff; color: #202124;
    border-radius: 12px; overflow: hidden;
    box-shadow: 0 10px 36px rgba(0,0,0,.28);
    z-index: 2147483647; font-size: 13px;
  }
  .panel.dark { background: #1e1f22; color: #e8eaed; }
  .panel.min { width: auto; max-height: none; }
  .panel.min .tabs, .panel.min .body { display: none; }

  .head {
    display: flex; align-items: center; gap: 8px;
    background: linear-gradient(135deg, #4608ad, #6200ee); color: #fff;
    padding: 10px 14px; cursor: grab; user-select: none;
  }
  .head.drag { cursor: grabbing; }
  .logo {
    width: 28px; height: 28px; border-radius: 7px; background: #fff;
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
  }
  .head h1 { margin: 0; font-size: 15px; font-weight: 700; white-space: nowrap; flex: 1; }
  .head button.icon-btn {
    background: none; border: 0; color: #fff; cursor: pointer;
    font-size: 14px; opacity: .88; padding: 4px 6px; border-radius: 4px;
  }
  .head button.icon-btn:hover { opacity: 1; background: rgba(255,255,255,.14); }

  .tabs {
    display: flex; align-items: center; gap: 6px;
    border-bottom: 1px solid #e0e0e0; padding: 0 10px; flex-shrink: 0;
  }
  .dark .tabs { border-color: #3c4043; }
  .tab {
    background: none; border: 0; border-bottom: 3px solid #1a73e8;
    color: #1a73e8; font-size: 11px; font-weight: 700;
    letter-spacing: .4px; padding: 11px 10px; text-transform: uppercase;
  }
  .spacer { flex: 1; }

  .export {
    display: flex; align-items: center; gap: 5px;
    background: none; border: 1px solid #dadce0; border-radius: 6px;
    color: #1a73e8; cursor: pointer; font-size: 12px; font-weight: 600;
    margin: 5px 0; padding: 6px 10px;
  }
  .export:hover:not(:disabled) { background: #f1f6fe; }
  .export:disabled { color: #9aa0a6; cursor: not-allowed; }
  .dark .export { border-color: #5f6368; }

  .body { overflow-y: auto; padding: 14px 16px; }

  .controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
  .controls label { color: #5f6368; display: flex; align-items: center; gap: 5px; font-size: 12px; }
  .dark .controls label { color: #9aa0a6; }
  input[type=number] {
    width: 64px; background: #fff; border: 1px solid #dadce0; border-radius: 6px;
    color: inherit; font-size: 12px; padding: 6px 8px;
  }
  .dark input { background: #2b2d31; border-color: #4a4d52; color: #e8eaed; }

  .btn {
    background: #1a73e8; border: 0; border-radius: 6px; color: #fff;
    cursor: pointer; font-size: 12px; font-weight: 600; padding: 7px 13px;
  }
  .btn:hover:not(:disabled) { filter: brightness(1.06); }
  .btn.sec { background: #f1f3f4; color: #202124; }
  .dark .btn.sec { background: #383a40; color: #e8eaed; }
  .btn.sm { font-size: 11px; padding: 4px 9px; }
  .btn:disabled { opacity: .5; cursor: not-allowed; }

  .prog { height: 6px; background: #e8eaed; border-radius: 999px; overflow: hidden; margin: 8px 0; display: none; }
  .dark .prog { background: #383a40; }
  .prog.on { display: block; }
  .prog-fill { height: 100%; background: #1a73e8; width: 0%; transition: width .2s ease; }

  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 24px; }
  .grp h2 { color: #202124; font-size: 12px; font-weight: 700; margin: 0 0 8px; text-transform: uppercase; letter-spacing: .4px; }
  .dark .grp h2 { color: #e8eaed; }
  .item { display: flex; align-items: center; gap: 8px; padding: 4px 0; }
  .item .ic { font-size: 14px; width: 18px; text-align: center; }
  .item .lb { color: #1a73e8; flex: 1; font-size: 12px; }
  .item.empty .lb { color: #9aa0a6; }
  .count {
    background: #e6f4ea; border-radius: 10px; color: #137333;
    font-size: 11px; font-weight: 600; padding: 2px 8px;
  }
  .count.zero { background: #f1f3f4; color: #9aa0a6; }
  .dark .count.zero { background: #383a40; }

  .status { color: #5f6368; margin-top: 10px; min-height: 18px; font-size: 12px; }
  .status.err { color: #d93025; }
  .dark .status { color: #9aa0a6; }
  `;

  const host = document.createElement('div');
  host.id = HOST_ID;
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style>
    <div class="panel">
      <div class="head">
        <div class="logo"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="#4608ad"/></svg></div>
        <h1>MapsLead</h1>
        <button class="icon-btn" data-act="min" title="Minimize / Expand">—</button>
        <button class="icon-btn" data-act="theme" title="Dark mode">◐</button>
        <button class="icon-btn" data-act="close" title="Close">✕</button>
      </div>
      <div class="tabs">
        <div class="tab">Lead data</div>
        <div class="spacer"></div>
        <button class="export" data-act="csv">⬇ CSV</button>
        <button class="export" data-act="export">⬇ Export .xlsx</button>
      </div>
      <div class="body"></div>
    </div>`;
  document.documentElement.append(host);

  const panel = root.querySelector('.panel');
  const body = root.querySelector('.body');
  const exportBtn = root.querySelector('[data-act="export"]');
  const csvBtn = root.querySelector('[data-act="csv"]');

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  async function storageGet(key) {
    if (!chrome.runtime?.id) return {};
    try {
      return await chrome.storage.local.get(key);
    } catch {
      return {};
    }
  }

  async function storageSet(data) {
    if (!chrome.runtime?.id) {
      throw new Error('Extension was reloaded — please refresh this Google Maps tab.');
    }
    try {
      await chrome.storage.local.set(data);
    } catch (e) {
      if (String(e?.message).includes('invalidated')) {
        throw new Error('Extension was reloaded — please refresh this Google Maps tab.');
      }
      throw e;
    }
  }

  function render() {
    exportBtn.disabled = !leads.length;
    csvBtn.disabled = !leads.length;
    body.textContent = '';

    const controls = el('div', 'controls');
    const max = el('input');
    max.type = 'number';
    max.value = opts.maxResults;
    max.min = 5;
    max.max = 300;
    max.onchange = () => {
      opts.maxResults = Number(max.value) || 60;
    };
    const maxLabel = el('label');
    maxLabel.append('Max results', max);

    const deep = el('input');
    deep.type = 'checkbox';
    deep.checked = opts.deepScan;
    deep.onchange = () => {
      opts.deepScan = deep.checked;
    };
    const deepLabel = el('label');
    deepLabel.append(deep, 'Deep scan');

    const skip = el('input');
    skip.type = 'checkbox';
    skip.checked = opts.skipExisting;
    skip.onchange = () => {
      opts.skipExisting = skip.checked;
    };
    const skipLabel = el('label');
    skipLabel.append(skip, 'Skip already-scanned');

    const go = el('button', 'btn', busy ? 'Scraping…' : 'Scrape this map');
    go.disabled = busy;
    const stop = el('button', 'btn sec', 'Stop');
    stop.disabled = !busy;
    const clearBtn = el('button', 'btn sec sm', 'Clear');
    clearBtn.disabled = busy || !leads.length;

    controls.append(maxLabel, deepLabel, skipLabel, go, stop, clearBtn);

    const prog = el('div', 'prog');
    const progFill = el('div', 'prog-fill');
    prog.append(progFill);

    const status = el('div', 'status');
    go.onclick = () => runScrape({ ...opts });
    stop.onclick = () => globalThis.__mapsLead?.stop();
    clearBtn.onclick = async () => {
      leads = [];
      await storageSet({ leads }).catch(() => {});
      render();
    };

    const grid = el('div', 'grid');
    for (const g of GROUPS) {
      const box = el('div', 'grp');
      box.append(el('h2', null, g.title));
      for (const item of g.items) {
        const n = filled(item.key);
        const pct = leads.length ? ` (${Math.round((n / leads.length) * 100)}%)` : '';
        const row = el('div', `item${n ? '' : ' empty'}`);
        row.append(el('span', 'ic', item.icon), el('span', 'lb', item.label));
        const badge = el('span', `count${n ? '' : ' zero'}`, n ? `${n}${pct}` : '—');
        row.append(badge);
        box.append(row);
      }
      grid.append(box);
    }

    body.append(controls, prog, grid, status);
    status.textContent = leads.length
      ? `${leads.length} leads scraped. Click "Export .xlsx" or "CSV" to download.`
      : 'Search Google Maps, then click "Scrape this map".';
  }

  async function runScrape(options) {
    busy = true;
    render();
    const st = root.querySelector('.status');
    const pr = root.querySelector('.prog');
    const pf = root.querySelector('.prog-fill');
    if (pr) pr.classList.add('on');

    try {
      const skipIds = options.skipExisting ? leads.filter((l) => l.phone || l.website).map((l) => l.id) : [];
      const res = await globalThis.__mapsLead.scrape({ ...options, skipIds }, (p) => {
        if (st) st.textContent = p.note || `${p.done}/${p.total}`;
        if (pf && p.total) pf.style.width = `${Math.min(100, Math.round((p.done / p.total) * 100))}%`;
      });
      if (!res.ok) throw new Error(res.error);

      const byId = new Map(leads.map((l) => [l.id, l]));
      for (const lead of res.leads) {
        const prev = byId.get(lead.id);
        byId.set(
          lead.id,
          prev
            ? {
                ...lead,
                ...prev,
                phone: prev.phone || lead.phone,
                website: prev.website || lead.website,
                reviews: prev.reviews ?? lead.reviews,
                hours: prev.hours || lead.hours
              }
            : lead
        );
      }
      leads = [...byId.values()];
      await storageSet({ leads });
      busy = false;
      render();
      root.querySelector('.status').textContent = `Done — ${leads.length} total leads.`;
    } catch (e) {
      busy = false;
      render();
      const s2 = root.querySelector('.status');
      s2.textContent = e.message;
      s2.className = 'status err';
    }
  }

  const COLS = [
    ['name', 'Business'],
    ['category', 'Category'],
    ['rating', 'Rating'],
    ['reviews', 'Reviews'],
    ['phone', 'Phone'],
    ['website', 'Website'],
    ['address', 'Address'],
    ['hours', 'Hours'],
    ['priceLevel', 'Price Level'],
    ['placeUrl', 'Maps link']
  ];

  function download(blob, ext) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mapslead-${new Date().toISOString().slice(0, 10)}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportXlsx() {
    const rows = [COLS.map((c) => c[1]), ...leads.map((l) => COLS.map(([k]) => l[k] ?? ''))];
    download(globalThis.__mapsLeadXlsx.buildXlsx(rows), 'xlsx');
  }

  function exportCsv() {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [COLS.map((c) => c[1]).join(','), ...leads.map((l) => COLS.map(([k]) => esc(l[k])).join(','))].join('\n');
    download(new Blob([csv], { type: 'text/csv' }), 'csv');
  }

  root.querySelector('.head').onclick = (e) => {
    const act = e.target.dataset?.act;
    if (act === 'close') host.remove();
    if (act === 'theme') panel.classList.toggle('dark');
    if (act === 'min') {
      minimized = !minimized;
      panel.classList.toggle('min', minimized);
      e.target.textContent = minimized ? '▢' : '—';
    }
  };
  exportBtn.onclick = exportXlsx;
  csvBtn.onclick = exportCsv;

  const head = root.querySelector('.head');
  head.addEventListener('mousedown', (e) => {
    if (e.target.dataset?.act) return;
    const r = panel.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    head.classList.add('drag');
    const move = (ev) => {
      panel.style.left = `${ev.clientX - dx}px`;
      panel.style.top = `${ev.clientY - dy}px`;
      panel.style.right = 'auto';
    };
    const up = () => {
      head.classList.remove('drag');
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'TOGGLE_PANEL') panel.style.display = panel.style.display === 'none' ? 'flex' : 'none';
  });

  storageGet('leads').then((s) => {
    leads = s.leads || [];
    render();
  });
})();
