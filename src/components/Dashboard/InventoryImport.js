import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Download, FileSpreadsheet, History, Search, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { appendUploadFile, uploadProgress } from '../../services/bulkImport';

// Inventory file upload (stock, SKU, HS code, country of origin, location, bin for
// products that already exist) and the record of every upload, line by line.

const FIELD_LABELS = {
  stock: 'Stock', sku: 'SKU', hs_code: 'HS Code', country_of_origin: 'Country of Origin',
  stock_location: 'Location', bin_name: 'Bin',
};
const STATUS = {
  updated: { label: 'Updated', badge: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' },
  unchanged: { label: 'No change', badge: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200' },
  not_found: { label: 'Not found', badge: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200' },
  skipped: { label: 'Skipped', badge: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' },
};
const fmt = (n) => Number(n || 0).toLocaleString('en-IN');

// SKU and warehouse/customs fields, as the product form edits them.
export const EMPTY_CODES = { sku: '', hs_code: '', country_of_origin: '', stock_location: '', bin_name: '' };
export const codesOf = (p) => Object.fromEntries(Object.keys(EMPTY_CODES).map((k) => [k, (p && p[k]) || '']));
const CODE_INPUTS = [
  ['sku', 'SKU', 64, 'e.g. 25097_gold_rose_1pc'],
  ['hs_code', 'HS Code', 20, 'e.g. 67021000'],
  ['country_of_origin', 'Country of Origin', 60, 'e.g. IN or CN'],
  ['stock_location', 'Location', 100, 'e.g. Shop Location'],
  ['bin_name', 'Bin', 100, 'Shelf or bin'],
];

// Grid cells for those fields; drop them into the product form's field grid.
export const InventoryCodeFields = ({ value, onChange, inputClass, labelClass }) => CODE_INPUTS.map(([key, label, max, hint]) => (
  <div key={key}>
    <label className={labelClass}>{label}</label>
    <input
      type="text"
      maxLength={max}
      placeholder={hint}
      aria-label={label}
      value={value[key] || ''}
      onChange={(e) => onChange({ ...value, [key]: e.target.value })}
      className={inputClass}
    />
  </div>
));

// "Stock 10 → 191 · upload #1, 29 Dec" for a product the last inventory upload changed.
export const UploadChangeNote = ({ change, className = '' }) => {
  if (!change?.changes) return null;
  const parts = Object.entries(change.changes).map(([f, c]) => (f === 'stock' ? `Stock ${c.old} → ${c.new}` : FIELD_LABELS[f] || f));
  const day = change.date ? new Date(change.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '';
  return (
    <p className={`text-[10.5px] text-[#1B6B6B] truncate ${className}`} title={`Inventory upload #${change.upload} (${change.file_name})`}>
      Updated by upload #{change.upload}{day ? `, ${day}` : ''}: {parts.join(', ')}
    </p>
  );
};
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');

// Saves a CSV the server sends (the browser can't add the login header to a plain link).
const saveCsv = async (url, params, fallbackName) => {
  try {
    const res = await api.get(url, { params, responseType: 'blob', timeout: 300000 });
    const name = /filename="([^"]+)"/.exec(res.headers?.['content-disposition'] || '')?.[1] || fallbackName;
    const href = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = href; a.download = name; a.click();
    URL.revokeObjectURL(href);
  } catch (err) {
    let msg = 'Could not download. Please try again.';
    try { msg = JSON.parse(await err.response.data.text()).error || msg; } catch { /* not JSON */ }
    toast.error(msg);
  }
};

// The lines of a file that match no product in the catalog, with every column of the file,
// so they can be added with the product bulk upload. From a check (checkId) or an upload (importId).
const NotFoundDownload = ({ count, checkId, importId, className = '' }) => {
  const [busy, setBusy] = useState(false);
  if (!count || (!checkId && !importId)) return null;
  const go = async () => {
    setBusy(true);
    await (importId
      ? saveCsv(`/ecommerce/inventory/imports/${importId}/not-found/`, {}, `not-in-catalog-upload-${importId}.xlsx`)
      : saveCsv('/ecommerce/inventory/import/not-found/', { check_id: checkId }, 'not-in-catalog.xlsx'));
    setBusy(false);
  };
  return (
    <button
      type="button"
      onClick={go}
      disabled={busy}
      title="Lines of the file that match no product in the catalog, with all their columns"
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 ring-1 ring-amber-200 text-xs font-bold hover:bg-amber-100 disabled:opacity-50 ${className}`}
    >
      <Download className="w-3.5 h-3.5" /> {busy ? 'Preparing…' : `Download ${fmt(count)} products not in catalog (Excel)`}
    </button>
  );
};

const Modal = ({ title, icon: Icon, onClose, children, wide }) => (
  <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-3" onClick={onClose}>
    <div
      className={`bg-white dark:bg-gray-800 rounded-2xl shadow-xl w-full ${wide ? 'max-w-6xl' : 'max-w-4xl'} max-h-[92vh] flex flex-col`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-gray-700">
        <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#0C2538] dark:text-white">
          <Icon className="w-4 h-4 text-[#1B6B6B]" /> {title}
        </h2>
        <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-gray-700" aria-label="Close">
          <X className="w-4 h-4 text-slate-500" />
        </button>
      </div>
      <div className="overflow-y-auto p-5">{children}</div>
    </div>
  </div>
);

const StatusBadge = ({ status }) => (
  <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${STATUS[status]?.badge || ''}`}>
    {STATUS[status]?.label || status}
  </span>
);

const ChangeList = ({ changes }) => {
  const entries = Object.entries(changes || {});
  if (!entries.length) return <span className="text-slate-400">—</span>;
  return (
    <div className="space-y-0.5">
      {entries.map(([field, c]) => (
        <div key={field} className="text-[11px] leading-snug">
          <span className="font-semibold text-slate-500">{FIELD_LABELS[field] || field}:</span>{' '}
          <span className="line-through text-slate-400">{c.old === '' || c.old == null ? 'empty' : String(c.old)}</span>
          {' → '}
          <span className="font-bold text-[#0C2538] dark:text-white">{String(c.new)}</span>
        </div>
      ))}
    </div>
  );
};

const LinesTable = ({ items }) => (
  <div className="border border-slate-100 dark:border-gray-700 rounded-xl overflow-x-auto">
    <table className="w-full text-left text-xs">
      <thead className="bg-slate-50 dark:bg-gray-900/40 text-[10.5px] uppercase tracking-wider text-slate-400">
        <tr>
          <th className="px-3 py-2">Line</th>
          <th className="px-3 py-2">Product</th>
          <th className="px-3 py-2">SKU in file</th>
          <th className="px-3 py-2">Result</th>
          <th className="px-3 py-2">Changes (before → after)</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 dark:divide-gray-700">
        {items.map((it) => (
          <tr key={`${it.upload || ''}-${it.row_number}`} className="align-top">
            <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
              {it.row_number}
              {it.source_file && <div className="text-[10px] text-slate-400">{it.source_file}</div>}
            </td>
            <td className="px-3 py-2 max-w-[260px]">
              <div className="font-semibold text-[#0C2538] dark:text-white truncate" title={it.product_name}>{it.product_name || '—'}</div>
              {it.product && <div className="text-[10px] text-slate-400">#{it.product}{it.matched_by ? ` · matched by ${it.matched_by}` : ''}</div>}
            </td>
            <td className="px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-gray-300 max-w-[200px] break-all">{it.sku || '—'}</td>
            <td className="px-3 py-2"><StatusBadge status={it.status} /></td>
            <td className="px-3 py-2">
              <ChangeList changes={it.changes} />
              {it.message && <div className="text-[11px] text-slate-500 mt-0.5">{it.message}</div>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const CountCards = ({ data }) => (
  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
    {['updated', 'unchanged', 'not_found', 'skipped'].map((k) => (
      <div key={k} className="rounded-xl border border-slate-100 dark:border-gray-700 px-3 py-2.5">
        <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
          {k === 'updated' && data.dry_run ? 'Will update' : STATUS[k].label}
        </p>
        <p className="text-lg font-extrabold text-[#0C2538] dark:text-white">{fmt(data[k])}</p>
      </div>
    ))}
  </div>
);

const FieldCounts = ({ counts }) => {
  const entries = Object.entries(counts || {});
  if (!entries.length) return null;
  return (
    <p className="text-xs text-slate-500 dark:text-gray-400">
      Fields changing:{' '}
      {entries.map(([f, n], i) => (
        <span key={f}>{i > 0 && ' · '}<b className="text-[#0C2538] dark:text-white">{FIELD_LABELS[f] || f}</b> {fmt(n)}</span>
      ))}
    </p>
  );
};

export const InventoryUploadModal = ({ onClose, onDone, onShowHistory }) => {
  const [file, setFile] = useState(null);
  const [checking, setChecking] = useState(false);
  const [uploadPct, setUploadPct] = useState(null);
  const [preview, setPreview] = useState(null);
  const [filter, setFilter] = useState('updated');
  const [progress, setProgress] = useState(null); // { done, total }
  const [result, setResult] = useState(null);
  const inputRef = useRef(null);

  const check = async () => {
    if (!file) return;
    const body = new FormData();
    setChecking(true);
    setUploadPct(0);
    try {
      await appendUploadFile(body, file);  // big CSVs are gzipped first, so the upload is much quicker
      body.append('dry_run', 'true');
      const res = await api.post('/ecommerce/inventory/import/', body, {
        headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000, onUploadProgress: uploadProgress(setUploadPct),
      });
      setPreview(res.data);
      setFilter(res.data.updated ? 'updated' : 'all');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not read the file');
    } finally {
      setChecking(false);
      setUploadPct(null);
    }
  };

  const apply = async () => {
    const total = preview.total_rows;
    const limit = preview.batch_size || 500;
    const sum = { updated: 0, unchanged: 0, not_found: 0, skipped: 0, field_counts: {} };
    let offset = 0;
    let importId = null;
    setProgress({ done: 0, total });
    try {
      while (offset !== null && offset !== undefined) {
        const body = { upload_id: preview.upload_id, offset, limit };
        if (importId) body.import_id = importId;
        const { data } = await api.post('/ecommerce/inventory/import/', body, { timeout: 300000 });
        importId = data.import_id;
        ['updated', 'unchanged', 'not_found', 'skipped'].forEach((k) => { sum[k] += data[k] || 0; });
        Object.entries(data.field_counts || {}).forEach(([f, n]) => { sum.field_counts[f] = (sum.field_counts[f] || 0) + n; });
        offset = data.next_offset;
        setProgress({ done: offset ?? total, total });
      }
      setResult({ ...sum, import_id: importId });
      onDone?.();
      toast.success(`Inventory updated: ${fmt(sum.updated)} products changed`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'The upload stopped part way. What was applied is in the upload history.');
      setResult({ ...sum, import_id: importId, stopped: true });
      onDone?.();
    } finally {
      setProgress(null);
    }
  };

  const shown = (preview?.items || []).filter((it) => filter === 'all' || it.status === filter);

  return (
    <Modal title="Upload Inventory File" icon={Upload} onClose={progress ? () => {} : onClose} wide>
      {!preview && (
        <div className="space-y-4">
          <div className="text-xs text-slate-600 dark:text-gray-300 space-y-1.5">
            <p>Upload the inventory export (.csv or .xlsx). It updates products you already have; it never adds new ones. Add new products with the product bulk upload first.</p>
            <p>Each line finds its product by <b>SKU</b>, or else by <b>Title</b>. These columns are read when they have a value:</p>
            <ul className="list-disc ml-5">
              <li><b>Stock</b> from "On hand (new)", or else "Available"</li>
              <li><b>SKU</b>, <b>HS Code</b>, <b>COO</b> (country of origin), <b>Location</b>, <b>Bin name</b></li>
            </ul>
            <p>You see every change before anything is saved, and each upload is kept in the history with the before and after values.</p>
          </div>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="w-full border-2 border-dashed border-slate-200 dark:border-gray-600 rounded-xl py-8 flex flex-col items-center gap-2 hover:border-[#1B6B6B] transition-colors"
          >
            <FileSpreadsheet className="w-8 h-8 text-[#1B6B6B]" />
            <span className="text-sm font-semibold text-[#0C2538] dark:text-white">{file ? file.name : 'Choose inventory file'}</span>
            {file && <span className="text-[11px] text-slate-400">{(file.size / 1024 / 1024).toFixed(1)} MB</span>}
          </button>
          <input ref={inputRef} type="file" accept=".csv,.xlsx" className="hidden" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          <div className="flex justify-between items-center">
            <button type="button" onClick={onShowHistory} className="text-xs font-bold text-[#1B6B6B] hover:underline inline-flex items-center gap-1">
              <History className="w-3.5 h-3.5" /> Upload history
            </button>
            <button
              type="button"
              onClick={check}
              disabled={!file || checking}
              className="px-4 py-2 rounded-xl bg-[#1B6B6B] text-white text-xs font-bold disabled:opacity-50"
            >
              {checking ? (uploadPct !== null && uploadPct < 100 ? `Uploading ${uploadPct}%…` : 'Checking every line…') : 'Check file'}
            </button>
          </div>
        </div>
      )}

      {preview && !result && (
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            <b className="text-[#0C2538] dark:text-white">{preview.file_name}</b>: {fmt(preview.total_rows)} lines checked. Nothing is saved yet.
          </p>
          <CountCards data={preview} />
          <FieldCounts counts={preview.field_counts} />
          {preview.not_found > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 px-3 py-2">
              <p className="text-xs text-amber-800 dark:text-amber-300 flex-1 min-w-[200px]">
                {fmt(preview.not_found)} lines match no product in the catalog. Download them with all their details to add them with the product bulk upload.
              </p>
              <NotFoundDownload count={preview.not_found} checkId={preview.check_id} />
            </div>
          )}
          <div className="inline-flex bg-slate-100 dark:bg-gray-900 p-1 rounded-xl">
            {[['all', 'All'], ['updated', 'Will update'], ['not_found', 'Not found'], ['skipped', 'Skipped'], ['unchanged', 'No change']].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`px-3 py-1 rounded-lg text-[11.5px] font-semibold ${filter === id ? 'bg-white dark:bg-gray-700 text-[#0C2538] dark:text-white shadow-xs' : 'text-slate-500'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {shown.length ? <LinesTable items={shown} /> : <p className="text-xs text-slate-400">No lines here.</p>}
          {preview.items?.length < preview.total_rows && (
            <p className="text-[11px] text-slate-400">Showing a sample of {fmt(preview.items.length)} lines. After the upload, every line is in the history and its CSV download.</p>
          )}
          {progress && (
            <div>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full bg-[#1B6B6B] transition-all" style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} />
              </div>
              <p className="text-[11px] text-slate-500 mt-1">Applying… {fmt(progress.done)} of {fmt(progress.total)} lines</p>
            </div>
          )}
          <div className="flex justify-between">
            <button type="button" disabled={!!progress} onClick={() => { setPreview(null); setFile(null); }} className="text-xs font-bold text-slate-500 hover:underline disabled:opacity-50">
              Choose another file
            </button>
            <button
              type="button"
              onClick={apply}
              disabled={!preview.upload_id || !!progress}
              className="px-4 py-2 rounded-xl bg-[#F26B3A] text-white text-xs font-bold disabled:opacity-50"
            >
              {preview.upload_id ? `Apply ${fmt(preview.updated)} updates` : 'Nothing to update'}
            </button>
          </div>
        </div>
      )}

      {result && (
        <div className="space-y-4 text-center py-4">
          <CheckCircle2 className={`w-10 h-10 mx-auto ${result.stopped ? 'text-amber-500' : 'text-emerald-500'}`} />
          <p className="text-sm font-bold text-[#0C2538] dark:text-white">
            {result.stopped ? 'The upload stopped part way' : 'Inventory updated'}
          </p>
          <CountCards data={result} />
          <FieldCounts counts={result.field_counts} />
          <div className="flex justify-center gap-2">
            {result.import_id && (
              <button type="button" onClick={() => onShowHistory(result.import_id)} className="px-4 py-2 rounded-xl bg-[#1B6B6B] text-white text-xs font-bold">
                See every change
              </button>
            )}
            <NotFoundDownload count={result.not_found} importId={result.import_id} className="px-4 py-2" />
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-slate-100 text-[#0C2538] text-xs font-bold">Close</button>
          </div>
        </div>
      )}
    </Modal>
  );
};

const PAGE = 50;

export const InventoryHistoryModal = ({ onClose, initialImportId = null }) => {
  const [imports, setImports] = useState([]);
  const [selected, setSelected] = useState(initialImportId);
  const [lines, setLines] = useState({ results: [], count: 0 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [field, setField] = useState('');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.get('/ecommerce/inventory/imports/', { params: { page_size: 100 } })
      .then((res) => {
        const list = res.data.results || res.data || [];
        setImports(list);
        setSelected((s) => s || list[0]?.id || null);
      })
      .catch(() => toast.error('Could not load the upload history'));
  }, []);

  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setPage(1); }, [selected, status, field, q]);

  const load = useCallback(() => {
    if (!selected) return;
    setLoading(true);
    const params = { upload: selected, page, page_size: PAGE };
    if (status) params.status = status;
    if (field) params.field = field;
    if (q) params.search = q;
    api.get('/ecommerce/inventory/import-changes/', { params })
      .then((res) => setLines({ results: res.data.results || [], count: res.data.count || 0 }))
      .catch(() => toast.error('Could not load the changes'))
      .finally(() => setLoading(false));
  }, [selected, page, status, field, q]);
  useEffect(load, [load]);

  const download = () => saveCsv(`/ecommerce/inventory/imports/${selected}/download/`, {}, `inventory-upload-${selected}-changes.csv`);

  const current = imports.find((i) => i.id === selected);
  const pages = Math.max(1, Math.ceil(lines.count / PAGE));

  return (
    <Modal title="Inventory Upload History" icon={History} onClose={onClose} wide>
      {!imports.length ? (
        <p className="text-sm text-slate-500 text-center py-10">No inventory files have been uploaded yet.</p>
      ) : (
        <div className="grid md:grid-cols-[260px_1fr] gap-4">
          <div className="space-y-1.5 md:max-h-[70vh] md:overflow-y-auto pr-1">
            {imports.map((imp) => (
              <button
                key={imp.id}
                type="button"
                onClick={() => setSelected(imp.id)}
                className={`w-full text-left rounded-xl border px-3 py-2 ${imp.id === selected ? 'border-[#1B6B6B] bg-[#F4FAFC] dark:bg-gray-900' : 'border-slate-100 dark:border-gray-700 hover:bg-slate-50 dark:hover:bg-gray-900/40'}`}
              >
                <p className="text-xs font-bold text-[#0C2538] dark:text-white truncate">#{imp.id} · {imp.file_name}</p>
                <p className="text-[10.5px] text-slate-500">{when(imp.created_at)} by {imp.uploaded_by_username || 'unknown'}</p>
                <p className="text-[10.5px] text-slate-500">
                  {fmt(imp.updated_count)} updated · {fmt(imp.not_found_count)} not found{imp.status !== 'completed' ? ' · not finished' : ''}
                </p>
              </button>
            ))}
          </div>

          <div className="space-y-3 min-w-0">
            {current && (
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="text-xs text-slate-600 dark:text-gray-300">
                  <p className="font-bold text-[#0C2538] dark:text-white">{current.file_name}</p>
                  <p>Uploaded by <b>{current.uploaded_by_username || 'unknown'}</b> on {when(current.created_at)}{current.stock_column ? ` · stock read from "${current.stock_column}"` : ''}</p>
                  <p>
                    {fmt(current.total_rows)} lines: {fmt(current.updated_count)} updated, {fmt(current.unchanged_count)} no change,{' '}
                    {fmt(current.not_found_count)} not found, {fmt(current.skipped_count)} skipped
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <NotFoundDownload count={current.not_found_count} importId={current.id} />
                  <button type="button" onClick={download} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-gray-700 text-xs font-bold text-[#0C2538] dark:text-gray-200">
                    <Download className="w-3.5 h-3.5" /> Download all lines (CSV)
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Product name or SKU"
                  className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900"
                />
              </div>
              <select value={status} onChange={(e) => setStatus(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900">
                <option value="">All results</option>
                {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
              <select value={field} onChange={(e) => setField(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-gray-700 bg-white dark:bg-gray-900">
                <option value="">Any field</option>
                {Object.entries(FIELD_LABELS).map(([k, v]) => <option key={k} value={k}>{v} changed</option>)}
              </select>
            </div>
            <div className={loading ? 'opacity-50' : ''}>
              {lines.results.length ? <LinesTable items={lines.results} /> : <p className="text-xs text-slate-400 py-6 text-center">No lines match.</p>}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{fmt(lines.count)} lines</span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="p-1 rounded-lg hover:bg-slate-100 disabled:opacity-40" aria-label="Previous page">
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span>Page {page} of {pages}</span>
                <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="p-1 rounded-lg hover:bg-slate-100 disabled:opacity-40" aria-label="Next page">
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
