import React, { useEffect, useRef, useState } from 'react';

// Categories come from /ecommerce/categories/ as a flat list; `parent` is the id of the
// main category a subcategory sits under, or null for a main category.

// [main, ...] in display order, each with `subcategories`.
export const buildCategoryTree = (categories) => {
  const ids = new Set(categories.map(c => c.id));
  return categories
    .filter(c => !c.parent || !ids.has(c.parent))
    .map(main => ({ ...main, subcategories: categories.filter(c => c.parent === main.id) }));
};

// name -> the main category it belongs to (a main maps to itself).
export const mainCategoryOf = (tree) => {
  const map = {};
  tree.forEach(main => {
    map[main.name] = main.name;
    main.subcategories.forEach(sub => { map[sub.name] = main.name; });
  });
  return map;
};

// Does a product in `productCategory` show when shopping `selected`? A main category
// shows its own products and those of its subcategories.
export const inCategory = (mainOf, productCategory, selected) =>
  !selected || selected === 'All' || productCategory === selected
  || (mainOf[selected] === selected && mainOf[productCategory] === selected);

// <option>s for a category <select>, subcategories grouped under their main category.
export const CategoryOptions = ({ categories }) => buildCategoryTree(categories).map(main => (
  main.subcategories.length === 0
    ? <option key={main.id} value={main.name}>{main.name}</option>
    : (
      <optgroup key={main.id} label={main.name}>
        <option value={main.name}>{main.name} (main category)</option>
        {main.subcategories.map(sub => <option key={sub.id} value={sub.name}>{sub.name}</option>)}
      </optgroup>
    )
));

// Hover state for CategoryFlyout. Spread `triggerProps(main)` on each main-category button.
// Touch screens have no hover, so there a tap simply opens the category.
export const useCategoryFlyout = () => {
  const [flyout, setFlyout] = useState(null);
  const timer = useRef(null);
  const cancelClose = () => clearTimeout(timer.current);
  const close = () => { cancelClose(); timer.current = setTimeout(() => setFlyout(null), 160); };
  const dismiss = () => { cancelClose(); setFlyout(null); };
  const open = (cat, el) => {
    cancelClose();
    const canHover = typeof window.matchMedia !== 'function' || window.matchMedia('(hover: hover)').matches;
    if (!canHover || !cat.subcategories?.length) { setFlyout(null); return; }
    const r = el.getBoundingClientRect();
    // Below the whole row, so a short label's panel doesn't cover a taller neighbour.
    const row = el.parentElement ? el.parentElement.getBoundingClientRect().bottom : r.bottom;
    setFlyout({ cat, rect: { left: r.left, width: r.width, bottom: Math.max(r.bottom, Math.min(row, r.bottom + 40)) } });
  };
  useEffect(() => {
    if (!flyout) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setFlyout(null); };
    const onScroll = () => setFlyout(null);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('keydown', onKey); };
  }, [flyout]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const triggerProps = (cat) => ({
    onMouseEnter: (e) => open(cat, e.currentTarget),
    onMouseLeave: close,
    onFocus: (e) => open(cat, e.currentTarget),
    onBlur: close,
    'aria-haspopup': cat.subcategories?.length ? 'menu' : undefined,
    'aria-expanded': cat.subcategories?.length ? flyout?.cat.id === cat.id : undefined,
  });
  return { flyout, triggerProps, cancelClose, close, dismiss };
};

// Amazon-style panel listing a main category's subcategories, under the hovered button.
// It is position: fixed so the scrolling category strip can't clip it.
export const CategoryFlyout = ({ state, onPick }) => {
  const { flyout, cancelClose, close, dismiss } = state;
  if (!flyout) return null;
  const { cat, rect } = flyout;
  const subs = cat.subcategories;
  const cols = subs.length > 16 ? 3 : subs.length > 7 ? 2 : 1;
  const width = Math.min(cols * 196 + 24, window.innerWidth - 16);
  const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8));
  const arrow = Math.max(14, Math.min(rect.left + rect.width / 2 - left - 6, width - 26));
  const pick = (name) => { dismiss(); onPick(name); };
  return (
    <div
      role="menu"
      aria-label={`${cat.name} subcategories`}
      onMouseEnter={cancelClose}
      onMouseLeave={close}
      onFocus={cancelClose}
      onBlur={close}
      style={{ top: rect.bottom + 6, left, width }}
      className="fixed z-[70] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-[0_12px_32px_rgba(15,23,42,0.18)]"
    >
      <span
        aria-hidden="true"
        style={{ left: arrow }}
        className="absolute -top-[7px] w-3 h-3 rotate-45 bg-white dark:bg-slate-900 border-l border-t border-slate-200 dark:border-slate-700"
      />
      <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800">
        <p className="text-sm font-extrabold text-[#1B2741] dark:text-white truncate">{cat.name}</p>
        <button type="button" role="menuitem" onClick={() => pick(cat.name)}
          className="shrink-0 text-[11px] font-bold text-orange-600 hover:text-orange-700 hover:underline">
          See all
        </button>
      </div>
      <div className="grid gap-x-1 p-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {subs.map(sub => (
          <button
            key={sub.id}
            type="button"
            role="menuitem"
            title={sub.name}
            onClick={() => pick(sub.name)}
            className="text-left text-[13px] text-slate-600 dark:text-slate-300 hover:text-orange-600 hover:bg-orange-50 dark:hover:bg-slate-800 rounded-lg px-2.5 py-1.5 truncate transition-colors"
          >
            {sub.name}
          </button>
        ))}
      </div>
    </div>
  );
};
