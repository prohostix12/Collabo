import React, { useState, useEffect, useCallback } from 'react';
import {
  Shield, Lock, Plus, Trash2, Edit3, Users, Mail, CheckCircle, XCircle,
  RefreshCw, Clock, Key, LogOut, AlertTriangle, Search, ChevronLeft, ChevronRight,
  Monitor, Smartphone, Tablet, FileCheck, Activity,
} from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';
import { useAuth } from '../../contexts/AuthContext';

const ACTION_META = [
  { key: 'view', label: 'View', badge: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200' },
  { key: 'create', label: 'Create', badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' },
  { key: 'edit', label: 'Edit', badge: 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300' },
  { key: 'delete', label: 'Delete', badge: 'bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300' },
  { key: 'approve', label: 'Approve', badge: 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' },
  { key: 'export', label: 'Export', badge: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-300' },
  { key: 'manage', label: 'Manage', badge: 'bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300' },
];

const APPROVAL_ACTION_TYPES = [
  { value: 'seller_payout', label: 'Seller Payout Processing' },
  { value: 'wallet_payout', label: 'Wallet Payout Processing' },
  { value: 'platform_commission', label: 'Platform Commission Rate Change' },
  { value: 'seller_commission', label: 'Seller Commission Rate Change' },
  { value: 'elevated_role_assignment', label: 'Elevated Employee Role Assignment' },
  { value: 'elevated_permission_grant', label: 'Elevated Role Permission Grant' },
  { value: 'elevated_invitation', label: 'Elevated Employee Invitation' },
  { value: 'elevated_role_reactivation', label: 'Elevated Role Reactivation' },
  { value: 'user_delete', label: 'User / Employee Account Deletion' },
  { value: 'admin_password_reset', label: 'Privileged Employee Password Reset' },
  { value: 'seller_suspend', label: 'Seller Account Suspension' },
  { value: 'affiliate_rate_change', label: 'Affiliate Commission / Discount Rate Change' },
  { value: 'privileged_employee_deactivate', label: 'Privileged Employee Deactivation' },
];

const statusPill = (st) => {
  const map = {
    pending: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
    approved: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
    accepted: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
    rejected: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300',
    cancelled: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
    expired: 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400',
  };
  return map[st] || 'bg-gray-100 text-gray-700';
};

export function isSoleActiveSuperAdmin(emp, employees = [], roles = [], searchActive = false) {
  if (!emp || !emp.is_active) return false;
  const hasSuperAdminRole = (e) =>
    Boolean(
      e?.is_super_admin ||
      (e?.role_assignments || []).some(
        (ra) =>
          ra.is_active &&
          (ra.is_super_admin || ra.role_slug === 'super-admin' || ra.role_name === 'Super Admin')
      )
    );
  if (!hasSuperAdminRole(emp)) return false;

  const superAdminRole = (roles || []).find((r) => r.is_super_admin || r.slug === 'super-admin');
  if (superAdminRole && typeof superAdminRole.assigned_employees_count === 'number') {
    return superAdminRole.assigned_employees_count <= 1;
  }

  if (searchActive) {
    return true;
  }

  const activeSuperAdmins = (employees || []).filter((e) => e.is_active && hasSuperAdminRole(e));
  return activeSuperAdmins.length <= 1;
}

const apiErr = (err, fallback) => {
  const data = err?.response?.data;
  if (!data) return fallback;
  if (typeof data.error === 'string') return data.error;
  if (typeof data.detail === 'string') return data.detail;
  if (typeof data === 'object') {
    const first = Object.values(data)[0];
    if (Array.isArray(first)) return first[0];
    if (typeof first === 'string') return first;
  }
  return fallback;
};

const VALID_RBAC_SUBTABS = new Set(['roles', 'employees', 'invitations', 'approvals', 'audit']);

const RBACManagement = () => {
  const { user } = useAuth();
  const [subTab, setSubTab] = useState(() => {
    try {
      const saved = localStorage.getItem('admin_rbac_subtab');
      return saved && VALID_RBAC_SUBTABS.has(saved) ? saved : 'roles';
    } catch {
      return 'roles';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('admin_rbac_subtab', subTab);
    } catch { /* ignore */ }
  }, [subTab]);

  // Roles & Matrix state
  const [roles, setRoles] = useState([]);
  const [selectedRoleId, setSelectedRoleId] = useState(null);
  const [roleDetail, setRoleDetail] = useState(null);
  const [permModules, setPermModules] = useState([]);
  const [loadingRoles, setLoadingRoles] = useState(false);
  const [mutatingPerm, setMutatingPerm] = useState(null);

  // Create/Edit Custom Role modal
  const [roleModal, setRoleModal] = useState(null); // { mode: 'create'|'edit', role? }
  const [roleForm, setRoleForm] = useState({ name: '', description: '', reason: '' });

  // Employees & Sessions state
  const [employees, setEmployees] = useState([]);
  const [empSearch, setEmpSearch] = useState('');
  const [loadingEmps, setLoadingEmps] = useState(false);
  const [assignModalEmp, setAssignModalEmp] = useState(null);
  const [selectedAssignRoleIds, setSelectedAssignRoleIds] = useState([]);
  const [sessionModalEmp, setSessionModalEmp] = useState(null);
  const [empSessions, setEmpSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  // Invitations state
  const [invitations, setInvitations] = useState([]);
  const [inviteStatusFilter, setInviteStatusFilter] = useState('');
  const [loadingInvites, setLoadingInvites] = useState(false);
  const [inviteForm, setInviteForm] = useState({ email: '', role_ids: [], expires_in_hours: 72, notes: '' });
  const [sendingInvite, setSendingInvite] = useState(false);

  // Sensitive Approvals state
  const [approvals, setApprovals] = useState([]);
  const [approvalStatusFilter, setApprovalStatusFilter] = useState('pending');
  const [loadingApprovals, setLoadingApprovals] = useState(false);
  const [showNewApproval, setShowNewApproval] = useState(false);
  const [approvalForm, setApprovalForm] = useState({
    action_type: 'platform_commission',
    target_label: '',
    reason: '',
    payloadText: '{"global_commission_rate": 10}',
  });

  // Audit Logs state
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditCount, setAuditCount] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditFilters, setAuditFilters] = useState({ employee: '', role: '', action: '', date_from: '', date_to: '' });
  const [loadingAudit, setLoadingAudit] = useState(false);

  // ── Data Fetchers ───────────────────────────────────────────────────────
  const fetchRolesAndPerms = useCallback(async () => {
    setLoadingRoles(true);
    try {
      const [rolesRes, permsRes] = await Promise.all([
        api.get('/auth/admin/rbac/roles/'),
        api.get('/auth/admin/rbac/permissions/'),
      ]);
      const list = rolesRes.data?.results || [];
      setRoles(list);
      setPermModules(permsRes.data?.modules || []);
      if (list.length > 0 && !selectedRoleId) {
        setSelectedRoleId(list[0].id);
      }
    } catch (err) {
      toast.error(apiErr(err, 'Failed to load roles & permissions'));
    } finally {
      setLoadingRoles(false);
    }
  }, [selectedRoleId]);

  const fetchRoleDetail = useCallback(async (roleId) => {
    if (!roleId) return;
    try {
      const res = await api.get(`/auth/admin/rbac/roles/${roleId}/`);
      setRoleDetail(res.data);
    } catch (err) {
      toast.error(apiErr(err, 'Failed to load role details'));
    }
  }, []);

  const fetchEmployees = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoadingEmps(true);
    try {
      const params = empSearch.trim() ? { search: empSearch.trim() } : {};
      const res = await api.get('/auth/admin/rbac/employees/', { params });
      setEmployees(res.data?.results || []);
    } catch (err) {
      if (!silent) toast.error(apiErr(err, 'Failed to load employees'));
    } finally {
      if (!silent) setLoadingEmps(false);
    }
  }, [empSearch]);

  const fetchInvitations = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoadingInvites(true);
    try {
      const params = inviteStatusFilter ? { status: inviteStatusFilter } : {};
      const res = await api.get('/auth/admin/rbac/invitations/', { params });
      setInvitations(res.data?.results || []);
    } catch (err) {
      if (!silent) toast.error(apiErr(err, 'Failed to load invitations'));
    } finally {
      if (!silent) setLoadingInvites(false);
    }
  }, [inviteStatusFilter]);

  const fetchApprovals = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoadingApprovals(true);
    try {
      const params = approvalStatusFilter ? { status: approvalStatusFilter } : {};
      const res = await api.get('/auth/admin/rbac/approvals/', { params });
      setApprovals(res.data?.results || []);
    } catch (err) {
      if (!silent) toast.error(apiErr(err, 'Failed to load approval requests'));
    } finally {
      if (!silent) setLoadingApprovals(false);
    }
  }, [approvalStatusFilter]);

  const fetchAuditLogs = useCallback(async (page = 1) => {
    setLoadingAudit(true);
    try {
      const params = { page, page_size: 15 };
      Object.entries(auditFilters).forEach(([k, v]) => {
        if (v && String(v).trim()) params[k] = String(v).trim();
      });
      const res = await api.get('/auth/admin/rbac/audit-logs/', { params });
      setAuditLogs(res.data?.results || []);
      setAuditCount(res.data?.count || 0);
      setAuditPage(page);
    } catch (err) {
      toast.error(apiErr(err, 'Failed to load RBAC audit logs'));
    } finally {
      setLoadingAudit(false);
    }
  }, [auditFilters]);

  useEffect(() => {
    fetchRolesAndPerms();
  }, [fetchRolesAndPerms]);

  useEffect(() => {
    if (selectedRoleId) fetchRoleDetail(selectedRoleId);
  }, [selectedRoleId, fetchRoleDetail]);

  useEffect(() => {
    if (subTab === 'employees') fetchEmployees();
    else if (subTab === 'invitations') fetchInvitations();
    else if (subTab === 'approvals') fetchApprovals();
    else if (subTab === 'audit') fetchAuditLogs(1);
  }, [subTab, fetchEmployees, fetchInvitations, fetchApprovals, fetchAuditLogs]);

  // Keep live RBAC views fresh without requiring a manual page reload
  useEffect(() => {
    const refreshActiveSubTab = () => {
      if (document.visibilityState === 'hidden') return;
      if (subTab === 'invitations') {
        fetchInvitations({ silent: true });
      } else if (subTab === 'employees') {
        fetchEmployees({ silent: true });
      } else if (subTab === 'approvals') {
        fetchApprovals({ silent: true });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshActiveSubTab();
    };

    window.addEventListener('focus', refreshActiveSubTab);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    const intervalId = window.setInterval(refreshActiveSubTab, 15000);

    return () => {
      window.removeEventListener('focus', refreshActiveSubTab);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, [subTab, fetchInvitations, fetchEmployees, fetchApprovals]);

  // ── Role & Permission Handlers ──────────────────────────────────────────
  const rolePermSet = new Set((roleDetail?.permissions || []).map((p) => p.code));

  const handleTogglePermission = async (permCode) => {
    if (!roleDetail || roleDetail.is_super_admin) return;
    setMutatingPerm(permCode);
    const hasPerm = rolePermSet.has(permCode);
    const url = hasPerm
      ? `/auth/admin/rbac/roles/${roleDetail.id}/permissions/revoke/`
      : `/auth/admin/rbac/roles/${roleDetail.id}/permissions/grant/`;
    try {
      const res = await api.post(url, { permission_codes: [permCode] });
      if (res.status === 202 || res.data?.approval_required) {
        if (res.data?.role) setRoleDetail(res.data.role);
        toast(res.data?.message || `Submitted ${permCode} for second-party approval`, { icon: '🛡️' });
      } else {
        setRoleDetail(res.data);
        toast.success(hasPerm ? `Revoked ${permCode}` : `Granted ${permCode}`);
      }
      fetchRolesAndPerms();
    } catch (err) {
      toast.error(apiErr(err, 'Permission update failed'));
    } finally {
      setMutatingPerm(null);
    }
  };

  const handleSaveRoleModal = async (e) => {
    e.preventDefault();
    try {
      if (roleModal.mode === 'create') {
        const res = await api.post('/auth/admin/rbac/roles/', {
          name: roleForm.name,
          description: roleForm.description,
          reason: roleForm.reason,
        });
        toast.success(`Created custom role "${res.data.name}"`);
        setRoleModal(null);
        await fetchRolesAndPerms();
        setSelectedRoleId(res.data.id);
      } else {
        const res = await api.patch(`/auth/admin/rbac/roles/${roleModal.role.id}/`, {
          name: roleForm.name,
          description: roleForm.description,
          reason: roleForm.reason,
        });
        toast.success(`Updated role "${res.data.name}"`);
        setRoleDetail(res.data);
        setRoleModal(null);
        fetchRolesAndPerms();
      }
    } catch (err) {
      toast.error(apiErr(err, 'Failed to save role'));
    }
  };

  const handleToggleRoleActive = async (role) => {
    try {
      const res = await api.post(`/auth/admin/rbac/roles/${role.id}/status/`, {
        is_active: !role.is_active,
      });
      toast.success(res.data.is_active ? 'Role activated' : 'Role deactivated');
      setRoleDetail(res.data);
      fetchRolesAndPerms();
    } catch (err) {
      toast.error(apiErr(err, 'Could not change role status'));
    }
  };

  const handleDeleteCustomRole = async (role) => {
    if (!window.confirm(`Delete custom role "${role.name}"?`)) return;
    try {
      await api.delete(`/auth/admin/rbac/roles/${role.id}/`);
      toast.success('Custom role deleted');
      setSelectedRoleId(null);
      setRoleDetail(null);
      fetchRolesAndPerms();
    } catch (err) {
      toast.error(apiErr(err, 'Could not delete role'));
    }
  };

  // ── Employee & Session Handlers ─────────────────────────────────────────
  const handleAssignRolesSubmit = async () => {
    if (!assignModalEmp || selectedAssignRoleIds.length === 0) {
      toast.error('Select at least one role');
      return;
    }
    try {
      const res = await api.post(`/auth/admin/rbac/employees/${assignModalEmp.id}/roles/`, {
        role_ids: selectedAssignRoleIds,
      });
      if (res.status === 202 || res.data?.approval_required) {
        toast(res.data?.message || 'Elevated role assignment queued for second-party approval', { icon: '🛡️' });
      } else {
        toast.success('Roles assigned');
      }
      setAssignModalEmp(null);
      setSelectedAssignRoleIds([]);
      fetchEmployees();
    } catch (err) {
      toast.error(apiErr(err, 'Failed to assign roles'));
    }
  };

  const handleRevokeEmployeeRole = async (empId, roleId) => {
    try {
      await api.delete(`/auth/admin/rbac/employees/${empId}/roles/${roleId}/`);
      toast.success('Role revoked');
      fetchEmployees();
    } catch (err) {
      toast.error(apiErr(err, 'Failed to revoke role'));
    }
  };

  const handleToggleEmployeeActive = async (emp) => {
    if (isSoleActiveSuperAdmin(emp, employees, roles, Boolean(empSearch.trim()))) {
      toast.error('Cannot deactivate the sole active Super Admin.');
      return;
    }
    const actionLabel = emp.is_active ? 'deactivate (and revoke all active sessions)' : 'reactivate';
    if (!window.confirm(`Are you sure you want to ${actionLabel} ${emp.email}?`)) return;
    try {
      const res = await api.post(`/auth/admin/rbac/employees/${emp.id}/status/`, {
        is_active: !emp.is_active,
        revoke_sessions: true,
      });
      if (res.status === 202 || res.data?.approval_required) {
        toast(res.data?.message || 'Privileged deactivation queued for second-party approval', { icon: '🛡️' });
        fetchEmployees();
        fetchApprovals();
        return;
      }
      toast.success(
        res.data.is_active
          ? `${emp.email} reactivated`
          : `${emp.email} deactivated (${res.data.revoked_sessions_count || 0} session(s) revoked)`
      );
      fetchEmployees();
    } catch (err) {
      toast.error(apiErr(err, 'Failed to update employee status'));
    }
  };

  const openSessionsModal = async (emp) => {
    setSessionModalEmp(emp);
    setLoadingSessions(true);
    try {
      const res = await api.get(`/auth/admin/rbac/employees/${emp.id}/sessions/`);
      setEmpSessions(res.data?.sessions || []);
    } catch (err) {
      toast.error(apiErr(err, 'Failed to load sessions'));
    } finally {
      setLoadingSessions(false);
    }
  };

  const handleRevokeSingleSession = async (empId, sessionId) => {
    try {
      await api.post(`/auth/admin/rbac/employees/${empId}/sessions/${sessionId}/revoke/`, {});
      toast.success('Session revoked');
      openSessionsModal(sessionModalEmp);
    } catch (err) {
      toast.error(apiErr(err, 'Failed to revoke session'));
    }
  };

  const handleRevokeAllSessions = async (empId) => {
    try {
      const res = await api.post(`/auth/admin/rbac/employees/${empId}/sessions/revoke-all/`, {});
      toast.success(res.data?.message || 'All sessions revoked');
      openSessionsModal(sessionModalEmp);
    } catch (err) {
      toast.error(apiErr(err, 'Failed to revoke sessions'));
    }
  };

  // ── Invitation Handlers ─────────────────────────────────────────────────
  const handleSendInvite = async (e) => {
    e.preventDefault();
    if (!inviteForm.email || inviteForm.role_ids.length === 0) {
      toast.error('Provide an email and select at least one role');
      return;
    }
    setSendingInvite(true);
    try {
      const res = await api.post('/auth/admin/rbac/invitations/', inviteForm);
      if (res.status === 202 || res.data?.approval_required) {
        toast(res.data?.message || 'Elevated invitation queued for second-party approval', { icon: '🛡️' });
      } else {
        toast.success(`Invitation sent to ${inviteForm.email}`);
      }
      setInviteForm({ email: '', role_ids: [], expires_in_hours: 72, notes: '' });
      fetchInvitations();
    } catch (err) {
      toast.error(apiErr(err, 'Failed to send invitation'));
    } finally {
      setSendingInvite(false);
    }
  };

  const handleResendInvite = async (id) => {
    try {
      await api.post(`/auth/admin/rbac/invitations/${id}/resend/`, {});
      toast.success('Invitation resent with a fresh token');
      fetchInvitations();
    } catch (err) {
      toast.error(apiErr(err, 'Failed to resend invitation'));
    }
  };

  const handleCancelInvite = async (id) => {
    try {
      await api.post(`/auth/admin/rbac/invitations/${id}/cancel/`, {});
      toast.success('Invitation cancelled');
      fetchInvitations();
    } catch (err) {
      toast.error(apiErr(err, 'Failed to cancel invitation'));
      // The rejection usually means this invitation's real status has moved on
      // since the list was last fetched (e.g. it was just accepted elsewhere) —
      // refresh so the stale badge doesn't keep contradicting the error message.
      fetchInvitations({ silent: true });
    }
  };

  // ── Sensitive Approval Handlers ─────────────────────────────────────────
  const handleCreateApproval = async (e) => {
    e.preventDefault();
    let parsedPayload;
    try {
      parsedPayload = JSON.parse(approvalForm.payloadText);
    } catch {
      toast.error('Payload must be valid JSON');
      return;
    }
    try {
      await api.post('/auth/admin/rbac/approvals/', {
        action_type: approvalForm.action_type,
        target_label: approvalForm.target_label,
        reason: approvalForm.reason,
        payload: parsedPayload,
      });
      toast.success('Approval request submitted');
      setShowNewApproval(false);
      fetchApprovals();
    } catch (err) {
      toast.error(apiErr(err, 'Failed to submit approval request'));
    }
  };

  const handleApprovalDecision = async (approvalId, decision) => {
    try {
      await api.post(`/auth/admin/rbac/approvals/${approvalId}/${decision}/`, {
        decision_note: decision === 'approve' ? 'Verified and approved' : 'Rejected by reviewer',
      });
      toast.success(
        decision === 'approve' ? 'Approved and executed' : decision === 'reject' ? 'Request rejected' : 'Request cancelled'
      );
      fetchApprovals();
    } catch (err) {
      toast.error(apiErr(err, `Failed to ${decision} request`));
    }
  };

  const subTabs = [
    { id: 'roles', label: 'Roles & Permission Matrix', icon: Shield },
    { id: 'employees', label: 'Employees & Sessions', icon: Users },
    { id: 'invitations', label: 'Invitations', icon: Mail },
    { id: 'approvals', label: 'Sensitive Approvals', icon: FileCheck },
    { id: 'audit', label: 'Audit Logs', icon: Activity },
  ];

  return (
    <div className="space-y-4">
      {/* Header + Sub-tabs */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-600" />
              Role-Based Access Control (RBAC)
            </h2>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Manage roles, least-privilege permission matrix, employee invitations, active sessions, maker-checker approvals, and immutable audit logs.
            </p>
          </div>
          {subTab === 'roles' && (
            <button
              onClick={() => {
                setRoleForm({ name: '', description: '', reason: '' });
                setRoleModal({ mode: 'create' });
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-900 dark:bg-indigo-600 text-white text-[11px] font-medium hover:opacity-90"
            >
              <Plus className="w-3.5 h-3.5" /> New Custom Role
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {subTabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors ${
                  subTab === t.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* SUB-TAB 1: ROLES & PERMISSION MATRIX                              */}
      {/* ================================================================= */}
      {subTab === 'roles' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Role List Sidebar */}
          <div className="lg:col-span-4 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-3 space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                Roles ({roles.length})
              </span>
              <button onClick={fetchRolesAndPerms} className="text-gray-400 hover:text-gray-700">
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRoles ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="space-y-1.5 max-h-[600px] overflow-y-auto pr-1">
              {roles.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setSelectedRoleId(r.id)}
                  className={`w-full text-left p-2.5 rounded-lg border transition-all ${
                    selectedRoleId === r.id
                      ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-900/20'
                      : 'border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-gray-900 dark:text-white flex items-center gap-1.5">
                      {r.is_system && <Lock className="w-3 h-3 text-amber-500" title="Protected system role" />}
                      {r.name}
                    </span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                        r.is_active
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                          : 'bg-gray-100 text-gray-500'
                      }`}
                    >
                      {r.is_active ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-1 text-[10px] text-gray-500 dark:text-gray-400">
                    <span>{r.permissions_count} perms</span>
                    <span>·</span>
                    <span>{r.assigned_employees_count} staff</span>
                    {r.is_system ? (
                      <span className="ml-auto text-amber-600 dark:text-amber-400 font-medium">System</span>
                    ) : (
                      <span className="ml-auto text-indigo-600 dark:text-indigo-400 font-medium">Custom</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Permission Matrix */}
          <div className="lg:col-span-8 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
            {!roleDetail ? (
              <div className="py-12 text-center text-xs text-gray-400">Select a role to view its permission matrix.</div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-gray-100 dark:border-gray-700 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-gray-900 dark:text-white">{roleDetail.name}</h3>
                      {roleDetail.is_system && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-medium">
                          <Lock className="w-2.5 h-2.5" /> Protected System Role
                        </span>
                      )}
                      {roleDetail.is_super_admin && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 font-semibold">
                          Full Access
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                      {roleDetail.description || 'No description'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {!roleDetail.is_system && (
                      <>
                        <button
                          onClick={() => {
                            setRoleForm({ name: roleDetail.name, description: roleDetail.description || '', reason: '' });
                            setRoleModal({ mode: 'edit', role: roleDetail });
                          }}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 dark:border-gray-600 text-[11px] hover:bg-gray-50 dark:hover:bg-gray-700"
                        >
                          <Edit3 className="w-3 h-3" /> Edit
                        </button>
                        <button
                          onClick={() => handleDeleteCustomRole(roleDetail)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 text-rose-600 text-[11px] hover:bg-rose-50"
                        >
                          <Trash2 className="w-3 h-3" /> Delete
                        </button>
                      </>
                    )}
                    {!roleDetail.is_super_admin && (
                      <button
                        onClick={() => handleToggleRoleActive(roleDetail)}
                        className="px-2.5 py-1 rounded-lg border border-gray-200 dark:border-gray-600 text-[11px] font-medium hover:bg-gray-50 dark:hover:bg-gray-700"
                      >
                        {roleDetail.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Legend */}
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="text-gray-400 mr-1">Actions:</span>
                  {ACTION_META.map((a) => (
                    <span key={a.key} className={`px-2 py-0.5 rounded font-medium ${a.badge}`}>
                      {a.label}
                    </span>
                  ))}
                </div>

                {/* Matrix Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-gray-200 dark:border-gray-700">
                        <th className="py-2 pr-3 text-[11px] font-semibold text-gray-600 dark:text-gray-300">Module</th>
                        {ACTION_META.map((a) => (
                          <th key={a.key} className="py-2 px-2 text-center text-[10px] font-semibold text-gray-500">
                            {a.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-700/60">
                      {permModules.map((mod) => {
                        const byAction = {};
                        mod.permissions.forEach((p) => {
                          byAction[p.action] = p;
                        });
                        return (
                          <tr key={mod.module} className="hover:bg-gray-50/60 dark:hover:bg-gray-700/20">
                            <td className="py-2 pr-3 font-medium text-gray-800 dark:text-gray-200 text-[11px] whitespace-nowrap">
                              {mod.label}
                            </td>
                            {ACTION_META.map((a) => {
                              const perm = byAction[a.key];
                              if (!perm) {
                                return <td key={a.key} className="py-2 px-2 text-center text-gray-300">—</td>;
                              }
                              const checked = roleDetail.is_super_admin || rolePermSet.has(perm.code);
                              const busy = mutatingPerm === perm.code;
                              return (
                                <td key={a.key} className="py-2 px-2 text-center">
                                  <button
                                    disabled={roleDetail.is_super_admin || busy}
                                    onClick={() => handleTogglePermission(perm.code)}
                                    title={`${perm.name} (${perm.code})`}
                                    className={`w-6 h-6 rounded-md inline-flex items-center justify-center border transition-colors ${
                                      checked
                                        ? 'bg-indigo-600 border-indigo-600 text-white'
                                        : 'bg-white dark:bg-gray-900 border-gray-300 dark:border-gray-600 text-transparent hover:border-indigo-400'
                                    } ${roleDetail.is_super_admin ? 'opacity-70 cursor-not-allowed' : ''}`}
                                  >
                                    <CheckCircle className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 2: EMPLOYEES & SESSIONS                                   */}
      {/* ================================================================= */}
      {subTab === 'employees' && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={empSearch}
                onChange={(e) => setEmpSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fetchEmployees()}
                placeholder="Search admin employees by email or username..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
              />
            </div>
            <button onClick={fetchEmployees} className="px-3 py-1.5 rounded-lg border border-gray-200 text-xs hover:bg-gray-50">
              Refresh
            </button>
          </div>

          {loadingEmps ? (
            <div className="py-10 text-center text-xs text-gray-400">Loading employees...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-gray-700 text-[11px] text-gray-500">
                    <th className="py-2 pr-3">Employee</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Assigned Roles</th>
                    <th className="py-2 px-3">Permissions</th>
                    <th className="py-2 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {employees.map((emp) => (
                    <tr key={emp.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-gray-900 dark:text-white">{emp.username}</div>
                        <div className="text-[11px] text-gray-500">{emp.email}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                            emp.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {emp.is_active ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap gap-1">
                          {(emp.role_assignments || []).map((ra) => (
                            <span
                              key={ra.id}
                              className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border ${
                                ra.is_active
                                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                  : 'bg-gray-100 text-gray-500 border-gray-200 line-through'
                              }`}
                            >
                              {ra.role_name}
                              <button
                                onClick={() => handleRevokeEmployeeRole(emp.id, ra.role_id)}
                                className="hover:text-rose-600"
                                title="Revoke role"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                          {(!emp.role_assignments || emp.role_assignments.length === 0) && (
                            <span className="text-[11px] text-gray-400">No roles</span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-gray-600 dark:text-gray-300">
                        {emp.effective_permissions_count} active
                      </td>
                      <td className="py-2.5 pl-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          onClick={() => {
                            setAssignModalEmp(emp);
                            setSelectedAssignRoleIds([]);
                          }}
                          className="px-2 py-1 rounded-md bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-[11px] font-medium"
                        >
                          + Role
                        </button>
                        <button
                          onClick={() => openSessionsModal(emp)}
                          className="px-2 py-1 rounded-md border border-gray-200 dark:border-gray-600 text-[11px] hover:bg-gray-50"
                        >
                          <Key className="w-3 h-3 inline mr-1" />
                          Sessions
                        </button>
                        {(() => {
                          const soleSuperAdmin = isSoleActiveSuperAdmin(emp, employees, roles, Boolean(empSearch.trim()));
                          return (
                            <button
                              onClick={() => handleToggleEmployeeActive(emp)}
                              disabled={soleSuperAdmin}
                              title={soleSuperAdmin ? 'Cannot deactivate the sole active Super Admin' : undefined}
                              className={`px-2 py-1 rounded-md text-[11px] font-medium ${
                                soleSuperAdmin
                                  ? 'border border-gray-200 text-gray-400 bg-gray-50 cursor-not-allowed opacity-60'
                                  : emp.is_active
                                    ? 'border border-rose-200 text-rose-600 hover:bg-rose-50'
                                    : 'border border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                              }`}
                            >
                              {emp.is_active ? 'Deactivate' : 'Activate'}
                            </button>
                          );
                        })()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 3: INVITATIONS                                            */}
      {/* ================================================================= */}
      {subTab === 'invitations' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Invite Form */}
          <form
            onSubmit={handleSendInvite}
            className="lg:col-span-4 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-3"
          >
            <h3 className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-indigo-600" /> Invite Admin Employee
            </h3>
            <div>
              <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-300 mb-1">Email Address</label>
              <input
                type="email"
                required
                value={inviteForm.email}
                onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                placeholder="employee@collabo.co.in"
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-300 mb-1">
                Assign RBAC Roles
              </label>
              <div className="space-y-1 max-h-44 overflow-y-auto border border-gray-200 dark:border-gray-700 rounded-lg p-2">
                {roles.filter((r) => r.is_active).map((r) => {
                  const checked = inviteForm.role_ids.includes(r.id);
                  return (
                    <label key={r.id} className="flex items-center gap-2 text-xs cursor-pointer py-0.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setInviteForm((prev) => ({
                            ...prev,
                            role_ids: checked
                              ? prev.role_ids.filter((id) => id !== r.id)
                              : [...prev.role_ids, r.id],
                          }));
                        }}
                      />
                      <span className="text-gray-800 dark:text-gray-200">{r.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-300 mb-1">
                Expires in (hours)
              </label>
              <input
                type="number"
                min={1}
                max={720}
                value={inviteForm.expires_in_hours}
                onChange={(e) => setInviteForm({ ...inviteForm, expires_in_hours: Number(e.target.value) })}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-gray-600 dark:text-gray-300 mb-1">Notes</label>
              <input
                value={inviteForm.notes}
                onChange={(e) => setInviteForm({ ...inviteForm, notes: e.target.value })}
                placeholder="Optional onboarding note"
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
              />
            </div>

            <button
              type="submit"
              disabled={sendingInvite}
              className="w-full py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50"
            >
              {sendingInvite ? 'Sending...' : 'Send Secure Invitation'}
            </button>
          </form>

          {/* Invitations List */}
          <div className="lg:col-span-8 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-gray-900 dark:text-white">Sent Invitations</span>
              <div className="flex items-center gap-2">
                <select
                  value={inviteStatusFilter}
                  onChange={(e) => setInviteStatusFilter(e.target.value)}
                  className="text-xs px-2.5 py-1 rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
                >
                  <option value="">All statuses</option>
                  <option value="pending">Pending</option>
                  <option value="accepted">Accepted</option>
                  <option value="expired">Expired</option>
                  <option value="cancelled">Cancelled</option>
                </select>
                <button
                  type="button"
                  onClick={() => fetchInvitations()}
                  title="Refresh invitations"
                  className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-600 text-gray-500 hover:text-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingInvites ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {loadingInvites ? (
              <div className="py-10 text-center text-xs text-gray-400">Loading invitations...</div>
            ) : invitations.length === 0 ? (
              <div className="py-10 text-center text-xs text-gray-400">No invitations found.</div>
            ) : (
              <div className="space-y-2">
                {invitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-3 rounded-lg border border-gray-200 dark:border-gray-700 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-gray-900 dark:text-white">{inv.email}</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${statusPill(inv.status)}`}>
                          {inv.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {(inv.roles || []).map((r) => (
                          <span key={r.id} className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200">
                            {r.name}
                          </span>
                        ))}
                      </div>
                      <div className="text-[10px] text-gray-400 mt-1">
                        Invited by {inv.invited_by_email || 'system'} · Expires {new Date(inv.expires_at).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(inv.status === 'pending' || inv.status === 'expired') && (
                        <button
                          onClick={() => handleResendInvite(inv.id)}
                          className="px-2.5 py-1 rounded-md border border-indigo-200 text-indigo-700 text-[11px] hover:bg-indigo-50"
                        >
                          Resend
                        </button>
                      )}
                      {inv.status === 'pending' && (
                        <button
                          onClick={() => handleCancelInvite(inv.id)}
                          className="px-2.5 py-1 rounded-md border border-rose-200 text-rose-600 text-[11px] hover:bg-rose-50"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 4: SENSITIVE ACTION APPROVALS (MAKER-CHECKER)             */}
      {/* ================================================================= */}
      {subTab === 'approvals' && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-gray-900 dark:text-white">Maker-Checker Approval Queue</span>
              <select
                value={approvalStatusFilter}
                onChange={(e) => setApprovalStatusFilter(e.target.value)}
                className="text-xs px-2.5 py-1 rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
              >
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="cancelled">Cancelled</option>
                <option value="">All</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => fetchApprovals()}
                title="Refresh approval queue"
                className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-600 text-gray-500 hover:text-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingApprovals ? 'animate-spin' : ''}`} />
              </button>
              <button
                onClick={() => setShowNewApproval(true)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700"
              >
                <Plus className="w-3.5 h-3.5" /> New Request
              </button>
            </div>
          </div>

          {loadingApprovals ? (
            <div className="py-10 text-center text-xs text-gray-400">Loading approval requests...</div>
          ) : approvals.length === 0 ? (
            <div className="py-10 text-center text-xs text-gray-400">No approval requests in this state.</div>
          ) : (
            <div className="space-y-2">
              {approvals.map((ap) => {
                const isOwn = ap.requested_by_id === user?.id;
                return (
                  <div key={ap.id} className="p-3 rounded-lg border border-gray-200 dark:border-gray-700 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold text-gray-900 dark:text-white">
                          #{ap.id} · {ap.action_type_display}
                        </span>
                        <span className={`ml-2 text-[10px] px-2 py-0.5 rounded-full font-medium ${statusPill(ap.status)}`}>
                          {ap.status}
                        </span>
                        {ap.executed && (
                          <span className="ml-1.5 text-[10px] px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-medium">
                            Executed
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-gray-400">{new Date(ap.created_at).toLocaleString()}</div>
                    </div>

                    <div className="text-[11px] text-gray-700 dark:text-gray-300">
                      <strong>Target:</strong> {ap.target_label || ap.target_object_id} ·{' '}
                      <strong>Requested by:</strong> {ap.requested_by_email}
                      {ap.approved_by_email && (
                        <>
                          {' '}· <strong>Decided by:</strong> {ap.approved_by_email}
                        </>
                      )}
                    </div>
                    {ap.reason && <div className="text-[11px] text-gray-500">Reason: {ap.reason}</div>}
                    <pre className="text-[10px] bg-gray-50 dark:bg-gray-900 p-2 rounded overflow-x-auto text-gray-600 dark:text-gray-300">
                      {JSON.stringify(ap.payload, null, 2)}
                    </pre>

                    {ap.status === 'pending' && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {isOwn ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-amber-700 bg-amber-50 px-2 py-1 rounded">
                            <AlertTriangle className="w-3 h-3" /> Separate approver required (self-approval blocked)
                          </span>
                        ) : (
                          <>
                            <button
                              onClick={() => handleApprovalDecision(ap.id, 'approve')}
                              className="px-3 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-medium hover:bg-emerald-700"
                            >
                              Approve &amp; Execute
                            </button>
                            <button
                              onClick={() => handleApprovalDecision(ap.id, 'reject')}
                              className="px-3 py-1 rounded-md border border-rose-200 text-rose-600 text-[11px] font-medium hover:bg-rose-50"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => handleApprovalDecision(ap.id, 'cancel')}
                          className="px-3 py-1 rounded-md border border-gray-200 text-gray-600 text-[11px] hover:bg-gray-50"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 5: IMMUTABLE RBAC AUDIT LOGS                              */}
      {/* ================================================================= */}
      {subTab === 'audit' && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
            <input
              placeholder="Employee email / ID"
              value={auditFilters.employee}
              onChange={(e) => setAuditFilters({ ...auditFilters, employee: e.target.value })}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            />
            <input
              placeholder="Role slug"
              value={auditFilters.role}
              onChange={(e) => setAuditFilters({ ...auditFilters, role: e.target.value })}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            />
            <input
              placeholder="Action (e.g. role_created)"
              value={auditFilters.action}
              onChange={(e) => setAuditFilters({ ...auditFilters, action: e.target.value })}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            />
            <input
              type="date"
              value={auditFilters.date_from}
              onChange={(e) => setAuditFilters({ ...auditFilters, date_from: e.target.value })}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            />
            <input
              type="date"
              value={auditFilters.date_to}
              onChange={(e) => setAuditFilters({ ...auditFilters, date_to: e.target.value })}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            />
            <button
              onClick={() => fetchAuditLogs(1)}
              className="px-3 py-1.5 rounded-lg bg-gray-900 dark:bg-indigo-600 text-white text-xs font-medium"
            >
              Filter Logs
            </button>
          </div>

          {loadingAudit ? (
            <div className="py-10 text-center text-xs text-gray-400">Loading audit logs...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-gray-700 text-[11px] text-gray-500">
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 px-3">Action</th>
                    <th className="py-2 px-3">Actor</th>
                    <th className="py-2 px-3">Target</th>
                    <th className="py-2 pl-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 pr-3 text-[11px] text-gray-500 whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-medium ${
                            log.action === 'escalation_blocked'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {log.action_display || log.action}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-[11px] text-gray-800 dark:text-gray-200">
                        {log.actor_email || 'system'}
                      </td>
                      <td className="py-2 px-3 text-[11px] text-gray-700 dark:text-gray-300">{log.target_label}</td>
                      <td className="py-2 pl-3 text-[10px] text-gray-500 max-w-xs truncate">
                        {log.reason || JSON.stringify(log.changes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-gray-700 text-xs">
            <span className="text-gray-500">Total records: {auditCount}</span>
            <div className="flex items-center gap-2">
              <button
                disabled={auditPage <= 1}
                onClick={() => fetchAuditLogs(auditPage - 1)}
                className="p-1 rounded border border-gray-200 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span>Page {auditPage}</span>
              <button
                disabled={auditPage * 15 >= auditCount}
                onClick={() => fetchAuditLogs(auditPage + 1)}
                className="p-1 rounded border border-gray-200 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODALS: Custom Role, Assign Roles, Employee Sessions, New Approval */}
      {/* ================================================================= */}
      {roleModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveRoleModal}
            className="bg-white dark:bg-gray-800 rounded-xl max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">
              {roleModal.mode === 'create' ? 'Create Custom Role' : `Edit Role: ${roleModal.role.name}`}
            </h3>
            <input
              required
              placeholder="Role Name (e.g. Returns Auditor)"
              value={roleForm.name}
              onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            />
            <textarea
              rows={3}
              placeholder="Description"
              value={roleForm.description}
              onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            />
            <input
              placeholder="Audit reason (optional)"
              value={roleForm.reason}
              onChange={(e) => setRoleForm({ ...roleForm, reason: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRoleModal(null)} className="px-3 py-1.5 text-xs rounded-lg border border-gray-200">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs rounded-lg bg-indigo-600 text-white font-semibold">
                Save Role
              </button>
            </div>
          </form>
        </div>
      )}

      {assignModalEmp && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl max-w-md w-full p-5 space-y-3 shadow-xl">
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">
              Assign Roles to {assignModalEmp.email}
            </h3>
            <div className="space-y-1.5 max-h-60 overflow-y-auto border border-gray-200 dark:border-gray-700 rounded-lg p-2.5">
              {roles.filter((r) => r.is_active).map((r) => {
                const checked = selectedAssignRoleIds.includes(r.id);
                return (
                  <label key={r.id} className="flex items-center gap-2 text-xs cursor-pointer py-0.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedAssignRoleIds((prev) =>
                          checked ? prev.filter((id) => id !== r.id) : [...prev, r.id]
                        )
                      }
                    />
                    <span>{r.name}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setAssignModalEmp(null)} className="px-3 py-1.5 text-xs rounded-lg border border-gray-200">
                Cancel
              </button>
              <button onClick={handleAssignRolesSubmit} className="px-4 py-1.5 text-xs rounded-lg bg-indigo-600 text-white font-semibold">
                Assign Selected
              </button>
            </div>
          </div>
        </div>
      )}

      {sessionModalEmp && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl max-w-lg w-full p-5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                Sessions · {sessionModalEmp.email}
              </h3>
              <button
                onClick={() => handleRevokeAllSessions(sessionModalEmp.id)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 text-white text-[11px] font-medium hover:bg-rose-700"
              >
                <LogOut className="w-3 h-3" /> Revoke All Active
              </button>
            </div>

            {loadingSessions ? (
              <div className="py-8 text-center text-xs text-gray-400">Loading sessions...</div>
            ) : empSessions.length === 0 ? (
              <div className="py-8 text-center text-xs text-gray-400">No recorded sessions.</div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {empSessions.map((s) => {
                  const DevIcon = s.device_type === 'mobile' ? Smartphone : s.device_type === 'tablet' ? Tablet : Monitor;
                  return (
                    <div key={s.session_id} className="p-2.5 rounded-lg border border-gray-200 dark:border-gray-700 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <DevIcon className="w-4 h-4 text-gray-400" />
                        <div>
                          <div className="text-xs font-medium text-gray-900 dark:text-white">
                            {s.device_name || 'Unknown device'}
                          </div>
                          <div className="text-[10px] text-gray-500">
                            IP: {s.ip_address || '—'} · Last active {new Date(s.last_active_at).toLocaleString()}
                          </div>
                        </div>
                      </div>
                      {s.revoked ? (
                        <span className="text-[10px] px-2 py-0.5 rounded bg-gray-100 text-gray-500">Revoked</span>
                      ) : (
                        <button
                          onClick={() => handleRevokeSingleSession(sessionModalEmp.id, s.session_id)}
                          className="px-2 py-1 rounded border border-rose-200 text-rose-600 text-[10px] hover:bg-rose-50"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button onClick={() => setSessionModalEmp(null)} className="px-3 py-1.5 text-xs rounded-lg border border-gray-200">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showNewApproval && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateApproval}
            className="bg-white dark:bg-gray-800 rounded-xl max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">Submit Sensitive Action Request</h3>
            <select
              value={approvalForm.action_type}
              onChange={(e) => setApprovalForm({ ...approvalForm, action_type: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            >
              {APPROVAL_ACTION_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
            <input
              placeholder="Summary label (optional)"
              value={approvalForm.target_label}
              onChange={(e) => setApprovalForm({ ...approvalForm, target_label: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            />
            <textarea
              rows={4}
              placeholder='JSON payload (e.g. {"payout_id": 12, "decision": "complete"})'
              value={approvalForm.payloadText}
              onChange={(e) => setApprovalForm({ ...approvalForm, payloadText: e.target.value })}
              className="w-full px-3 py-2 font-mono text-[11px] rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            />
            <input
              placeholder="Business justification / reason"
              value={approvalForm.reason}
              onChange={(e) => setApprovalForm({ ...approvalForm, reason: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-gray-600 dark:bg-gray-900"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowNewApproval(false)} className="px-3 py-1.5 text-xs rounded-lg border border-gray-200">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs rounded-lg bg-indigo-600 text-white font-semibold">
                Submit Request
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default RBACManagement;

