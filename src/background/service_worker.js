import { listFreeModels, scoreLeads, draftOutreach, askAboutLeads } from '../lib/openrouter.js';

// The UI is an in-page overlay on Maps, so the toolbar icon just shows/hides it.
chrome.action.onClicked.addListener((tab) => {
  chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_PANEL' }).catch(() => {});
});

const BATCH_SIZE = 12; // Leads per AI request — keeps us well inside free-tier rate limits.

async function getSettings() {
  const { apiKey = '', model = '', offer = '' } = await chrome.storage.local.get([
    'apiKey',
    'model',
    'offer'
  ]);
  return { apiKey, model, offer };
}

function requireKey(apiKey) {
  if (!apiKey) throw new Error('Add your OpenRouter API key in Settings first — it is free at openrouter.ai/keys.');
}

/** Score every lead in batches, reporting progress to the panel as each batch lands. */
async function scoreAll(leads) {
  const { apiKey, model, offer } = await getSettings();
  requireKey(apiKey);
  if (!model) throw new Error('Pick a model in Settings first.');

  const scored = [];
  for (let i = 0; i < leads.length; i += BATCH_SIZE) {
    const batch = leads.slice(i, i + BATCH_SIZE);
    scored.push(...(await scoreLeads(apiKey, model, batch, offer || 'General B2B services.')));

    chrome.runtime
      .sendMessage({
        type: 'AI_PROGRESS',
        done: Math.min(i + BATCH_SIZE, leads.length),
        total: leads.length
      })
      .catch(() => {});
  }

  scored.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  await chrome.storage.local.set({ leads: scored });
  return scored;
}

const handlers = {
  async LIST_MODELS() {
    const { apiKey } = await getSettings();
    return listFreeModels(apiKey);
  },

  async SCORE_LEADS({ leads }) {
    return scoreAll(leads);
  },

  async DRAFT_OUTREACH({ lead, channel }) {
    const { apiKey, model, offer } = await getSettings();
    requireKey(apiKey);
    return draftOutreach(apiKey, model, lead, offer || 'General B2B services.', channel);
  },

  async ASK({ leads, question }) {
    const { apiKey, model } = await getSettings();
    requireKey(apiKey);
    return askAboutLeads(apiKey, model, leads, question);
  }
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handler = handlers[msg.type];
  if (!handler) return false;

  handler(msg)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err) => sendResponse({ ok: false, error: err.message }));

  return true; // keep the channel open for the async reply
});
