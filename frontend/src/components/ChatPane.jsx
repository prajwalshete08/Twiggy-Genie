import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { streamGenieChat } from '../lib/sse';

const QUICK_PROMPTS = [
  'Spicy veg under ₹300 in 30 mins',
  'Light Jain lunch near me',
  'High-rated Biryani',
];

function formatMessageText(text) {
  return String(text || '')
    .split('\n')
    .map((line, idx) => {
      const trimmed = line.trim();
      const isBullet = trimmed.startsWith('- ') || trimmed.startsWith('* ');
      const content = isBullet ? trimmed.slice(2) : line;
      const parts = content.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
        part.startsWith('**') && part.endsWith('**') ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : (
          part
        )
      );
      return (
        <div
          key={idx}
          style={{
            paddingLeft: isBullet ? '10px' : 0,
            marginTop: idx > 0 ? '4px' : 0,
            lineHeight: 1.45,
          }}
        >
          {isBullet ? '• ' : ''}
          {parts}
        </div>
      );
    });
}

export default function ChatPane({ user }) {
  const queryClient = useQueryClient();
  const abortRef = useRef(null);
  const messagesEndRef = useRef(null);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: `Hi ${user?.full_name || 'there'}! I'm Genie. Tell me what you're craving—I'll respect your ${user?.diet || 'veg'} diet${
        user?.allergens?.length ? ` and block ${user.allergens.join(', ')}` : ''
      }.`,
    },
  ]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isExpanded]);

  async function sendPrompt(text) {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;

    setIsExpanded(true);

    const history = messages
      .filter((m) => m.text && (m.role === 'user' || m.role === 'assistant'))
      .slice(-12)
      .map((m) => ({ role: m.role, text: m.text }));

    setInput('');
    setIsStreaming(true);

    setMessages((prev) => [
      ...prev,
      { role: 'user', text: trimmed },
      { role: 'assistant', text: 'Thinking...', pending: true },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamGenieChat(
        '/api/agent/chat',
        { message: trimmed, history },
        (event) => {
          if (event.type === 'cart_updated') {
            queryClient.invalidateQueries({ queryKey: ['carts'] });
            queryClient.invalidateQueries({ queryKey: ['orders'] });
          } else if (event.type === 'token') {
            setMessages((prev) => {
              const next = [...prev];
              const last = next[next.length - 1];
              next[next.length - 1] = {
                ...last,
                text: event.text,
                pending: false,
              };
              return next;
            });
          } else if (event.type === 'error') {
            setMessages((prev) => {
              const next = [...prev];
              const last = next[next.length - 1];
              next[next.length - 1] = {
                ...last,
                text: event.text || 'Something went wrong talking to Genie.',
                pending: false,
              };
              return next;
            });
          }
        },
        controller.signal
      );
    } catch (err) {
      setMessages((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        next[next.length - 1] = {
          ...last,
          text: err.message || 'Unable to reach Genie right now.',
          pending: false,
        };
        return next;
      });
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  }

  function renderChatBody(expandedMode) {
    return (
      <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span className="brand-dot" style={{ width: '26px', height: '26px', fontSize: '13px' }}>
              G
            </span>
            <div>
              <h3 style={{ fontSize: expandedMode ? '20px' : '17px' }}>Genie Concierge</h3>
              {expandedMode && (
                <p style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                  {user?.city || 'Bengaluru'} • {user?.diet || 'veg'}
                  {user?.allergens?.length ? ` • No ${user.allergens.join(', ')}` : ''}
                </p>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '11.5px', color: 'var(--cardamom)', fontWeight: 700 }}>
              {isStreaming ? 'Working...' : 'Online'}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ padding: '4px 10px', fontSize: '12px' }}
              onClick={() => setIsExpanded((v) => !v)}
            >
              {expandedMode ? 'Minimize' : 'Open Window'}
            </button>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            maxHeight: expandedMode ? '56vh' : '240px',
            minHeight: expandedMode ? '300px' : 'auto',
            overflowY: 'auto',
            paddingRight: '4px',
          }}
        >
          {messages.map((msg, i) => (
            <div
              key={i}
              style={{
                alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: expandedMode ? '80%' : '92%',
                padding: '10px 14px',
                borderRadius: '14px',
                background: msg.role === 'user' ? 'var(--ink)' : 'var(--surface-alt)',
                color: msg.role === 'user' ? '#fff' : 'var(--ink)',
                fontSize: expandedMode ? '14px' : '13px',
              }}
            >
              <div>{formatMessageText(msg.text)}</div>
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="pill"
              style={{ fontSize: '11.5px', padding: '4px 10px' }}
              disabled={isStreaming}
              onClick={() => sendPrompt(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt(input);
          }}
          style={{ display: 'flex', gap: '8px' }}
        >
          <input
            type="text"
            className="input"
            placeholder="Ask Genie for a meal..."
            value={input}
            disabled={isStreaming}
            onChange={(e) => setInput(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={isStreaming}
            style={{ padding: '10px 16px' }}
          >
            {isStreaming ? '...' : 'Ask'}
          </button>
        </form>
      </>
    );
  }

  return (
    <>
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {renderChatBody(false)}
      </section>

      {isExpanded && (
        <div
          className="backdrop"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            zIndex: 60,
          }}
          onClick={() => setIsExpanded(false)}
        >
          <section
            className="panel animate-fade-up"
            style={{
              width: 'min(720px, 95vw)',
              maxHeight: '88vh',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.25)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {renderChatBody(true)}
          </section>
        </div>
      )}
    </>
  );
}
