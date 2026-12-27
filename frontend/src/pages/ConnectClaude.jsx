import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { authApi, getStoredUser, updateStoredUser } from '../lib/api';

const SAMPLE_PROMPTS = [
  'Check my profile and find veg dishes under ₹300 near me.',
  'Show the menu for Meghana Foods and add Paneer Biryani to my cart.',
  'Preview my current order and wait for my yes before placing it.',
];

export default function ConnectClaude() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const profile = await authApi.me();
      updateStoredUser(profile);
      return profile;
    },
    initialData: getStoredUser,
  });

  const user = meQuery.data;
  const [otpInfo, setOtpInfo] = useState(null);
  const [otpCode, setOtpCode] = useState('');
  const [mintedToken, setMintedToken] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [mode, setMode] = useState('web');

  const tokensQuery = useQuery({
    queryKey: ['mcp-tokens'],
    queryFn: authApi.listMcpTokens,
    enabled: Boolean(user),
  });

  const requestOtpMutation = useMutation({
    mutationFn: () => authApi.requestMcpOtp(user?.email),
    onMutate: () => {
      setErrorMsg('');
      setMintedToken('');
      setCopiedKey('');
    },
    onSuccess: (data) => setOtpInfo(data),
    onError: (err) => setErrorMsg(err.message),
  });

  const verifyOtpMutation = useMutation({
    mutationFn: () => authApi.verifyMcpOtp(user?.email, otpCode),
    onMutate: () => {
      setErrorMsg('');
      setCopiedKey('');
    },
    onSuccess: (data) => {
      setMintedToken(data.access_token);
      setOtpCode('');
      queryClient.invalidateQueries({ queryKey: ['mcp-tokens'] });
    },
    onError: (err) => setErrorMsg(err.message),
  });

  const revokeMutation = useMutation({
    mutationFn: (tokenId) => authApi.revokeMcpToken(tokenId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mcp-tokens'] });
    },
  });

  function copyText(key, value) {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
  }

  const backendOrigin =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      ? 'http://127.0.0.1:8000'
      : window.location.origin;

  const connectorUrl = mintedToken
    ? `${backendOrigin}/mcp?token=${mintedToken}`
    : `${backendOrigin}/mcp`;

  const desktopJson = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          command: 'D:\\Projects\\Twiggy-Genie\\backend\\.venv\\Scripts\\python.exe',
          args: ['D:\\Projects\\Twiggy-Genie\\backend\\app\\mcp_server.py'],
          cwd: 'D:\\Projects\\Twiggy-Genie\\backend',
          env: {
            PYTHONPATH: 'D:\\Projects\\Twiggy-Genie\\backend',
            TWIGGY_AUTH_TOKEN: mintedToken || '<paste-your-mcp-token-here>',
          },
        },
      },
    },
    null,
    2
  );

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-mark">
            <span className="brand-dot">T</span>
            <span>Twiggy Genie</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => navigate('/')}
          >
            ← Back to Kitchens
          </button>
        </div>
      </header>

      <main
        style={{
          maxWidth: '920px',
          margin: '28px auto',
          padding: '0 20px 60px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}
      >
        <section className="panel animate-fade-up">
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '11.5px',
              color: 'var(--ember)',
              fontWeight: 700,
              textTransform: 'uppercase',
            }}
          >
            MCP Integration Guide
          </span>
          <h1 style={{ fontSize: '30px', marginTop: '4px', marginBottom: '8px' }}>
            Connect Twiggy Genie to Claude
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
            Order food directly from Claude using your saved address, diet ({user?.diet || 'veg'}),
            allergen blocks, and cart—protected by a personal, revocable MCP Bearer token.
          </p>
        </section>

        {/* Step 1: Generate Token via Gmail OTP */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h2 style={{ fontSize: '20px' }}>Step 1 · Verify Email & Generate MCP Token</h2>
          <p style={{ fontSize: '13.5px', color: 'var(--ink-muted)' }}>
            We&apos;ll send a 6-digit verification code to <strong>{user?.email}</strong>.
          </p>

          {errorMsg && (
            <div
              style={{
                background: 'var(--crimson-soft)',
                color: 'var(--crimson)',
                padding: '10px 14px',
                borderRadius: '10px',
                fontSize: '13px',
                fontWeight: 600,
              }}
            >
              {errorMsg}
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!user?.email || requestOtpMutation.isPending}
              onClick={() => requestOtpMutation.mutate()}
            >
              {requestOtpMutation.isPending ? 'Sending Code...' : 'Send Gmail OTP'}
            </button>
            {otpInfo && (
              <span style={{ fontSize: '13px', color: 'var(--cardamom)', fontWeight: 600 }}>
                {otpInfo.message}
                {otpInfo.dev_otp ? ` (Dev OTP: ${otpInfo.dev_otp})` : ''}
              </span>
            )}
          </div>

          {otpInfo && (
            <div style={{ display: 'flex', gap: '10px', maxWidth: '380px' }}>
              <input
                type="text"
                className="input"
                placeholder="Enter 6-digit OTP"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                style={{ fontFamily: 'var(--font-mono)', letterSpacing: '0.16em' }}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={otpCode.trim().length !== 6 || verifyOtpMutation.isPending}
                onClick={() => verifyOtpMutation.mutate()}
              >
                {verifyOtpMutation.isPending ? 'Verifying...' : 'Verify'}
              </button>
            </div>
          )}

          {mintedToken && (
            <div
              style={{
                background: 'var(--bg)',
                border: '1px solid var(--border-strong)',
                borderRadius: '12px',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--cardamom)' }}>
                  ✓ Your 7-Day MCP Bearer Token
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '5px 12px', fontSize: '12px' }}
                  onClick={() => copyText('token', mintedToken)}
                >
                  {copiedKey === 'token' ? 'Copied ✓' : 'Copy Token'}
                </button>
              </div>
              <code
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '11.5px',
                  wordBreak: 'break-all',
                  color: 'var(--ink-muted)',
                }}
              >
                {mintedToken}
              </code>
            </div>
          )}
        </section>

        {/* Step 2: Connect Claude */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <h2 style={{ fontSize: '20px' }}>Step 2 · Add to Claude</h2>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className={`pill cardamom ${mode === 'web' ? 'active' : ''}`}
                onClick={() => setMode('web')}
              >
                Claude.ai (Custom Connector)
              </button>
              <button
                type="button"
                className={`pill cardamom ${mode === 'desktop' ? 'active' : ''}`}
                onClick={() => setMode('desktop')}
              >
                Claude Desktop App
              </button>
            </div>
          </div>

          {mode === 'web' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13.5px' }}>
              <ol style={{ paddingLeft: '20px', display: 'grid', gap: '6px', color: 'var(--ink-muted)' }}>
                <li>
                  Open <strong>Claude.ai → Settings → Connectors → Add custom connector</strong>.
                </li>
                <li>
                  Set Name to <code>Twiggy Genie</code> and paste the Connector URL below (or pass{' '}
                  <code>Authorization: Bearer &lt;token&gt;</code> in headers):
                </li>
                <li>Click <strong>Add</strong> and start ordering directly in Claude.</li>
              </ol>
              <div
                style={{
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  borderRadius: '12px',
                  padding: '12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <code style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', wordBreak: 'break-all' }}>
                  {connectorUrl}
                </code>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ flexShrink: 0 }}
                  onClick={() => copyText('url', connectorUrl)}
                >
                  {copiedKey === 'url' ? 'Copied ✓' : 'Copy URL'}
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13.5px' }}>
              <ol style={{ paddingLeft: '20px', display: 'grid', gap: '6px', color: 'var(--ink-muted)' }}>
                <li>
                  Open <strong>Claude Desktop → ☰ → File → Settings → Developer → Edit Config</strong>.
                </li>
                <li>Paste the JSON below into <code>claude_desktop_config.json</code> and save.</li>
                <li>Quit Claude Desktop from the system tray and reopen it.</li>
              </ol>
              <pre
                style={{
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  borderRadius: '12px',
                  padding: '12px',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '11.5px',
                  overflowX: 'auto',
                }}
              >
                {desktopJson}
              </pre>
              <div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => copyText('json', desktopJson)}
                >
                  {copiedKey === 'json' ? 'Copied Config JSON ✓' : 'Copy Config JSON'}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Step 3: Sample Prompts */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h2 style={{ fontSize: '20px' }}>Step 3 · Try These Prompts in Claude</h2>
          <div style={{ display: 'grid', gap: '8px' }}>
            {SAMPLE_PROMPTS.map((prompt, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--bg)',
                  border: '1px solid var(--border)',
                  fontSize: '13px',
                }}
              >
                <span>&ldquo;{prompt}&rdquo;</span>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ padding: '4px 10px', fontSize: '12px', flexShrink: 0 }}
                  onClick={() => copyText(`p-${idx}`, prompt)}
                >
                  {copiedKey === `p-${idx}` ? 'Copied ✓' : 'Copy'}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Step 4: Manage & Revoke Active Tokens */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h2 style={{ fontSize: '20px' }}>Active & Revoked MCP Tokens</h2>
          {tokensQuery.isLoading ? (
            <p style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>Loading tokens...</p>
          ) : !tokensQuery.data?.length ? (
            <p style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
              No MCP tokens issued yet. Generate one in Step 1 above.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {tokensQuery.data.map((tok) => {
                const isRevoked = Boolean(tok.revoked_at);
                return (
                  <div
                    key={tok.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: '12px',
                      border: '1px solid var(--border)',
                      background: 'var(--bg)',
                      fontSize: '13px',
                    }}
                  >
                    <div>
                      <p style={{ fontWeight: 700 }}>{tok.label}</p>
                      <p style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        {isRevoked
                          ? 'Revoked'
                          : `Expires ${new Date(tok.expires_at).toLocaleDateString()}`}
                        {tok.last_used_at
                          ? ` • Last used ${new Date(tok.last_used_at).toLocaleString()}`
                          : ''}
                      </p>
                    </div>
                    {isRevoked ? (
                      <span className="badge badge-nonveg">REVOKED</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ color: 'var(--crimson)', padding: '6px 12px', fontSize: '12.5px' }}
                        disabled={revokeMutation.isPending}
                        onClick={() => revokeMutation.mutate(tok.id)}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
