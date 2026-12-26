import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { commerceApi } from '../lib/api';

const ORDER_STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export default function CartPanel() {
  const queryClient = useQueryClient();
  const [preview, setPreview] = useState(null);
  const [actionError, setActionError] = useState('');

  const cartQuery = useQuery({
    queryKey: ['cart'],
    queryFn: commerceApi.getCart,
  });

  const ordersQuery = useQuery({
    queryKey: ['orders'],
    queryFn: commerceApi.listOrders,
    refetchInterval: (query) => {
      const orders = query.state.data || [];
      const hasActive = orders.some(
        (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
      );
      return hasActive ? 2500 : false;
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ dishId, quantity }) => commerceApi.updateCartItem(dishId, quantity),
    onMutate: async ({ dishId, quantity }) => {
      setPreview(null);
      setActionError('');
      await queryClient.cancelQueries({ queryKey: ['cart'] });
      const previousCart = queryClient.getQueryData(['cart']);
      if (previousCart) {
        const nextItems =
          quantity <= 0
            ? previousCart.items.filter((i) => i.dish_id !== dishId)
            : previousCart.items.map((i) =>
                i.dish_id === dishId
                  ? { ...i, quantity, line_total: i.unit_price * quantity }
                  : i
              );
        const total_amount = nextItems.reduce((sum, i) => sum + i.line_total, 0);
        queryClient.setQueryData(['cart'], {
          ...previousCart,
          items: nextItems,
          total_amount,
          ...(nextItems.length === 0 ? { restaurant_id: null, restaurant_name: null } : {}),
        });
      }
      return { previousCart };
    },
    onSuccess: (data) => {
      queryClient.setQueryData(['cart'], data);
    },
    onError: (err, _vars, context) => {
      if (context?.previousCart) {
        queryClient.setQueryData(['cart'], context.previousCart);
      }
      setActionError(err.message);
    },
  });

  const clearMutation = useMutation({
    mutationFn: commerceApi.clearCart,
    onMutate: async () => {
      setPreview(null);
      setActionError('');
      await queryClient.cancelQueries({ queryKey: ['cart'] });
      const previousCart = queryClient.getQueryData(['cart']);
      if (previousCart) {
        queryClient.setQueryData(['cart'], {
          ...previousCart,
          restaurant_id: null,
          restaurant_name: null,
          items: [],
          total_amount: 0,
          eta_minutes: null,
        });
      }
      return { previousCart };
    },
    onSuccess: (data) => {
      queryClient.setQueryData(['cart'], data);
    },
    onError: (err, _vars, context) => {
      if (context?.previousCart) {
        queryClient.setQueryData(['cart'], context.previousCart);
      }
      setActionError(err.message);
    },
  });

  const previewMutation = useMutation({
    mutationFn: () => commerceApi.previewOrder(),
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
      queryClient.invalidateQueries({ queryKey: ['cart'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err) => setActionError(err.message),
  });

  const cart = cartQuery.data;
  const orders = ordersQuery.data || [];
  const latestOrder = orders[0];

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
            <h3 style={{ fontSize: '19px' }}>Your Cart</h3>
            {cart?.restaurant_name && (
              <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                From <strong>{cart.restaurant_name}</strong>
                {cart.eta_minutes ? ` • ~${cart.eta_minutes} min` : ''}
              </p>
            )}
          </div>
          {cart?.items?.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '6px 10px', fontSize: '12px' }}
              onClick={() => clearMutation.mutate()}
              disabled={clearMutation.isPending}
            >
              Clear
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
              marginBottom: '12px',
            }}
          >
            {actionError}
          </div>
        )}

        {cartQuery.isLoading ? (
          <p style={{ color: 'var(--ink-muted)', fontSize: '13.5px' }}>Loading cart...</p>
        ) : !cart?.items?.length ? (
          <div
            style={{
              background: 'var(--surface-alt)',
              borderRadius: '12px',
              padding: '18px 14px',
              textAlign: 'center',
              color: 'var(--ink-muted)',
              fontSize: '13.5px',
            }}
          >
            Your cart is empty. Pick a kitchen on the left to add dishes.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {cart.items.map((item) => (
              <div
                key={item.dish_id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  paddingBottom: '10px',
                  borderBottom: '1px solid var(--border)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <p style={{ fontWeight: 600, fontSize: '13.5px' }}>{item.dish_name}</p>
                  <p
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: '12px',
                      color: 'var(--ink-muted)',
                    }}
                  >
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

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingTop: '4px',
              }}
            >
              <span style={{ fontWeight: 700, fontSize: '14px' }}>Total</span>
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontWeight: 700,
                  fontSize: '18px',
                }}
              >
                ₹{cart.total_amount}
              </span>
            </div>

            {!preview ? (
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: '4px' }}
                onClick={() => previewMutation.mutate()}
                disabled={previewMutation.isPending}
              >
                {previewMutation.isPending ? 'Preparing Preview...' : 'Preview & Confirm Order'}
              </button>
            ) : (
              <div
                style={{
                  background: 'var(--surface-alt)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: '14px',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ fontWeight: 700 }}>Order Preview Ready</span>
                  <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--cardamom)' }}>
                    ETA {preview.eta_minutes}m
                  </span>
                </div>
                <p style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                  Deliver to: <strong>{preview.delivery_address}</strong>
                </p>
                {preview.requires_high_value_confirm && (
                  <p
                    style={{
                      background: 'var(--turmeric-soft)',
                      color: '#8a4d00',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 700,
                    }}
                  >
                    High-value order (&gt; ₹2,000). Please double-check before placing.
                  </p>
                )}
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ flex: 1 }}
                    onClick={() => setPreview(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1.5 }}
                    onClick={() => placeMutation.mutate(preview.confirmation_id)}
                    disabled={placeMutation.isPending}
                  >
                    {placeMutation.isPending ? 'Placing...' : `Place Order • ₹${preview.total_amount}`}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {latestOrder && (
        <section className="panel animate-fade-up">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {latestOrder.status !== 'DELIVERED' && <span className="live-dot" />}
              <h3 style={{ fontSize: '17px' }}>Live Order</h3>
            </div>
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '11.5px',
                fontWeight: 700,
                padding: '3px 9px',
                borderRadius: '999px',
                background:
                  latestOrder.status === 'DELIVERED'
                    ? 'var(--cardamom-soft)'
                    : 'var(--ember-soft)',
                color:
                  latestOrder.status === 'DELIVERED' ? 'var(--cardamom)' : 'var(--ember)',
              }}
            >
              {latestOrder.status.replaceAll('_', ' ')}
            </span>
          </div>

          <p style={{ fontSize: '13px', fontWeight: 600 }}>{latestOrder.restaurant_name}</p>
          <p style={{ fontSize: '12px', color: 'var(--ink-muted)', marginBottom: '12px' }}>
            ₹{latestOrder.total_amount} • ETA {latestOrder.eta_minutes}m
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '4px' }}>
            {ORDER_STEPS.map((step, idx) => {
              const currentIdx = ORDER_STEPS.indexOf(latestOrder.status);
              const done = idx <= currentIdx;
              return (
                <div key={step} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div
                    style={{
                      height: '6px',
                      borderRadius: '999px',
                      background: done ? 'var(--cardamom)' : 'var(--surface-alt)',
                      transition: 'background 0.3s ease',
                    }}
                  />
                  <span
                    style={{
                      fontSize: '9.5px',
                      fontWeight: done ? 700 : 500,
                      color: done ? 'var(--ink)' : 'var(--ink-soft)',
                      textAlign: 'center',
                    }}
                  >
                    {step.split('_')[0]}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
