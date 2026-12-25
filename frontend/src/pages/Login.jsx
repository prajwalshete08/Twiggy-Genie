import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { authApi, getStoredToken, saveAuthSession } from '../lib/api';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const DIET_OPTIONS = [
  { value: 'veg', label: 'Pure Veg', tag: 'Plant-forward' },
  { value: 'non-veg', label: 'Non-Veg', tag: 'All meats & veg' },
  { value: 'jain', label: 'Jain', tag: 'No root veg' },
];
const COMMON_ALLERGENS = ['peanut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish', 'tree_nut'];

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const existingToken = getStoredToken();
  const redirectTo = location.state?.from?.pathname || '/';

  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState('veg');
  const [allergens, setAllergens] = useState([]);
  const [customAllergen, setCustomAllergen] = useState('');
  const [budget, setBudget] = useState(500);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (existingToken) {
    return <Navigate to={redirectTo} replace />;
  }

  function toggleAllergen(item) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  }

  function addCustomAllergen() {
    const cleaned = customAllergen.trim().toLowerCase();
    if (!cleaned) return;
    if (!allergens.includes(cleaned)) {
      setAllergens((prev) => [...prev, cleaned]);
    }
    setCustomAllergen('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await authApi.login({ email, password })
          : await authApi.signup({
              email,
              password,
              full_name: fullName,
              city,
              address: address || `${city} Central`,
              diet,
              allergens,
              default_budget: Number(budget),
            });

      saveAuthSession(res.access_token, res.user);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-shell">
      <aside className="auth-showcase">
        <div className="auth-showcase-bg" />
        <div className="auth-showcase-inner">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="brand-mark">
              <span className="brand-dot">T</span>
              <span>Twiggy Genie</span>
            </div>
            <span
              style={{
                background: 'rgba(255,255,255,0.14)',
                backdropFilter: 'blur(8px)',
                padding: '6px 12px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 600,
              }}
            >
              6 Cities • 120 Kitchens • 3,000 Dishes
            </span>
          </div>

          <div>
            <p
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '12px',
                textTransform: 'uppercase',
                letterSpacing: '0.12em',
                color: '#ffb49d',
                marginBottom: '12px',
              }}
            >
              Allergy-safe • Diet-locked • Live ETA
            </p>
            <h1
              style={{
                fontSize: 'clamp(34px, 4vw, 52px)',
                lineHeight: 1.06,
                marginBottom: '14px',
              }}
            >
              Cravings, curated with guardrails.
            </h1>
            <p style={{ color: 'rgba(250, 247, 242, 0.84)', maxWidth: '460px', fontSize: '15px' }}>
              Set your diet, allergens, and budget once. Explore real-time kitchens across India or
              ask Genie to build your cart—without ever worrying about hidden ingredients.
            </p>

            <div className="auth-gallery-strip">
              <div className="auth-mini-card">
                <img src="/images/south-indian.jpg" alt="South Indian Masala Dosa" />
                <span>South Indian • 22m</span>
              </div>
              <div className="auth-mini-card">
                <img src="/images/biryani-feast.jpg" alt="Hyderabadi Dum Biryani" />
                <span>Dum Biryani • 28m</span>
              </div>
              <div className="auth-mini-card">
                <img src="/images/street-desserts.jpg" alt="Street Food and Rasmalai" />
                <span>Chaat &amp; Mithai • 18m</span>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <main className="auth-form-pane">
        <div className="auth-card animate-fade-up">
          <div className="auth-tabs">
            <button
              type="button"
              className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => {
                setMode('login');
                setError('');
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`auth-tab ${mode === 'signup' ? 'active' : ''}`}
              onClick={() => {
                setMode('signup');
                setError('');
              }}
            >
              Create Account
            </button>
          </div>

          <h2 style={{ fontSize: '26px', marginBottom: '6px' }}>
            {mode === 'login' ? 'Welcome back' : 'Set your culinary profile'}
          </h2>
          <p style={{ color: 'var(--ink-muted)', fontSize: '14px', marginBottom: '20px' }}>
            {mode === 'login'
              ? 'Sign in to access your saved preferences, cart, and live orders.'
              : 'Your diet, allergens, and budget travel with every search and order.'}
          </p>

          {error && (
            <div
              role="alert"
              style={{
                background: 'var(--crimson-soft)',
                color: 'var(--crimson)',
                padding: '10px 14px',
                borderRadius: '10px',
                fontSize: '13px',
                fontWeight: 600,
                marginBottom: '16px',
              }}
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label className="field-label" htmlFor="auth-email">
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                className="input"
                placeholder="asha@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="auth-password">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === 'signup' ? 8 : 1}
                className="input"
                placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            {mode === 'signup' && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label className="field-label" htmlFor="auth-name">
                      Full Name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      className="input"
                      placeholder="Asha Rao"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="auth-city">
                      City
                    </label>
                    <select
                      id="auth-city"
                      className="input"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="field-label" htmlFor="auth-address">
                    Delivery Address
                  </label>
                  <input
                    id="auth-address"
                    type="text"
                    className="input"
                    placeholder="12 MG Road, Indiranagar"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                  />
                </div>

                <div>
                  <span className="field-label">Diet Preference</span>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                    {DIET_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`pill cardamom ${diet === opt.value ? 'active' : ''}`}
                        style={{ justifyContent: 'center', padding: '9px 10px' }}
                        onClick={() => setDiet(opt.value)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="field-label">Allergens to Block</span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                    {COMMON_ALLERGENS.map((item) => (
                      <button
                        key={item}
                        type="button"
                        className={`pill ember ${allergens.includes(item) ? 'active' : ''}`}
                        style={{ fontSize: '12px', padding: '5px 11px' }}
                        onClick={() => toggleAllergen(item)}
                      >
                        {allergens.includes(item) ? `✕ ${item}` : `+ ${item}`}
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="input"
                      placeholder="Add custom allergen (e.g. sesame)"
                      value={customAllergen}
                      onChange={(e) => setCustomAllergen(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomAllergen();
                        }
                      }}
                    />
                    <button type="button" className="btn btn-secondary" onClick={addCustomAllergen}>
                      Add
                    </button>
                  </div>
                </div>

                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: '4px',
                    }}
                  >
                    <span className="field-label" style={{ marginBottom: 0 }}>
                      Default Meal Budget
                    </span>
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontWeight: 700,
                        fontSize: '14px',
                        color: 'var(--ember)',
                      }}
                    >
                      ₹{budget}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={150}
                    max={3000}
                    step={50}
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value))}
                    style={{ width: '100%', accentColor: 'var(--ember)' }}
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary"
              style={{ width: '100%', padding: '12px 18px', marginTop: '4px', fontSize: '15px' }}
            >
              {loading
                ? 'Please wait...'
                : mode === 'login'
                  ? 'Sign In to Twiggy Genie'
                  : 'Create Account & Start Exploring'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
