import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Edit, Trash2, X, Save, Box, FileText, Upload } from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';
import VendorDetail from './VendorDetail';

const labelCls = 'block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1';
// Admin-only download: fetched with the login token, then opened in a new tab.
export const openReturnPolicy = async (vendorId) => {
  const tab = window.open('', '_blank');
  try {
    const res = await api.get(`/ecommerce/vendors/${vendorId}/return-policy/`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    if (tab) tab.location = url; else window.location.assign(url);
  } catch {
    if (tab) tab.close();
    toast.error('Could not open the PDF');
  }
};

const inputCls = 'w-full px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 text-slate-900 dark:text-white';

const VendorManagement = () => {
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingVendor, setEditingVendor] = useState(null);
  const [viewingId, setViewingId] = useState(null);
  const [pdfFile, setPdfFile] = useState(null);
  const [removePdf, setRemovePdf] = useState(false);
  const [saving, setSaving] = useState(false);
  
  const [formData, setFormData] = useState({
    name: '',
    return_policy: '',
    delivery_time: 'Free delivery by Tomorrow',
    delivery_charge: '0',
    sell_as_collabo: false
  });

  useEffect(() => {
    fetchVendors();
  }, []);

  // Escape closes the form.
  useEffect(() => {
    if (!showModal) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') closeModal(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showModal]);

  const fetchVendors = async () => {
    try {
      setLoading(true);
      const res = await api.get('/ecommerce/vendors/');
      setVendors(Array.isArray(res.data) ? res.data : (res.data.results || []));
    } catch (err) {
      toast.error('Failed to load vendors');
    } finally {
      setLoading(false);
    }
  };

  const openModal = (vendor = null) => {
    if (vendor) {
      setEditingVendor(vendor);
      setFormData({
        name: vendor.name,
        return_policy: vendor.return_policy,
        delivery_time: vendor.delivery_time,
        delivery_charge: vendor.delivery_charge.toString(),
        sell_as_collabo: !!vendor.sell_as_collabo
      });
    } else {
      setEditingVendor(null);
      setFormData({
        name: '',
        return_policy: '',
        delivery_time: 'Free delivery by Tomorrow',
        delivery_charge: '0',
        sell_as_collabo: false
      });
    }
    setPdfFile(null);
    setRemovePdf(false);
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingVendor(null);
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      let body = formData;
      let config;
      if (pdfFile || removePdf) {
        body = new FormData();
        Object.entries(formData).forEach(([k, v]) => body.append(k, v));
        if (pdfFile) body.append('return_policy_pdf', pdfFile);
        else body.append('remove_return_policy_pdf', 'true');
        config = { headers: { 'Content-Type': 'multipart/form-data' } };
      }
      if (editingVendor) {
        await api.patch(`/ecommerce/vendors/${editingVendor.id}/`, body, config);
        toast.success('Vendor updated successfully');
      } else {
        await api.post('/ecommerce/vendors/', body, config);
        toast.success('Vendor added successfully');
      }
      closeModal();
      fetchVendors();
    } catch (err) {
      toast.error(err.response?.data?.return_policy_pdf?.[0] || (editingVendor ? 'Failed to update vendor' : 'Failed to add vendor'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this vendor?')) return;
    try {
      await api.delete(`/ecommerce/vendors/${id}/`);
      toast.success('Vendor deleted successfully');
      fetchVendors();
    } catch (err) {
      toast.error('Failed to delete vendor');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-500"></div>
      </div>
    );
  }

  // Looked up by id so an edit shows up in the open detail view straight away.
  const viewing = vendors.find(v => v.id === viewingId);

  return (
    <div className="space-y-6">
      {viewing ? (
        <VendorDetail vendor={viewing} onBack={() => setViewingId(null)} onEdit={openModal} onOpenPolicy={openReturnPolicy} />
      ) : (<>
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Vendor Management</h2>
          <p className="text-sm text-slate-500">Manage vendors, their return policies, and delivery terms.</p>
        </div>
        <button
          onClick={() => openModal()}
          className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors"
        >
          <Plus className="w-4 h-4" />
          Add Vendor
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {vendors.map(vendor => (
          <motion.div
            key={vendor.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            role="button"
            tabIndex={0}
            aria-label={`View ${vendor.name}`}
            onClick={() => setViewingId(vendor.id)}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) setViewingId(vendor.id); }}
            className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-6 shadow-sm relative group cursor-pointer hover:border-emerald-400 hover:shadow-md transition-all"
          >
            <div className="absolute top-4 right-4 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
              <button onClick={(e) => { e.stopPropagation(); openModal(vendor); }} className="p-1.5 text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-700 rounded-md">
                <Edit className="w-4 h-4" />
              </button>
              <button onClick={(e) => { e.stopPropagation(); handleDelete(vendor.id); }} className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-slate-700 rounded-md">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 rounded-lg">
                <Box className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-lg">{vendor.name}</h3>
                <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${vendor.sell_as_collabo ? 'bg-orange-100 text-orange-700' : 'bg-slate-100 text-slate-500'}`}>
                  {vendor.sell_as_collabo ? 'Buyers see: CollaboKart' : 'Buyers see the real seller'}
                </span>
              </div>
            </div>
            
            <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
              <div>
                <span className="font-semibold block text-slate-900 dark:text-white text-xs uppercase tracking-wider mb-1">Delivery Time</span>
                {vendor.delivery_time}
              </div>
              <div>
                <span className="font-semibold block text-slate-900 dark:text-white text-xs uppercase tracking-wider mb-1">Delivery Charge</span>
                ₹{vendor.delivery_charge}
              </div>
              <div>
                <span className="font-semibold block text-slate-900 dark:text-white text-xs uppercase tracking-wider mb-1">Return Policy</span>
                <p className="line-clamp-2">{vendor.return_policy || 'No policy defined'}</p>
              </div>
            </div>
          </motion.div>
        ))}

        {vendors.length === 0 && (
          <div className="col-span-full py-12 text-center text-slate-500 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
            No vendors found. Click 'Add Vendor' to create one.
          </div>
        )}
      </div>

      </>)}

      {/* Add/Edit Modal — portalled to <body> so it covers the top bar too */}
      {createPortal(
        <AnimatePresence>
          {showModal && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute inset-0 bg-slate-900/50"
                onClick={closeModal}
              />
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 12 }}
                role="dialog"
                aria-modal="true"
                aria-labelledby="vendor-form-title"
                className="relative z-10 w-full max-w-lg max-h-[90vh] flex flex-col bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700"
              >
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-700">
                  <h3 id="vendor-form-title" className="text-base font-semibold text-slate-900 dark:text-white">
                    {editingVendor ? 'Edit vendor' : 'Add vendor'}
                  </h3>
                  <button type="button" onClick={closeModal} aria-label="Close" className="p-1.5 -mr-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700">
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSubmit} className="flex flex-col min-h-0">
                  <div className="px-5 py-4 space-y-4 overflow-y-auto">
                    <div>
                      <label htmlFor="vendor-name" className={labelCls}>Vendor name</label>
                      <input id="vendor-name" type="text" name="name" value={formData.name} onChange={handleInputChange} className={inputCls} autoFocus required />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-4">
                      <div>
                        <label htmlFor="vendor-time" className={labelCls}>Delivery time</label>
                        <input id="vendor-time" type="text" name="delivery_time" value={formData.delivery_time} onChange={handleInputChange} placeholder="e.g. Delivery within 5-6 days" className={inputCls} required />
                      </div>
                      <div>
                        <label htmlFor="vendor-charge" className={labelCls}>Delivery charge (₹)</label>
                        <input id="vendor-charge" type="number" name="delivery_charge" value={formData.delivery_charge} onChange={handleInputChange} min="0" step="0.01" className={inputCls} required />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="vendor-returns" className={labelCls}>Return policy</label>
                      <textarea id="vendor-returns" name="return_policy" value={formData.return_policy} onChange={handleInputChange} rows="3" className={`${inputCls} resize-none`} placeholder="Enter return policy details" />

                      <div className="mt-2">
                        {pdfFile || (editingVendor?.return_policy_pdf_name && !removePdf) ? (
                          <div className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2">
                            <FileText className="w-4 h-4 text-red-500 shrink-0" />
                            <span className="text-sm text-slate-700 dark:text-slate-200 truncate flex-1">{pdfFile ? pdfFile.name : editingVendor.return_policy_pdf_name}</span>
                            {!pdfFile && (
                              <button type="button" onClick={() => openReturnPolicy(editingVendor.id)} className="text-xs font-semibold text-emerald-600 hover:underline">View</button>
                            )}
                            <button type="button" onClick={() => { if (pdfFile) setPdfFile(null); else setRemovePdf(true); }} className="text-xs font-semibold text-red-600 hover:underline">Remove</button>
                          </div>
                        ) : (
                          <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 px-3 py-2.5 text-sm text-slate-600 dark:text-slate-300 cursor-pointer hover:border-emerald-500 hover:text-emerald-600">
                            <Upload className="w-4 h-4" /> Upload PDF (max 5 MB)
                            <input
                              type="file"
                              accept="application/pdf,.pdf"
                              className="sr-only"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (!f) return;
                                if (!f.name.toLowerCase().endsWith('.pdf')) { toast.error('Please choose a PDF file'); return; }
                                if (f.size > 5 * 1024 * 1024) { toast.error('The PDF must be under 5 MB'); return; }
                                setPdfFile(f);
                                setRemovePdf(false);
                              }}
                            />
                          </label>
                        )}
                        <p className="text-[11px] text-slate-400 mt-1">Type the policy, upload a PDF, or both. The PDF is visible to admins only.</p>
                      </div>
                    </div>

                    <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData.sell_as_collabo}
                        onChange={(e) => setFormData(prev => ({ ...prev, sell_as_collabo: e.target.checked }))}
                        className="mt-0.5 w-4 h-4 accent-emerald-600"
                      />
                      <span>
                        <span className="block text-sm font-medium text-slate-900 dark:text-white">Sell as CollaboKart</span>
                        <span className="block text-xs text-slate-500">Buyers see "Sold by CollaboKart". This vendor's name stays visible to admins only.</span>
                      </span>
                    </label>
                  </div>

                  <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-slate-700">
                    <button type="button" onClick={closeModal} className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700">
                      Cancel
                    </button>
                    <button type="submit" disabled={saving} className="disabled:opacity-50 flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-700">
                      <Save className="w-4 h-4" />
                      {saving ? 'Saving…' : editingVendor ? 'Save changes' : 'Add vendor'}
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
};

export default VendorManagement;
