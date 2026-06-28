import { useEffect, useState } from 'react'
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

export default function App() {
  const [loggedIn, setLoggedIn] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editContent, setEditContent] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setLoggedIn(!!data.session))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) =>
      setLoggedIn(!!s),
    )
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!loggedIn) return

    supabase
      .from('messages')
      .select('*')
      .order('created_at', { ascending: true })
      .then(({ data }) => setMessages(data ?? []))

    const channel = supabase
      .channel('parent-messages')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setMessages((prev) => [...prev, payload.new as Message])
          } else if (payload.eventType === 'UPDATE') {
            setMessages((prev) =>
              prev.map((m) => (m.id === payload.new.id ? (payload.new as Message) : m)),
            )
          }
        },
      )
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [loggedIn])

  async function login(e: React.FormEvent) {
    e.preventDefault()
    setLoginError('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setLoginError(error.message)
  }

  async function approveKidMessage(msg: Message) {
    setBusy(msg.id)
    const { data: { session } } = await supabase.auth.getSession()
    const res = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/relay-to-claude`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ message_id: msg.id }),
      },
    )
    if (!res.ok) {
      const err = await res.json()
      alert(`Error calling Claude: ${err.error}`)
    }
    setBusy(null)
  }

  async function approveAiMessage(msg: Message) {
    setBusy(msg.id)
    const content = editingId === msg.id ? editContent : msg.content
    await supabase
      .from('messages')
      .update({ status: 'approved', content })
      .eq('id', msg.id)
    setEditingId(null)
    setBusy(null)
  }

  async function reject(msg: Message) {
    setBusy(msg.id)
    await supabase.from('messages').update({ status: 'rejected' }).eq('id', msg.id)
    setBusy(null)
  }

  const pending = messages.filter((m) => m.status === 'pending')
  const convIds = [...new Set(messages.map((m) => m.conversation_id))]

  if (!loggedIn) {
    return (
      <div className="login-wrap">
        <div className="login-card">
          <h1>Parent Login</h1>
          <form onSubmit={login}>
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <input
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {loginError && <p className="form-error">{loginError}</p>}
            <button type="submit">Sign in</button>
          </form>
        </div>
      </div>
    )
  }

  return (
    <div className="shell">
      <header className="topbar">
        <span className="logo">Condu-it</span>
        <button className="signout-btn" onClick={() => supabase.auth.signOut()}>
          Sign out
        </button>
      </header>

      <main>
        <section className="panel">
          <h2>
            Pending Approvals
            {pending.length > 0 && <span className="badge">{pending.length}</span>}
          </h2>

          {pending.length === 0 && <p className="muted">Nothing waiting.</p>}

          {pending.map((msg) => (
            <div key={msg.id} className={`card ${msg.direction}`}>
              <div className="card-tag">
                {msg.direction === 'kid_to_ai' ? '🧒 Kid → AI' : '🤖 AI → Kid'}
              </div>

              {editingId === msg.id ? (
                <textarea
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  rows={5}
                />
              ) : (
                <p className="card-body">{msg.content}</p>
              )}

              <div className="card-actions">
                {msg.direction === 'ai_to_kid' && editingId !== msg.id && (
                  <button
                    className="btn-edit"
                    onClick={() => { setEditingId(msg.id); setEditContent(msg.content) }}
                  >
                    Edit
                  </button>
                )}
                {editingId === msg.id && (
                  <button className="btn-cancel" onClick={() => setEditingId(null)}>
                    Cancel
                  </button>
                )}
                <button
                  className="btn-approve"
                  disabled={busy === msg.id}
                  onClick={() =>
                    msg.direction === 'kid_to_ai'
                      ? approveKidMessage(msg)
                      : approveAiMessage(msg)
                  }
                >
                  {busy === msg.id ? '…' : '✓ Approve'}
                </button>
                <button
                  className="btn-reject"
                  disabled={busy === msg.id}
                  onClick={() => reject(msg)}
                >
                  ✗ Reject
                </button>
              </div>
            </div>
          ))}
        </section>

        <section className="panel">
          <h2>Conversation History</h2>
          {convIds.length === 0 && <p className="muted">No conversations yet.</p>}
          {convIds.map((cid) => (
            <div key={cid} className="conv-block">
              <div className="conv-id">ID: {cid.slice(0, 8)}…</div>
              {messages
                .filter((m) => m.conversation_id === cid)
                .map((msg) => (
                  <div key={msg.id} className={`hist-row ${msg.direction} ${msg.status}`}>
                    <span className="hist-who">
                      {msg.direction === 'kid_to_ai' ? '🧒' : '🤖'}
                    </span>
                    <span className="hist-text">{msg.content}</span>
                    <span className="hist-status">{msg.status}</span>
                  </div>
                ))}
            </div>
          ))}
        </section>
      </main>
    </div>
  )
}
