/**
 * The in-page panel on Google Maps: extraction summary up top, Excel export.
 *
 * Lives in a Shadow DOM. Google Maps ships aggressive global CSS and would otherwise
 * restyle every button and input in here.
 */
(() => {
  const HOST_ID = 'mapslead-host';
  if (document.getElementById(HOST_ID)) return; // survive re-injection

  let leads = [];
  let view = 'data';
  let busy = false;
  let models = [];
  // Held here, not read off the inputs: every render rebuilds the controls, which would
  // otherwise reset the user's choices back to the defaults.
  const opts = { maxResults: 60, deepScan: true };

  /* ---------------- data model for the summary grid ---------------- */

  // Mirrors what the scraper can actually produce, grouped the way a user thinks about it.
  const GROUPS = [
    {
      title: 'Business',
      items: [
        { key: 'name', icon: '🏢', label: 'Name' },
        { key: 'category', icon: '🏷️', label: 'Category' }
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
    },
    {
      title: 'AI qualification',
      items: [
        { key: 'score', icon: '🎯', label: 'Fit score' },
        { key: 'angle', icon: '💡', label: 'Outreach angle' }
      ]
    }
  ];

  const filled = (key) => leads.filter((l) => l[key] !== '' && l[key] !== null && l[key] !== undefined).length;

  /* ---------------- styles ---------------- */

  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }

  .panel {
    position: fixed; top: 88px; right: 20px; width: 620px; max-height: 78vh;
    display: flex; flex-direction: column;
    background: #fff; color: #202124;
    border-radius: 10px; overflow: hidden;
    box-shadow: 0 8px 32px rgba(0,0,0,.28);
    z-index: 2147483647; font-size: 13px;
  }
  .panel.dark { background: #202124; color: #e8eaed; }

  .head {
    display: flex; align-items: center; gap: 10px;
    background: #4608ad; color: #fff; padding: 12px 14px; cursor: grab;
  }
  .head.drag { cursor: grabbing; }
  .logo {
    width: 30px; height: 30px; border-radius: 7px; background: #fff;
    display: flex; align-items: center; justify-content: center;
    color: #4608ad; font-weight: 800; font-size: 15px;
  }
  .head h1 { margin: 0; font-size: 17px; font-weight: 600; flex: 1; }
  .head button {
    background: none; border: 0; color: #fff; cursor: pointer;
    font-size: 15px; opacity: .85; padding: 4px;
  }
  .head button:hover { opacity: 1; }

  .tabs {
    display: flex; align-items: center; gap: 4px;
    border-bottom: 1px solid #e0e0e0; padding: 0 10px;
  }
  .dark .tabs { border-color: #3c4043; }
  .tab {
    background: none; border: 0; border-bottom: 3px solid transparent;
    color: #5f6368; cursor: pointer; font-size: 12px; font-weight: 600;
    letter-spacing: .5px; padding: 13px 12px; text-transform: uppercase;
  }
  .dark .tab { color: #9aa0a6; }
  .tab.on { border-bottom-color: #1a73e8; color: #1a73e8; }
  .spacer { flex: 1; }

  .export {
    display: flex; align-items: center; gap: 6px;
    background: none; border: 1px solid #dadce0; border-radius: 6px;
    color: #1a73e8; cursor: pointer; font-size: 13px; font-weight: 600;
    margin: 6px 0; padding: 7px 12px;
  }
  .export:hover { background: #f1f6fe; }
  .export:disabled { color: #9aa0a6; cursor: not-allowed; }
  .dark .export { border-color: #5f6368; }

  .body { overflow-y: auto; padding: 16px; }

  .controls { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
  .controls label { color: #5f6368; display: flex; align-items: center; gap: 6px; }
  .dark .controls label { color: #9aa0a6; }
  input[type=number] { width: 64px; }
  input[type=number], input[type=password], select, textarea {
    background: #fff; border: 1px solid #dadce0; border-radius: 6px;
    color: inherit; font-size: 13px; padding: 6px 8px;
  }
  .dark input, .dark select, .dark textarea { background: #303134; border-color: #5f6368; }
  textarea, select, input[type=password] { width: 100%; }
  textarea { resize: vertical; }

  .btn {
    background: #1a73e8; border: 0; border-radius: 6px; color: #fff;
    cursor: pointer; font-size: 13px; font-weight: 600; padding: 8px 16px;
  }
  .btn.sec { background: #f1f3f4; color: #202124; }
  .dark .btn.sec { background: #3c4043; color: #e8eaed; }
  .btn:disabled { opacity: .5; cursor: not-allowed; }

  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px 28px; }
  .grp h2 {
    color: #202124; font-size: 13px; font-weight: 600; margin: 0 0 10px;
  }
  .dark .grp h2 { color: #e8eaed; }
  .item { display: flex; align-items: center; gap: 9px; padding: 5px 0; }
  .item .ic { font-size: 15px; width: 20px; text-align: center; }
  .item .lb { color: #1a73e8; flex: 1; }
  .item.empty .lb { color: #9aa0a6; }
  .count {
    background: #e6f4ea; border-radius: 10px; color: #137333;
    font-size: 11px; font-weight: 600; padding: 2px 8px;
  }
  .count.zero { background: #f1f3f4; color: #9aa0a6; }
  .dark .count.zero { background: #3c4043; }

  .status { color: #5f6368; margin-top: 14px; min-height: 18px; }
  .status.err { color: #d93025; }
  .dark .status { color: #9aa0a6; }

  .lead { border-bottom: 1px solid #eee; padding: 10px 0; }
  .dark .lead { border-color: #3c4043; }
  .lead .top { display: flex; gap: 8px; justify-content: space-between; }
  .lead .nm { font-weight: 600; }
  .lead .mt { color: #5f6368; font-size: 12px; margin-top: 2px; }
  .dark .lead .mt { color: #9aa0a6; }
  .sc { border-radius: 6px; font-size: 12px; font-weight: 700; height: fit-content; padding: 2px 8px; }
  .sc.hot { background: #137333; color: #fff; }
  .sc.warm { background: #ea8600; color: #fff; }
  .sc.cold { background: #f1f3f4; color: #5f6368; }
  .nosite { background: #d93025; border-radius: 4px; color: #fff; font-size: 10px; padding: 1px 5px; }
  .out { background: #f8f9fa; border-radius: 6px; margin-top: 8px; padding: 10px; white-space: pre-wrap; }
  .dark .out { background: #303134; }
  .hint { color: #5f6368; font-size: 12px; }
  .dark .hint { color: #9aa0a6; }
  .fld { margin-bottom: 12px; }
  .fld > span { color: #5f6368; display: block; font-size: 12px; margin-bottom: 4px; }
  `;

  /* ---------------- shell ---------------- */

  const host = document.createElement('div');
  host.id = HOST_ID;
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style>
    <div class="panel">
      <div class="head">
        <div class="logo">M</div>
        <h1>MapsLead</h1>
        <button data-act="theme" title="Dark mode">◐</button>
        <button data-act="settings" title="Settings">⚙</button>
        <button data-act="close" title="Close">✕</button>
      </div>
      <div class="tabs">
        <button class="tab" data-view="data">Lead data</button>
        <button class="tab" data-view="results">Results</button>
        <button class="tab" data-view="ai">Ask AI</button>
        <div class="spacer"></div>
        <button class="export" data-act="export">⬇ Export</button>
      </div>
      <div class="body"></div>
    </div>`;
  document.documentElement.append(host);

  const panel = root.querySelector('.panel');
  const body = root.querySelector('.body');
  const exportBtn = root.querySelector('.export');

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  /* ---------------- views ---------------- */

  function renderData() {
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
    deepLabel.append(deep, 'Deep scan (phone, website, reviews)');

    const go = el('button', 'btn', busy ? 'Scraping…' : 'Scrape this map');
    go.disabled = busy;
    const stop = el('button', 'btn sec', 'Stop');
    stop.disabled = !busy;

    controls.append(maxLabel, deepLabel, go, stop);

    const status = el('div', 'status');
    go.onclick = () => run({ ...opts }, status);
    stop.onclick = () => globalThis.__mapsLead?.stop();

    const grid = el('div', 'grid');
    for (const g of GROUPS) {
      const box = el('div', 'grp');
      box.append(el('h2', null, g.title));
      for (const item of g.items) {
        const n = filled(item.key);
        const row = el('div', `item${n ? '' : ' empty'}`);
        row.append(el('span', 'ic', item.icon), el('span', 'lb', item.label));
        const badge = el('span', `count${n ? '' : ' zero'}`, n ? String(n) : '—');
        row.append(badge);
        box.append(row);
      }
      grid.append(box);
    }

    body.append(controls, grid, status);
    if (!leads.length) status.textContent = 'Search Google Maps, then scrape. Counts show how many leads carry each field.';
    else status.textContent = `${leads.length} leads collected.`;
  }

  function renderResults() {
    body.textContent = '';
    if (!leads.length) {
      body.append(el('p', 'hint', 'No leads yet — run a scrape from the Lead data tab.'));
      return;
    }

    const bar = el('div', 'controls');
    const score = el('button', 'btn', 'AI: score & rank');
    const csv = el('button', 'btn sec', 'Export CSV');
    const clear = el('button', 'btn sec', 'Clear');
    bar.append(score, csv, clear);
    const status = el('div', 'status');

    score.onclick = () => runScore(score, status);
    csv.onclick = exportCsv;
    clear.onclick = async () => {
      leads = [];
      await chrome.storage.local.set({ leads });
      render();
    };
    body.append(bar, status);

    for (const lead of leads) {
      const card = el('div', 'lead');
      const top = el('div', 'top');
      const left = el('div');
      const nm = el('div', 'nm', lead.name);
      if (!lead.website) {
        nm.append(' ');
        nm.append(el('span', 'nosite', 'NO SITE'));
      }
      const meta = [lead.category, lead.rating ? `★ ${lead.rating} (${lead.reviews ?? 0})` : null, lead.phone, lead.address]
        .filter(Boolean)
        .join(' · ');
      left.append(nm, el('div', 'mt', meta));
      top.append(left);
      if (lead.score != null) {
        const cls = lead.score >= 8 ? 'hot' : lead.score >= 5 ? 'warm' : 'cold';
        top.append(el('div', `sc ${cls}`, String(lead.score)));
      }
      card.append(top);
      if (lead.reason) card.append(el('div', 'mt', lead.reason));

      const draftBtn = el('button', 'btn sec', 'Draft email');
      draftBtn.style.marginTop = '8px';
      draftBtn.onclick = async () => {
        draftBtn.disabled = true;
        draftBtn.textContent = 'Writing…';
        try {
          const text = await bg('DRAFT_OUTREACH', { lead, channel: 'email' });
          let out = card.querySelector('.out');
          if (!out) {
            out = el('div', 'out');
            card.append(out);
          }
          out.textContent = text;
          draftBtn.textContent = 'Redraft';
        } catch (e) {
          draftBtn.textContent = 'Failed';
          alert(e.message);
        } finally {
          draftBtn.disabled = false;
        }
      };
      card.append(draftBtn);
      body.append(card);
    }
  }

  function renderAsk() {
    body.textContent = '';
    body.append(el('p', 'hint', 'Ask about the leads you have scraped.'));
    const ta = el('textarea');
    ta.rows = 3;
    ta.placeholder = 'Which 5 should I call first, and why?';
    const go = el('button', 'btn', 'Ask');
    go.style.marginTop = '8px';
    const out = el('div', 'out');
    out.style.display = 'none';
    go.onclick = async () => {
      out.style.display = 'block';
      out.textContent = 'Thinking…';
      try {
        out.textContent = await bg('ASK', { leads, question: ta.value.trim() });
      } catch (e) {
        out.textContent = e.message;
      }
    };
    body.append(ta, go, out);
  }

  async function renderSettings() {
    body.textContent = '';
    const s = await chrome.storage.local.get(['apiKey', 'model', 'offer']);

    const keyF = el('div', 'fld');
    keyF.append(el('span', null, 'OpenRouter API key (free at openrouter.ai/keys)'));
    const key = el('input');
    key.type = 'password';
    key.value = s.apiKey || '';
    key.placeholder = 'sk-or-v1-…';
    keyF.append(key);

    const modelF = el('div', 'fld');
    modelF.append(el('span', null, 'Model (free only)'));
    const sel = el('select');
    sel.append(el('option', null, models.length ? 'Select…' : 'Loading…'));
    modelF.append(sel);

    const offerF = el('div', 'fld');
    offerF.append(el('span', null, 'What you sell / ideal customer — drives scoring and outreach'));
    const offer = el('textarea');
    offer.rows = 4;
    offer.value = s.offer || '';
    offer.placeholder = 'I build websites for local trades. Best fit: no website, decent reviews.';
    offerF.append(offer);

    const save = el('button', 'btn', 'Save');
    const status = el('div', 'status');
    save.onclick = async () => {
      await chrome.storage.local.set({ apiKey: key.value.trim(), model: sel.value, offer: offer.value.trim() });
      status.textContent = 'Saved.';
    };
    body.append(keyF, modelF, offerF, save, status);

    try {
      models = await bg('LIST_MODELS');
      sel.textContent = '';
      for (const m of models) {
        const o = el('option', null, `${m.name} — ${Math.round(m.context / 1000)}k ctx`);
        o.value = m.id;
        o.selected = m.id === s.model;
        sel.append(o);
      }
    } catch (e) {
      sel.textContent = '';
      sel.append(el('option', null, e.message));
    }
  }

  function render() {
    root.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.view === view));
    exportBtn.disabled = !leads.length;
    if (view === 'data') renderData();
    else if (view === 'results') renderResults();
    else if (view === 'ai') renderAsk();
    else renderSettings();
  }

  /* ---------------- actions ---------------- */

  async function bg(type, payload = {}) {
    const res = await chrome.runtime.sendMessage({ type, ...payload });
    if (!res?.ok) throw new Error(res?.error || 'No response from the extension.');
    return res.data;
  }

  async function run(options, status) {
    busy = true;
    render();
    const st = root.querySelector('.status');
    try {
      const res = await globalThis.__mapsLead.scrape(options, (p) => {
        if (st) st.textContent = p.note || `${p.done}/${p.total}`;
      });
      if (!res.ok) throw new Error(res.error);

      const byId = new Map(leads.map((l) => [l.id, l]));
      for (const lead of res.leads) byId.set(lead.id, { ...byId.get(lead.id), ...lead });
      leads = [...byId.values()];
      await chrome.storage.local.set({ leads });
      busy = false;
      render();
      root.querySelector('.status').textContent = `Done — ${leads.length} leads.`;
    } catch (e) {
      busy = false;
      render();
      const s2 = root.querySelector('.status');
      s2.textContent = e.message;
      s2.classList.add('err');
    }
  }

  async function runScore(btn, status) {
    btn.disabled = true;
    status.textContent = 'Scoring…';
    try {
      leads = await bg('SCORE_LEADS', { leads });
      render();
    } catch (e) {
      status.textContent = e.message;
      status.classList.add('err');
    } finally {
      btn.disabled = false;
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
    ['score', 'AI score'],
    ['reason', 'Why it fits'],
    ['angle', 'Outreach angle'],
    ['placeUrl', 'Maps link']
  ];

  function download(blob, ext) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leads-${new Date().toISOString().slice(0, 10)}.${ext}`;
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

  /* ---------------- wiring ---------------- */

  root.querySelectorAll('.tab').forEach((t) => {
    t.onclick = () => {
      view = t.dataset.view;
      render();
    };
  });

  root.querySelector('.head').onclick = (e) => {
    const act = e.target.dataset?.act;
    if (act === 'close') host.remove();
    if (act === 'theme') panel.classList.toggle('dark');
    if (act === 'settings') {
      view = 'settings';
      render();
    }
  };
  exportBtn.onclick = exportXlsx;

  // Drag by the header.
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

  chrome.storage.local.get('leads').then((s) => {
    leads = s.leads || [];
    render();
  });
})();
