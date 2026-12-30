// Location for address forms: the browser's location, turned into address fields with
// OpenStreetMap lookups (the same service the mobile app uses), and place suggestions
// for the map's search box. The location only leaves the browser when the shopper
// opens the map or asks for it.

const positionError = (err) => {
  if (!window.isSecureContext) return 'Location only works on a secure (https) page.';
  switch (err?.code) {
    case 1: return 'Location access is off for this site. Allow it in your browser, or search for your area.';
    case 2: return 'Your location could not be found. Turn on location (GPS), or search for your area.';
    case 3: return 'Finding your location took too long. Try again, or search for your area.';
    default: return 'Could not get your location. Search for your area instead.';
  }
};

const LAST_KEY = 'collabo_last_location';

// Where the shopper was last seen, kept only in this browser, so the map can open
// there at once instead of on all of India. Ignored after a week.
export const lastKnownPosition = () => {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_KEY) || 'null');
    return v && Date.now() - v.at < 7 * 864e5 ? { lat: v.lat, lng: v.lng } : null;
  } catch { return null; }
};
const remember = (c) => {
  try { localStorage.setItem(LAST_KEY, JSON.stringify({ lat: c.latitude, lng: c.longitude, at: Date.now() })); } catch { /* private mode */ }
};

// `precise: false` answers fast (wifi/IP based, or a fix from the last few minutes);
// `precise: true` waits for the best fix the device can give (can take several seconds).
export const getPosition = ({ precise = true } = {}) => new Promise((resolve, reject) => {
  if (!navigator.geolocation) {
    reject(new Error('This browser cannot share your location. Search for your area instead.'));
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => { remember(pos.coords); resolve(pos.coords); },
    (err) => reject(Object.assign(new Error(positionError(err)), { code: err?.code })),
    precise
      ? { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
      : { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60000 },
  );
});

// A quick fix right away, then a precise one: onFix is called for each (precise: false,
// then true). Rejects only if neither arrives.
export const locate = (onFix) => {
  let got = false;
  const quick = getPosition({ precise: false }).then(c => { got = true; onFix(c, false); });
  const precise = getPosition({ precise: true }).then(c => { got = true; onFix(c, true); });
  return Promise.allSettled([quick, precise]).then(([q, p]) => {
    if (!got) throw (p.reason || q.reason);
  });
};

const first = (...values) => values.find(v => v && String(v).trim()) || '';

// National and state highways ("Salem - Kochi - Kanyakumari Road", "NH 66") are where
// the pin happens to be, not a street anyone writes in an address.
const isHighway = (road) => /\b(NH|SH)\s?-?\d|national highway|state highway|\s-\s/i.test(road || '');

// Address parts for a point:
// { locality, area, city, district, state, postal_code, label }
//   locality  short name for the spot, e.g. "Edappally"
//   area      road and locality for the "Road / Area / Colony" field
const lookups = new Map(); // address of a spot (about 1 m), so revisiting it is instant

export const reverseGeocode = async (latitude, longitude, { signal } = {}) => {
  const key = `${latitude.toFixed(5)},${longitude.toFixed(5)}`;
  if (lookups.has(key)) return lookups.get(key);
  const url = 'https://nominatim.openstreetmap.org/reverse?' + new URLSearchParams({
    lat: latitude, lon: longitude, format: 'jsonv2', addressdetails: '1', zoom: '18', 'accept-language': 'en',
  });
  let data;
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal });
    if (!res.ok) throw new Error(String(res.status));
    data = await res.json();
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('Could not look up the address for this spot. Try again, or enter it manually.');
  }
  const a = data?.address || {};
  const city = first(a.city, a.town, a.village, a.municipality);
  const locality = first(a.neighbourhood, a.suburb, a.residential, a.quarter, a.city_district, a.hamlet, a.village, city);
  const road = isHighway(a.road) ? '' : first(a.road, a.pedestrian, a.footway);
  const result = {
    locality,
    area: [...new Set([road, first(a.suburb, a.neighbourhood, a.residential, a.quarter), a.city_district].filter(Boolean))].join(', ') || locality,
    city: city || first(a.county, a.state_district),
    // In India OSM puts the taluk in "county" and the district in "state_district".
    district: first(a.state_district, a.district, a.county, city),
    state: first(a.state),
    postal_code: first(a.postcode).replace(/\s+/g, ''),
    label: data?.display_name || '',
  };
  lookups.set(key, result);
  return result;
};

// Place suggestions while typing in the map's search box (Photon, an OpenStreetMap
// search built for this). Results near `near` come first; only places in India.
export const searchPlaces = async (query, near, { signal } = {}) => {
  const params = new URLSearchParams({ q: query, limit: '8', lang: 'en' });
  if (near) { params.set('lat', near.lat); params.set('lon', near.lng); }
  const res = await fetch(`https://photon.komoot.io/api/?${params}`, { signal });
  if (!res.ok) throw new Error('Search is not working right now.');
  const data = await res.json();
  return (data.features || [])
    .filter(f => (f.properties?.countrycode || '').toUpperCase() === 'IN')
    .slice(0, 6)
    .map(f => {
      const p = f.properties;
      const title = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.city || p.district || p.state;
      const rest = [p.street && p.name ? p.street : '', p.district, p.city !== title ? p.city : '', p.state, p.postcode]
        .filter(Boolean);
      return { id: `${p.osm_type}${p.osm_id}`, title, subtitle: [...new Set(rest)].join(', '), lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
    });
};
