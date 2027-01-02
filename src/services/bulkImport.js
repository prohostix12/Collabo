import api from './api';

// Imports a previewed bulk upload in batches, so no single request runs long enough to
// time out. `preview` is the dry-run response (it carries upload_id and total_groups).
// onProgress({ done, total, created }) is called after every batch. If a batch fails, the
// thrown error carries `partial` (what was imported so far); uploading the same file again
// finishes the job, because products that already exist are skipped.
export const importInBatches = async ({ preview, defaultStock, defaultCategory, categoryOverrides, onProgress }) => {
  const total = preview.total_groups || preview.total || 0;
  const limit = preview.batch_size || 200;
  const result = { created: 0, duplicates: 0, skipped: 0, errors: [], items: [] };
  let offset = 0;
  while (offset !== null && offset !== undefined) {
    const body = { upload_id: preview.upload_id, offset, limit };
    if (defaultStock !== undefined && defaultStock !== '') body.default_stock = defaultStock;
    if (defaultCategory) body.default_category = defaultCategory;
    if (categoryOverrides && Object.keys(categoryOverrides).length) body.category_overrides = categoryOverrides;
    let res;
    try {
      res = await api.post('/ecommerce/products/import-csv/', body, { timeout: 120000 });
    } catch (err) {
      err.partial = { ...result, done: offset, total };
      throw err;
    }
    const d = res.data;
    result.created += d.created_count || 0;
    result.duplicates += d.duplicate_count || 0;
    result.skipped += d.skipped_count || 0;
    result.errors.push(...(d.errors || []));
    if (result.items.length < 300) result.items.push(...(d.items || []).slice(0, 300 - result.items.length));
    offset = d.next_offset;
    if (onProgress) onProgress({ done: offset ?? total, total, created: result.created });
  }
  return result;
};
