// Readable tool-call trace for Genie agent actions

export default function ToolTrace({ traces = [] }) {
  if (!traces.length) return null;

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
      {traces.map((trace, index) => (
        <span
          key={`${trace.name}-${index}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '3px 9px',
            borderRadius: '999px',
            background: 'var(--surface-alt)',
            border: '1px solid var(--border)',
            fontFamily: 'var(--font-mono)',
            fontSize: '11px',
            color: 'var(--ink-muted)',
          }}
        >
          <span style={{ color: 'var(--cardamom)' }}>●</span>
          {trace.name}
        </span>
      ))}
    </div>
  );
}
