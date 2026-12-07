import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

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
/** 'YYYY-MM-DD' for the same calendar day `n` years ago (e.g. a minimum-age cut-off). */
export const yearsAgoStr = (n) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); return toStr(d); };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const POPUP_W = 288;
const POPUP_H = 360;   // typical height, only used to pick above/below
const YEARS_PER_PAGE = 12;

const DEFAULT_BTN = 'w-full flex items-center justify-between gap-2 border border-slate-200 rounded-lg px-2.5 py-2 text-xs text-left bg-white dark:bg-gray-900 focus:outline-none focus:ring-1 focus:ring-orange-400';

/**
 * Rounded, Collabo-styled calendar dropdown that replaces the browser's native
 * date popup (which can't be styled). Rendered in a portal so it is never
 * clipped by a scrolling dialog.
 *
 * Click the month/year title to jump to a month grid, then a year grid — handy
 * for dates far from today such as a date of birth.
 *
 * Props:
 *   value / onChange      'YYYY-MM-DD' string ('' when empty)
 *   min / max             optional 'YYYY-MM-DD' bounds
 *   placeholder           text when empty
 *   className             extra classes appended to the default field style
 *   buttonClassName       replaces the default field style entirely
 *   openTo                'YYYY-MM-DD' to show when the value is empty (default: today, clamped to min/max)
 *   startIn               'days' | 'years' — first view when the value is empty
 *   showToday             show the "Today" shortcut (default true)
 *   icon                  optional element shown at the left of the field
 */
const DatePicker = ({
  value, onChange, min, max, placeholder = 'Select date', className = '', buttonClassName,
  openTo, startIn = 'days', showToday = true, icon = null,
}) => {
  const minD = parse(min);
  const maxD = parse(max);
  const initialView = () => {
    const v = parse(value) || parse(openTo) || new Date();
    if (maxD && v > maxD) return new Date(maxD.getFullYear(), maxD.getMonth(), 1);
    if (minD && v < minD) return new Date(minD.getFullYear(), minD.getMonth(), 1);
    return v;
  };
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(initialView);
  const [mode, setMode] = useState('days');   // 'days' | 'months' | 'years'
  const [pos, setPos] = useState({ left: 0 });
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const selected = parse(value);
  const today = new Date();

  useEffect(() => {
    if (!open) return;
    setView(initialView());
    setMode(!value && startIn === 'years' ? 'years' : 'days');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const monthDisabled = (yy, mm) => (minD && new Date(yy, mm + 1, 0) < minD) || (maxD && new Date(yy, mm, 1) > maxD);
  const yearDisabled = (yy) => (minD && yy < minD.getFullYear()) || (maxD && yy > maxD.getFullYear());
  const same = (a, b) => a && b && toStr(a) === toStr(b);
  const pick = (d) => { onChange(toStr(d)); setOpen(false); };
  const yearStart = Math.floor(y / YEARS_PER_PAGE) * YEARS_PER_PAGE;
  const step = (n) => {
    if (mode === 'days') setView(new Date(y, m + n, 1));
    else if (mode === 'months') setView(new Date(y + n, m, 1));
    else setView(new Date(y + n * YEARS_PER_PAGE, m, 1));
  };

  const label = selected
    ? selected.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '';
  const title = mode === 'days' ? `${MONTHS[m]} ${y}` : mode === 'months' ? `${y}` : `${yearStart} – ${yearStart + YEARS_PER_PAGE - 1}`;
  const navBtn = 'w-8 h-8 flex items-center justify-center rounded-full text-slate-500 hover:bg-orange-50 hover:text-[#F26B3A] dark:hover:bg-gray-700 transition-colors disabled:opacity-30';
  const gridBtn = (isSel, isDis, isNow) => `h-10 rounded-xl text-xs font-bold transition-colors ${
    isSel ? 'bg-[#F26B3A] text-white shadow-sm'
      : isDis ? 'text-slate-300 dark:text-gray-600 cursor-not-allowed'
        : isNow ? 'ring-1 ring-[#F26B3A] text-[#F26B3A] hover:bg-orange-50'
          : 'text-slate-700 dark:text-slate-200 hover:bg-orange-50 hover:text-[#F26B3A] dark:hover:bg-gray-700'}`;

  return (
    <>
      <button
        type="button" ref={btnRef} onClick={() => setOpen(o => !o)}
        className={buttonClassName || `${DEFAULT_BTN} ${className}`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {icon}
          <span className={`normal-case truncate ${label ? 'text-slate-800 dark:text-slate-100' : 'text-slate-400'}`}>{label || placeholder}</span>
        </span>
        <Calendar className={`w-4 h-4 shrink-0 ${open ? 'text-[#F26B3A]' : 'text-slate-400'}`} />
      </button>
      {open && createPortal(
        <div
          ref={popRef}
          style={{ position: 'fixed', top: pos.top, bottom: pos.bottom, left: pos.left, width: POPUP_W, maxHeight: pos.maxHeight, overflowY: 'auto', zIndex: 100050 }}
          className="bg-white dark:bg-gray-800 border border-orange-100 dark:border-gray-700 rounded-3xl shadow-2xl shadow-orange-900/10 p-3 normal-case tracking-normal"
        >
          <div className="flex items-center justify-between mb-2">
            <button type="button" onClick={() => step(-1)} className={navBtn}><ChevronLeft className="w-4 h-4" /></button>
            <button
              type="button"
              onClick={() => setMode(mode === 'days' ? 'years' : mode === 'years' ? 'days' : 'years')}
              className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:bg-orange-50 hover:text-[#F26B3A] dark:hover:bg-gray-700 transition-colors"
              title={mode === 'days' ? 'Choose year' : 'Back to days'}
            >
              {title}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${mode !== 'days' ? 'rotate-180' : ''}`} />
            </button>
            <button type="button" onClick={() => step(1)} className={navBtn}><ChevronRight className="w-4 h-4" /></button>
          </div>

          {mode === 'days' && (
            <>
              <div className="grid grid-cols-7 text-center text-[10px] font-bold text-slate-400 mb-1">{DAYS.map(d => <div key={d} className="py-1">{d}</div>)}</div>
              <div className="grid grid-cols-7 gap-y-0.5 text-center">
                {cells.map((d, i) => d ? (
                  <button
                    type="button" key={i} disabled={disabled(d)} onClick={() => pick(d)}
                    className={`mx-auto w-8 h-8 rounded-full text-xs font-semibold transition-colors ${
                      same(d, selected) ? 'bg-[#F26B3A] text-white shadow-sm'
                        : disabled(d) ? 'text-slate-300 dark:text-gray-600 cursor-not-allowed'
                          : same(d, today) ? 'ring-1 ring-[#F26B3A] text-[#F26B3A] hover:bg-orange-50'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-orange-50 hover:text-[#F26B3A] dark:hover:bg-gray-700'}`}
                  >{d.getDate()}</button>
                ) : <div key={i} />)}
              </div>
            </>
          )}

          {mode === 'months' && (
            <div className="grid grid-cols-3 gap-2 py-1">
              {MONTHS.map((name, i) => (
                <button
                  type="button" key={name} disabled={monthDisabled(y, i)}
                  onClick={() => { setView(new Date(y, i, 1)); setMode('days'); }}
                  className={gridBtn(selected && selected.getFullYear() === y && selected.getMonth() === i, monthDisabled(y, i), today.getFullYear() === y && today.getMonth() === i)}
                >{name.slice(0, 3)}</button>
              ))}
            </div>
          )}

          {mode === 'years' && (
            <div className="grid grid-cols-3 gap-2 py-1">
              {Array.from({ length: YEARS_PER_PAGE }, (_, i) => yearStart + i).map(yy => (
                <button
                  type="button" key={yy} disabled={yearDisabled(yy)}
                  onClick={() => { setView(new Date(yy, m, 1)); setMode('months'); }}
                  className={gridBtn(selected && selected.getFullYear() === yy, yearDisabled(yy), today.getFullYear() === yy)}
                >{yy}</button>
              ))}
            </div>
          )}

          <div className="flex justify-between mt-2 pt-2 border-t border-slate-100 dark:border-gray-700 text-[11px] font-bold">
            <button type="button" onClick={() => { onChange(''); setOpen(false); }} className="px-3 py-1 rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-gray-700">Clear</button>
            {showToday && (
              <button
                type="button" disabled={disabled(today)} onClick={() => pick(today)}
                className="px-3 py-1 rounded-full text-[#F26B3A] hover:bg-orange-50 disabled:opacity-40"
              >Today</button>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default DatePicker;
