import { useState, useMemo, useEffect } from 'react';
import {
  Shield,
  UserPlus,
  KeyRound,
  Search,
  Copy,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { UserAccount, UserRole, ECellDomain } from '../types';
import { formatDate, generateId } from '../lib/utils';
import { DEFAULT_PASSWORD } from '../lib/demoData';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';

const DOMAINS_LIST: ECellDomain[] = [
  'Event Production & Curation',
  'Public Relations & Marketing',
  'Finance Management',
  'Graphics Design',
  'Technical & Data Management',
  'Content Development',
  'Social Media',
  'Core Leads',
  'General E-Cell / Core Committee',
  'All Domains',
  'Unassigned',
];

export default function UserManagement() {
  const {
    state,
    dispatch,
    addToast,
    isMasterAdmin,
    isPrimaryMasterAdmin,
    syncFromCloud,
    changeUserPassword,
    removeUserAccount,
  } = useApp();
  const { userAccounts } = state;

  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [passwordFilter, setPasswordFilter] = useState<'ALL' | 'CUSTOM' | 'DEFAULT'>('ALL');
  const [isSyncing, setIsSyncing] = useState(false);

  // Auto-sync on mount
  useEffect(() => {
    syncFromCloud();
  }, [syncFromCloud]);

  // Modals
  const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false);
  const [selectedUserForReset, setSelectedUserForReset] = useState<UserAccount | null>(null);
  const [tempPasswordDisplay, setTempPasswordDisplay] = useState<string | null>(null);
  const [userToRemove, setUserToRemove] = useState<UserAccount | null>(null);

  // New User Form State
  const [newUser, setNewUser] = useState({
    full_name: '',
    username: '',
    email: '',
    role: 'lead_admin' as UserRole,
    domain: 'Event Production & Curation' as ECellDomain,
  });

  const filteredAccounts = useMemo(() => {
    return userAccounts.filter((account) => {
      const matchSearch =
        account.full_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        account.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
        account.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (account.domain || '').toLowerCase().includes(searchTerm.toLowerCase());

      const matchRole = roleFilter === 'ALL' || account.role === roleFilter;

      const activePass = account.password || account.temp_password || DEFAULT_PASSWORD;
      const isStillDefault = !account.is_custom_password && activePass === DEFAULT_PASSWORD;
      const matchPassword =
        passwordFilter === 'ALL' ||
        (passwordFilter === 'CUSTOM' && !!account.is_custom_password) ||
        (passwordFilter === 'DEFAULT' && isStillDefault);

      return matchSearch && matchRole && matchPassword;
    });
  }, [userAccounts, searchTerm, roleFilter, passwordFilter]);

  if (!isMasterAdmin()) {
    return (
      <div className="p-8 text-center bg-dark-card border border-dark-border rounded-2xl max-w-lg mx-auto mt-12 space-y-3">
        <Shield className="h-12 w-12 text-status-absent mx-auto" />
        <h2 className="text-lg font-bold text-white">Access Restricted</h2>
        <p className="text-xs text-gray-400">
          User Account Administration is restricted exclusively to Master Admins.
        </p>
      </div>
    );
  }

  // Handle Role Change
  const handleRoleChange = (targetUser: UserAccount, newRole: UserRole) => {
    if (!isMasterAdmin()) {
      addToast({ type: 'error', title: 'Unauthorized', message: 'Only Master Admins can modify roles.' });
      return;
    }

    if (targetUser.username === 'parth.amilkanthwar' && newRole !== 'master_admin') {
      addToast({
        type: 'error',
        title: 'Action Prohibited',
        message: 'The Primary Master Admin account (Parth Amilkanthwar) cannot be demoted or modified.',
      });
      return;
    }

    // Demoting a Master Admin account requires Primary Master Admin
    if (targetUser.role === 'master_admin' && newRole !== 'master_admin' && !isPrimaryMasterAdmin()) {
      addToast({
        type: 'error',
        title: 'Action Prohibited',
        message: 'Master Admin privileges can only be modified by Primary Master Admin (Parth Amilkanthwar).',
      });
      return;
    }

    // Promoting to master_admin requires Primary Master Admin
    if (newRole === 'master_admin' && !isPrimaryMasterAdmin()) {
      addToast({
        type: 'error',
        title: 'Action Prohibited',
        message: 'Only Primary Master Admin (Parth Amilkanthwar) can grant Master Admin privileges.',
      });
      return;
    }

    const updated: UserAccount = {
      ...targetUser,
      role: newRole,
    };

    dispatch({ type: 'UPDATE_USER_ACCOUNT', payload: updated });

    dispatch({
      type: 'ADD_AUDIT_LOG',
      payload: {
        id: `audit-${Date.now()}`,
        actor_id: state.auth.user?.id || 'admin',
        actor_name: state.auth.user?.full_name || 'Master Admin',
        actor_role: state.auth.user?.role || 'master_admin',
        action_type: 'ROLE_CHANGED',
        entity_type: 'USER',
        entity_id: targetUser.id,
        member_name: targetUser.full_name,
        previous_value: targetUser.role,
        new_value: newRole,
        reason: `Role changed to ${newRole.toUpperCase()} by ${state.auth.user?.full_name || 'Master Admin'}`,
        timestamp: new Date().toISOString(),
      },
    });

    addToast({
      type: 'success',
      title: 'Role Updated',
      message: `${targetUser.full_name} is now ${newRole.toUpperCase()}.`,
    });
  };

  // Generate / Reset Temporary Password (synced immediately to Supabase Cloud)
  const handleResetPassword = async (targetUser: UserAccount) => {
    if (targetUser.username === 'parth.amilkanthwar' && !isPrimaryMasterAdmin()) {
      addToast({
        type: 'error',
        title: 'Action Prohibited',
        message: 'The Primary Master Admin credential cannot be reset by other administrators.',
      });
      return;
    }

    const generatedPass = `RSCOE@${Math.random().toString(36).slice(-6).toUpperCase()}!`;

    const result = await changeUserPassword(targetUser.username, generatedPass, {
      updatedBy: state.auth.user?.full_name || 'Master Admin',
      isCustom: false,
      mustChange: true,
    });

    if (!result.ok) {
      addToast({
        type: 'error',
        title: 'Reset Failed',
        message: result.error || 'Could not reset password.',
      });
      return;
    }

    setTempPasswordDisplay(generatedPass);
    setSelectedUserForReset(targetUser);
  };

  // Remove User Account
  const handleConfirmRemoveUser = async () => {
    if (!userToRemove) return;
    const target = userToRemove;
    setUserToRemove(null);

    if (target.role === 'master_admin' && !isPrimaryMasterAdmin()) {
      addToast({
        type: 'error',
        title: 'Action Prohibited',
        message: 'Only Primary Master Admin (Parth Amilkanthwar) can remove a Master Admin account.',
      });
      return;
    }

    const result = await removeUserAccount(target);
    if (!result.ok) {
      addToast({
        type: 'error',
        title: 'Removal Blocked',
        message: result.error || 'Could not remove user account.',
      });
      return;
    }

    addToast({
      type: 'success',
      title: 'User Removed',
      message: result.cloudSynced
        ? `${target.full_name} (@${target.username}) has been removed from Users and synced across devices.`
        : `${target.full_name} (@${target.username}) has been removed from Users.`,
    });
  };

  // Create User
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const formattedUsername = newUser.username.toLowerCase().trim().replace(/\s+/g, '.');

    // Duplicate check
    if (userAccounts.some((u) => u.username === formattedUsername)) {
      addToast({ type: 'error', title: 'Username Taken', message: 'An account with this username already exists.' });
      return;
    }

    const tempPassword = `Ecell@${formattedUsername.split('.')[0] || 'Temp'}2026!`;

    const created: UserAccount = {
      id: generateId('user'),
      full_name: newUser.full_name,
      username: formattedUsername,
      role: newUser.role,
      domain: newUser.domain,
      email: newUser.email || `${formattedUsername}@ecell.jspmrscoe.in`,
      status: 'active',
      must_change_password: true,
      password: tempPassword,
      temp_password: tempPassword,
      created_at: new Date().toISOString(),
    };

    dispatch({ type: 'ADD_USER_ACCOUNT', payload: created });
    await changeUserPassword(formattedUsername, tempPassword, {
      updatedBy: state.auth.user?.full_name || 'Master Admin',
      isCustom: false,
      mustChange: true,
    });

    addToast({
      type: 'success',
      title: 'User Account Created',
      message: `Account created for ${newUser.full_name} (${formattedUsername}).`,
    });

    setIsAddUserModalOpen(false);
    setNewUser({
      full_name: '',
      username: '',
      email: '',
      role: 'lead_admin',
      domain: 'Event Production & Curation',
    });

    setTempPasswordDisplay(tempPassword);
    setSelectedUserForReset(created);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-accent-primary/10 text-accent-light border border-accent-primary/20">
              <Shield className="h-4 w-4" />
            </span>
            <span className="text-xs uppercase tracking-wider text-gray-400 font-bold">
              Account Provisioning & Security · Master Admin
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight mt-1">
            User Account Management
          </h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Manage credentials, assign lead permissions, issue temporary passwords, and control member access
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          <button
            onClick={async () => {
              setIsSyncing(true);
              const ok = await syncFromCloud();
              setIsSyncing(false);
              addToast({
                type: ok ? 'success' : 'info',
                title: ok ? 'Cloud Synced' : 'Sync Notice',
                message: ok ? 'User accounts refreshed from Supabase Cloud.' : 'Running with local storage.',
              });
            }}
            disabled={isSyncing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-dark-card hover:bg-dark-hover border border-dark-border text-gray-200 font-semibold text-xs transition-colors cursor-pointer"
            title="Fetch latest user accounts from Supabase Cloud"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-accent-light ${isSyncing ? 'animate-spin' : ''}`} />
            <span>Sync Cloud</span>
          </button>

          <button
            onClick={() => setIsAddUserModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-accent-primary hover:bg-blue-600 text-white font-semibold text-xs shadow-lg shadow-blue-500/20 transition-all cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            <span>Provision New Account</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-dark-card border border-dark-border rounded-xl p-4 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            placeholder="Search accounts by name, username, domain..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-dark-bg border border-dark-border rounded-lg text-xs text-white placeholder-gray-500 focus:outline-none focus:border-accent-primary"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2 bg-dark-bg border border-dark-border rounded-lg text-xs text-white focus:outline-none focus:border-accent-primary cursor-pointer w-full sm:w-auto"
          >
            <option value="ALL">All Roles ({userAccounts.length})</option>
            <option value="master_admin">Master Admins (Parth, Ayush, Vanshika)</option>
            <option value="president">President (Sarthak)</option>
            <option value="general_secretary">General Secretary (Yashraj)</option>
            <option value="lead_admin">Lead Admins (Domain Leads)</option>
            <option value="co_lead">Domain Co-Leads</option>
            <option value="member">General Body Members</option>
          </select>

          <select
            value={passwordFilter}
            onChange={(e) => setPasswordFilter(e.target.value as 'ALL' | 'CUSTOM' | 'DEFAULT')}
            className="px-3 py-2 bg-dark-bg border border-dark-border rounded-lg text-xs text-white focus:outline-none focus:border-accent-primary cursor-pointer w-full sm:w-auto"
          >
            <option value="ALL">All Passwords</option>
            <option value="CUSTOM">
              Custom Password Set ({userAccounts.filter((u) => u.is_custom_password).length})
            </option>
            <option value="DEFAULT">
              Still Default ({userAccounts.filter((u) => !u.is_custom_password && (u.password || u.temp_password || DEFAULT_PASSWORD) === DEFAULT_PASSWORD).length})
            </option>
          </select>
        </div>
      </div>

      {/* Accounts Table */}
      <div className="bg-dark-card border border-dark-border rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-dark-bg text-gray-400 uppercase tracking-wider border-b border-dark-border">
              <tr>
                <th className="p-3.5">Name & Username</th>
                <th className="p-3.5">Assigned Domain</th>
                <th className="p-3.5">Security Role</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5">Login Password</th>
                <th className="p-3.5 text-right">Administrative Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-border">
              {filteredAccounts.map((account) => {
                const isMasterParth = account.username === 'parth.amilkanthwar';
                const isMasterAdminAccount = account.role === 'master_admin';

                return (
                  <tr key={account.id} className="hover:bg-dark-hover/40 transition-colors">
                    <td className="p-3.5">
                      <div className="font-bold text-white flex items-center gap-2">
                        <span>{account.full_name}</span>
                        {isMasterParth ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-accent-primary/20 text-accent-light font-black border border-accent-primary/40">
                            PRIMARY MASTER ADMIN
                          </span>
                        ) : isMasterAdminAccount ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-purple-500/20 text-purple-300 font-black border border-purple-500/40">
                            MASTER ADMIN
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[11px] text-gray-400 font-mono">
                        @{account.username} · {account.email}
                      </div>
                    </td>

                    <td className="p-3.5 text-gray-300">
                      <span className="px-2 py-0.5 rounded-md bg-dark-bg border border-dark-border text-[11px]">
                        {account.domain}
                      </span>
                    </td>

                    <td className="p-3.5">
                      {isMasterParth ? (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-accent-primary/20 text-accent-light border border-accent-primary/40">
                          PRIMARY MASTER ADMIN
                        </span>
                      ) : isMasterAdminAccount && !isPrimaryMasterAdmin() ? (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-purple-500/20 text-purple-300 border border-purple-500/40">
                          MASTER ADMIN
                        </span>
                      ) : (
                        <select
                          value={account.role}
                          onChange={(e) => handleRoleChange(account, e.target.value as UserRole)}
                          className="px-2.5 py-1 bg-dark-bg border border-dark-border rounded-lg text-[11px] text-white focus:outline-none focus:border-accent-primary cursor-pointer font-semibold"
                        >
                          {isPrimaryMasterAdmin() && (
                            <option value="master_admin">Master Admin</option>
                          )}
                          <option value="president">President (Read-Only)</option>
                          <option value="general_secretary">General Secretary (Read-Only)</option>
                          <option value="lead_admin">Domain Lead</option>
                          <option value="co_lead">Domain Co-Lead</option>
                          <option value="member">Member</option>
                        </select>
                      )}
                    </td>

                    <td className="p-3.5">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          account.status === 'active'
                            ? 'bg-status-success/15 text-status-success'
                            : 'bg-status-absent/15 text-status-absent'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            account.status === 'active' ? 'bg-status-success' : 'bg-status-absent'
                          }`}
                        />
                        {account.status.toUpperCase()}
                      </span>
                    </td>

                    <td className="p-3.5">
                      {isMasterParth && !isPrimaryMasterAdmin() ? (
                        <span className="font-mono text-[11px] text-gray-500 bg-dark-bg px-2 py-1 rounded border border-dark-border">
                          •••••••••••• (Protected)
                        </span>
                      ) : (() => {
                        const activePass =
                          account.password || account.temp_password || DEFAULT_PASSWORD;
                        const isCustom = !!account.is_custom_password;
                        const isReset = !isCustom && !!account.must_change_password;
                        const isDefault = !isCustom && !isReset && activePass === DEFAULT_PASSWORD;

                        return (
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`font-mono text-[11px] px-2 py-1 rounded border ${
                                  isCustom
                                    ? 'text-status-success bg-status-success/10 border-status-success/30 font-semibold'
                                    : isReset
                                    ? 'text-amber-300 bg-amber-500/10 border-amber-500/30 font-semibold'
                                    : 'text-gray-300 bg-dark-bg border-dark-border'
                                }`}
                              >
                                {activePass}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(activePass);
                                  addToast({
                                    type: 'info',
                                    title: 'Password Copied',
                                    message: `Copied password for ${account.full_name}.`,
                                  });
                                }}
                                className="p-1 rounded bg-dark-bg hover:bg-dark-hover border border-dark-border text-gray-400 hover:text-white cursor-pointer"
                                title="Copy password"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px]">
                              {isCustom ? (
                                <span className="text-status-success font-semibold">
                                  Custom{account.password_updated_at ? ` · ${formatDate(account.password_updated_at)}` : ''}
                                </span>
                              ) : isReset ? (
                                <span className="text-amber-400 font-semibold">Admin Reset</span>
                              ) : isDefault ? (
                                <span className="text-gray-500">Default Password</span>
                              ) : (
                                <span className="text-accent-light">Core Lead Credential</span>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </td>

                    <td className="p-3.5 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-2">
                        {isMasterParth && !isPrimaryMasterAdmin() ? (
                          <span className="text-[11px] text-gray-500 italic pr-2">Protected Root</span>
                        ) : (
                          <>
                            <button
                              onClick={() => handleResetPassword(account)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-dark-bg hover:bg-dark-hover border border-dark-border text-gray-300 text-[11px] font-semibold cursor-pointer"
                              title="Generate new temporary password"
                            >
                              <KeyRound className="h-3 w-3 text-accent-light" />
                              <span>Reset Credential</span>
                            </button>
                            {!isMasterParth &&
                              account.username.toLowerCase() !==
                                state.auth.user?.username.toLowerCase() &&
                              (!isMasterAdminAccount || isPrimaryMasterAdmin()) && (
                                <button
                                  type="button"
                                  onClick={() => setUserToRemove(account)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-status-absent/10 hover:bg-status-absent/20 border border-status-absent/30 text-status-absent text-[11px] font-semibold cursor-pointer transition-colors"
                                  title={`Remove ${account.full_name} from Users`}
                                >
                                  <Trash2 className="h-3 w-3" />
                                  <span>Remove</span>
                                </button>
                              )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Temporary Password Display Modal */}
      {selectedUserForReset && tempPasswordDisplay && (
        <Modal
          isOpen={!!tempPasswordDisplay}
          onClose={() => {
            setTempPasswordDisplay(null);
            setSelectedUserForReset(null);
          }}
          title="Temporary Credential Issued"
          size="md"
        >
          <div className="space-y-4">
            <p className="text-xs text-gray-300">
              A temporary password has been provisioned for{' '}
              <strong className="text-white">{selectedUserForReset.full_name}</strong> (@
              {selectedUserForReset.username}). Please distribute this securely:
            </p>

            <div className="p-4 bg-dark-bg rounded-xl border border-accent-primary/40 flex items-center justify-between">
              <div>
                <span className="text-[10px] text-gray-400 block uppercase font-mono">
                  Temporary Password (One-Time)
                </span>
                <span className="text-lg font-black text-white font-mono tracking-wider">
                  {tempPasswordDisplay}
                </span>
              </div>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(tempPasswordDisplay);
                  addToast({ type: 'success', title: 'Copied', message: 'Password copied to clipboard.' });
                }}
                className="p-2 rounded-lg bg-accent-primary/10 hover:bg-accent-primary/20 text-accent-light cursor-pointer border border-accent-primary/30"
                title="Copy to clipboard"
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>

            <p className="text-[11px] text-gray-500">
              The user will be required to change this temporary password upon first login.
            </p>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => {
                  setTempPasswordDisplay(null);
                  setSelectedUserForReset(null);
                }}
                className="px-4 py-1.5 bg-accent-primary text-white text-xs font-semibold rounded-lg"
              >
                Done
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Provision New Account Modal */}
      <Modal
        isOpen={isAddUserModalOpen}
        onClose={() => setIsAddUserModalOpen(false)}
        title="Provision Core Committee Account"
        size="md"
      >
        <form
          onSubmit={handleCreateUser}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'TEXTAREA') {
              e.preventDefault();
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={newUser.full_name}
              onChange={(e) => {
                const name = e.target.value;
                setNewUser({
                  ...newUser,
                  full_name: name,
                  username: name.toLowerCase().trim().replace(/\s+/g, '.'),
                });
              }}
              placeholder="e.g. Yash Kulkarni"
              className="w-full px-3 py-2 bg-dark-bg border border-dark-border rounded-lg text-xs text-white focus:outline-none focus:border-accent-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1">
              Username (firstname.lastname) *
            </label>
            <input
              type="text"
              required
              value={newUser.username}
              onChange={(e) => setNewUser({ ...newUser, username: e.target.value.toLowerCase().trim() })}
              placeholder="yash.kulkarni"
              className="w-full px-3 py-2 bg-dark-bg border border-dark-border rounded-lg text-xs text-white focus:outline-none focus:border-accent-primary font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1">Email</label>
            <input
              type="email"
              value={newUser.email}
              onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
              placeholder="yash.kulkarni@ecell.jspmrscoe.in"
              className="w-full px-3 py-2 bg-dark-bg border border-dark-border rounded-lg text-xs text-white focus:outline-none focus:border-accent-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1">Assigned Domain</label>
            <select
              value={newUser.domain}
              onChange={(e) => setNewUser({ ...newUser, domain: e.target.value as ECellDomain })}
              className="w-full px-3 py-2 bg-dark-bg border border-dark-border rounded-lg text-xs text-white focus:outline-none focus:border-accent-primary cursor-pointer"
            >
              {DOMAINS_LIST.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1">Role</label>
            <select
              value={newUser.role}
              onChange={(e) => setNewUser({ ...newUser, role: e.target.value as UserRole })}
              className="w-full px-3 py-2 bg-dark-bg border border-dark-border rounded-lg text-xs text-white focus:outline-none focus:border-accent-primary cursor-pointer"
            >
              {isPrimaryMasterAdmin() && <option value="master_admin">Master Admin</option>}
              <option value="lead_admin">Domain Lead</option>
              <option value="co_lead">Domain Co-Lead</option>
              <option value="president">President (Read-Only)</option>
              <option value="general_secretary">General Secretary (Read-Only)</option>
              <option value="member">General Body Member</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-dark-border">
            <button
              type="button"
              onClick={() => setIsAddUserModalOpen(false)}
              className="px-4 py-2 bg-dark-bg border border-dark-border text-gray-300 text-xs rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-accent-primary hover:bg-blue-600 text-white font-semibold text-xs rounded-lg cursor-pointer"
            >
              Provision Account
            </button>
          </div>
        </form>
      </Modal>

      {/* Remove User Confirmation Dialog */}
      <ConfirmDialog
        isOpen={!!userToRemove}
        onClose={() => setUserToRemove(null)}
        onConfirm={handleConfirmRemoveUser}
        title="Remove User Account"
        message={
          userToRemove
            ? `Are you sure you want to remove ${userToRemove.full_name} (@${userToRemove.username}) from Users? They will no longer appear in User Management or be able to sign in.`
            : ''
        }
        confirmLabel="Remove User"
        variant="danger"
      />
    </div>
  );
}
