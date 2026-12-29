import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, MapPin, Search, X } from 'lucide-react';
import { getPosition, reverseGeocode } from '../../services/currentLocation';

// "Choose on map" for the address form: drag the map under the pin, see the address of
// that spot, and use it. OpenStreetMap tiles and lookups, like the mobile app's picker.

const INDIA = { center: [22.5, 79], zoom: 5 };
const EXACT_ZOOM = 16;

const AddressMapPicker = ({ onClose, onConfirm }) => {
  const mapDiv = useRef(null);
  const map = useRef(null);
  const lookup = useRef(null); // { timer, controller } of the pending address lookup
  const [address, setAddress] = useState(null); // fields from reverseGeocode
  const [looking, setLooking] = useState(false);
  const [problem, setProblem] = useState('');
  const [zoom, setZoom] = useState(INDIA.zoom);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);

  const lookUpCenter = () => {
    const m = map.current;
    if (!m) return;
    setZoom(m.getZoom());
    clearTimeout(lookup.current?.timer);
    lookup.current?.controller?.abort();
    if (m.getZoom() < 12) { setAddress(null); setProblem(''); return; }
    const controller = new AbortController();
    // Wait until the map stops moving: OpenStreetMap asks for at most one lookup a second.
    const timer = setTimeout(async () => {
      const { lat, lng } = m.getCenter();
      setLooking(true);
      setProblem('');
      try {
        setAddress(await reverseGeocode(lat, lng, { signal: controller.signal }));
      } catch (err) {
        if (err?.name !== 'AbortError') { setAddress(null); setProblem(err.message); }
      } finally {
        if (!controller.signal.aborted) setLooking(false);
      }
    }, 800);
    lookup.current = { timer, controller };
  };

  const locate = async ({ quiet = false } = {}) => {
    setLocating(true);
    try {
      const { latitude, longitude } = await getPosition();
      map.current?.setView([latitude, longitude], EXACT_ZOOM);
    } catch (err) {
      if (!quiet) setProblem(err.message);
    } finally {
      setLocating(false);
    }
  };

  useEffect(() => {
    const m = L.map(mapDiv.current, { zoomControl: false, attributionControl: true }).setView(INDIA.center, INDIA.zoom);
    L.control.zoom({ position: 'bottomright' }).addTo(m);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(m);
    m.on('moveend', lookUpCenter);
    map.current = m;
    // The modal has just been laid out; let Leaflet measure it.
    const t = setTimeout(() => m.invalidateSize(), 50);
    locate({ quiet: true });
    return () => {
      clearTimeout(t);
      clearTimeout(lookup.current?.timer);
      lookup.current?.controller?.abort();
      m.remove();
      map.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const search = async (e) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setProblem('');
    try {
      const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
        q, format: 'jsonv2', limit: '1', countrycodes: 'in', 'accept-language': 'en',
      });
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      const [hit] = res.ok ? await res.json() : [];
      if (!hit) { setProblem(`No place called "${q}" was found. Try an area, town or PIN code.`); return; }
      map.current?.setView([Number(hit.lat), Number(hit.lon)], /^\d{6}$/.test(q) ? 14 : EXACT_ZOOM);
    } catch {
      setProblem('Search is not working right now. Drag the map to your spot instead.');
    } finally {
      setSearching(false);
    }
  };

  const confirm = () => {
    const { label, ...fields } = address;
    onConfirm(fields);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-3" onClick={onClose}>
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="font-black text-sm dark:text-white flex items-center gap-2"><MapPin className="w-4 h-4 text-orange-500" /> Choose your location on the map</h3>
          <button type="button" onClick={onClose} aria-label="Close map" className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4 text-slate-500" />
          </button>
        </div>

        <form onSubmit={search} className="flex gap-2 px-4 pt-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search area, landmark or PIN code"
              className="w-full py-2 pl-9 pr-3 text-xs font-semibold"
            />
          </div>
          <button type="submit" disabled={searching} className="px-3 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold disabled:opacity-60">
            {searching ? 'Searching…' : 'Find'}
          </button>
        </form>

        <div className="relative m-4 mb-0 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700" style={{ height: 'min(52vh, 420px)' }}>
          <div ref={mapDiv} className="absolute inset-0 z-0" />
          {/* The pin stays in the middle; the map moves under it. */}
          <div className="pointer-events-none absolute left-1/2 top-1/2 z-[500] -translate-x-1/2 -translate-y-full">
            <MapPin className="w-9 h-9 text-orange-500 drop-shadow-md" fill="#fff" strokeWidth={2.2} />
          </div>
          <button
            type="button"
            onClick={() => locate()}
            disabled={locating}
            className="absolute top-3 right-3 z-[500] flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 shadow-md text-[11px] font-bold text-orange-600 dark:text-orange-400 disabled:opacity-60"
          >
            <LocateFixed className="w-3.5 h-3.5" /> {locating ? 'Locating…' : 'My location'}
          </button>
        </div>

        <div className="px-4 py-3 space-y-3">
          <div className="min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs">
            {zoom < 12
              ? <p className="text-slate-500">Zoom in or search, then drag the map until the pin is on your building.</p>
              : looking
                ? <p className="text-slate-500">Finding the address of this spot…</p>
                : address
                  ? <>
                      <p className="font-bold text-slate-800 dark:text-white">{[address.street_address, address.city].filter(Boolean).join(', ')}</p>
                      <p className="text-slate-500">{[address.district, address.state, address.postal_code].filter(Boolean).join(' · ')}</p>
                    </>
                  : <p className="text-slate-500">{problem || 'Drag the map to put the pin on your spot.'}</p>}
            {problem && address && <p className="text-rose-500 mt-1">{problem}</p>}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300">Cancel</button>
            <button
              type="button"
              onClick={confirm}
              disabled={!address || looking || zoom < 12}
              className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold disabled:opacity-50"
            >
              Use this location
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AddressMapPicker;
