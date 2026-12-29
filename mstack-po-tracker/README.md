# MStack PO Tracker prototype

Static prototype (`index.html`) plus one serverless function (`api/chat.js`) for the PO assistant.

## Deploy on Vercel
1. Vercel → Add New → Project → import `VarunRavula786/varun-ravula-portfolio`.
2. Set **Root Directory** to `mstack-po-tracker`. Framework preset: Other. No build command.
3. Add environment variable `ANTHROPIC_API_KEY` (your Anthropic API key). Optional: `ANTHROPIC_MODEL`.
4. Deploy. The assistant calls `/api/chat`; the key stays on the server.

On GitHub Pages the page works, but the assistant does not (Pages cannot run the function).
