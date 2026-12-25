import { useState } from 'react';
import ToolTrace from './ToolTrace';

const QUICK_PROMPTS = [
  'Spicy veg under ₹300 in 30 mins',
  'Light Jain lunch near me',
  'High-rated Biryani',
];

export default function ChatPane({ user, onApplyQuickFilter }) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: `Hi ${user?.full_name || 'there'}! I'm Genie. Tell me what you're craving—I'll respect your ${user?.diet || 'veg'} diet${
        user?.allergens?.length ? ` and block ${user.allergens.join(', ')}` : ''
      }.`,
      traces: [{ name: 'profile_guardrails_loaded' }],
    },
  ]);

  function sendPrompt(text) {
    const trimmed = text.trim();
    if (!trimmed) return;

    const lower = trimmed.toLowerCase();
    const filterPatch = {};
    if (lower.includes('jain')) filterPatch.jain = true;
    if (lower.includes('veg')) filterPatch.veg = true;
    if (lower.includes('30')) filterPatch.maxEta = 30;
    if (lower.includes('biryani')) filterPatch.cuisine = 'Biryani';
    if (lower.includes('south')) filterPatch.cuisine = 'South Indian';
    if (lower.includes('300')) filterPatch.maxPrice = 300;

    if (onApplyQuickFilter && Object.keys(filterPatch).length > 0) {
      onApplyQuickFilter(filterPatch);
    }

    setMessages((prev) => [
      ...prev,
      { role: 'user', text: trimmed },
      {
        role: 'assistant',
        text: 'Filtered kitchens on the left to match your request. Click any kitchen to inspect its allergy-checked menu and add items to your cart.',
        traces: [{ name: 'search_restaurants' }, { name: 'apply_diet_guardrails' }],
      },
    ]);
    setInput('');
  }

  return (
    <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className="brand-dot" style={{ width: '26px', height: '26px', fontSize: '13px' }}>
            G
          </span>
          <h3 style={{ fontSize: '17px' }}>Genie Concierge</h3>
        </div>
        <span style={{ fontSize: '11.5px', color: 'var(--cardamom)', fontWeight: 700 }}>
          Online
        </span>
      </div>

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          maxHeight: '240px',
          overflowY: 'auto',
          paddingRight: '4px',
        }}
      >
        {messages.map((msg, i) => (
          <div
            key={i}
            style={{
              alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
              maxWidth: '92%',
              padding: '10px 12px',
              borderRadius: '14px',
              background: msg.role === 'user' ? 'var(--ink)' : 'var(--surface-alt)',
              color: msg.role === 'user' ? '#fff' : 'var(--ink)',
              fontSize: '13px',
            }}
          >
            <p>{msg.text}</p>
            {msg.traces && <ToolTrace traces={msg.traces} />}
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="pill"
            style={{ fontSize: '11.5px', padding: '4px 10px' }}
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
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" style={{ padding: '10px 16px' }}>
          Ask
        </button>
      </form>
    </section>
  );
}
