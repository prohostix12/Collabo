import React, { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { BulkReport, categoryNote, previewNote } from './BulkUploadReport';

// Choices the uploader makes in the preview: a category for products whose category wasn't
// found, and "Upload anyway" for products skipped only because their name or SKU matches
// another product. Each change rechecks the already uploaded file (no new upload; quick
// clicks are sent as one) and updates the preview; the import and the report use the same
// choices. A stale answer never replaces a newer one.
export const useCategoryChoices = ({ preview, setPreview, defaultCategory }) => {
  const [overrides, setOverrides] = useState({});
  const [anyway, setAnyway] = useState([]);
  const [rechecking, setRechecking] = useState(false);
  const seq = useRef(0);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const recheck = (nextOverrides, nextAnyway) => {
    if (!preview?.check_id) return;
    const mine = ++seq.current;
    setRechecking(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const body = { dry_run: 'true', check_id: preview.check_id, category_overrides: nextOverrides, upload_anyway: nextAnyway };
        if (defaultCategory) body.default_category = defaultCategory;
        const res = await api.post('/ecommerce/products/import-csv/', body, { timeout: 180000 });
        if (mine === seq.current) setPreview(res.data);
      } catch (err) {
        if (mine === seq.current) toast.error(err.response?.data?.error || 'Could not update the preview. Please try again.');
      } finally {
        if (mine === seq.current) setRechecking(false);
      }
    }, 400);
  };
  const choose = (handle, category) => {
    const next = { ...overrides };
    if (category) next[handle] = category; else delete next[handle];
    setOverrides(next);
    recheck(next, anyway);
  };
  const uploadAnyway = (handles, on) => {
    const set = new Set(anyway);
    handles.forEach((h) => (on ? set.add(h) : set.delete(h)));
    const next = [...set];
    setAnyway(next);
    recheck(overrides, next);
  };
  const reset = () => { seq.current += 1; clearTimeout(timer.current); setOverrides({}); setAnyway([]); setRechecking(false); };
  return { overrides, anyway, rechecking, choose, uploadAnyway, reset };
};

// The bulk upload window, shared by the admin catalog and the seller dashboard. The parent
// keeps the state and does the requests; this only lays them out.
//
// One type scale (Inter 400/500/600 only; the site doesn't load heavier weights):
// title 16px, body and controls 14px, help text and details 12px.

const fmt = (n) => Number(n || 0).toLocaleString('en-IN');

const RESULTS = [
  { key: 'new', label: 'Will be added', done: 'Imported', dot: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300', tag: 'New' },
  { key: 'duplicate', label: 'Already exist', dot: 'bg-amber-500', badge: 'bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300', tag: 'Exists' },
  { key: 'skipped', label: 'Skipped', dot: 'bg-slate-400', badge: 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-700 dark:text-slate-300', tag: 'Skipped' },
];
const kindOf = (it) => (it.status === 'created' ? 'new' : it.status);
const countOf = (preview, key) => (key === 'new' ? (preview.new_count ?? preview.created_count ?? 0) : preview[`${key}_count`] || 0);

const input = 'h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm '
  + 'focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20 '
  + 'dark:border-slate-600 dark:bg-slate-800 dark:text-white';
const secondaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium '
  + 'text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700';
const primaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-orange-600 px-4 text-sm font-medium text-white '
  + 'shadow-sm hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50';

const Step = ({ n, title, hint, children }) => (
  <section className="space-y-3">
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{n}</span>
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h3>
        {hint && <p className="mt-0.5 text-sm leading-6 text-slate-600 dark:text-slate-400">{hint}</p>}
      </div>
    </div>
    <div className="pl-9">{children}</div>
  </section>
);

const Field = ({ id, label, help, children }) => (
  <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-[1fr_13rem] sm:items-center">
    <div>
      <label htmlFor={id} className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</label>
      {help && <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">{help}</p>}
    </div>
    {children}
  </div>
);

const ItemRow = ({ it, done, categoryOptions, chosen, onChoose, anyway, onAnyway, disabled }) => {
  const kind = kindOf(it);
  const canChoose = !done && categoryOptions && onChoose && (it.category_missing || it.category_how === 'chosen');
  const canAnyway = !done && onAnyway && (it.can_upload_anyway || it.upload_anyway);
  const meta = RESULTS.find((r) => r.key === kind) || RESULTS[2];
  const detail = kind === 'new'
    ? `${it.upload_anyway ? `Uploading anyway (${it.anyway_why}) · ` : ''}${it.category}${categoryNote(it)} · ₹${it.price} · stock ${it.stock} · ${it.images} photo${it.images === 1 ? '' : 's'}${it.variants > 1 ? ` · ${it.variants} options in file (first one imported)` : ''}`
    : kind === 'duplicate' && it.existing_id
      ? `${it.reason} · ₹${it.existing_price} · stock ${it.existing_stock} · left unchanged`
      : it.reason;  // skipped (same name but another SKU, same SKU but another name, …) or repeated in the file
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
        {it.image && (
          <img src={it.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-contain"
            onError={(e) => { e.currentTarget.style.display = 'none'; }} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-slate-900 dark:text-white" title={it.name || it.handle}>{it.name || it.handle}</p>
        <p className="truncate text-xs text-slate-500 dark:text-slate-400" title={detail}>{detail}</p>
      </div>
      {canChoose ? (
        <select
          aria-label={`Category for ${it.name || it.handle}`}
          value={chosen || ''}
          disabled={disabled}
          onChange={(e) => onChoose(it.handle, e.target.value)}
          className={`h-9 w-48 shrink-0 rounded-lg border px-2 text-sm shadow-sm focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20 disabled:opacity-60 dark:bg-slate-800 dark:text-white ${chosen
            ? 'border-emerald-400 bg-emerald-50/50 text-slate-900 dark:border-emerald-500/50'
            : 'border-amber-400 bg-white text-slate-700 dark:border-amber-500/50'}`}
        >
          <option value="">Choose category…</option>
          {categoryOptions}
        </select>
      ) : null}
      {canAnyway ? (
        <label className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium shadow-sm ${anyway
          ? 'border-emerald-400 bg-emerald-50/50 text-emerald-800 dark:border-emerald-500/50 dark:bg-emerald-500/10 dark:text-emerald-200'
          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'} ${disabled ? 'pointer-events-none opacity-60' : ''}`}
          title={anyway ? 'This product will be added. Untick to skip it again.' : 'Add this product even though its name or SKU matches another product'}>
          <input type="checkbox" checked={!!anyway} disabled={disabled}
            onChange={(e) => onAnyway([it.handle], e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500" />
          Upload anyway
        </label>
      ) : !canChoose && (
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${meta.badge}`}>
          {kind === 'new' && done ? 'Added' : meta.tag}
        </span>
      )}
    </li>
  );
};

export default function BulkUploadDialog({
  title = 'Bulk upload products',
  subtitle = 'Add many products at once from an Excel or CSV file.',
  intro, templates = [], file, onFile, maxMb = 25,
  categoryField = null,
  preview, filter, onFilter, busy, progress,
  onPreview, onImport, onClose, reportCategory = '', note = '',
  categoryOptions = null, categoryChoices = null, uploadPct = null,
}) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const pick = (f) => { if (f) onFile(f); };
  const done = preview && preview.dry_run === false;
  const items = (preview?.items || []).filter((it) => filter === 'all' || kindOf(it) === filter);
  const rechecking = !!categoryChoices?.rechecking;
  const canImport = preview && preview.dry_run && preview.new_count > 0;
  const missing = preview?.dry_run ? preview.category_missing_count || 0 : 0;
  const chosenCount = categoryChoices ? Object.keys(categoryChoices.overrides).length : 0;
  const anywaySet = new Set(categoryChoices?.anyway || []);
  const canAnyway = preview?.dry_run ? preview.can_upload_anyway_count || 0 : 0;
  const anywayShown = (preview?.items || []).filter((it) => it.can_upload_anyway).map((it) => it.handle);
  const pct = progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : 0;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/50 p-4" onClick={busy ? undefined : onClose}>
      <div
        role="dialog" aria-modal="true" aria-labelledby="bulk-upload-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white font-sans text-slate-900 shadow-xl dark:bg-slate-900 dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-orange-600 dark:bg-orange-500/10">
            <Upload className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="bulk-upload-title" className="text-base font-semibold leading-6">{title}</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body: the only part that scrolls */}
        <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-6 py-6 text-sm">
          <Step n="1" title="Get the template" hint={intro}>
            <div className="flex flex-wrap gap-2">
              {templates.map((t) => (
                <button key={t.label} type="button" onClick={t.onClick} className={secondaryBtn}>
                  {t.icon === 'sheet' ? <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> : <Download className="h-4 w-4 text-slate-500" />}
                  {t.label}
                </button>
              ))}
            </div>
          </Step>

          <Step n="2" title="Choose your file">
            <div
              role="button" tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files?.[0]); }}
              className={`cursor-pointer rounded-lg border-2 border-dashed px-4 transition-colors ${dragging ? 'border-orange-500 bg-orange-50/60 dark:bg-orange-500/10' : 'border-slate-300 hover:border-slate-400 dark:border-slate-600'} ${file ? 'py-3' : 'py-7 text-center'}`}
            >
              {file ? (
                <div className="flex items-center gap-3">
                  <FileSpreadsheet className="h-8 w-8 shrink-0 text-emerald-600" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{file.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{(file.size / 1024 / 1024).toFixed(1)} MB</p>
                  </div>
                  <span className="text-sm font-medium text-orange-600 hover:text-orange-700">Change</span>
                </div>
              ) : (
                <>
                  <FileSpreadsheet className="mx-auto h-8 w-8 text-slate-400" />
                  <p className="mt-2 text-sm"><span className="font-medium text-orange-600">Click to choose a file</span> <span className="text-slate-500">or drag it here</span></p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Excel (.xlsx) or CSV, up to {maxMb} MB</p>
                </>
              )}
              <input ref={inputRef} type="file" accept=".xlsx,.csv,text/csv" className="hidden"
                onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
          </Step>

          {/* Stock always comes from the file (blank means 0). */}
          {categoryField && (
            <Step n="3" title="Options">
              <Field id="bulk-default-category" label="Unmatched category" help="For products whose category matches no existing one.">
                {categoryField(input)}
              </Field>
            </Step>
          )}

          {preview && (
            <section className="space-y-4 border-t border-slate-200 pt-6 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold">{done ? 'Import result' : 'Preview'}</h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {done ? 'The products below were saved.' : 'Nothing is saved until you click Import. Click a number to see those products.'}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3">
                {RESULTS.map((r) => {
                  const n = countOf(preview, r.key);
                  const active = filter === r.key;
                  return (
                    <button key={r.key} type="button" disabled={n === 0} onClick={() => onFilter(active ? 'all' : r.key)} aria-pressed={active}
                      className={`rounded-lg border px-4 py-3 text-left transition-colors disabled:cursor-default disabled:opacity-60 ${active
                        ? 'border-orange-500 bg-orange-50/50 ring-1 ring-orange-500 dark:bg-orange-500/10'
                        : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'}`}>
                      <span className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <span className={`h-2 w-2 rounded-full ${r.dot}`} />{done && r.done ? r.done : r.label}
                      </span>
                      <span className="mt-1 block text-2xl font-semibold tabular-nums">{fmt(n)}</span>
                    </button>
                  );
                })}
              </div>

              {categoryOptions && categoryChoices && (missing > 0 || chosenCount > 0) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
                  <p className="min-w-0 flex-1">
                    {missing > 0
                      ? `${fmt(missing)} product${missing === 1 ? ' was' : 's were'} skipped because the category wasn’t found. Choose a category for each on the right of the list.`
                      : 'Every product now has a category.'}
                    {chosenCount > 0 && ` ${fmt(chosenCount)} chosen so far.`}
                  </p>
                  {missing > 0 && filter !== 'skipped' && (
                    <button type="button" onClick={() => onFilter('skipped')} className="text-sm font-medium text-orange-700 hover:text-orange-800 dark:text-orange-300">Show them</button>
                  )}
                </div>
              )}

              {categoryChoices?.uploadAnyway && (canAnyway > 0 || anywaySet.size > 0) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-100">
                  <p className="w-full">
                    {canAnyway > 0
                      ? `${fmt(canAnyway)} product${canAnyway === 1 ? ' was' : 's were'} skipped because the name or the SKU matches another product. Tick “Upload anyway” on the ones you still want to add.`
                      : 'No products are left skipped for a name or SKU match.'}
                    {anywaySet.size > 0 && ` ${fmt(anywaySet.size)} ticked, shown under Will be added.`}
                  </p>
                  {canAnyway > 0 && filter !== 'skipped' && (
                    <button type="button" onClick={() => onFilter('skipped')} className="text-sm font-medium text-orange-700 hover:text-orange-800 dark:text-orange-300">Show them</button>
                  )}
                  {anywayShown.length > 0 && (
                    <button type="button" disabled={busy} onClick={() => categoryChoices.uploadAnyway(anywayShown, true)}
                      className="text-sm font-medium text-orange-700 hover:text-orange-800 disabled:opacity-50 dark:text-orange-300">
                      {anywayShown.length === 1 ? 'Upload it anyway' : `Upload all ${fmt(anywayShown.length)} anyway`}
                    </button>
                  )}
                  {anywaySet.size > 0 && (
                    <button type="button" disabled={busy} onClick={() => categoryChoices.uploadAnyway([...anywaySet], false)}
                      className="text-sm font-medium text-slate-600 hover:text-slate-800 disabled:opacity-50 dark:text-slate-300">Clear ticks</button>
                  )}
                </div>
              )}

              <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                  <span>{filter === 'all' ? 'All products' : RESULTS.find((r) => r.key === filter)?.label}</span>
                  {filter !== 'all' && (
                    <button type="button" onClick={() => onFilter('all')} className="font-medium text-orange-600 hover:text-orange-700">Show all</button>
                  )}
                </div>
                {items.length ? (
                  <ul className={`max-h-72 divide-y divide-slate-100 overflow-y-auto transition-opacity dark:divide-slate-800 ${rechecking ? 'opacity-60' : ''}`}>
                    {items.map((it, i) => (
                      <ItemRow key={`${it.handle || it.line || ''}-${i}`} it={it} done={done}
                        categoryOptions={categoryOptions} chosen={categoryChoices?.overrides[it.handle]}
                        onChoose={categoryChoices?.choose} anyway={anywaySet.has(it.handle)}
                        onAnyway={categoryChoices?.uploadAnyway} disabled={busy} />
                    ))}
                  </ul>
                ) : (
                  <p className="px-4 py-6 text-center text-sm text-slate-500">No products to show here.</p>
                )}
              </div>
              {previewNote(preview, filter) && <p className="text-xs text-slate-500 dark:text-slate-400">{previewNote(preview, filter)}</p>}

              <BulkReport preview={preview} defaultCategory={reportCategory} overrides={categoryChoices?.overrides}
                anyway={categoryChoices?.anyway} />
              {note && canImport && <p className="text-sm text-amber-700 dark:text-amber-300">{note}</p>}
            </section>
          )}
        </div>

        {/* Footer: always visible */}
        <div className="flex shrink-0 items-center gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0 flex-1">
            {busy && !progress && uploadPct !== null ? (
              <div className="space-y-1.5">
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div className={`h-full rounded-full bg-orange-600 transition-all ${uploadPct >= 100 ? 'animate-pulse' : ''}`} style={{ width: `${uploadPct}%` }} />
                </div>
                <p className="text-xs text-slate-500">{uploadPct < 100 ? `Uploading the file… ${uploadPct}%` : 'Checking products…'}</p>
              </div>
            ) : rechecking && !progress ? (
              <p className="text-xs text-slate-500">Updating the preview with your choices…</p>
            ) : progress ? (
              <div className="space-y-1.5">
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div className="h-full rounded-full bg-orange-600 transition-all" style={{ width: `${pct}%` }} />
                </div>
                <p className="text-xs text-slate-500">Importing {fmt(progress.done)} of {fmt(progress.total)}…</p>
              </div>
            ) : (
              <p className="hidden text-xs text-slate-500 sm:block">{canImport ? `${fmt(preview.new_count)} products ready to import.` : 'You’ll see a preview before anything is saved.'}</p>
            )}
          </div>
          <button type="button" onClick={onClose} disabled={busy} className={secondaryBtn}>Cancel</button>
          {canImport ? (
            <button type="button" onClick={onImport} disabled={busy || rechecking} className={primaryBtn}>
              {busy ? 'Importing…' : `Import ${fmt(preview.new_count)} product${preview.new_count === 1 ? '' : 's'}`}
            </button>
          ) : preview?.dry_run ? (
            <button type="button" disabled className={primaryBtn}>{rechecking ? 'Updating…' : 'Nothing to import yet'}</button>
          ) : (
            <button type="button" onClick={onPreview} disabled={busy || !file} className={primaryBtn}>
              {busy ? (uploadPct !== null && uploadPct < 100 ? `Uploading ${uploadPct}%…` : 'Checking products…') : 'Preview'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
