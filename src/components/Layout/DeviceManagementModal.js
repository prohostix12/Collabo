import React, { useState, useEffect, useCallback } from 'react';
import ReactDOM from 'react-dom';
import { useAuth } from '../../contexts/AuthContext';
import {
  X, Monitor, Smartphone, Tablet, HelpCircle, MapPin, Clock, LogOut, ShieldCheck, AlertTriangle,
} from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';

const DEVICE_ICONS = {
  desktop: Monitor,
  mobile: Smartphone,
  tablet: Tablet,
  unknown: HelpCircle,
};

const timeAgo = (iso) => {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

function ActiveSessionsBadgeIcon() {
  return (
    <svg viewBox="0 0 48 48" fill="none" className="w-12 h-12 shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id="as-bg" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#EAF5F5" />
          <stop offset="100%" stopColor="#D7EFEF" />
        </linearGradient>
        <linearGradient id="as-shield" x1="27" y1="7" x2="41" y2="23" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF8E52" />
          <stop offset="100%" stopColor="#E65726" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="14" fill="url(#as-bg)" />
      {/* Desktop Monitor */}
      <rect x="9" y="14" width="23" height="16.5" rx="3.2" fill="#FFFFFF" stroke="#0C2538" strokeWidth="2.1" />
      <rect x="12.2" y="17.2" width="16.6" height="10" rx="1.6" fill="#1B6B6B" fillOpacity="0.14" />
      <path d="M16.5 34.5H24.5M20.5 30.5V34.5" stroke="#0C2538" strokeWidth="2.1" strokeLinecap="round" />
      {/* Overlapping Mobile Device */}
      <rect x="27" y="21.5" width="11" height="17" rx="2.6" fill="#FFFFFF" stroke="#1B6B6B" strokeWidth="2" />
      <circle cx="32.5" cy="35.3" r="1.15" fill="#F26B3A" />
      <path d="M30.5 24.4H34.5" stroke="#1B6B6B" strokeWidth="1.6" strokeLinecap="round" />
      {/* Coral Verified Security Shield */}
      <path
        d="M34 7.5L40.5 10.2V15.4C40.5 19.3 37.8 22.4 34 23.8C30.2 22.4 27.5 19.3 27.5 15.4V10.2L34 7.5Z"
        fill="url(#as-shield)"
        stroke="#FFFFFF"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M31.3 15.6L33.2 17.5L36.9 13.7" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const DeviceManagementModal = ({ isOpen, onClose }) => {
  const { logout } = useAuth();
  const [sessions, setSessions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionBusyId, setActionBusyId] = useState(null);
  const [revokeOthersBusy, setRevokeOthersBusy] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState(null); // session object or 'others'

  const fetchSessions = useCallback(() => {
    setLoading(true);
    setError('');
    api.get('/auth/sessions/')
      .then(res => setSessions(res.data))
      .catch(() => setError("Couldn't load your devices right now. Please try again."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (isOpen) fetchSessions();
  }, [isOpen, fetchSessions]);

  const handleRevoke = async (session) => {
    setActionBusyId(session.id);
    setConfirmTarget(null);
    try {
      const res = await api.post(`/auth/sessions/${session.id}/revoke/`);
      if (res.data.was_current_device) {
        toast.success('Logged out of this device');
        logout();
        onClose();
        return;
      }
      toast.success('Device logged out');
      fetchSessions();
    } catch {
      toast.error('Could not log out that device. Please try again.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRevokeOthers = async () => {
    setRevokeOthersBusy(true);
    setConfirmTarget(null);
    try {
      const res = await api.post('/auth/sessions/revoke-others/');
      toast.success(res.data.message || 'Other devices logged out');
      fetchSessions();
    } catch {
      toast.error('Could not log out other devices. Please try again.');
    } finally {
      setRevokeOthersBusy(false);
    }
  };

  if (!isOpen) return null;

  const activeOthers = (sessions || []).filter(s => !s.revoked && !s.is_current);
  const activeTotal = (sessions || []).filter(s => !s.revoked).length;

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-[99999] overflow-y-auto">
      <div className="flex items-center justify-center min-h-screen px-4 py-8 text-center">
        <div className="fixed inset-0 transition-opacity bg-[#0C2538]/60 backdrop-blur-xs" onClick={onClose} />

        <div className="inline-block w-full max-w-2xl overflow-hidden text-left align-middle transition-all transform bg-white rounded-2xl shadow-2xl border border-slate-200/90 relative">
          {/* Collabo Top Accent Bar */}
          <div className="h-1.5 w-full bg-gradient-to-r from-[#0C2538] via-[#1B6B6B] to-[#F26B3A]" />

          {/* Header Band */}
          <div className="px-6 py-5 bg-[#F4FAFC] border-b border-slate-200/80 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <ActiveSessionsBadgeIcon />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-[17px] font-extrabold text-[#0C2538] leading-snug">Active Sessions</h3>
                  {!loading && sessions && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1B6B6B] bg-[#EAF5F5] border border-[#CBEBE8] px-2 py-0.5 rounded-full">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      {activeTotal} Active
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-0.5">Manage devices currently signed in to your Collabo account</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-[#0C2538] hover:bg-white rounded-xl transition-colors shrink-0"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Bulk Action Toolbar */}
          {activeOthers.length > 0 && (
            <div className="px-6 py-3 bg-white border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11.5px] text-slate-500">
                Don&apos;t recognize a device? Sign it out immediately to keep your account safe.
              </p>
              <button
                type="button"
                onClick={() => setConfirmTarget('others')}
                disabled={revokeOthersBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-red-50 hover:bg-red-600 text-red-600 hover:text-white border border-red-200 hover:border-red-600 text-[11px] font-bold transition-colors disabled:opacity-50 shrink-0"
              >
                <LogOut className="w-3 h-3" />
                Log out all other devices ({activeOthers.length})
              </button>
            </div>
          )}

          {/* Sessions List */}
          <div className="p-5 sm:p-6 max-h-[56vh] overflow-y-auto space-y-2.5 bg-[#FAFDFE]">
            {loading ? (
              <div className="flex flex-col items-center justify-center py-12 gap-2.5">
                <div className="w-6 h-6 border-2 border-slate-200 border-t-[#1B6B6B] rounded-full animate-spin" />
                <p className="text-xs text-slate-400">Loading active sessions...</p>
              </div>
            ) : error ? (
              <div className="text-center py-10 bg-white rounded-xl border border-slate-200/80">
                <p className="text-sm text-slate-600 mb-3">{error}</p>
                <button
                  type="button"
                  onClick={fetchSessions}
                  className="px-4 py-1.5 rounded-full bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-xs font-bold transition-colors"
                >
                  Try Again
                </button>
              </div>
            ) : !sessions || sessions.length === 0 ? (
              <p className="text-sm text-slate-400 text-center py-10">No sessions found</p>
            ) : (
              sessions.map((s) => {
                const Icon = DEVICE_ICONS[s.device_type] || HelpCircle;
                return (
                  <div
                    key={s.id}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border transition-all ${
                      s.revoked
                        ? 'border-slate-200/60 bg-slate-50/70 opacity-60'
                        : s.is_current
                          ? 'border-[#1B6B6B]/35 bg-[#EFF8F8] shadow-xs'
                          : 'border-slate-200/80 bg-white hover:border-slate-300 hover:shadow-xs'
                    }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          s.revoked
                            ? 'bg-slate-200 text-slate-400'
                            : s.is_current
                              ? 'bg-[#1B6B6B] text-white shadow-xs'
                              : 'bg-[#FFF3EE] text-[#F26B3A]'
                        }`}
                      >
                        <Icon className="w-5 h-5" strokeWidth={1.9} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-[13.5px] font-bold text-[#0C2538] truncate">{s.device_name}</p>
                          {s.is_current && (
                            <span className="text-[10px] font-bold text-[#1B6B6B] bg-white border border-[#CBEBE8] px-2 py-0.5 rounded-full shrink-0">
                              This device
                            </span>
                          )}
                          {s.revoked ? (
                            <span className="text-[10px] font-bold text-slate-500 bg-slate-200 px-2 py-0.5 rounded-full shrink-0">
                              Logged out
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-full shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              Active
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 flex-wrap mt-1.5 text-[11px] text-slate-500">
                          {s.location && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              {s.location}
                            </span>
                          )}
                          {s.ip_address && (
                            <span className="font-mono text-[10px] text-slate-500 bg-slate-100/90 px-1.5 py-0.5 rounded">
                              {s.ip_address}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-slate-400" />
                            {s.revoked ? `Logged out ${timeAgo(s.revoked_at || s.last_active_at)}` : `Active ${timeAgo(s.last_active_at)}`}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-1">
                          Signed in {new Date(s.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </p>
                      </div>
                    </div>
                    {!s.revoked && (
                      <button
                        type="button"
                        onClick={() => setConfirmTarget(s)}
                        disabled={actionBusyId === s.id}
                        className="self-end sm:self-center shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200 bg-white text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600 text-[11px] font-bold transition-colors disabled:opacity-50"
                      >
                        <LogOut className="w-3 h-3" />
                        {s.is_current ? 'Log out' : 'Log out device'}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Confirmation sub-dialog */}
      {confirmTarget && (
        <div className="fixed inset-0 z-[100000] bg-[#0C2538]/55 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setConfirmTarget(null)}>
          <div className="bg-white rounded-2xl max-w-sm w-full overflow-hidden shadow-2xl border border-slate-200" onClick={(e) => e.stopPropagation()}>
            <div className="h-1 w-full bg-gradient-to-r from-[#0C2538] via-[#1B6B6B] to-[#F26B3A]" />
            <div className="p-5">
              <div className="flex items-start gap-3 mb-5">
                <div className="w-9 h-9 rounded-xl bg-[#FFF3EE] text-[#F26B3A] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-extrabold text-[#0C2538]">
                    {confirmTarget === 'others' ? 'Log out all other devices?' : 'Log out this device?'}
                  </h4>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    {confirmTarget === 'others'
                      ? 'Every other device currently signed in will be logged out immediately.'
                      : confirmTarget.is_current
                        ? 'You will be logged out of this device immediately.'
                        : `"${confirmTarget.device_name}" will be logged out immediately.`}
                  </p>
                </div>
              </div>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmTarget(null)}
                  className="flex-1 py-2 text-xs font-bold text-[#0C2538] bg-slate-100 rounded-full hover:bg-slate-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => confirmTarget === 'others' ? handleRevokeOthers() : handleRevoke(confirmTarget)}
                  className="flex-1 py-2 text-xs font-bold text-white bg-[#F26B3A] hover:bg-[#E05A2B] rounded-full transition-colors"
                >
                  Log out
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};

export default DeviceManagementModal;
