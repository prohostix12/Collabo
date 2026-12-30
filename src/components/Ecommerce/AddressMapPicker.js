import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowLeft, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { lastKnownPosition, locate, reverseGeocode, searchPlaces } from '../../services/currentLocation';

// Step 1 of adding an address, the way Amazon and Flipkart do it: a full-screen map
// that opens on the shopper's current location, a search box with suggestions, a pin
// that stays in the middle while the map moves, and the address of that spot to
// confirm. OpenStreetMap tiles and lookups, like the mobile app.

const INDIA = { center: [22.5, 79], zoom: 5 };
const EXACT_ZOOM = 17;

const AddressMapPicker = ({ start, onClose, onConfirm, onManual }) => {
  const mapDiv = useRef(null);
  const map = useRef(null);
  const jumped = useRef(false); // the next move is a jump we made (location, search), not a drag
  const userMoved = useRef(false); // the shopper has moved the map themselves
  const lookup = useRef(null); // pending address lookup: { timer, controller }
  const suggest = useRef(null); // pending search: { timer, controller }
  const [place, setPlace] = useState(null); // reverseGeocode result + lat/lng
  const [looking, setLooking] = useState(false);
  const [moving, setMoving] = useState(false);
  const [notice, setNotice] = useState('');
  // Open where the shopper was last time (if known) instead of on all of India.
  const [opening] = useState(() => start || lastKnownPosition());
  const [zoom, setZoom] = useState(opening ? EXACT_ZOOM : INDIA.zoom);
  const [locating, setLocating] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searchOpen, setSearchOpen] = useState(false);

  const lookUpCenter = () => {
    const m = map.current;
    if (!m) return;
    setMoving(false);
    setZoom(m.getZoom());
    clearTimeout(lookup.current?.timer);
    lookup.current?.controller?.abort();
    if (m.getZoom() < 13) { setPlace(null); return; }
    const controller = new AbortController();
    setLooking(true);
    // After a jump, look up at once. After a drag, wait a moment in case the shopper is
    // still adjusting (OpenStreetMap asks for no more than one lookup a second).
    const wait = jumped.current ? 0 : 450;
    jumped.current = false;
    const timer = setTimeout(async () => {
      const { lat, lng } = m.getCenter();
      try {
        setPlace({ ...(await reverseGeocode(lat, lng, { signal: controller.signal })), lat, lng });
      } catch (err) {
        if (err?.name !== 'AbortError') { setPlace(null); setNotice(err.message); }
      } finally {
        if (!controller.signal.aborted) setLooking(false);
      }
    }, wait);
    lookup.current = { timer, controller };
  };

  const jumpTo = (lat, lng) => {
    jumped.current = true;
    map.current?.setView([lat, lng], EXACT_ZOOM);
  };

  // A quick fix moves the map at once; the precise fix that follows only moves it again
  // if it's noticeably different and the shopper hasn't moved the map in the meantime.
  const useCurrentLocation = async () => {
    setLocating(true);
    setNotice('');
    userMoved.current = false;
    try {
      await locate((c, precise) => {
        const m = map.current;
        if (!m) return;
        setLocating(false);
        if (precise && userMoved.current) return;
        const here = L.latLng(c.latitude, c.longitude);
        if (m.getZoom() >= 13 && m.distance(m.getCenter(), here) < 25) return; // already there
        jumpTo(c.latitude, c.longitude);
      });
    } catch (err) {
      setNotice(err.message);
    } finally {
      setLocating(false);
    }
  };

  useEffect(() => {
    const m = L.map(mapDiv.current, { zoomControl: false }).setView(
      opening ? [opening.lat, opening.lng] : INDIA.center, opening ? EXACT_ZOOM : INDIA.zoom,
    );
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(m);
    L.control.zoom({ position: 'topright' }).addTo(m);
    m.on('movestart', () => setMoving(true));
    m.on('moveend', lookUpCenter);
    m.on('dragstart', () => { userMoved.current = true; });
    map.current = m;
    const t = setTimeout(() => m.invalidateSize(), 50);
    if (opening) { jumped.current = true; lookUpCenter(); }
    if (!start) useCurrentLocation();
    return () => {
      clearTimeout(t);
      clearTimeout(lookup.current?.timer);
      lookup.current?.controller?.abort();
      clearTimeout(suggest.current?.timer);
      suggest.current?.controller?.abort();
      m.remove();
      map.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Suggestions as the shopper types (after a short pause).
  useEffect(() => {
    clearTimeout(suggest.current?.timer);
    suggest.current?.controller?.abort();
    const q = query.trim();
    if (q.length < 3) { setResults([]); return; }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        setResults(await searchPlaces(q, map.current?.getCenter(), { signal: controller.signal }));
      } catch (err) {
        if (err?.name !== 'AbortError') setResults([]);
      }
    }, 350);
    suggest.current = { timer, controller };
  }, [query]);

  const pick = (r) => {
    setQuery('');
    setResults([]);
    setSearchOpen(false);
    setNotice('');
    userMoved.current = true;
    jumpTo(r.lat, r.lng);
  };

  const ready = place && !looking && !moving && zoom >= 13;

  return (
    <div className="fixed inset-0 z-[90] bg-black/50 sm:p-6 flex items-stretch sm:items-center justify-center">
      <div className="relative bg-white dark:bg-slate-900 w-full sm:max-w-3xl sm:rounded-2xl overflow-hidden flex flex-col h-full sm:h-[86vh] sm:max-h-[860px] shadow-2xl">
        {/* Header with search */}
        <div className="shrink-0 z-[600] bg-white dark:bg-slate-900 px-3 sm:px-4 pt-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2 mb-2.5">
            <button type="button" onClick={onClose} aria-label="Back" className="p-1.5 -ml-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800">
              <ArrowLeft className="w-5 h-5 text-slate-700 dark:text-slate-200" />
            </button>
            <h3 className="font-extrabold text-[15px] text-slate-900 dark:text-white">Select delivery location</h3>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="search"
              value={query}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => { setQuery(e.target.value); setSearchOpen(true); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { e.preventDefault(); pick(results[0]); } }}
              placeholder="Search for area, street name, landmark..."
              className="w-full py-2.5 pl-9 pr-9 text-[13px] font-medium"
            />
            {query && (
              <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); setResults([]); }} className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-3.5 h-3.5 text-slate-400" />
              </button>
            )}
            {searchOpen && results.length > 0 && (
              <ul className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden max-h-72 overflow-y-auto">
                {results.map(r => (
                  <li key={r.id}>
                    <button type="button" onClick={() => pick(r)} className="w-full text-left flex items-start gap-2.5 px-3 py-2.5 hover:bg-orange-50 dark:hover:bg-slate-800">
                      <MapPin className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-slate-800 dark:text-white truncate">{r.title}</span>
                        {r.subtitle && <span className="block text-[11px] text-slate-500 truncate">{r.subtitle}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Map with a fixed centre pin */}
        {/* Only the map shrinks on short screens; the header and the address panel keep their size. */}
        <div className="relative flex-1 min-h-[220px]" onPointerDown={() => setSearchOpen(false)}>
          <div ref={mapDiv} className="absolute inset-0 z-0" />
          <div className="pointer-events-none absolute left-1/2 top-1/2 z-[500] -translate-x-1/2 -translate-y-full flex flex-col items-center">
            {!moving && (
              <div className="mb-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold shadow-lg whitespace-nowrap text-center leading-tight">
                Your order will be delivered here
                <span className="block text-[10px] font-normal text-slate-300">Move the pin to your exact location</span>
              </div>
            )}
            <MapPin className={`w-10 h-10 text-orange-500 drop-shadow-lg transition-transform ${moving ? '-translate-y-2' : ''}`} fill="#fff" strokeWidth={2.2} />
          </div>
          <button
            type="button"
            onClick={useCurrentLocation}
            disabled={locating}
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[500] flex items-center gap-2 px-4 py-2.5 rounded-full bg-white dark:bg-slate-800 border border-orange-200 dark:border-orange-500/30 shadow-lg text-[12px] font-bold text-orange-600 dark:text-orange-400 disabled:opacity-70"
          >
            {locating
              ? <><span className="w-3.5 h-3.5 border-2 border-orange-200 border-t-orange-500 rounded-full animate-spin" /> Getting your location…</>
              : <><LocateFixed className="w-4 h-4" /> Use current location</>}
          </button>
        </div>

        {/* Address of the spot under the pin */}
        <div className="shrink-0 z-[600] bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 px-4 pt-3.5 pb-4 space-y-3 shadow-[0_-6px_20px_rgba(0,0,0,0.06)]">
          {notice && <p className="text-[11px] font-semibold text-amber-700 bg-amber-50 dark:bg-amber-500/10 dark:text-amber-300 rounded-lg px-3 py-2">{notice}</p>}
          <div className="flex items-start gap-3 min-h-[44px]">
            <MapPin className="w-5 h-5 text-orange-500 mt-0.5 shrink-0" />
            {zoom < 13
              ? <p className="text-[13px] text-slate-500">Search for your area or use your current location, then move the pin to your building.</p>
              : !place || looking || moving
                ? <div className="flex-1 space-y-2 py-0.5"><div className="h-3.5 w-1/3 bg-slate-200 dark:bg-slate-700 rounded animate-pulse" /><div className="h-3 w-4/5 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" /></div>
                : <div className="min-w-0">
                    <p className="text-[15px] font-extrabold text-slate-900 dark:text-white truncate">{place.locality || place.city}</p>
                    <p className="text-[12px] text-slate-500 line-clamp-2">{[place.area !== place.locality ? place.area : '', place.city, place.state, place.postal_code].filter(Boolean).join(', ')}</p>
                  </div>}
          </div>
          <button
            type="button"
            onClick={() => onConfirm(place)}
            disabled={!ready}
            className="w-full py-3 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-[13px] font-extrabold tracking-wide disabled:opacity-50 transition-colors"
          >
            Confirm & continue
          </button>
          {onManual && (
            <button type="button" onClick={onManual} className="w-full text-center text-[12px] font-bold text-slate-500 hover:text-orange-600">
              Enter address manually
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default AddressMapPicker;
