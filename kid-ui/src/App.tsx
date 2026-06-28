import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import './App.css'

type Direction = 'kid_to_ai' | 'ai_to_kid'
type Status = 'pending' | 'approved' | 'rejected'

interface Message {
  id: string
  created_at: string
  conversation_id: string
  direction: Direction
  status: Status
  content: string
}

const CONV_KEY = 'condu-it-conversation-id'

async function ensureConversation(): Promise<string> {
  const stored = localStorage.getItem(CONV_KEY)
  if (stored) return stored

  const { data, error } = await supabase
    .from('conversations')
    .insert({})
    .select('id')
    .single()

  if (error || !data) throw new Error('Could not start conversation')
  localStorage.setItem(CONV_KEY, data.id)
  return data.id
}

export default function App() {
  const [convId, setConvId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    ensureConversation().then(setConvId)
  }, [])

  useEffect(() => {
    if (!convId) return

    supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: true })
      .then(({ data }) => setMessages(data ?? []))

    const channel = supabase
      .channel('kid-messages-' + convId)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${convId}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setMessages((prev) => [...prev, payload.new as Message])
          } else if (payload.eventType === 'UPDATE') {
            setMessages((prev) =>
              prev.map((m) => (m.id === payload.new.id ? (payload.new as Message) : m))
            )
          }
        },
      )
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [convId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // Block new messages while one is awaiting parent approval
  const hasPending = messages.some(
    (m) => m.direction === 'kid_to_ai' && m.status === 'pending',
  )

  async function send() {
    if (!input.trim() || !convId || sending || hasPending) return
    const content = input.trim()
    setInput('')
    setSending(true)
    await supabase.from('messages').insert({
      conversation_id: convId,
      direction: 'kid_to_ai',
      status: 'pending',
      content,
    })
    setSending(false)
  }

  const visibleMessages = messages.filter(
    (m) => m.direction === 'kid_to_ai' || m.status === 'approved',
  )

  return (
    <div className="chat-container">
      <header className="chat-header">
        <h1>Chat</h1>
        <p className="header-note">A parent reviews every message</p>
      </header>

      <div className="messages">
        {visibleMessages.length === 0 && (
          <p className="empty-hint">Say hello to get started!</p>
        )}
        {visibleMessages.map((msg) => (
          <div
            key={msg.id}
            className={`bubble ${msg.direction} ${msg.status}`}
          >
            <div className="bubble-content">{msg.content}</div>
            {msg.direction === 'kid_to_ai' && msg.status === 'pending' && (
              <div className="status-note">Waiting for parent approval…</div>
            )}
            {msg.direction === 'kid_to_ai' && msg.status === 'rejected' && (
              <div className="status-note rejected">Not sent</div>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="input-row">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
          placeholder={hasPending ? 'Waiting for approval…' : 'Type a message…'}
          disabled={hasPending || sending}
        />
        <button onClick={send} disabled={!input.trim() || hasPending || sending}>
          Send
        </button>
      </div>
    </div>
  )
}
