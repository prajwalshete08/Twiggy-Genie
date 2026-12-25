import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import CartPanel from '../components/CartPanel';
import ChatPane from '../components/ChatPane';
import {
  authApi,
  clearAuthSession,
  commerceApi,
  getStoredUser,
  updateStoredUser,
} from '../lib/api';

const CUISINES = [
  { label: 'All', value: '', img: '/images/hero-feast.jpg' },
  { label: 'South Indian', value: 'South Indian', img: '/images/south-indian.jpg' },
  { label: 'Biryani', value: 'Biryani', img: '/images/biryani-feast.jpg' },
  { label: 'North Indian', value: 'North Indian', img: '/images/north-indian.jpg' },
  { label: 'Street Food', value: 'Street Food', img: '/images/street-desserts.jpg' },
  { label: 'Desserts', value: 'Desserts', img: '/images/desserts.jpg' },
  { label: 'Chinese', value: 'Chinese', img: '/images/chinese.jpg' },
  { label: 'Healthy', value: 'Healthy', img: '/images/healthy.jpg' },
  { label: 'Seafood', value: 'Seafood', img: '/images/seafood.jpg' },
];

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const ALLERGENS = ['peanut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish', 'tree_nut'];

function getCuisineImage(cuisine) {
  const match = CUISINES.find((c) => c.value === cuisine);
  return match ? match.img : '/images/hero-feast.jpg';
}

export default function Genie() {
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

  const [cuisine, setCuisine] = useState('');
  const [searchText, setSearchText] = useState('');
  const [openOnly, setOpenOnly] = useState(true);
  const [vegOnly, setVegOnly] = useState(false);
  const [jainOnly, setJainOnly] = useState(false);
  const [maxEta, setMaxEta] = useState(null);
  const [maxPrice, setMaxPrice] = useState(null);
  const [minRating, setMinRating] = useState(null);

  const [selectedRestaurantId, setSelectedRestaurantId] = useState(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [menuError, setMenuError] = useState('');

  const restaurantsQuery = useQuery({
    queryKey: [
      'restaurants',
      user?.city,
      cuisine,
      searchText,
      openOnly,
      vegOnly,
      jainOnly,
      maxEta,
      maxPrice,
      minRating,
    ],
    queryFn: () =>
      commerceApi.listRestaurants({
        city: user?.city,
        cuisine,
        q: searchText,
        open_only: openOnly,
        veg: vegOnly,
        jain: jainOnly,
        max_eta: maxEta,
        max_price: maxPrice,
        min_rating: minRating,
        limit: 24,
      }),
    enabled: Boolean(user),
  });

  const menuQuery = useQuery({
    queryKey: ['menu', selectedRestaurantId],
    queryFn: () => commerceApi.getMenu(selectedRestaurantId),
    enabled: Boolean(selectedRestaurantId),
  });

  const addMutation = useMutation({
    mutationFn: ({ dishId, replaceCart }) => commerceApi.addToCart(dishId, 1, replaceCart),
    onSuccess: () => {
      setMenuError('');
      queryClient.invalidateQueries({ queryKey: ['cart'] });
    },
    onError: (err, variables) => {
      if (err.status === 409 && !variables.replaceCart) {
        if (window.confirm('Your cart has items from another restaurant. Replace cart with this dish?')) {
          addMutation.mutate({ dishId: variables.dishId, replaceCart: true });
        }
        return;
      }
      setMenuError(err.message);
    },
  });

  const profileMutation = useMutation({
    mutationFn: authApi.updateProfile,
    onSuccess: (updated) => {
      updateStoredUser(updated);
      queryClient.setQueryData(['me'], updated);
      queryClient.invalidateQueries({ queryKey: ['restaurants'] });
      setProfileOpen(false);
    },
  });

  const [editCity, setEditCity] = useState(user?.city || 'Bengaluru');
  const [editAddress, setEditAddress] = useState(user?.address || '');
  const [editDiet, setEditDiet] = useState(user?.diet || 'veg');
  const [editAllergens, setEditAllergens] = useState(user?.allergens || []);
  const [editBudget, setEditBudget] = useState(user?.default_budget || 500);

  function openProfileDrawer() {
    setEditCity(user?.city || 'Bengaluru');
    setEditAddress(user?.address || '');
    setEditDiet(user?.diet || 'veg');
    setEditAllergens(user?.allergens || []);
    setEditBudget(user?.default_budget || 500);
    setProfileOpen(true);
  }

  function handleLogout() {
    clearAuthSession();
    queryClient.clear();
    navigate('/login', { replace: true });
  }

  function applyQuickFilter(patch) {
    if (patch.cuisine !== undefined) setCuisine(patch.cuisine);
    if (patch.veg !== undefined) setVegOnly(patch.veg);
    if (patch.jain !== undefined) setJainOnly(patch.jain);
    if (patch.maxEta !== undefined) setMaxEta(patch.maxEta);
    if (patch.maxPrice !== undefined) setMaxPrice(patch.maxPrice);
  }

  const restaurants = restaurantsQuery.data || [];
  const userAllergens = new Set((user?.allergens || []).map((a) => a.toLowerCase()));

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-mark">
            <span className="brand-dot">T</span>
            <span>Twiggy Genie</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="pill" onClick={openProfileDrawer}>
              <span>👤 Profile</span>
            </button>

            <button type="button" className="btn btn-secondary" onClick={handleLogout}>
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="workspace-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <section className="hero-banner animate-fade-up">
            <div className="hero-banner-content">
              <p
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '11.5px',
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  color: '#ffb49d',
                  marginBottom: '6px',
                }}
              >
                {user?.city || 'Bengaluru'} • Curated Kitchens
              </p>
              <h1 style={{ fontSize: 'clamp(28px, 3vw, 38px)', lineHeight: 1.1, marginBottom: '8px' }}>
                What are we eating today{user?.full_name ? `, ${user.full_name.split(' ')[0]}` : ''}?
              </h1>
              <p style={{ color: 'rgba(255,255,255,0.84)', fontSize: '14px' }}>
                Real-time ETAs calculated from kitchen prep + distance to your address.
              </p>
            </div>
          </section>

          <div className="cuisine-strip">
            {CUISINES.map((item) => (
              <button
                key={item.label}
                type="button"
                className={`cuisine-chip ${cuisine === item.value ? 'active' : ''}`}
                onClick={() => setCuisine(item.value)}
              >
                <img src={item.img} alt={item.label} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="search"
              className="input"
              style={{ flex: '1 1 220px', maxWidth: '300px' }}
              placeholder="Search kitchens or cuisines..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
            <button
              type="button"
              className={`pill cardamom ${openOnly ? 'active' : ''}`}
              onClick={() => setOpenOnly((v) => !v)}
            >
              Open Now
            </button>
            <button
              type="button"
              className={`pill cardamom ${vegOnly ? 'active' : ''}`}
              onClick={() => setVegOnly((v) => !v)}
            >
              Pure Veg
            </button>
            <button
              type="button"
              className={`pill cardamom ${jainOnly ? 'active' : ''}`}
              onClick={() => setJainOnly((v) => !v)}
            >
              Jain Friendly
            </button>
            <button
              type="button"
              className={`pill ember ${maxEta === 30 ? 'active' : ''}`}
              onClick={() => setMaxEta((v) => (v === 30 ? null : 30))}
            >
              Under 30m
            </button>
            <button
              type="button"
              className={`pill ${minRating === 4.5 ? 'active' : ''}`}
              onClick={() => setMinRating((v) => (v === 4.5 ? null : 4.5))}
            >
              4.5★+
            </button>
          </div>

          {restaurantsQuery.isLoading ? (
            <p style={{ color: 'var(--ink-muted)' }}>Finding kitchens in {user?.city}...</p>
          ) : restaurants.length === 0 ? (
            <div className="panel" style={{ textAlign: 'center', padding: '32px' }}>
              <p style={{ fontWeight: 600, marginBottom: '6px' }}>No kitchens match those filters.</p>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setCuisine('');
                  setSearchText('');
                  setVegOnly(false);
                  setJainOnly(false);
                  setMaxEta(null);
                  setMaxPrice(null);
                  setMinRating(null);
                }}
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="restaurant-grid">
              {restaurants.map((rest) => (
                <button
                  key={rest.id}
                  type="button"
                  className={`restaurant-card ${!rest.is_open ? 'closed' : ''}`}
                  onClick={() => {
                    setMenuError('');
                    setSelectedRestaurantId(rest.id);
                  }}
                >
                  <div className="restaurant-cover">
                    <img src={getCuisineImage(rest.cuisine)} alt={rest.name} />
                    <span className="rating-pill">★ {rest.rating.toFixed(1)}</span>
                    <span className="eta-pill">
                      {rest.is_open ? `${rest.eta_minutes}m • ${rest.distance_km} km` : 'Closed'}
                    </span>
                  </div>
                  <div style={{ padding: '16px 18px' }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '6px',
                      }}
                    >
                      <h3 style={{ fontSize: '19px' }}>{rest.name}</h3>
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          color: 'var(--ink-muted)',
                        }}
                      >
                        {'₹'.repeat(rest.price_band)}
                      </span>
                    </div>
                    <p style={{ fontSize: '13.5px', color: 'var(--ink-muted)' }}>
                      {rest.cuisine} • {rest.open_hours}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <aside className="side-rail">
          <ChatPane user={user} onApplyQuickFilter={applyQuickFilter} />
          <CartPanel />
        </aside>
      </main>

      {selectedRestaurantId && (
        <div className="backdrop" onClick={() => setSelectedRestaurantId(null)}>
          <div className="drawer animate-fade-up" onClick={(e) => e.stopPropagation()}>
            {menuQuery.isLoading ? (
              <p>Loading menu...</p>
            ) : menuQuery.data ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
                  <div>
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '11.5px',
                        color: 'var(--ember)',
                        fontWeight: 700,
                      }}
                    >
                      {menuQuery.data.restaurant.id} • {menuQuery.data.restaurant.cuisine}
                    </span>
                    <h2 style={{ fontSize: '28px', marginTop: '2px' }}>
                      {menuQuery.data.restaurant.name}
                    </h2>
                    <p style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
                      ★ {menuQuery.data.restaurant.rating.toFixed(1)} •{' '}
                      {menuQuery.data.restaurant.eta_minutes} min ETA •{' '}
                      {menuQuery.data.restaurant.open_hours}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setSelectedRestaurantId(null)}
                  >
                    Close
                  </button>
                </div>

                {!menuQuery.data.restaurant.is_open && (
                  <div
                    style={{
                      background: '#2b2421',
                      color: '#fff',
                      padding: '10px 14px',
                      borderRadius: '12px',
                      fontSize: '13px',
                      fontWeight: 600,
                    }}
                  >
                    This restaurant is currently closed and cannot take orders.
                  </div>
                )}

                {menuError && (
                  <div
                    style={{
                      background: 'var(--crimson-soft)',
                      color: 'var(--crimson)',
                      padding: '10px 14px',
                      borderRadius: '12px',
                      fontSize: '13px',
                      fontWeight: 600,
                    }}
                  >
                    {menuError}
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {menuQuery.data.dishes.map((dish) => {
                    const hasAllergen = dish.allergens.some((a) =>
                      userAllergens.has(a.toLowerCase())
                    );
                    return (
                      <div
                        key={dish.id}
                        className="panel"
                        style={{
                          padding: '14px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '12px',
                          borderColor: hasAllergen ? 'var(--crimson)' : 'var(--border)',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span className={`badge badge-${dish.veg_type}`}>
                              {dish.veg_type.toUpperCase()}
                            </span>
                            {dish.jain_friendly && (
                              <span className="badge badge-veg">JAIN</span>
                            )}
                            {hasAllergen && (
                              <span className="badge badge-nonveg">⚠ ALLERGEN MATCH</span>
                            )}
                          </div>
                          <p style={{ fontWeight: 700, fontSize: '15px', marginTop: '6px' }}>
                            {dish.name}
                          </p>
                          <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                            <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                              ₹{dish.price}
                            </span>{' '}
                            • {dish.eta_minutes}m ETA • Spice {dish.spice_level}/5
                            {dish.allergens.length > 0 && ` • Contains: ${dish.allergens.join(', ')}`}
                          </p>
                        </div>

                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={!menuQuery.data.restaurant.is_open || addMutation.isPending}
                          onClick={() =>
                            addMutation.mutate({ dishId: dish.id, replaceCart: false })
                          }
                        >
                          + Add
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {profileOpen && (
        <div className="backdrop" onClick={() => setProfileOpen(false)}>
          <div className="drawer animate-fade-up" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
              <h2 style={{ fontSize: '26px' }}>Profile</h2>
              <button type="button" className="btn btn-secondary" onClick={() => setProfileOpen(false)}>
                Close
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                profileMutation.mutate({
                  city: editCity,
                  address: editAddress,
                  diet: editDiet,
                  allergens: editAllergens,
                  default_budget: Number(editBudget),
                });
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <div>
                <label className="field-label" htmlFor="prof-city">
                  City
                </label>
                <select
                  id="prof-city"
                  className="input"
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="field-label" htmlFor="prof-address">
                  Delivery Address
                </label>
                <input
                  id="prof-address"
                  type="text"
                  className="input"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                />
              </div>

              <div>
                <span className="field-label">Diet</span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {['veg', 'non-veg', 'jain'].map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={`pill cardamom ${editDiet === d ? 'active' : ''}`}
                      onClick={() => setEditDiet(d)}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="field-label">Blocked Allergens</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {ALLERGENS.map((a) => (
                    <button
                      key={a}
                      type="button"
                      className={`pill ember ${editAllergens.includes(a) ? 'active' : ''}`}
                      onClick={() =>
                        setEditAllergens((prev) =>
                          prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
                        )
                      }
                    >
                      {editAllergens.includes(a) ? `✕ ${a}` : `+ ${a}`}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="field-label">Default Budget</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                    ₹{editBudget}
                  </span>
                </div>
                <input
                  type="range"
                  min={150}
                  max={3000}
                  step={50}
                  value={editBudget}
                  onChange={(e) => setEditBudget(Number(e.target.value))}
                  style={{ width: '100%', accentColor: 'var(--ember)' }}
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={profileMutation.isPending}
              >
                {profileMutation.isPending ? 'Saving...' : 'Save Preferences'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
