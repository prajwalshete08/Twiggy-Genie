import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { commerceApi } from '../lib/api';

export default function CartPanel() {
  const queryClient = useQueryClient();
  const [preview, setPreview] = useState(null);
  const [actionError, setActionError] = useState('');

  const cartsQuery = useQuery({
    queryKey: ['carts'],
    queryFn: commerceApi.listCarts,
  });

  const updateMutation = useMutation({
    mutationFn: ({ dishId, quantity }) => commerceApi.updateCartItem(dishId, quantity),
    onMutate: async ({ dishId, quantity }) => {
      setPreview(null);
      setActionError('');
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
      setActionError(err.message);
    },
  });

  const clearMutation = useMutation({
    mutationFn: (restaurantId) => commerceApi.clearCart(restaurantId),
    onMutate: async (restaurantId) => {
      setPreview(null);
      setActionError('');
      await queryClient.cancelQueries({ queryKey: ['carts'] });
      const previousCarts = queryClient.getQueryData(['carts']);
      if (Array.isArray(previousCarts)) {
        queryClient.setQueryData(
          ['carts'],
          restaurantId
            ? previousCarts.filter((c) => c.restaurant_id !== restaurantId)
            : []
        );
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
      setActionError(err.message);
    },
  });

  const previewMutation = useMutation({
    mutationFn: (restaurantId) => commerceApi.previewOrder(null, restaurantId),
    onSuccess: (data) => {
      setActionError('');
      setPreview(data);
    },
    onError: (err) => setActionError(err.message),
  });

  const placeMutation = useMutation({
    mutationFn: (confirmationId) =>
      commerceApi.placeOrder(
        confirmationId,
        null,
        Boolean(preview?.requires_high_value_confirm)
      ),
    onSuccess: () => {
      setPreview(null);
      setActionError('');
      queryClient.invalidateQueries({ queryKey: ['carts'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => setActionError(err.message),
  });

  const carts = cartsQuery.data || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <section className="panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '12px',
          }}
        >
          <div>
            <h3 style={{ fontSize: '19px' }}>Your Carts</h3>
            <p style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
              Separate cart per restaurant
            </p>
          </div>
          {carts.length > 1 && (
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '6px 10px', fontSize: '12px' }}
              onClick={() => clearMutation.mutate(null)}
              disabled={clearMutation.isPending}
            >
              Clear All
            </button>
          )}
        </div>

        {actionError && (
          <div
            style={{
              background: 'var(--crimson-soft)',
              color: 'var(--crimson)',
              padding: '8px 12px',
              borderRadius: '10px',
              fontSize: '12.5px',
              fontWeight: 600,
              marginBottom: '10px',
            }}
          >
            {actionError}
          </div>
        )}

        {cartsQuery.isLoading ? (
          <p style={{ fontSize: '13.5px', color: 'var(--ink-muted)' }}>Loading carts...</p>
        ) : carts.length === 0 ? (
          <p style={{ fontSize: '13.5px', color: 'var(--ink-muted)' }}>
            Your cart is empty. Pick dishes from any kitchen or ask Genie to build an order.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {carts.map((cart) => (
              <div
                key={cart.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: '14px',
                  padding: '12px',
                  background: 'var(--bg)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <div>
                    <p style={{ fontWeight: 700, fontSize: '14.5px' }}>{cart.restaurant_name}</p>
                    {cart.eta_minutes && (
                      <p style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                        ~{cart.eta_minutes} min ETA
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: '4px 8px', fontSize: '11.5px' }}
                    onClick={() => clearMutation.mutate(cart.restaurant_id)}
                    disabled={clearMutation.isPending}
                  >
                    Clear
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {cart.items.map((item) => (
                    <div
                      key={item.dish_id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        paddingBottom: '8px',
                        borderBottom: '1px solid var(--border)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <p style={{ fontWeight: 600, fontSize: '13.5px' }}>{item.dish_name}</p>
                        <p style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                          ₹{item.unit_price} × {item.quantity} = ₹{item.line_total}
                        </p>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '4px 10px', fontSize: '13px' }}
                          onClick={() =>
                            updateMutation.mutate({
                              dishId: item.dish_id,
                              quantity: item.quantity - 1,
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
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '4px 10px', fontSize: '13px' }}
                          onClick={() =>
                            updateMutation.mutate({
                              dishId: item.dish_id,
                              quantity: item.quantity + 1,
                            })
                          }
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontWeight: 700,
                    fontSize: '14px',
                  }}
                >
                  <span>Subtotal</span>
                  <span style={{ fontFamily: 'var(--font-mono)' }}>₹{cart.total_amount}</span>
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                  onClick={() => previewMutation.mutate(cart.restaurant_id)}
                  disabled={previewMutation.isPending}
                >
                  {previewMutation.isPending ? 'Generating Preview...' : 'Preview & Order'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {preview && (
        <div className="backdrop" onClick={() => setPreview(null)}>
          <div className="modal animate-fade-up" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: '24px', marginBottom: '6px' }}>Confirm Your Order</h3>
            <p style={{ fontSize: '13.5px', color: 'var(--ink-muted)', marginBottom: '14px' }}>
              {preview.restaurant_name} • ETA ~{preview.eta_minutes} mins
            </p>

            {preview.requires_high_value_confirm && (
              <div
                style={{
                  background: 'var(--saffron-soft)',
                  border: '1px solid var(--saffron)',
                  padding: '10px 12px',
                  borderRadius: '12px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  marginBottom: '12px',
                }}
              >
                High-value order above ₹2,000. Please confirm you want to place ₹
                {preview.total_amount}.
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '14px' }}>
              {preview.items.map((item) => (
                <div
                  key={item.dish_id}
                  style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13.5px' }}
                >
                  <span>
                    {item.quantity} × {item.dish_name}
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                    ₹{item.line_total}
                  </span>
                </div>
              ))}
            </div>

            <div
              style={{
                borderTop: '1px solid var(--border)',
                paddingTop: '10px',
                marginBottom: '16px',
                display: 'flex',
                justifyContent: 'space-between',
                fontWeight: 700,
                fontSize: '16px',
              }}
            >
              <span>Total</span>
              <span style={{ fontFamily: 'var(--font-mono)' }}>₹{preview.total_amount}</span>
            </div>

            <p style={{ fontSize: '12px', color: 'var(--ink-muted)', marginBottom: '16px' }}>
              Delivering to: <strong>{preview.delivery_address}</strong>
            </p>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setPreview(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => placeMutation.mutate(preview.confirmation_id)}
                disabled={placeMutation.isPending}
              >
                {placeMutation.isPending ? 'Placing...' : 'Yes, Place Order'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
