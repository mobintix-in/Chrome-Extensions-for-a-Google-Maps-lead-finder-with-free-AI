/**
 * OpenRouter client. Runs in the service worker so requests are same-origin-exempt
 * and the API key never touches the page.
 *
 * Free-tier reality (why this file looks the way it does):
 *   - `:free` model variants are capped around 20 requests/minute, and a daily cap
 *     (~50/day, raised to ~1000/day once you've bought any credits).
 *   - So: batch many leads into ONE request rather than one request per lead, and
 *     retry with backoff when a 429 comes back.
 */

const BASE = 'https://openrouter.ai/api/v1';

// Sent so the extension shows up in your OpenRouter dashboard's app rankings.
const ATTRIBUTION = {
  'HTTP-Referer': 'https://github.com/local/mapslead',
  'X-Title': 'MapsLead'
};

/** Free models change constantly, so fetch the live list instead of hardcoding it. */
export async function listFreeModels(apiKey) {
  const res = await fetch(`${BASE}/models`, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
  });
  if (!res.ok) throw new Error(`Could not load models (HTTP ${res.status})`);

  const { data } = await res.json();
  return data
    .filter((m) => m.id.endsWith(':free') || Number(m.pricing?.prompt) === 0)
    .map((m) => ({
      id: m.id,
      name: m.name,
      context: m.context_length
    }))
    .sort((a, b) => b.context - a.context);
}

async function chat(apiKey, model, messages, { retries = 3 } = {}) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...ATTRIBUTION
      },
      body: JSON.stringify({ model, messages, temperature: 0.3 })
    });

    if (res.status === 429 && attempt < retries) {
      // Honour Retry-After when present, otherwise exponential backoff.
      const retryAfter = Number(res.headers.get('retry-after')) || 2 ** attempt * 5;
      await new Promise((r) => setTimeout(r, retryAfter * 1000));
      continue;
    }

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`OpenRouter ${res.status}: ${body.slice(0, 300)}`);
    }

    const json = await res.json();
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new Error('Model returned an empty response.');
    return content;
  }
  throw new Error('Rate limited by OpenRouter — free models allow ~20 requests/minute. Wait a minute and retry.');
}

/**
 * Small free models ignore response_format and wrap JSON in prose or ``` fences,
 * so parse defensively rather than trusting the envelope.
 */
function parseJsonLoose(raw) {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced ? fenced[1] : raw).trim();

  try {
    return JSON.parse(candidate);
  } catch {
    // Fall back to the outermost array/object in the string.
    const start = candidate.search(/[[{]/);
    const end = Math.max(candidate.lastIndexOf(']'), candidate.lastIndexOf('}'));
    if (start === -1 || end <= start) throw new Error('Model did not return valid JSON.');
    return JSON.parse(candidate.slice(start, end + 1));
  }
}

const SCORING_PROMPT = `You qualify sales leads. For each business you receive, decide how good a fit it is for the user's offer.

Signals that matter:
- no website => strong opportunity for web/marketing offers
- few reviews or low rating => may need reputation help
- high reviews + high rating => established, harder to sell to but higher budget
- category alignment with the offer

Reply with ONLY a JSON array. One object per business, in the same order, shape:
[{"i":0,"score":8,"reason":"one short sentence","angle":"the specific hook to open with"}]
score is 1-10. No prose, no markdown fences.`;

/** Score a batch of leads against the user's ideal-customer description. */
export async function scoreLeads(apiKey, model, leads, offer) {
  const compact = leads.map((l, i) => ({
    i,
    name: l.name,
    category: l.category,
    rating: l.rating,
    reviews: l.reviews,
    has_website: Boolean(l.website),
    has_phone: Boolean(l.phone)
  }));

  const raw = await chat(apiKey, model, [
    { role: 'system', content: SCORING_PROMPT },
    {
      role: 'user',
      content: `MY OFFER / IDEAL CUSTOMER:\n${offer}\n\nBUSINESSES:\n${JSON.stringify(compact)}`
    }
  ]);

  const parsed = parseJsonLoose(raw);
  const rows = Array.isArray(parsed) ? parsed : parsed.results || [];

  // Map back by index; a model that drops or reorders rows shouldn't corrupt the table.
  const byIndex = new Map(rows.map((r) => [Number(r.i), r]));
  return leads.map((lead, i) => {
    const r = byIndex.get(i);
    return {
      ...lead,
      score: r?.score ?? null,
      reason: r?.reason || '',
      angle: r?.angle || ''
    };
  });
}

/** Draft one outreach message for a single lead. */
export async function draftOutreach(apiKey, model, lead, offer, channel = 'email') {
  const style =
    channel === 'email'
      ? 'Write a cold EMAIL. Include a subject line on the first line as "Subject: ...".'
      : 'Write a short cold DM, max 60 words, no subject line.';

  return chat(apiKey, model, [
    {
      role: 'system',
      content: `You write cold outreach that sounds like a human who actually looked at the business. ${style}
Rules: no "I hope this email finds you well", no fake compliments, reference something concrete about them, one clear call to action. Plain text only.`
    },
    {
      role: 'user',
      content: `MY OFFER:\n${offer}\n\nPROSPECT:\n${JSON.stringify({
        name: lead.name,
        category: lead.category,
        rating: lead.rating,
        reviews: lead.reviews,
        website: lead.website || '(no website)',
        address: lead.address,
        why_they_fit: lead.reason,
        suggested_angle: lead.angle
      })}`
    }
  ]);
}

/** Free-form Q&A over the scraped list. */
export async function askAboutLeads(apiKey, model, leads, question) {
  const compact = leads.map((l) => ({
    name: l.name,
    category: l.category,
    rating: l.rating,
    reviews: l.reviews,
    website: l.website || null,
    phone: l.phone || null,
    score: l.score ?? null
  }));

  return chat(apiKey, model, [
    {
      role: 'system',
      content:
        'You analyse a list of business leads scraped from Google Maps. Answer using only the data given. Be concise and specific — cite business names. If the data cannot answer the question, say so.'
    },
    { role: 'user', content: `LEADS:\n${JSON.stringify(compact)}\n\nQUESTION: ${question}` }
  ]);
}
