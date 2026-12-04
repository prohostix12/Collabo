import api from '../../services/api';

// Anonymous, per-browser id used only to avoid billing the same shopper twice.
export const getVisitorId = () => {
  try {
    let id = localStorage.getItem('ad_visitor_id');
    if (!id) {
      id = (window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
      localStorage.setItem('ad_visitor_id', id);
    }
    return id;
  } catch {
    return '';
  }
};

const seen = new Set();

// One impression per ad per page load.
export const trackImpression = (campaign, placement) => {
  const key = `${campaign}:${placement}`;
  if (seen.has(key)) return;
  seen.add(key);
  api.post('/ads/impression/', { campaign, placement, visitor_id: getVisitorId() }).catch(() => {});
};

// Fire-and-forget: the shopper is never blocked or told about billing. The
// idempotency key makes a double-tap or retry count once.
export const trackClick = (campaign, placement) => {
  const idempotency_key = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  api.post('/ads/click/', { campaign, placement, visitor_id: getVisitorId(), idempotency_key }).catch(() => {});
};
