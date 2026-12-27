// Fetch wrapper with bearer token and auth persistence

const TOKEN_KEY = 'twiggy_token';
const USER_KEY = 'twiggy_user';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser() {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveAuthSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function updateStoredUser(user) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuthSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem('twiggy_query_cache_v1');
}

export class ApiError extends Error {
  constructor(message, status, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export async function apiFetch(path, options = {}) {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    if (response.status === 401) {
      clearAuthSession();
    }
    const detail = data?.detail;
    const message = Array.isArray(detail)
      ? detail.map((d) => d.msg || JSON.stringify(d)).join(', ')
      : detail || `Request failed (${response.status})`;
    throw new ApiError(message, response.status, data);
  }

  return data;
}

export const authApi = {
  signup: (payload) =>
    apiFetch('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload) =>
    apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  me: () => apiFetch('/api/auth/me'),
  updateProfile: (payload) =>
    apiFetch('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  requestMcpOtp: (email) =>
    apiFetch('/api/auth/mcp-otp/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  verifyMcpOtp: (email, otp) =>
    apiFetch('/api/auth/mcp-otp/verify', {
      method: 'POST',
      body: JSON.stringify({ email, otp }),
    }),
  listMcpTokens: () => apiFetch('/api/auth/mcp-tokens'),
  revokeMcpToken: (tokenId) =>
    apiFetch(`/api/auth/mcp-tokens/${encodeURIComponent(tokenId)}`, {
      method: 'DELETE',
    }),
};

export const commerceApi = {
  listRestaurants: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== false) {
        qs.set(k, String(v));
      }
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch(`/api/restaurants${suffix}`);
  },
  getMenu: (restaurantId, params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== false) {
        qs.set(k, String(v));
      }
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu${suffix}`);
  },
  listCarts: () => apiFetch('/api/carts'),
  getCart: (restaurantId = null) =>
    apiFetch(
      restaurantId
        ? `/api/cart?restaurant_id=${encodeURIComponent(restaurantId)}`
        : '/api/cart'
    ),
  addToCart: (dishId, quantity = 1, replaceCart = false) =>
    apiFetch('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({
        dish_id: dishId,
        quantity,
        replace_cart: replaceCart,
      }),
    }),
  updateCartItem: (dishId, quantity) =>
    apiFetch(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),
  clearCart: (restaurantId = null) =>
    apiFetch(
      restaurantId
        ? `/api/cart?restaurant_id=${encodeURIComponent(restaurantId)}`
        : '/api/cart',
      { method: 'DELETE' }
    ),
  previewOrder: (deliveryAddress = null, restaurantId = null) =>
    apiFetch('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({
        ...(deliveryAddress ? { delivery_address: deliveryAddress } : {}),
        ...(restaurantId ? { restaurant_id: restaurantId } : {}),
      }),
    }),
  placeOrder: (confirmationId, deliveryAddress = null, highValueConfirmed = false) =>
    apiFetch('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        confirmation_id: confirmationId,
        high_value_confirmed: highValueConfirmed,
        ...(deliveryAddress ? { delivery_address: deliveryAddress } : {}),
      }),
    }),
  listOrders: () => apiFetch('/api/orders'),
  getOrder: (orderId) => apiFetch(`/api/orders/${encodeURIComponent(orderId)}`),
};
