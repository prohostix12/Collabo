import React, { useState } from 'react';
import { Download } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';

// Shared by the admin and seller bulk upload: how each product's category was found, and
// the CSV report of the skipped and already-existing products (or every product).

const HOW = {
  spelling: 'spelling corrected',
  shopify: 'from Shopify category',
  keyword: 'from keywords',
  tag: 'from product tags',
  chosen: 'chosen by you',
  default: 'default category',
};

// " (file says "Ice Cube Tray", from Shopify category)" when the category wasn't an exact match.
export const categoryNote = (it) => {
  const how = HOW[it.category_how];
  const said = it.file_category && it.file_category.toLowerCase() !== (it.category || '').toLowerCase() ? `file says "${it.file_category}"` : '';
  const parts = [said, how].filter(Boolean);
  return parts.length ? ` (${parts.join(', ')})` : '';
};

const fmt = (n) => Number(n || 0).toLocaleString('en-IN');

// "Showing the first 300 of 1,922 ..." under a filtered preview list that doesn't hold them all.
export const previewNote = (preview, filter) => {
  if (!preview || filter === 'all') return '';
  const total = { new: preview.new_count ?? preview.created_count, duplicate: preview.duplicate_count, skipped: preview.skipped_count }[filter] || 0;
  const shown = (preview.items || []).filter((it) => (filter === 'new' ? it.status === 'new' || it.status === 'created' : it.status === filter)).length;
  return total > shown ? `Showing the first ${shown.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')}. Download the Excel report below for all of them.` : '';
};


export const BulkReport = ({ preview, defaultCategory = '', overrides = null, anyway = null }) => {
  const [busy, setBusy] = useState('');
  if (!preview?.dry_run || !preview.check_id) return null;
  const matches = preview.category_matches || {};
  const auto = Object.entries(matches).filter(([k, n]) => k !== 'exact' && n > 0);
  const problems = (preview.skipped_count || 0) + (preview.duplicate_count || 0);

  const download = async (kind) => {
    setBusy(kind);
    try {
      const params = { check_id: preview.check_id, kind };
      if (overrides && Object.keys(overrides).length) params.category_overrides = JSON.stringify(overrides);
      if (anyway && anyway.length) params.upload_anyway = JSON.stringify(anyway);
      if (defaultCategory) params.default_category = defaultCategory;
      const res = await api.get('/ecommerce/products/import-report/', { params, responseType: 'blob', timeout: 300000 });
      const name = /filename="([^"]+)"/.exec(res.headers?.['content-disposition'] || '')?.[1]
        || (kind === 'all' ? 'bulk-upload-report.xlsx' : 'bulk-upload-report-skipped-and-existing.xlsx');
      const href = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = href; a.download = name; a.click();
      URL.revokeObjectURL(href);
    } catch (err) {
      let msg = 'Could not download the report. Please try again.';
      try { msg = JSON.parse(await err.response.data.text()).error || msg; } catch { /* not JSON */ }
      toast.error(msg);
    } finally {
      setBusy('');
    }
  };

  const btn = 'inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium shadow-sm disabled:opacity-50';
  return (
    <div className="space-y-3">
      {auto.length > 0 && (
        <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
          Categories found automatically: {auto.map(([k, n]) => `${fmt(n)} ${HOW[k] || k}`).join(' · ')}. Check them in the list or the full report.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {problems > 0 && (
          <button type="button" disabled={!!busy} onClick={() => download('problems')}
            className={`${btn} border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200`}>
            <Download className="h-4 w-4" /> {busy === 'problems' ? 'Preparing…' : `Skipped & existing (${fmt(problems)}) · Excel`}
          </button>
        )}
        <button type="button" disabled={!!busy} onClick={() => download('all')}
          className={`${btn} border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200`}>
          <Download className="h-4 w-4" /> {busy === 'all' ? 'Preparing…' : 'Full report · Excel'}
        </button>
      </div>
    </div>
  );
};
