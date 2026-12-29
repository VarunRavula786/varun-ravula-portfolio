// Vercel serverless function: POST /api/chat
// Holds the Anthropic API key server-side (env var ANTHROPIC_API_KEY) and returns
// { reply: string, edits: [ { type, ...fields } ] }. Edits are only proposals:
// the page shows them to the user, who applies or cancels them.

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';

const TOOLS = [
  {
    name: 'add_action',
    description: 'Propose adding a new action under a milestone of a PO.',
    input_schema: {
      type: 'object',
      properties: {
        po: { type: 'string', description: 'PO id, e.g. MS-2614' },
        milestone: { type: 'integer', minimum: 1, maximum: 5 },
        title: { type: 'string' },
        owner: { type: 'string' },
        due: { type: 'string', description: 'Short date, e.g. 16 Dec' },
        exception: { type: 'boolean', description: 'True if this action handles something that went wrong' },
        reason: { type: 'string', description: 'Short exception reason, e.g. Vessel delay' }
      },
      required: ['po', 'milestone', 'title']
    }
  },
  {
    name: 'update_action',
    description: 'Propose changing the status, owner or deadline of an existing action. "action" must be the exact title of an existing action in that milestone.',
    input_schema: {
      type: 'object',
      properties: {
        po: { type: 'string' },
        milestone: { type: 'integer', minimum: 1, maximum: 5 },
        action: { type: 'string' },
        status: { type: 'string', enum: ['done', 'active', 'open', 'overdue'] },
        owner: { type: 'string' },
        due: { type: 'string' }
      },
      required: ['po', 'milestone', 'action']
    }
  },
  {
    name: 'rename_milestone',
    description: 'Propose renaming a milestone of a PO.',
    input_schema: {
      type: 'object',
      properties: {
        po: { type: 'string' },
        milestone: { type: 'integer', minimum: 1, maximum: 5 },
        name: { type: 'string' }
      },
      required: ['po', 'milestone', 'name']
    }
  }
];

function systemPrompt(context) {
  return [
    'You are the PO assistant inside MStack\'s PO Tracker prototype. MStack supplies pharma raw materials from Indian vendors to US customers via its US warehouse, where stock is relabelled before delivery.',
    'Each PO has one owner (the KEM), up to 5 milestones (M1-M5), and actions under each milestone with an owner, a deadline and a status (done, active, open, overdue, upcoming).',
    'Answer only from the data below. Be brief and specific: a few short sentences or a short list, naming PO ids, milestones, owners and dates. If the data does not say, say so.',
    'Always refer to a milestone by its number and full name from the data, written as "M5 - Delivered to customer" (use the PO\'s own milestone names, which may be renamed). Never write M1-M5 on their own.',
    'Write plain text only: no markdown, no asterisks, no headings. For a list, start each line with "- ". Keep answers under 90 words unless the user asks for more.',
    'When the user asks to change the flow (add an action, mark something done, change an owner or deadline, rename a milestone), call the matching tool once per change and add one short sentence saying what you propose. The user reviews and applies the change, so never claim it is already done. If the user names no PO and one is open on screen, use the open PO. Ask a short question if a required detail is missing.',
    'All data is fictional demo data. Today is ' + (context.today || '13 Dec 2026') + '.',
    '',
    'DATA (JSON):',
    JSON.stringify(context).slice(0, 80000)
  ].join('\n');
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST' });
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(500).json({ error: 'ANTHROPIC_API_KEY is not set on the server' });

  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const context = body.context && typeof body.context === 'object' ? body.context : {};
  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-12)
    .map(m => ({ role: m.role, content: m.content.slice(0, 4000) }));
  while (messages.length && messages[0].role !== 'user') messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'The last message must be from the user' });
  }

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 1024, system: systemPrompt(context), tools: TOOLS, messages })
    });
    const data = await r.json();
    if (!r.ok) return res.status(502).json({ error: (data && data.error && data.error.message) || 'The AI service returned an error' });
    const blocks = Array.isArray(data.content) ? data.content : [];
    const reply = blocks.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
    const edits = blocks.filter(b => b.type === 'tool_use').map(b => Object.assign({ type: b.name }, b.input));
    return res.status(200).json({ reply: reply || (edits.length ? 'Here is the change I would make. Review it below.' : ''), edits });
  } catch (e) {
    return res.status(502).json({ error: 'Could not reach the AI service' });
  }
};
