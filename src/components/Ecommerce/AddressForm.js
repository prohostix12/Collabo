import React, { useState } from 'react';
import { MapPin, Pencil } from 'lucide-react';

// Adding an address, Amazon/Flipkart style: pick the spot on a map first (it opens on
// the shopper's current location), then add the details the map can't know: house or
// flat number, building, landmark. Editing an existing address goes straight to the form.
//
// The backend keeps one street_address line, so house, building, area and landmark are
// joined into it; that's also what shows on the courier label.

// The map (Leaflet) loads only when it's opened, so it doesn't weigh on every page.
const AddressMapPicker = React.lazy(() => import('./AddressMapPicker'));

const EMPTY = { name: '', phone: '', house: '', building: '', area: '', landmark: '', city: '', district: '', state: '', postal_code: '', is_default: false };

const joinStreet = ({ house, building, area, landmark }) => {
  const mark = landmark.trim();
  return [house, building, area].map(s => s.trim()).filter(Boolean).join(', ')
    + (mark ? `, ${/^near\b/i.test(mark) ? mark : `Near ${mark}`}` : '');
};

const inputCls = 'peer w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 pt-5 pb-2 text-[13px] font-semibold text-slate-900 dark:text-white placeholder-transparent focus:outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-400/20';
const labelCls = 'pointer-events-none absolute left-3 top-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-400 peer-focus:text-orange-500';

const Field = ({ label, optional, className = '', ...props }) => (
  <label className={`relative block ${className}`}>
    <input placeholder={label} className={inputCls} {...props} />
    <span className={labelCls}>{label}{optional && <span className="normal-case font-semibold"> (optional)</span>}</span>
  </label>
);

const AddressForm = ({ initial, editing, onSubmit, onCancel }) => {
  const [step, setStep] = useState(editing ? 'form' : 'map');
  const [place, setPlace] = useState(null); // the spot confirmed on the map
  const [saving, setSaving] = useState(false);
  const [f, setF] = useState(() => ({
    ...EMPTY,
    ...(initial || {}),
    // An existing address is one line; it all goes in "Road / Area" to edit.
    house: '', building: '', landmark: '',
    area: editing ? initial?.street_address || '' : '',
  }));
  const set = (k) => (e) => setF(prev => ({ ...prev, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const confirmPlace = (p) => {
    setPlace(p);
    setF(prev => ({
      ...prev,
      area: p.area || prev.area,
      city: p.city || prev.city,
      district: p.district || prev.district,
      state: p.state || prev.state,
      postal_code: p.postal_code || prev.postal_code,
    }));
    setStep('form');
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSubmit({
        name: f.name.trim(), phone: f.phone.trim(), street_address: joinStreet(f),
        city: f.city.trim(), district: f.district.trim(), state: f.state.trim(),
        postal_code: f.postal_code.trim(), is_default: f.is_default,
      });
    } finally {
      setSaving(false);
    }
  };

  if (step === 'map') {
    return (
      <React.Suspense fallback={<div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50"><span className="w-8 h-8 border-4 border-white/40 border-t-white rounded-full animate-spin" /></div>}>
        <AddressMapPicker
          start={place}
          onConfirm={confirmPlace}
          onManual={() => setStep('form')}
          // Leaving the map before choosing a spot cancels adding the address.
          onClose={() => (place || editing ? setStep('form') : onCancel())}
        />
      </React.Suspense>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4 bg-slate-50 dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
      {/* The spot from the map, or a way to pick one */}
      <div className="flex items-center gap-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-3">
        <div className="w-10 h-10 rounded-full bg-orange-50 dark:bg-orange-500/10 flex items-center justify-center shrink-0">
          <MapPin className="w-5 h-5 text-orange-500" />
        </div>
        <div className="min-w-0 flex-1">
          {place
            ? <>
                <p className="text-[13px] font-extrabold text-slate-900 dark:text-white truncate">{place.locality || place.city}</p>
                <p className="text-[11px] text-slate-500 truncate">{[place.city, place.state, place.postal_code].filter(Boolean).join(', ')}</p>
              </>
            : <p className="text-[12px] font-semibold text-slate-500">Pick your location on the map to fill in the area, city and PIN code.</p>}
        </div>
        <button type="button" onClick={() => setStep('map')} className="shrink-0 inline-flex items-center gap-1 text-[12px] font-extrabold text-orange-600 hover:text-orange-700 px-2 py-1 rounded-lg hover:bg-orange-50 dark:hover:bg-orange-500/10">
          {place ? <><Pencil className="w-3 h-3" /> Change</> : <><MapPin className="w-3.5 h-3.5" /> Use map</>}
        </button>
      </div>

      <div>
        <p className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2">Contact details</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Full name" required value={f.name} onChange={set('name')} autoComplete="name" />
          <Field label="Phone number" required type="tel" inputMode="tel" pattern="[0-9+ ]{10,15}" title="10-digit mobile number" value={f.phone} onChange={set('phone')} autoComplete="tel" />
        </div>
      </div>

      <div>
        <p className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2">Address</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="House / Flat / Floor no." required={!editing} optional={editing} value={f.house} onChange={set('house')} autoFocus={!!place} />
          <Field label="Building / Apartment name" optional value={f.building} onChange={set('building')} />
          <Field label="Road name / Area / Colony" required value={f.area} onChange={set('area')} className="sm:col-span-2" autoComplete="street-address" />
          <Field label="Nearby landmark" optional value={f.landmark} onChange={set('landmark')} className="sm:col-span-2" />
          <Field label="City" required value={f.city} onChange={set('city')} autoComplete="address-level2" />
          <Field label="District" optional value={f.district} onChange={set('district')} />
          <Field label="State" required value={f.state} onChange={set('state')} autoComplete="address-level1" />
          <Field label="PIN code" required inputMode="numeric" pattern="[0-9]{6}" title="6-digit PIN code" maxLength={6} value={f.postal_code} onChange={set('postal_code')} autoComplete="postal-code" />
        </div>
      </div>

      <label className="flex items-center gap-2 text-[12px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
        <input type="checkbox" checked={!!f.is_default} onChange={set('is_default')} className="w-4 h-4 accent-orange-500" />
        Make this my default address
      </label>

      <div className="flex items-center gap-2">
        <button type="submit" disabled={saving} className="bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-extrabold text-xs px-5 py-2.5 rounded-xl transition-colors">
          {saving ? 'Saving…' : editing ? 'Update address' : 'Save address'}
        </button>
        <button type="button" onClick={onCancel} className="bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-white font-bold text-xs px-4 py-2.5 rounded-xl transition-colors">
          Cancel
        </button>
      </div>
    </form>
  );
};

export default AddressForm;
