# condu-it

Supervised AI chat relay — every message in both directions passes through a parent approval queue before the child sees it.

## Architecture

```
Kid UI  →  Supabase (messages table)  →  Parent UI
                                              ↓ approve
                                       Edge Function
                                              ↓
                                         Claude API
                                              ↓
                                       Supabase (pending AI response)
                                              ↓ approve
                                          Kid UI
```

## Setup

### 1. Supabase project

1. Create a free project at [supabase.com](https://supabase.com)
2. Run `supabase/migrations/001_initial.sql` in the SQL editor
3. In **Authentication → Users**, create a parent account (email + password)
4. In **Authentication → URL Configuration**, add your deployed URLs (or `http://localhost:5173` and `http://localhost:5174` for dev)

### 2. Edge Function

Deploy the relay function (requires [Supabase CLI](https://supabase.com/docs/guides/cli)):

```bash
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
supabase functions deploy relay-to-claude
```

### 3. Environment variables

Copy `.env.example` to `.env.local` in both `kid-ui/` and `parent-ui/`, then fill in your Supabase URL and anon key (found in **Project Settings → API**).

### 4. Run locally

```bash
# Kid UI  → http://localhost:5173
cd kid-ui && npm install && npm run dev

# Parent UI  → http://localhost:5174
cd parent-ui && npm install && npm run dev
```

### 5. Deploy

Both UIs are plain Vite apps — deploy to [Vercel](https://vercel.com) or [Netlify](https://netlify.com) for free. Set the env vars in the hosting dashboard. No server to maintain.

## How it works

- **Kid UI**: On first load, creates a conversation ID stored in `localStorage`. The kid types a message → it's inserted as `status: pending`. Input is blocked until the current message clears approval.
- **Parent UI**: Login-protected. Shows all pending messages with Approve / Reject buttons. For AI responses, the parent can edit the text before approving.
- **Approve kid message**: Calls the `relay-to-claude` edge function, which marks it approved, sends the full conversation history to Claude, and inserts the AI response as a new pending message.
- **Approve AI message**: Directly updates `status` to `approved` in Supabase. The kid sees it appear in real time via Supabase Realtime.
