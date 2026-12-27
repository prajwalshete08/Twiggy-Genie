import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  authApi,
  clearAuthSession,
  commerceApi,
  getStoredUser,
  updateStoredUser,
} from '../lib/api';

const CartPanel = lazy(() => import('../components/CartPanel'));
const ChatPane = lazy(() => import('../components/ChatPane'));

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
  const [limit, setLimit] = useState(12);

  const [selectedRestaurantId, setSelectedRestaurantId] = useState(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [menuError, setMenuError] = useState('');

  const [mcpOtpSentInfo, setMcpOtpSentInfo] = useState(null);
  const [mcpOtpCode, setMcpOtpCode] = useState('');
  const [mcpToken, setMcpToken] = useState('');
  const [mcpError, setMcpError] = useState('');
  const [mcpCopied, setMcpCopied] = useState(false);

  const mcpTokensQuery = useQuery({
    queryKey: ['mcp-tokens'],
    queryFn: authApi.listMcpTokens,
    enabled: Boolean(user && profileOpen),
  });

  const revokeMcpTokenMutation = useMutation({
    mutationFn: (tokenId) => authApi.revokeMcpToken(tokenId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['mcp-tokens'] });
    },
  });

  const requestMcpOtpMutation = useMutation({
    mutationFn: () => authApi.requestMcpOtp(user?.email),
    onMutate: () => {
      setMcpError('');
      setMcpToken('');
      setMcpCopied(false);
    },
    onSuccess: (data) => {
      setMcpOtpSentInfo(data);
    },
    onError: (err) => setMcpError(err.message),
  });

  const verifyMcpOtpMutation = useMutation({
    mutationFn: () => authApi.verifyMcpOtp(user?.email, mcpOtpCode),
    onMutate: () => {
      setMcpError('');
      setMcpCopied(false);
    },
    onSuccess: (data) => {
      setMcpToken(data.access_token);
      setMcpOtpCode('');
      queryClient.invalidateQueries({ queryKey: ['mcp-tokens'] });
    },
    onError: (err) => setMcpError(err.message),
  });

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
      limit,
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
        limit,
      }),
    placeholderData: keepPreviousData,
    enabled: Boolean(user),
  });

  const cartsQuery = useQuery({
    queryKey: ['carts'],
    queryFn: commerceApi.listCarts,
    enabled: Boolean(user),
  });

  const ordersQuery = useQuery({
    queryKey: ['orders'],
    queryFn: commerceApi.listOrders,
    enabled: Boolean(user && profileOpen),
    refetchInterval: (query) => {
      const orders = query.state.data || [];
      const hasActive = orders.some(
        (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
      );
      return hasActive ? 2500 : false;
    },
  });

  const menuQuery = useQuery({
    queryKey: ['menu', selectedRestaurantId],
    queryFn: () => commerceApi.getMenu(selectedRestaurantId),
    enabled: Boolean(selectedRestaurantId),
  });

  const addMutation = useMutation({
    mutationFn: ({ dish, replaceCart }) => commerceApi.addToCart(dish.id, 1, replaceCart),
    onMutate: async ({ dish, restaurant, replaceCart }) => {
      setMenuError('');
      await queryClient.cancelQueries({ queryKey: ['carts'] });
      const previousCarts = queryClient.getQueryData(['carts']);
      if (Array.isArray(previousCarts)) {
        const existingCart = previousCarts.find((c) => c.restaurant_id === restaurant.id);
        const baseItems = existingCart && !replaceCart ? existingCart.items : [];
        const existingItem = baseItems.find((i) => i.dish_id === dish.id);
        const nextItems = existingItem
          ? baseItems.map((i) =>
              i.dish_id === dish.id
                ? {
                    ...i,
                    quantity: i.quantity + 1,
                    line_total: (i.quantity + 1) * i.unit_price,
                  }
                : i
            )
          : [
              ...baseItems,
              {
                dish_id: dish.id,
                dish_name: dish.name,
                veg_type: dish.veg_type,
                jain_friendly: dish.jain_friendly,
                allergens: dish.allergens,
                unit_price: dish.price,
                quantity: 1,
                line_total: dish.price,
                prep_minutes: dish.prep_minutes,
              },
            ];
        const nextCart = {
          id: existingCart?.id || `temp-${restaurant.id}`,
          restaurant_id: restaurant.id,
          restaurant_name: restaurant.name,
          is_open: restaurant.is_open,
          items: nextItems,
          total_amount: nextItems.reduce((sum, i) => sum + i.line_total, 0),
          eta_minutes: dish.eta_minutes || existingCart?.eta_minutes || 20,
        };
        const nextCarts = existingCart
          ? previousCarts.map((c) => (c.restaurant_id === restaurant.id ? nextCart : c))
          : [nextCart, ...previousCarts];
        queryClient.setQueryData(['carts'], nextCarts);
      }
      return { previousCarts };
    },
    onSuccess: () => {
      setMenuError('');
      queryClient.invalidateQueries({ queryKey: ['carts'] });
    },
    onError: (err, _variables, context) => {
      if (context?.previousCarts) {
        queryClient.setQueryData(['carts'], context.previousCarts);
      }
      setMenuError(err.message);
    },
  });

  const updateCartQtyMutation = useMutation({
    mutationFn: ({ dishId, quantity }) => commerceApi.updateCartItem(dishId, quantity),
    onMutate: async ({ dishId, quantity }) => {
      setMenuError('');
      await queryClient.cancelQueries({ queryKey: ['carts'] });
      const previousCarts = queryClient.getQueryData(['carts']);
      if (Array.isArray(previousCarts)) {
        const nextCarts = previousCarts
          .map((cart) => {
            if (!cart.items.some((i) => i.dish_id === dishId)) return cart;
            const nextItems =
              quantity <= 0
                ? cart.items.filter((i) => i.dish_id !== dishId)
                : cart.items.map((i) =>
                    i.dish_id === dishId
                      ? { ...i, quantity, line_total: i.unit_price * quantity }
                      : i
                  );
            return {
              ...cart,
              items: nextItems,
              total_amount: nextItems.reduce((sum, i) => sum + i.line_total, 0),
            };
          })
          .filter((cart) => cart.items.length > 0);
        queryClient.setQueryData(['carts'], nextCarts);
      }
      return { previousCarts };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['carts'] });
    },
    onError: (err, _vars, context) => {
      if (context?.previousCarts) {
        queryClient.setQueryData(['carts'], context.previousCarts);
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
      setEditProfileOpen(false);
    },
  });

  const [editCity, setEditCity] = useState(user?.city || 'Bengaluru');
  const [editAddress, setEditAddress] = useState(user?.address || '');
  const [editDiet, setEditDiet] = useState(user?.diet || 'veg');
  const [editAllergens, setEditAllergens] = useState(user?.allergens || []);
  const [editBudget, setEditBudget] = useState(user?.default_budget || 500);

  function openEditProfileCard() {
    setEditCity(user?.city || 'Bengaluru');
    setEditAddress(user?.address || '');
    setEditDiet(user?.diet || 'veg');
    setEditAllergens(user?.allergens || []);
    setEditBudget(user?.default_budget || 500);
    setEditProfileOpen(true);
  }

  function openProfileDrawer() {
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
  const cartQtyByDish = new Map();
  (cartsQuery.data || []).forEach((cart) => {
    (cart.items || []).forEach((item) => {
      cartQtyByDish.set(item.dish_id, item.quantity);
    });
  });

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-mark">
            <span className="brand-dot">T</span>
            <span>Twiggy Genie</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="pill cardamom"
              onClick={() => navigate('/connect-claude')}
            >
              <span>⚡ Connect Claude</span>
            </button>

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
          {selectedRestaurantId ? (
            <section className="panel animate-fade-up" style={{ borderColor: 'var(--border-strong)' }}>
              <div style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: '14px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setSelectedRestaurantId(null)}
                >
                  ← Back to Kitchens
                </button>
              </div>

              {menuQuery.isLoading ? (
                <p style={{ color: 'var(--ink-muted)' }}>Loading menu...</p>
              ) : menuQuery.data ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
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
                    <h2 style={{ fontSize: '26px', marginTop: '2px' }}>
                      {menuQuery.data.restaurant.name}
                    </h2>
                    <p style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
                      ★ {menuQuery.data.restaurant.rating.toFixed(1)} •{' '}
                      {menuQuery.data.restaurant.eta_minutes} min ETA •{' '}
                      {menuQuery.data.restaurant.open_hours}
                    </p>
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

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
                      gap: '12px',
                    }}
                  >
                    {menuQuery.data.dishes.map((dish) => {
                      const hasAllergen = dish.allergens.some((a) =>
                        userAllergens.has(a.toLowerCase())
                      );
                      const qty = cartQtyByDish.get(dish.id) || 0;
                      return (
                        <div
                          key={dish.id}
                          style={{
                            border: `1px solid ${hasAllergen ? 'var(--crimson)' : 'var(--border)'}`,
                            borderRadius: '14px',
                            padding: '14px',
                            background: 'var(--bg)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '12px',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                flexWrap: 'wrap',
                              }}
                            >
                              <span className={`badge badge-${dish.veg_type}`}>
                                {dish.veg_type.toUpperCase()}
                              </span>
                              {dish.jain_friendly && (
                                <span className="badge badge-veg">JAIN</span>
                              )}
                              {hasAllergen && (
                                <span className="badge badge-nonveg">⚠ ALLERGEN</span>
                              )}
                            </div>
                            <p style={{ fontWeight: 700, fontSize: '15px', marginTop: '6px' }}>
                              {dish.name}
                            </p>
                            <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                                ₹{dish.price}
                              </span>{' '}
                              • {dish.eta_minutes}m • Spice {dish.spice_level}/5
                              {dish.allergens.length > 0 && ` • ${dish.allergens.join(', ')}`}
                            </p>
                          </div>

                          {qty > 0 ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '5px 11px', fontSize: '14px' }}
                                onClick={() =>
                                  updateCartQtyMutation.mutate({
                                    dishId: dish.id,
                                    quantity: qty - 1,
                                  })
                                }
                              >
                                −
                              </button>
                              <span
                                style={{
                                  fontFamily: 'var(--font-mono)',
                                  fontWeight: 700,
                                  minWidth: '18px',
                                  textAlign: 'center',
                                }}
                              >
                                {qty}
                              </span>
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ padding: '5px 11px', fontSize: '14px' }}
                                onClick={() =>
                                  updateCartQtyMutation.mutate({
                                    dishId: dish.id,
                                    quantity: qty + 1,
                                  })
                                }
                              >
                                +
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={!menuQuery.data.restaurant.is_open}
                              onClick={() =>
                                addMutation.mutate({
                                  dish,
                                  restaurant: menuQuery.data.restaurant,
                                  replaceCart: false,
                                })
                              }
                            >
                              + Add
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </section>
          ) : (
            <>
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
                    <img src={item.img} alt={item.label} loading="lazy" decoding="async" />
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
                      onMouseEnter={() =>
                        queryClient.prefetchQuery({
                          queryKey: ['menu', rest.id],
                          queryFn: () => commerceApi.getMenu(rest.id),
                        })
                      }
                      onClick={() => {
                        setMenuError('');
                        setSelectedRestaurantId(rest.id);
                      }}
                    >
                      <div className="restaurant-cover">
                        <img
                          src={getCuisineImage(rest.cuisine)}
                          alt={rest.name}
                          loading="lazy"
                          decoding="async"
                        />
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

              {restaurants.length >= limit && limit < 48 && (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: '4px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setLimit((prev) => prev + 12)}
                    disabled={restaurantsQuery.isFetching}
                  >
                    {restaurantsQuery.isFetching ? 'Loading more...' : 'Load More Kitchens'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <aside className="side-rail">
          <Suspense fallback={<div className="panel">Loading cart...</div>}>
            <CartPanel />
          </Suspense>
          <Suspense fallback={<div className="panel">Loading assistant...</div>}>
            <ChatPane user={user} onApplyQuickFilter={applyQuickFilter} />
          </Suspense>
        </aside>
      </main>

      {profileOpen && (
        <div className="backdrop" onClick={() => setProfileOpen(false)}>
          <div className="drawer animate-fade-up" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
              <h2 style={{ fontSize: '26px' }}>Profile</h2>
              <button type="button" className="btn btn-secondary" onClick={() => setProfileOpen(false)}>
                Close
              </button>
            </div>

            <div
              style={{
                border: '1px solid var(--border)',
                borderRadius: '14px',
                padding: '14px',
                background: 'var(--bg)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div>
                  <p style={{ fontWeight: 700, fontSize: '16px' }}>
                    {user?.full_name || 'Twiggy Member'}
                  </p>
                  <p style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>{user?.email}</p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '6px 12px', fontSize: '12.5px' }}
                  onClick={openEditProfileCard}
                >
                  Edit Profile
                </button>
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--ink-muted)', display: 'grid', gap: '4px', marginTop: '4px' }}>
                <span><strong>City:</strong> {user?.city || 'Bengaluru'}</span>
                <span><strong>Address:</strong> {user?.address || 'Not set'}</span>
                <span><strong>Diet:</strong> {user?.diet || 'veg'}</span>
                <span>
                  <strong>Allergens:</strong>{' '}
                  {user?.allergens?.length ? user.allergens.join(', ') : 'None'}
                </span>
                <span><strong>Default Budget:</strong> ₹{user?.default_budget || 500}</span>
              </div>
            </div>

            <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '20px 0' }} />

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <h3 style={{ fontSize: '18px' }}>Previous Orders</h3>
              {ordersQuery.isLoading ? (
                <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>Loading orders...</p>
              ) : !ordersQuery.data?.length ? (
                <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                  No orders placed yet.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {ordersQuery.data.map((ord) => (
                    <div
                      key={ord.id}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: '12px',
                        padding: '12px',
                        background: 'var(--bg)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <strong style={{ fontSize: '13.5px' }}>{ord.restaurant_name}</strong>
                        <span className="pill active" style={{ fontSize: '10.5px', padding: '2px 8px' }}>
                          {ord.status.replaceAll('_', ' ')}
                        </span>
                      </div>
                      <p style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        {ord.items.map((it) => `${it.quantity}× ${it.dish_name}`).join(', ')}
                      </p>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--ink-muted)' }}>
                        <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--ink)' }}>
                          ₹{ord.total_amount}
                        </span>
                        <span>{new Date(ord.created_at).toLocaleString()}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '20px 0' }} />

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div>
                <h3 style={{ fontSize: '18px' }}>Connect to Claude / MCP</h3>
                <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                  Verify your Gmail ({user?.email}) with a 6-digit OTP to mint a Bearer token for
                  Claude, Cursor, or MCP Inspector.
                </p>
              </div>

              {mcpError && (
                <div
                  style={{
                    background: 'var(--crimson-soft)',
                    color: 'var(--crimson)',
                    padding: '8px 12px',
                    borderRadius: '10px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                  }}
                >
                  {mcpError}
                </div>
              )}

              <button
                type="button"
                className="btn btn-secondary"
                disabled={!user?.email || requestMcpOtpMutation.isPending}
                onClick={() => requestMcpOtpMutation.mutate()}
              >
                {requestMcpOtpMutation.isPending ? 'Sending OTP...' : 'Send Gmail OTP'}
              </button>

              {mcpOtpSentInfo && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <p style={{ fontSize: '12px', color: 'var(--cardamom)', fontWeight: 600 }}>
                    {mcpOtpSentInfo.message}
                    {mcpOtpSentInfo.dev_otp ? ` (Dev OTP: ${mcpOtpSentInfo.dev_otp})` : ''}
                  </p>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="input"
                      placeholder="Enter 6-digit OTP"
                      maxLength={6}
                      value={mcpOtpCode}
                      onChange={(e) => setMcpOtpCode(e.target.value)}
                      style={{ fontFamily: 'var(--font-mono)', letterSpacing: '0.15em' }}
                    />
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={mcpOtpCode.trim().length !== 6 || verifyMcpOtpMutation.isPending}
                      onClick={() => verifyMcpOtpMutation.mutate()}
                    >
                      {verifyMcpOtpMutation.isPending ? 'Verifying...' : 'Verify'}
                    </button>
                  </div>
                </div>
              )}

              {mcpToken && (
                <div
                  style={{
                    background: 'var(--bg)',
                    border: '1px solid var(--border-strong)',
                    borderRadius: '12px',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--cardamom)' }}>
                    ✓ MCP Bearer Token Ready
                  </span>
                  <code
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: '11px',
                      wordBreak: 'break-all',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    {mcpToken}
                  </code>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        navigator.clipboard?.writeText(mcpToken);
                        setMcpCopied('token');
                      }}
                    >
                      {mcpCopied === 'token' ? 'Copied Token ✓' : 'Copy Token'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        navigator.clipboard?.writeText(
                          `http://127.0.0.1:8000/mcp?token=${mcpToken}`
                        );
                        setMcpCopied('url');
                      }}
                    >
                      {mcpCopied === 'url' ? 'Copied Connector URL ✓' : 'Copy Connector URL'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        const cfg = JSON.stringify(
                          {
                            mcpServers: {
                              'twiggy-genie': {
                                command:
                                  'D:\\Projects\\Twiggy-Genie\\backend\\.venv\\Scripts\\python.exe',
                                args: ['D:\\Projects\\Twiggy-Genie\\backend\\app\\mcp_server.py'],
                                cwd: 'D:\\Projects\\Twiggy-Genie\\backend',
                                env: {
                                  PYTHONPATH: 'D:\\Projects\\Twiggy-Genie\\backend',
                                  TWIGGY_AUTH_TOKEN: mcpToken,
                                },
                              },
                            },
                          },
                          null,
                          2
                        );
                        navigator.clipboard?.writeText(cfg);
                        setMcpCopied('json');
                      }}
                    >
                      {mcpCopied === 'json' ? 'Copied Claude JSON ✓' : 'Copy Claude JSON'}
                    </button>
                  </div>
                  <p style={{ fontSize: '11.5px', color: 'var(--ink-muted)', lineHeight: 1.4 }}>
                    For <strong>Claude Desktop</strong>, paste the JSON into{' '}
                    <code>%APPDATA%\Claude\claude_desktop_config.json</code> and restart Claude.
                    For <strong>Claude.ai / HTTP Connectors</strong>, use the Connector URL (tunnel
                    port <code>8000</code> with <code>cloudflared</code>/<code>ngrok</code> for
                    cloud access).
                  </p>
                </div>
              )}

              {mcpTokensQuery.data?.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
                  <span className="field-label">Issued MCP Tokens</span>
                  {mcpTokensQuery.data.map((tok) => {
                    const isRevoked = Boolean(tok.revoked_at);
                    return (
                      <div
                        key={tok.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '8px 10px',
                          borderRadius: '10px',
                          border: '1px solid var(--border)',
                          background: 'var(--bg)',
                          fontSize: '12px',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <p style={{ fontWeight: 600 }}>{tok.label}</p>
                          <p style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>
                            {isRevoked
                              ? 'Revoked'
                              : `Expires ${new Date(tok.expires_at).toLocaleDateString()}`}
                          </p>
                        </div>
                        {!isRevoked && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            style={{ padding: '4px 10px', fontSize: '11.5px', color: 'var(--crimson)' }}
                            disabled={revokeMcpTokenMutation.isPending}
                            onClick={() => revokeMcpTokenMutation.mutate(tok.id)}
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {editProfileOpen && (
        <div className="backdrop" style={{ zIndex: 70 }} onClick={() => setEditProfileOpen(false)}>
          <div className="modal animate-fade-up" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '24px' }}>Edit Profile</h3>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setEditProfileOpen(false)}
              >
                Cancel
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
