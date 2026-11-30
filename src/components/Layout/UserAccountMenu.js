import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import {
  User,
  Settings,
  Key,
  Trash2,
  LogOut,
  ChevronDown,
  ChevronRight,
  Edit3,
  Shield,
  Monitor
} from 'lucide-react';
import ChangeUsernameModal from './ChangeUsernameModal';
import ChangePasswordModal from './ChangePasswordModal';
import DeleteAccountModal from './DeleteAccountModal';
import DeviceManagementModal from './DeviceManagementModal';

// `embedded`: used inside Layout's mobile slide-down panel, where the hamburger icon is
// already the "open this menu" action — so the account options render directly, instead of
// requiring a second tap on a nested avatar button just to reveal them (that second,
// easy-to-miss tap was the "options are missing on mobile" bug).
const UserAccountMenu = ({ embedded = false }) => {
  const { user, logout } = useAuth();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [activeModal, setActiveModal] = useState(null);
  const dropdownRef = useRef(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const handleLogout = () => {
    setIsDropdownOpen(false);
    logout();
  };

  const openModal = (modalType) => {
    setIsDropdownOpen(false);
    setActiveModal(modalType);
  };

  const closeModal = () => {
    setActiveModal(null);
  };

  const getDisplayName = () => {
    if (user?.user_type === 'company' && user?.company_profile?.company_name) {
      return user.company_profile.company_name;
    }
    return user?.username || '';
  };

  const getDisplayInitials = () => {
    const displayName = getDisplayName();
    return displayName ? displayName.charAt(0).toUpperCase() : 'U';
  };

  const getUserTypeColor = (userType) => {
    switch (userType) {
      case 'admin':
        return 'from-[#0C2538] to-[#1B6B6B]';
      case 'seller':
        return 'from-[#1B6B6B] to-[#0C2538]';
      case 'company':
        return 'from-[#1B6B6B] to-[#135562]';
      default:
        return 'from-[#F26B3A] to-[#D94E1F]';
    }
  };

  const getUserTypeIcon = (userType) => {
    switch (userType) {
      case 'admin':
        return Shield;
      case 'company':
        return Settings;
      case 'influencer':
        return User;
      default:
        return User;
    }
  };

  const accountItems = [
    {
      id: 'change-username',
      label: 'Change Username',
      icon: Edit3,
      action: () => openModal('username'),
      description: 'Update your display name',
      tint: 'bg-[#EAF5F5] text-[#1B6B6B] group-hover:bg-[#1B6B6B] group-hover:text-white',
    },
    {
      id: 'change-password',
      label: 'Change Password',
      icon: Key,
      action: () => openModal('password'),
      description: 'Update your account password',
      tint: 'bg-[#FFF3EE] text-[#F26B3A] group-hover:bg-[#F26B3A] group-hover:text-white',
    },
    {
      id: 'manage-devices',
      label: 'Manage Devices',
      icon: Monitor,
      action: () => openModal('devices'),
      description: 'View & sign out active sessions',
      tint: 'bg-[#EAF5F5] text-[#1B6B6B] group-hover:bg-[#1B6B6B] group-hover:text-white',
    },
  ];

  const UserTypeIcon = getUserTypeIcon(user?.user_type);

  const PanelContent = ({ className }) => (
    <div className={className}>
      {/* Top Collabo Brand Accent Bar */}
      <div className="h-1.5 w-full bg-gradient-to-r from-[#0C2538] via-[#1B6B6B] to-[#F26B3A]" />

      {/* Profile Header */}
      <div className="px-4 py-3.5 bg-gradient-to-br from-[#F4FAFC] to-white border-b border-slate-100 flex items-center gap-3">
        <div className="relative shrink-0">
          <div className={`w-10 h-10 rounded-full bg-gradient-to-br ${getUserTypeColor(user?.user_type)} flex items-center justify-center text-white font-extrabold text-sm shadow-xs`}>
            {getDisplayInitials()}
          </div>
          <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="text-[13px] font-extrabold text-[#0C2538] truncate">
              {getDisplayName()}
            </p>
          </div>
          <p className="text-[11px] text-slate-500 truncate">
            {user?.email || `${user?.user_type} account`}
          </p>
          {user?.user_type && (
            <span className="inline-flex items-center gap-1 mt-1 text-[9.5px] font-bold uppercase tracking-wider text-[#1B6B6B] bg-[#EAF5F5] border border-[#CBEBE8] px-2 py-0.5 rounded-full">
              <UserTypeIcon className="w-2.5 h-2.5" />
              {user.user_type}
            </span>
          )}
        </div>
      </div>

      {/* Account & Security Actions */}
      <div className="p-2 space-y-0.5">
        <p className="px-2.5 pt-1 pb-1 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
          Account &amp; Security
        </p>
        {accountItems.map((item) => {
          const IconComponent = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.action}
              className="w-full px-2.5 py-2 rounded-xl flex items-center gap-3 hover:bg-[#F4FAFC] transition-colors duration-150 group text-left"
            >
              <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${item.tint}`}>
                <IconComponent className="w-4 h-4" strokeWidth={2} />
              </span>
              <div className="min-w-0 flex-1 leading-tight">
                <p className="text-[12.5px] font-bold text-[#0C2538] group-hover:text-[#1B6B6B] truncate transition-colors">
                  {item.label}
                </p>
                <p className="text-[10.5px] text-slate-400 truncate mt-0.5">
                  {item.description}
                </p>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#1B6B6B] group-hover:translate-x-0.5 transition-all shrink-0" />
            </button>
          );
        })}
      </div>

      {/* Footer Quick Actions (Sign Out + Delete Account cleanly separated) */}
      <div className="p-2.5 bg-[#F8FAFC] border-t border-slate-100 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={handleLogout}
          className="px-3 py-2 rounded-xl bg-white hover:bg-[#0C2538] text-[#0C2538] hover:text-white border border-slate-200 hover:border-[#0C2538] text-[11.5px] font-bold flex items-center justify-center gap-1.5 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
        <button
          type="button"
          onClick={() => openModal('delete')}
          className="px-3 py-2 rounded-xl bg-white hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-200/80 hover:border-rose-600 text-[11.5px] font-bold flex items-center justify-center gap-1.5 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Delete
        </button>
      </div>
    </div>
  );

  if (embedded) {
    return (
      <>
        <div className="flex items-center gap-2 px-1">
          <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${getUserTypeColor(user?.user_type)} flex items-center justify-center text-white font-semibold text-xs shrink-0`}>
            {getDisplayInitials()}
          </div>
          <div className="flex flex-col items-start min-w-0 leading-tight">
            <span className="text-xs font-semibold text-gray-900 truncate max-w-[70vw]">
              {getDisplayName()}
            </span>
            <div className="flex items-center gap-1">
              <UserTypeIcon className="w-2.5 h-2.5 text-gray-400" />
              <span className="text-[10px] text-gray-500 capitalize">
                {user?.user_type}
              </span>
            </div>
          </div>
        </div>
        <PanelContent className="mt-2 bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden" />
        {activeModal === 'username' && <ChangeUsernameModal isOpen={true} onClose={closeModal} />}
        {activeModal === 'password' && <ChangePasswordModal isOpen={true} onClose={closeModal} />}
        {activeModal === 'devices' && <DeviceManagementModal isOpen={true} onClose={closeModal} />}
        {activeModal === 'delete' && <DeleteAccountModal isOpen={true} onClose={closeModal} />}
      </>
    );
  }

  return (
    <>
      <div className="relative" ref={dropdownRef}>
        {/* Avatar Trigger Pill */}
        <button
          type="button"
          onClick={() => setIsDropdownOpen(!isDropdownOpen)}
          className={`flex items-center gap-2.5 pl-1.5 pr-3 py-1 rounded-full border transition-all duration-150 focus:outline-none group ${
            isDropdownOpen
              ? 'bg-[#F4FAFC] border-[#1B6B6B]/45 shadow-xs'
              : 'bg-white hover:bg-[#F4FAFC] border-slate-200/90 hover:border-[#1B6B6B]/35'
          }`}
          aria-label="User account menu"
          aria-expanded={isDropdownOpen}
          aria-haspopup="true"
        >
          {/* Avatar */}
          <div className="relative shrink-0">
            <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${getUserTypeColor(user?.user_type)} flex items-center justify-center text-white font-extrabold text-xs`}>
              {getDisplayInitials()}
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
          </div>

          {/* User Info (Hidden on mobile) */}
          <div className="hidden sm:flex flex-col items-start min-w-0 leading-tight">
            <span className="text-xs font-bold text-[#0C2538] truncate max-w-28 lg:max-w-36">
              {getDisplayName()}
            </span>
            <div className="flex items-center gap-1">
              <UserTypeIcon className="w-2.5 h-2.5 text-[#1B6B6B]" />
              <span className="text-[10px] font-semibold text-slate-500 capitalize">
                {user?.user_type}
              </span>
            </div>
          </div>

          <ChevronDown className={`w-3.5 h-3.5 text-slate-400 group-hover:text-[#1B6B6B] transition-transform duration-200 ${isDropdownOpen ? 'rotate-180 text-[#1B6B6B]' : ''}`} />
        </button>

        {/* Dropdown Menu */}
        {isDropdownOpen && (
          <PanelContent className="absolute right-0 mt-2.5 w-[290px] bg-white rounded-2xl shadow-[0_18px_48px_rgba(12,37,56,0.14)] border border-slate-200/90 z-[9999] overflow-hidden origin-top-right animate-fadeIn" />
        )}
      </div>

      {/* Modals */}
      {activeModal === 'username' && (
        <ChangeUsernameModal isOpen={true} onClose={closeModal} />
      )}
      {activeModal === 'password' && (
        <ChangePasswordModal isOpen={true} onClose={closeModal} />
      )}
      {activeModal === 'devices' && (
        <DeviceManagementModal isOpen={true} onClose={closeModal} />
      )}
      {activeModal === 'delete' && (
        <DeleteAccountModal isOpen={true} onClose={closeModal} />
      )}
    </>
  );
};

export default UserAccountMenu;