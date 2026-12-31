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

export const BulkReport = ({ preview, defaultStock = '', defaultCategory = '' }) => {
  const [busy, setBusy] = useState('');
  if (!preview?.dry_run || !preview.check_id) return null;
  const matches = preview.category_matches || {};
  const auto = Object.entries(matches).filter(([k, n]) => k !== 'exact' && n > 0);
  const problems = (preview.skipped_count || 0) + (preview.duplicate_count || 0);

  const download = async (kind) => {
    setBusy(kind);
    try {
      const params = { check_id: preview.check_id, kind, default_stock: defaultStock };
      if (defaultCategory) params.default_category = defaultCategory;
      const res = await api.get('/ecommerce/products/import-report/', { params, responseType: 'blob', timeout: 300000 });
      const name = /filename="([^"]+)"/.exec(res.headers?.['content-disposition'] || '')?.[1]
        || (kind === 'all' ? 'bulk-upload-report.csv' : 'bulk-upload-report-skipped-and-existing.csv');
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

  return (
    <div className="space-y-2">
      {auto.length > 0 && (
        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          Categories found automatically: {auto.map(([k, n]) => `${fmt(n)} ${HOW[k] || k}`).join(' · ')}. Check them in the list or the full report.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {problems > 0 && (
          <button type="button" disabled={!!busy} onClick={() => download('problems')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 ring-1 ring-amber-200 text-[11px] font-bold hover:bg-amber-100 disabled:opacity-50">
            <Download className="w-3.5 h-3.5" /> {busy === 'problems' ? 'Preparing…' : `Download ${fmt(problems)} skipped & existing products (CSV)`}
          </button>
        )}
        <button type="button" disabled={!!busy} onClick={() => download('all')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold hover:bg-slate-200 disabled:opacity-50">
          <Download className="w-3.5 h-3.5" /> {busy === 'all' ? 'Preparing…' : 'Full report (CSV)'}
        </button>
      </div>
    </div>
  );
};
