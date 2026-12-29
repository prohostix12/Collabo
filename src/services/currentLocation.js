// "Use my current location" for address forms: the browser's location, turned into
// address fields with OpenStreetMap's reverse lookup (the same service the mobile app
// uses). The location only leaves the browser when the shopper asks for it.

const positionError = (err) => {
  if (!window.isSecureContext) return 'Location only works on a secure (https) page.';
  switch (err?.code) {
    case 1: return 'Location permission was denied. Allow location for this site in your browser settings, or type the address.';
    case 2: return 'Your location could not be found. Turn on location (GPS) and try again.';
    case 3: return 'Finding your location took too long. Please try again.';
    default: return 'Could not get your location. Please type the address.';
  }
};

export const getPosition = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) {
    reject(new Error('This browser cannot share your location. Please type the address.'));
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => resolve(pos.coords),
    (err) => reject(new Error(positionError(err))),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
  );
});

const first = (...values) => values.find(v => v && String(v).trim()) || '';

// Address fields for a point: { street_address, city, district, state, postal_code, label }.
export const reverseGeocode = async (latitude, longitude, { signal } = {}) => {
  const url = 'https://nominatim.openstreetmap.org/reverse?' + new URLSearchParams({
    lat: latitude, lon: longitude, format: 'jsonv2', addressdetails: '1', 'accept-language': 'en',
  });
  let data;
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal });
    if (!res.ok) throw new Error(String(res.status));
    data = await res.json();
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new Error('Could not look up the address for this spot. Please type it.');
  }
  const a = data?.address || {};
  const street = [a.house_number, a.building, a.amenity, a.road, first(a.suburb, a.neighbourhood, a.residential)]
    .filter(v => v && String(v).trim());
  const city = first(a.city, a.town, a.village, a.municipality, a.suburb);
  return {
    street_address: street.length ? street.join(', ') : (data?.display_name || '').split(',')[0],
    city,
    // In India OSM puts the taluk in "county" and the district in "state_district".
    district: first(a.state_district, a.district, a.county, city),
    state: first(a.state),
    postal_code: first(a.postcode).replace(/\s+/g, ''),
    label: data?.display_name || '',
  };
};

// The address where the shopper is now (without the display label).
export const getCurrentAddress = async () => {
  const { latitude, longitude } = await getPosition();
  const { label, ...fields } = await reverseGeocode(latitude, longitude);
  return fields;
};
