import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Mock heavy child components of AdminDashboard so tests run fast and deterministically
jest.mock('../UserManagement', () => () => <div data-testid="mock-user-mgmt">UserManagement</div>);
jest.mock('../CampaignManagement', () => () => <div data-testid="mock-campaigns">CampaignManagement</div>);
jest.mock('../PaymentManagement', () => () => <div data-testid="mock-payment-mgmt">PaymentManagement</div>);
jest.mock('../../Support/AdminSupportTickets', () => () => <div data-testid="mock-support">AdminSupportTickets</div>);
jest.mock('../AdminVariantManagement', () => () => <div data-testid="mock-variant-mgmt">AdminVariantManagement</div>);
jest.mock('../AdminVariantHistory', () => () => <div data-testid="mock-variant-history">AdminVariantHistory</div>);
jest.mock('../BrandOutreach', () => () => <div data-testid="mock-outreach">BrandOutreach</div>);
jest.mock('../StoreContentEditor', () => () => <div data-testid="mock-store-content">StoreContentEditor</div>);
jest.mock('../PlatformSettings', () => () => <div data-testid="mock-platform-settings">PlatformSettings</div>);
jest.mock('../StoreBuilder', () => () => <div data-testid="mock-store-builder">StoreBuilder</div>);
jest.mock('../../Ecommerce/EcommerceMarketplace', () => () => <div data-testid="mock-marketplace">Marketplace</div>);

jest.mock('framer-motion', () => {
  const mockReact = require('react');
  return {
    motion: new Proxy(
      {},
      {
        get: (_, tag) => ({ children, ...props }) => mockReact.createElement(tag, props, children),
      }
    ),
    AnimatePresence: ({ children }) => mockReact.createElement(mockReact.Fragment, null, children),
  };
});

jest.mock('react-hot-toast', () => {
  const fn = jest.fn();
  fn.success = jest.fn();
  fn.error = jest.fn();
  return { __esModule: true, default: fn };
});

jest.mock('../../../services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

let mockAuthUser = {
  id: 1,
  username: 'info@collabo.co.in',
  email: 'info@collabo.co.in',
  is_staff: true,
  is_superuser: true,
  user_type: 'seller',
};

jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: mockAuthUser }),
}));

import mockApi from '../../../services/api';
import AdminDashboard from '../AdminDashboard';
import RBACManagement, { isSoleActiveSuperAdmin } from '../RBACManagement';

let container = null;
let root = null;

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.setItem('admin_portal_mode', 'collabo');
  window.localStorage.removeItem('admin_rbac_subtab');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mockAuthUser = {
    id: 1,
    username: 'info@collabo.co.in',
    email: 'info@collabo.co.in',
    is_staff: true,
    is_superuser: true,
    user_type: 'seller',
  };
});

afterEach(() => {
  act(() => {
    if (root) root.unmount();
  });
  if (container && container.parentNode) {
    container.parentNode.removeChild(container);
  }
  container = null;
  root = null;
});

function clickButtonByText(text) {
  const buttons = Array.from(container.querySelectorAll('button'));
  const target = buttons.find((b) => b.textContent && b.textContent.trim().includes(text));
  if (!target) {
    throw new Error(`Button containing "${text}" not found`);
  }
  act(() => {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  return target;
}

describe('Stage 7 RBAC Frontend Polish Regressions', () => {
  test('Fix 1: Does not flash privileged tabs before /auth/me/permissions/ resolves', async () => {
    let resolvePerms;
    mockApi.get.mockImplementation((url) => {
      if (url === '/auth/me/permissions/') {
        return new Promise((resolve) => {
          resolvePerms = resolve;
        });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<AdminDashboard />);
    });

    // Enter admin portal from selector if shown
    const adminPortalBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent || '').includes('Admin Panel') || (b.textContent || '').includes('Admin Dashboard')
    );
    if (adminPortalBtn) {
      await act(async () => {
        adminPortalBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    }

    // While permissions are still loading, skeleton is shown and privileged tabs MUST NOT flash
    expect(container.querySelector('[data-testid="rbac-tabs-loading"]')).not.toBeNull();
    expect(container.textContent).not.toContain('RBAC & Access');
    expect(container.textContent).not.toContain('Platform Settings');
    expect(container.textContent).not.toContain('Seller Payouts');

    // Resolve with a restricted Support-only employee
    await act(async () => {
      resolvePerms({
        data: {
          is_super_admin: false,
          permissions: ['support.view'],
          roles: [{ slug: 'customer-support', name: 'Customer Support' }],
        },
      });
    });

    expect(container.querySelector('[data-testid="rbac-tabs-loading"]')).toBeNull();
    expect(container.textContent).toContain('Support Tickets');
    expect(container.textContent).not.toContain('RBAC & Access');
    expect(container.textContent).not.toContain('Platform Settings');
    expect(container.textContent).not.toContain('Seller Payouts');
  });

  test('Fix 2: Dead approvals branch is removed and approval-stats is never called on mount', async () => {
    mockApi.get.mockImplementation((url) => {
      if (url === '/auth/me/permissions/') {
        return Promise.resolve({
          data: {
            is_super_admin: true,
            permissions: ['analytics.view'],
            roles: [{ slug: 'super-admin', name: 'Super Admin' }],
          },
        });
      }
      if (url === '/auth/admin/platform-overview/') {
        return Promise.resolve({
          data: {
            total_users: 53,
            total_influencers: 2,
            total_companies: 0,
            seller_applications_total: 6,
            seller_applications_pending: 0,
            platform_revenue_month: 0,
            success_rate: 0,
            recent_activities: [],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<AdminDashboard />);
    });

    const calledUrls = mockApi.get.mock.calls.map((c) => c[0]);
    expect(calledUrls).not.toContain('/auth/admin/approval-stats/');
    expect(calledUrls).not.toContain('/auth/admin/pending-influencers/');
  });

  test('Fix 3: Granular permission checks govern Outreach, Store Content, and Variant panels', async () => {
    // Non-staff user granted marketing.view & store_content.view via RBAC
    mockAuthUser = {
      id: 42,
      username: 'marketing@collabo.co.in',
      email: 'marketing@collabo.co.in',
      is_staff: false,
      is_superuser: false,
      user_type: 'seller',
    };

    mockApi.get.mockImplementation((url) => {
      if (url === '/auth/me/permissions/') {
        return Promise.resolve({
          data: {
            is_super_admin: false,
            permissions: ['marketing.view', 'store_content.view'],
            roles: [{ slug: 'marketing-manager', name: 'Marketing Manager' }],
          },
        });
      }
      return Promise.resolve({ data: {} });
    });

    await act(async () => {
      root.render(<AdminDashboard />);
    });

    // Enter admin portal if portal selector is shown
    const adminPortalBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      (b.textContent || '').includes('Admin Panel') || (b.textContent || '').includes('Admin Dashboard')
    );
    if (adminPortalBtn) {
      await act(async () => {
        adminPortalBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
    }

    // Tabs for permitted modules render; unpermitted Variant Management does not
    expect(container.textContent).toContain('Brand Outreach');
    expect(container.textContent).toContain('Store Content');
    expect(container.textContent).not.toContain('Variant Management');
    expect(container.textContent).not.toContain('Variant Change History');

    // Clicking Brand Outreach renders BrandOutreach (no legacy is_staff rejection)
    clickButtonByText('Brand Outreach');
    expect(container.querySelector('[data-testid="mock-outreach"]')).not.toBeNull();

    // Clicking Store Content renders StoreContentEditor
    clickButtonByText('Store Content');
    expect(container.querySelector('[data-testid="mock-store-content"]')).not.toBeNull();
  });

  test('Fix 4 (unit): isSoleActiveSuperAdmin accurately protects only the sole active Super Admin', () => {
    const soleSa = {
      id: 1,
      email: 'info@collabo.co.in',
      is_active: true,
      is_super_admin: true,
      role_assignments: [{ id: 10, role_id: 1, role_name: 'Super Admin', role_slug: 'super-admin', is_active: true }],
    };
    const financeEmp = {
      id: 2,
      email: 'finance@collabo.co.in',
      is_active: true,
      is_super_admin: false,
      role_assignments: [{ id: 11, role_id: 2, role_name: 'Finance Manager', role_slug: 'finance-manager', is_active: true }],
    };
    const inactiveSa = { ...soleSa, id: 3, is_active: false };

    // Sole active Super Admin (authoritative role count = 1)
    expect(
      isSoleActiveSuperAdmin(soleSa, [soleSa, financeEmp], [{ id: 1, slug: 'super-admin', is_super_admin: true, assigned_employees_count: 1 }])
    ).toBe(true);

    // Two active Super Admins (authoritative role count = 2) -> allowed
    expect(
      isSoleActiveSuperAdmin(soleSa, [soleSa], [{ id: 1, slug: 'super-admin', is_super_admin: true, assigned_employees_count: 2 }])
    ).toBe(false);

    // Non-Super-Admin -> allowed
    expect(
      isSoleActiveSuperAdmin(financeEmp, [soleSa, financeEmp], [{ id: 1, slug: 'super-admin', is_super_admin: true, assigned_employees_count: 1 }])
    ).toBe(false);

    // Inactive Super Admin -> Activate button should remain enabled
    expect(
      isSoleActiveSuperAdmin(inactiveSa, [soleSa, inactiveSa], [{ id: 1, slug: 'super-admin', is_super_admin: true, assigned_employees_count: 1 }])
    ).toBe(false);

    // Search active without loaded roles -> conservative true
    expect(isSoleActiveSuperAdmin(soleSa, [soleSa], [], true)).toBe(true);
  });

  test('Fix 4 (UI): Deactivate button is disabled for the sole active Super Admin in Employees & Sessions', async () => {
    mockApi.get.mockImplementation((url) => {
      if (url === '/auth/admin/rbac/roles/') {
        return Promise.resolve({
          data: {
            results: [
              { id: 1, name: 'Super Admin', slug: 'super-admin', is_system: true, is_super_admin: true, is_active: true, permissions_count: 105, assigned_employees_count: 1 },
            ],
          },
        });
      }
      if (url === '/auth/admin/rbac/roles/1/') {
        return Promise.resolve({
          data: { id: 1, name: 'Super Admin', slug: 'super-admin', is_system: true, is_super_admin: true, is_active: true, permissions: [] },
        });
      }
      if (url === '/auth/admin/rbac/permissions/') {
        return Promise.resolve({ data: { modules: [] } });
      }
      if (url === '/auth/admin/rbac/employees/') {
        return Promise.resolve({
          data: {
            results: [
              {
                id: 1,
                username: 'info@collabo.co.in',
                email: 'info@collabo.co.in',
                is_active: true,
                is_super_admin: true,
                effective_permissions_count: 105,
                role_assignments: [{ id: 10, role_id: 1, role_name: 'Super Admin', role_slug: 'super-admin', is_active: true }],
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { results: [] } });
    });

    await act(async () => {
      root.render(<RBACManagement />);
    });

    // Switch to Employees & Sessions sub-tab
    await act(async () => {
      clickButtonByText('Employees & Sessions');
    });

    const deactivateBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent && b.textContent.trim() === 'Deactivate'
    );
    expect(deactivateBtn).toBeDefined();
    expect(deactivateBtn.disabled).toBe(true);
    expect(deactivateBtn.getAttribute('title')).toBe('Cannot deactivate the sole active Super Admin');

    // Clicking disabled button must never call the deactivation endpoint
    await act(async () => {
      deactivateBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(mockApi.post).not.toHaveBeenCalled();
  });

  test('RBAC sub-tab persists across reloads and invitations auto-refresh on window focus', async () => {
    let inviteStatus = 'pending';
    mockApi.get.mockImplementation((url) => {
      if (url === '/auth/admin/rbac/roles/') {
        return Promise.resolve({ data: { results: [] } });
      }
      if (url === '/auth/admin/rbac/permissions/') {
        return Promise.resolve({ data: { modules: [] } });
      }
      if (url === '/auth/admin/rbac/invitations/') {
        return Promise.resolve({
          data: {
            results: [
              {
                id: 7,
                email: 'rinsnac@gmail.com',
                status: inviteStatus,
                roles: [{ id: 5, name: 'Inventory Manager' }],
                invited_by_email: 'info@collabo.co.in',
                expires_at: '2026-12-05T11:28:10Z',
              },
            ],
          },
        });
      }
      return Promise.resolve({ data: { results: [] } });
    });

    await act(async () => {
      root.render(<RBACManagement />);
    });

    // Switch to Invitations sub-tab -> persisted in localStorage
    await act(async () => {
      clickButtonByText('Invitations');
    });
    expect(window.localStorage.getItem('admin_rbac_subtab')).toBe('invitations');
    expect(container.textContent).toContain('rinsnac@gmail.com');
    expect(container.textContent).toContain('pending');

    // Simulate employee accepting invite in another tab; admin tab regains focus
    inviteStatus = 'accepted';
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(container.textContent).toContain('accepted');

    // Simulate full page reload (unmount + remount): must stay on Invitations sub-tab
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);
    await act(async () => {
      root.render(<RBACManagement />);
    });
    expect(container.textContent).toContain('Sent Invitations');
    expect(container.textContent).toContain('rinsnac@gmail.com');
  });
});
