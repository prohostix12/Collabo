import api from './api';

// Big CSV files are gzipped in the browser before they're sent: product and inventory
// files shrink about 5x, and the upload is the slow part of a preview on most connections.
// The server unpacks files whose name ends in ".gz". Excel files are already compressed.
export const compressForUpload = async (file) => {
  const plain = { blob: file, name: file?.name };
  if (!file || !/\.csv$/i.test(file.name) || file.size < 256 * 1024 || typeof CompressionStream === 'undefined') return plain;
  try {
    const blob = await new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).blob();
    return blob.size < file.size ? { blob, name: `${file.name}.gz` } : plain;
  } catch {
    return plain;
  }
};

// Adds the (compressed) file to a FormData as "file".
export const appendUploadFile = async (form, file) => {
  const { blob, name } = await compressForUpload(file);
  form.append('file', blob, name);
};

// For axios' onUploadProgress: calls setPct with 0-100.
export const uploadProgress = (setPct) => (e) => setPct(Math.min(100, Math.round((e.loaded * 100) / (e.total || e.loaded || 1))));

// Imports a previewed bulk upload in batches, so no single request runs long enough to
// time out. `preview` is the dry-run response (it carries upload_id and total_groups).
// onProgress({ done, total, created }) is called after every batch. If a batch fails, the
// thrown error carries `partial` (what was imported so far); uploading the same file again
// finishes the job, because products that already exist are skipped.
export const importInBatches = async ({ preview, defaultStock, defaultCategory, categoryOverrides, uploadAnyway, onProgress }) => {
  const total = preview.total_groups || preview.total || 0;
  const limit = preview.batch_size || 200;
  const result = { created: 0, duplicates: 0, skipped: 0, errors: [], items: [] };
  let offset = 0;
  while (offset !== null && offset !== undefined) {
    const body = { upload_id: preview.upload_id, offset, limit };
    if (defaultStock !== undefined && defaultStock !== '') body.default_stock = defaultStock;
    if (defaultCategory) body.default_category = defaultCategory;
    if (categoryOverrides && Object.keys(categoryOverrides).length) body.category_overrides = categoryOverrides;
    if (uploadAnyway && uploadAnyway.length) body.upload_anyway = uploadAnyway;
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
