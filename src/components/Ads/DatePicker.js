import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';

// Values are plain 'YYYY-MM-DD' strings (what the API expects), built from local
// date parts so there are no timezone off-by-one surprises.
const pad = (n) => String(n).padStart(2, '0');
const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const todayStr = () => toStr(new Date());
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const POPUP_W = 288;
const POPUP_H = 360;   // typical height, only used to pick above/below

/**
 * Rounded calendar dropdown that replaces the browser's native date popup
 * (which can't be styled). Rendered in a portal so it is never clipped by a
 * scrolling dialog.
 */
const DatePicker = ({ value, onChange, min, max, placeholder = 'Select date', className = '' }) => {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => parse(value) || new Date());
  const [pos, setPos] = useState({ left: 0 });
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const selected = parse(value);
  const minD = parse(min);
  const maxD = parse(max);
  const today = new Date();

  useEffect(() => { if (open) setView(parse(value) || new Date()); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Anchor the popup to the field itself (top edge when opening downward,
  // bottom edge when opening upward) so it always sits snugly against the
  // input no matter its real height, and never runs off-screen.
  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const gap = 6;
    const below = window.innerHeight - r.bottom - gap - 8;
    const above = r.top - gap - 8;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - POPUP_W - 8));
    if (below >= POPUP_H || below >= above) {
      setPos({ left, top: r.bottom + gap, maxHeight: Math.max(below, 200) });
    } else {
      setPos({ left, bottom: window.innerHeight - r.top + gap, maxHeight: Math.max(above, 200) });
    }
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (popRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [open]);

  const y = view.getFullYear();
  const m = view.getMonth();
  const first = new Date(y, m, 1).getDay();
  const count = new Date(y, m + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < first; i++) cells.push(null);
  for (let d = 1; d <= count; d++) cells.push(new Date(y, m, d));

  const disabled = (d) => (minD && d < minD) || (maxD && d > maxD);
  const same = (a, b) => a && b && toStr(a) === toStr(b);
  const pick = (d) => { onChange(toStr(d)); setOpen(false); };
  const step = (n) => setView(new Date(y, m + n, 1));

  const label = selected
    ? selected.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '';

  return (
    <>
      <button
        type="button" ref={btnRef} onClick={() => setOpen(o => !o)}
        className={`w-full flex items-center justify-between gap-2 border border-slate-200 rounded-lg px-2.5 py-2 text-xs text-left bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400 ${className}`}
      >
        <span className={`normal-case font-normal ${label ? 'text-slate-800 dark:text-slate-100' : 'text-slate-400'}`}>{label || placeholder}</span>
        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>
      {open && createPortal(
        <div
          ref={popRef}
          style={{ position: 'fixed', top: pos.top, bottom: pos.bottom, left: pos.left, width: POPUP_W, maxHeight: pos.maxHeight, overflowY: 'auto', zIndex: 10050 }}
          className="bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-2xl shadow-2xl p-3 normal-case"
        >
          <div className="flex items-center justify-between mb-2">
            <button type="button" onClick={() => step(-1)} className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-gray-700"><ChevronLeft className="w-4 h-4" /></button>
            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">{MONTHS[m]} {y}</div>
            <button type="button" onClick={() => step(1)} className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-gray-700"><ChevronRight className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-7 text-center text-[10px] font-bold text-slate-400 mb-1">{DAYS.map(d => <div key={d} className="py-1">{d}</div>)}</div>
          <div className="grid grid-cols-7 gap-y-0.5 text-center">
            {cells.map((d, i) => d ? (
              <button
                type="button" key={i} disabled={disabled(d)} onClick={() => pick(d)}
                className={`mx-auto w-8 h-8 rounded-full text-xs font-semibold transition-colors ${
                  same(d, selected) ? 'bg-[#F26B3A] text-white'
                    : disabled(d) ? 'text-slate-300 dark:text-gray-600 cursor-not-allowed'
                      : same(d, today) ? 'ring-1 ring-[#F26B3A] text-[#F26B3A] hover:bg-orange-50'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-gray-700'}`}
              >{d.getDate()}</button>
            ) : <div key={i} />)}
          </div>
          <div className="flex justify-between mt-2 pt-2 border-t border-slate-100 dark:border-gray-700 text-[11px] font-bold">
            <button type="button" onClick={() => { onChange(''); setOpen(false); }} className="px-2 py-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-gray-700">Clear</button>
            <button
              type="button" disabled={disabled(today)} onClick={() => pick(today)}
              className="px-2 py-1 rounded-lg text-[#F26B3A] hover:bg-orange-50 disabled:opacity-40"
            >Today</button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default DatePicker;
