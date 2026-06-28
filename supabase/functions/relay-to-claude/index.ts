import { createClient } from 'npm:@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY')!

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }

  const admin = createClient(supabaseUrl, serviceKey)

  // Verify the caller is a logged-in user (parent), not anon
  const token = authHeader.replace('Bearer ', '')
  const { data: { user }, error: authError } = await admin.auth.getUser(token)
  if (authError || !user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }

  try {
    const { message_id } = await req.json()

    // Fetch the pending kid→AI message
    const { data: message, error: msgError } = await admin
      .from('messages')
      .select('*')
      .eq('id', message_id)
      .eq('direction', 'kid_to_ai')
      .eq('status', 'pending')
      .single()

    if (msgError || !message) {
      return new Response(JSON.stringify({ error: 'Message not found or already handled' }), {
        status: 404,
        headers: { ...cors, 'Content-Type': 'application/json' },
      })
    }

    // Mark kid's message approved
    await admin.from('messages').update({ status: 'approved' }).eq('id', message_id)

    // Fetch full approved conversation history (now includes the just-approved message)
    const { data: history } = await admin
      .from('messages')
      .select('*')
      .eq('conversation_id', message.conversation_id)
      .eq('status', 'approved')
      .order('created_at', { ascending: true })

    // Build Claude message array from conversation history
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const claudeMessages = (history ?? []).map((msg: any) => ({
      role: msg.direction === 'kid_to_ai' ? 'user' : 'assistant',
      content: msg.content,
    }))

    const anthropic = new Anthropic({ apiKey: anthropicKey })

    const aiResponse = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      system:
        'You are a helpful technical assistant. Explain concepts clearly and build on what the user already knows, introducing new ideas incrementally rather than all at once.',
      messages: claudeMessages,
    })

    const aiText =
      aiResponse.content[0].type === 'text' ? aiResponse.content[0].text : ''

    // Insert AI response as pending — parent must approve before kid sees it
    await admin.from('messages').insert({
      conversation_id: message.conversation_id,
      direction: 'ai_to_kid',
      status: 'pending',
      content: aiText,
    })

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...cors, 'Content-Type': 'application/json' },
    })
  }
})
