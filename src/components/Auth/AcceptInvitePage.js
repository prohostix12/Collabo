import React, { useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Shield, CheckCircle } from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';

const AcceptInvitePage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(null);

  const handleAccept = async (e) => {
    e.preventDefault();
    if (!token) {
      toast.error('Missing invitation token');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post('/auth/invitations/accept/', { token, username, password });
      setDone(res.data);
      toast.success('Invitation accepted!');
    } catch (err) {
      const msg = err?.response?.data?.error || 'Could not accept invitation';
      toast.error(typeof msg === 'string' ? msg : 'Invalid or expired invitation');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-gray-900">Collabo Admin Invitation</h1>
            <p className="text-xs text-gray-500">Activate your admin employee account</p>
          </div>
        </div>

        {done ? (
          <div className="space-y-3 py-2">
            <div className="flex items-center gap-2 text-emerald-700 text-sm font-semibold">
              <CheckCircle className="w-5 h-5" /> Account activated for {done.email}
            </div>
            <p className="text-xs text-gray-600">
              Assigned role(s): {(done.roles || []).map((r) => r.name).join(', ') || 'Admin'}.
            </p>
            <button
              onClick={() => navigate('/')}
              className="w-full py-2.5 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800"
            >
              Continue to Sign In
            </button>
          </div>
        ) : (
          <form onSubmit={handleAccept} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Username (optional for existing users)</label>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Choose a username"
                className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Password (min 8 characters for new accounts)</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Set a strong password"
                className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? 'Activating...' : 'Accept Invitation'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default AcceptInvitePage;

