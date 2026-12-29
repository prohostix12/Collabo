import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Layers, Pencil, Search, Trash2, Upload, X } from 'lucide-react';
import api from '../../services/api';

// Admin category list: main categories and subcategories on separate tabs, each
// editable on its own (name, icon, image, main category, order, delete).

const errorText = (err, fallback) => {
  const data = err?.response?.data;
  return (data && typeof data === 'object' ? Object.values(data).flat().join(' ') : null) || fallback;
};

const iconBtn = 'p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-orange-500 hover:bg-orange-50 dark:hover:bg-slate-700 transition-colors';

const CategoryManager = ({ categoriesList, categoryTree, categoryImages = {}, saveCategoryImage, pickCategoryImage, showToast, onChanged }) => {
  const [tab, setTab] = useState('main'); // 'main' | 'sub'
  const [mainFilter, setMainFilter] = useState('all'); // subcategories tab: 'all' or a main category id
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null); // { id, name, icon }
  const [saving, setSaving] = useState(false);

  const subCount = categoriesList.length - categoryTree.length;
  const mainById = useMemo(() => new Map(categoryTree.map(m => [m.id, m])), [categoryTree]);
  const q = search.trim().toLowerCase();

  const mains = categoryTree.filter(m => !q || m.name.toLowerCase().includes(q));
  const subs = categoryTree
    .filter(m => mainFilter === 'all' || m.id === Number(mainFilter))
    .flatMap(m => m.subcategories.map((s, idx) => ({ ...s, main: m, idx })))
    .filter(s => !q || s.name.toLowerCase().includes(q));

  // Saves a new order for one group (the main categories, or one main's subcategories).
  const moveWithin = async (siblings, idx, dir) => {
    const swapped = [...siblings];
    [swapped[idx], swapped[idx + dir]] = [swapped[idx + dir], swapped[idx]];
    const ids = new Map(siblings.map((s, i) => [s.id, swapped[i].id]));
    const ordered = categoryTree.flatMap(c => [c, ...c.subcategories]).map(c => ids.get(c.id) ?? c.id);
    try { await api.post('/ecommerce/categories/reorder/', { ids: ordered }); }
    catch (err) { showToast('Failed to save order', 'error'); }
    onChanged();
  };

  const setParent = async (cat, parentId) => {
    try {
      await api.patch(`/ecommerce/categories/${cat.id}/`, { parent: parentId ? Number(parentId) : null });
      showToast(parentId ? `"${cat.name}" moved under "${mainById.get(Number(parentId))?.name}"` : `"${cat.name}" is now a main category`);
    } catch (err) {
      showToast(errorText(err, 'Failed to move category'), 'error');
    }
    onChanged();
  };

  const saveEdit = async () => {
    const name = editing.name.trim();
    if (!name) { showToast('Give the category a name', 'error'); return; }
    setSaving(true);
    try {
      await api.patch(`/ecommerce/categories/${editing.id}/`, { name, icon: editing.icon.trim() || '📦' });
      showToast('Category updated');
      setEditing(null);
      onChanged();
    } catch (err) {
      showToast(errorText(err, 'Failed to save category'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (cat) => {
    const message = cat.subcategories?.length
      ? `Delete main category "${cat.name}"? Its ${cat.subcategories.length} subcategories will become main categories.`
      : `Delete category "${cat.name}"?`;
    if (!window.confirm(message)) return;
    try {
      await api.delete(`/ecommerce/categories/${cat.id}/`);
      showToast(`"${cat.name}" deleted`);
      onChanged();
    } catch (err) {
      showToast('Failed to delete category', 'error');
    }
  };

  const imageControls = (cat) => (
    <>
      <label title="Upload image" className={`${iconBtn} cursor-pointer`}>
        <Upload className="w-4 h-4" />
        <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
          const d = await pickCategoryImage(e.target.files[0]); e.target.value = '';
          if (!d) return;
          try { await saveCategoryImage(cat.name, d); showToast('Category image updated'); }
          catch (err) { showToast('Failed to save image', 'error'); }
        }} />
      </label>
      {categoryImages[cat.name] && (
        <button type="button" title="Remove image" className={`${iconBtn} hover:!text-rose-500 hover:!bg-rose-50`} onClick={async () => {
          try { await saveCategoryImage(cat.name, ''); showToast('Category image removed'); }
          catch (err) { showToast('Failed to remove image', 'error'); }
        }}>
          <X className="w-4 h-4" />
        </button>
      )}
    </>
  );

  const orderControls = (siblings, idx) => (
    <div className="flex flex-col -my-1">
      <button type="button" title="Move up" disabled={idx === 0} onClick={() => moveWithin(siblings, idx, -1)} className="p-0.5 text-slate-400 hover:text-orange-500 disabled:opacity-20 disabled:cursor-not-allowed">
        <ChevronUp className="w-3.5 h-3.5" />
      </button>
      <button type="button" title="Move down" disabled={idx === siblings.length - 1} onClick={() => moveWithin(siblings, idx, 1)} className="p-0.5 text-slate-400 hover:text-orange-500 disabled:opacity-20 disabled:cursor-not-allowed">
        <ChevronDown className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const nameCell = (cat, big, extra) => {
    if (editing?.id === cat.id) {
      return (
        <form className="flex items-center gap-2 flex-1 min-w-[220px]" onSubmit={(e) => { e.preventDefault(); saveEdit(); }}>
          <input
            aria-label="Icon"
            value={editing.icon}
            onChange={(e) => setEditing({ ...editing, icon: e.target.value })}
            className="w-12 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg py-1.5 text-base"
          />
          <input
            aria-label="Category name"
            autoFocus
            value={editing.name}
            onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
            className="flex-1 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg py-1.5 px-2.5 text-xs font-bold dark:text-white"
          />
          <button type="submit" disabled={saving} title="Save" className="p-1.5 rounded-lg bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50"><Check className="w-4 h-4" /></button>
          <button type="button" onClick={() => setEditing(null)} title="Cancel" className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"><X className="w-4 h-4" /></button>
        </form>
      );
    }
    return (
      <div className="flex items-center gap-3 font-bold min-w-0 flex-1">
        {categoryImages[cat.name]
          ? <img src={categoryImages[cat.name]} alt={cat.name} className={big ? 'w-8 h-8 object-contain shrink-0' : 'w-6 h-6 object-contain shrink-0'} />
          : <span className={`${big ? 'text-2xl' : 'text-lg'} shrink-0`}>{cat.icon}</span>}
        <span className={`truncate dark:text-white ${big ? 'text-[13px]' : 'font-semibold text-slate-700 dark:text-slate-200'}`}>{cat.name}</span>
        {extra}
      </div>
    );
  };

  const editButton = (cat) => editing?.id !== cat.id && (
    <button type="button" title="Edit name and icon" onClick={() => setEditing({ id: cat.id, name: cat.name, icon: cat.icon || '📦' })} className={iconBtn}>
      <Pencil className="w-4 h-4" />
    </button>
  );

  const deleteButton = (cat) => (
    <button type="button" title="Delete" onClick={() => remove(cat)} className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 rounded-lg border border-rose-100 dark:border-rose-900/30">
      <Trash2 className="w-4 h-4" />
    </button>
  );

  const tabBtn = (id, label, count) => (
    <button
      type="button"
      onClick={() => { setTab(id); setEditing(null); }}
      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${tab === id ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'}`}
    >
      {label} <span className="ml-1 text-[10px] text-slate-400">{count}</span>
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-extrabold text-sm dark:text-white">Product Categories</h3>
          <p className="text-[11px] text-slate-400 font-semibold">Shoppers see the main categories; hovering one lists its subcategories.</p>
        </div>
        <div className="relative w-full sm:w-56">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
          <input
            type="search"
            aria-label="Search categories"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === 'main' ? 'Search main categories' : 'Search subcategories'}
            className="w-full py-1.5 pl-8 pr-3 text-xs font-bold"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
          {tabBtn('main', 'Main Categories', categoryTree.length)}
          {tabBtn('sub', 'Subcategories', subCount)}
        </div>
        {tab === 'sub' && (
          <select aria-label="Show subcategories of" value={mainFilter} onChange={(e) => setMainFilter(e.target.value)} className="py-1.5 px-2.5 text-xs font-semibold">
            <option value="all">All main categories</option>
            {categoryTree.map(m => <option key={m.id} value={m.id}>{m.name} ({m.subcategories.length})</option>)}
          </select>
        )}
      </div>

      <div className="max-h-[640px] overflow-y-auto pr-1 rounded-2xl border border-slate-100 dark:border-slate-700/50 divide-y divide-slate-100 dark:divide-slate-800">
        {categoriesList.length === 0 && <p className="text-xs text-slate-500 font-semibold text-center py-6">No categories yet.</p>}

        {tab === 'main' && categoriesList.length > 0 && (mains.length === 0
          ? <p className="text-xs text-slate-500 font-semibold text-center py-6">No main categories match "{search}".</p>
          : mains.map(main => (
            <div key={main.id} className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900">
              {nameCell(main, true, (
                <button
                  type="button"
                  onClick={() => { setTab('sub'); setMainFilter(String(main.id)); setSearch(''); setEditing(null); }}
                  title="Show its subcategories"
                  className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 hover:text-orange-600 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full px-2 py-0.5"
                >
                  <Layers className="w-3 h-3" /> {main.subcategories.length} sub
                </button>
              ))}
              <div className="flex items-center gap-1.5">
                {!q && orderControls(categoryTree, categoryTree.indexOf(main))}
                {editButton(main)}
                {imageControls(main)}
                {deleteButton(main)}
              </div>
            </div>
          )))}

        {tab === 'sub' && categoriesList.length > 0 && (subs.length === 0
          ? <p className="text-xs text-slate-500 font-semibold text-center py-6">{q ? `No subcategories match "${search}".` : 'This main category has no subcategories yet.'}</p>
          : subs.map(sub => (
            <div key={sub.id} className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900">
              {nameCell(sub, false, mainFilter === 'all' && (
                <span className="shrink-0 text-[10px] font-bold text-slate-400 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full px-2 py-0.5 truncate max-w-[160px]">{sub.main.name}</span>
              ))}
              <div className="flex items-center gap-1.5">
                <select
                  aria-label={`Main category for ${sub.name}`}
                  title="Move to another main category"
                  value={sub.main.id}
                  onChange={(e) => setParent(sub, e.target.value)}
                  className="max-w-[160px] py-1 px-1.5 text-[11px] font-semibold"
                >
                  <option value="">Make it a main category</option>
                  {categoryTree.map(m => <option key={m.id} value={m.id}>Under: {m.name}</option>)}
                </select>
                {!q && mainFilter !== 'all' && orderControls(sub.main.subcategories, sub.idx)}
                {editButton(sub)}
                {imageControls(sub)}
                {deleteButton(sub)}
              </div>
            </div>
          )))}
      </div>
      {tab === 'sub' && mainFilter === 'all' && subs.length > 0 && (
        <p className="text-[11px] text-slate-400">To change the order of subcategories, pick their main category above.</p>
      )}
    </div>
  );
};

export default CategoryManager;
