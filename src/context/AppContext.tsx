import React, { createContext, useContext, useReducer, useEffect, useCallback } from 'react';
import {
  Member,
  AttendanceSession,
  AttendanceRecord,
  AppSettings,
  ToastMessage,
  UserAccount,
  MeetingMinutes,
  ActionItem,
  AuditLog,
  ECellDomain,
  UserRole,
  MemberRole,
} from '../types';
import {
  generateAllMembers,
  generateUserAccounts,
  generateDemoSessions,
  generateAttendanceRecords,
  generateMinutesOfMeeting,
  generateAuditLogs,
  generateDefaultSettings,
  DEFAULT_PASSWORD,
} from '../lib/demoData';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  CREDENTIALS_VAULT_SESSION_ID,
  loadLocalVault,
  saveLocalVault,
  parseVaultFromSession,
  mergeVaults,
  saveUserCredentialToCloud,
  removeUserFromVault,
  isAccountRemovedInVault,
  applyVaultToAccount,
} from '../lib/credentialsVault';

// Storage keys bumped for clean production slate (only 9 core leads, 0 past sessions)
const STORAGE_KEYS = {
  MEMBERS_V3: 'ecell_members_v3_clean',
  SESSIONS_V3: 'ecell_sessions_v3_clean',
  RECORDS_V3: 'ecell_records_v3_clean',
  MOM_V3: 'ecell_mom_v3_clean',
  AUDIT_V3: 'ecell_audit_v3_clean',
  ACCOUNTS_V4: 'ecell_accounts_v4_unique', // Bumped to V4 with unique passwords for all leads
  SETTINGS_V3: 'ecell_settings_v3_clean',
  AUTH_V4: 'ecell_auth_v4_strict', // Bumped to V4: requires explicit login, no auto-login
};

interface AuthState {
  isAuthenticated: boolean;
  user: UserAccount | null;
}

export interface AppState {
  members: Member[];
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  momDocuments: MeetingMinutes[];
  auditLogs: AuditLog[];
  userAccounts: UserAccount[];
  settings: AppSettings;
  auth: AuthState;
  toasts: ToastMessage[];
  sidebarOpen: boolean;
}

type Action =
  | { type: 'SET_MEMBERS'; payload: Member[] }
  | { type: 'ADD_MEMBER'; payload: Member }
  | { type: 'UPDATE_MEMBER'; payload: Member }
  | { type: 'DELETE_MEMBER'; payload: string }
  | { type: 'SET_SESSIONS'; payload: AttendanceSession[] }
  | { type: 'ADD_SESSION'; payload: AttendanceSession }
  | { type: 'UPDATE_SESSION'; payload: AttendanceSession }
  | { type: 'DELETE_SESSION'; payload: string }
  | { type: 'SET_RECORDS'; payload: AttendanceRecord[] }
  | { type: 'SAVE_ATTENDANCE'; payload: { records: AttendanceRecord[]; auditReason?: string } }
  | { type: 'RESTORE_RECORD'; payload: { recordId: string; previousStatus: AttendanceRecord['status'] } }
  | { type: 'ADD_MOM'; payload: MeetingMinutes }
  | { type: 'UPDATE_MOM'; payload: MeetingMinutes }
  | { type: 'DELETE_MOM'; payload: string }
  | { type: 'SET_MOMS'; payload: MeetingMinutes[] }
  | { type: 'ADD_AUDIT_LOG'; payload: AuditLog }
  | { type: 'UPDATE_USER_ACCOUNT'; payload: UserAccount }
  | { type: 'ADD_USER_ACCOUNT'; payload: UserAccount }
  | { type: 'DELETE_USER_ACCOUNT'; payload: string }
  | { type: 'SET_USER_ACCOUNTS'; payload: UserAccount[] }
  | { type: 'UPDATE_SETTINGS'; payload: Partial<AppSettings> }
  | { type: 'LOGIN'; payload: UserAccount }
  | { type: 'LOGOUT' }
  | { type: 'ADD_TOAST'; payload: ToastMessage }
  | { type: 'REMOVE_TOAST'; payload: string }
  | { type: 'TOGGLE_SIDEBAR' }
  | { type: 'SET_SIDEBAR'; payload: boolean };

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const stored = localStorage.getItem(key);
    if (stored) return JSON.parse(stored);
  } catch (e) {
    console.error(`Error loading ${key}:`, e);
  }
  return fallback;
}

function saveToStorage(key: string, data: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (e) {
    console.error(`Error saving ${key}:`, e);
  }
}

function initializeState(): AppState {
  const initialMembers = generateAllMembers();
  const initialAccounts = generateUserAccounts();
  const initialSessions = generateDemoSessions();
  const initialRecords = generateAttendanceRecords();
  const initialMoMs = generateMinutesOfMeeting();
  const initialAudits = generateAuditLogs();
  const initialSettings = generateDefaultSettings();

  const members = loadFromStorage(STORAGE_KEYS.MEMBERS_V3, initialMembers);
  const userAccounts = loadFromStorage(STORAGE_KEYS.ACCOUNTS_V4, initialAccounts);
  const sessions = loadFromStorage(STORAGE_KEYS.SESSIONS_V3, initialSessions);
  const records = loadFromStorage(STORAGE_KEYS.RECORDS_V3, initialRecords);
  const momDocuments = loadFromStorage(STORAGE_KEYS.MOM_V3, initialMoMs);
  const auditLogs = loadFromStorage(STORAGE_KEYS.AUDIT_V3, initialAudits);
  const settings = loadFromStorage(STORAGE_KEYS.SETTINGS_V3, initialSettings);

  // Ensure 'Core Leads' domain is included in settings even if loaded from older localStorage
  if (settings && settings.departments) {
    if (!settings.departments.includes('Core Leads')) {
      const allDomainsIdx = settings.departments.indexOf('All Domains');
      if (allDomainsIdx !== -1) {
        settings.departments.splice(allDomainsIdx, 0, 'Core Leads');
      } else {
        settings.departments.push('Core Leads');
      }
    }
  }

  // Ensure all 7 designated domain MoM scribes are populated even if older cached settings exist
  const officialDomainScribes: Partial<Record<ECellDomain, string>> = {
    'Finance Management': 'ovee.pawar',
    'Public Relations & Marketing': 'harshit.patil',
    'Event Production & Curation': 'ayush.gosavi',
    'Technical & Data Management': 'chinmay.gurav',
    'Content Development': 'aditi.kadam',
    'Graphics Design': 'akshara.chillarge',
    'Social Media': 'savani.patki',
  };

  if (!settings.domain_mom_scribes) {
    settings.domain_mom_scribes = { ...officialDomainScribes };
  } else {
    for (const [dept, scribe] of Object.entries(officialDomainScribes)) {
      if (!settings.domain_mom_scribes[dept as ECellDomain]) {
        settings.domain_mom_scribes[dept as ECellDomain] = scribe;
      }
    }
  }

  // Ensure Vanshika Thakare and Ayush Deshmukh are upgraded to Master Admin in stored data
  // and apply any locally cached custom passwords immediately
  const localVault = loadLocalVault();
  const upgradedAccounts = userAccounts
    .filter(
      (acc) =>
        acc.username.toLowerCase() !== 'gargee.waghmare' &&
        !isAccountRemovedInVault(acc.username, localVault)
    )
    .map((acc) => {
      const base =
        acc.username === 'vanshika.thakare' || acc.username === 'ayush.deshmukh'
          ? { ...acc, role: 'master_admin' as UserRole }
          : acc;
      return applyVaultToAccount(base, localVault);
    });

  const cleanSessions = sessions.filter((s) => s.id !== CREDENTIALS_VAULT_SESSION_ID);

  const upgradedMembers = members
    .filter(
      (m) =>
        m.id !== 'lead-gargee.waghmare' &&
        (m.username || '').toLowerCase() !== 'gargee.waghmare'
    )
    .map((m) => {
      if (m.username === 'vanshika.thakare' || m.username === 'ayush.deshmukh') {
        return { ...m, role: 'Master Admin' as MemberRole };
      }
      return m;
    });

  // Clear any legacy auth/account keys to refresh unique lead passwords and prevent automatic logins
  try {
    localStorage.removeItem('ecell_auth');
    localStorage.removeItem('ecell_auth_v2');
    localStorage.removeItem('ecell_auth_v3');
    localStorage.removeItem('ecell_auth_v3_clean');
    localStorage.removeItem('ecell_accounts');
    localStorage.removeItem('ecell_accounts_v2');
    localStorage.removeItem('ecell_accounts_v3');
    localStorage.removeItem('ecell_accounts_v3_clean');
  } catch (e) {
    // ignore
  }

  // Strict initial auth state: NOT authenticated by default, requires manual login
  const auth = loadFromStorage<AuthState>(STORAGE_KEYS.AUTH_V4, {
    isAuthenticated: false,
    user: null,
  });

  if (auth.user) {
    const authUsername = (auth.user.username || '').toLowerCase();
    if (authUsername === 'gargee.waghmare' || isAccountRemovedInVault(authUsername, localVault)) {
      auth.isAuthenticated = false;
      auth.user = null;
    } else {
      let updatedUser = auth.user;
      if (updatedUser.username === 'vanshika.thakare' || updatedUser.username === 'ayush.deshmukh') {
        updatedUser = { ...updatedUser, role: 'master_admin' };
      }
      auth.user = applyVaultToAccount(updatedUser, localVault);
    }
  }

  return {
    members: upgradedMembers,
    sessions: cleanSessions,
    records,
    momDocuments,
    auditLogs,
    userAccounts: upgradedAccounts,
    settings,
    auth,
    toasts: [],
    sidebarOpen: true,
  };
}

function appReducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'SET_MEMBERS':
      return { ...state, members: action.payload };

    case 'ADD_MEMBER':
      if (isSupabaseConfigured() && supabase) {
        supabase.from('members').upsert([action.payload]).then(({ error }) => {
          if (error) console.error('Cloud member upsert error:', error);
        });
      }
      return { ...state, members: [...state.members, action.payload] };

    case 'UPDATE_MEMBER':
      if (isSupabaseConfigured() && supabase) {
        supabase.from('members').upsert([action.payload]).then(({ error }) => {
          if (error) console.error('Cloud member update error:', error);
        });
      }
      return {
        ...state,
        members: state.members.map((m) =>
          m.id === action.payload.id ? action.payload : m
        ),
      };

    case 'DELETE_MEMBER':
      if (isSupabaseConfigured() && supabase) {
        supabase.from('members').delete().eq('id', action.payload).then();
        supabase.from('records').delete().eq('member_id', action.payload).then();
      }
      return {
        ...state,
        members: state.members.filter((m) => m.id !== action.payload),
        records: state.records.filter((r) => r.member_id !== action.payload),
      };

    case 'SET_SESSIONS':
      return {
        ...state,
        sessions: action.payload.filter((s) => s.id !== CREDENTIALS_VAULT_SESSION_ID),
      };

    case 'ADD_SESSION':
      if (isSupabaseConfigured() && supabase) {
        supabase.from('sessions').upsert([action.payload]).then(({ error }) => {
          if (error) console.error('Cloud session upsert error:', error);
        });
      }
      return { ...state, sessions: [action.payload, ...state.sessions] };

    case 'UPDATE_SESSION':
      if (isSupabaseConfigured() && supabase) {
        supabase.from('sessions').upsert([action.payload]).then(({ error }) => {
          if (error) console.error('Cloud session update error:', error);
        });
      }
      return {
        ...state,
        sessions: state.sessions.map((s) =>
          s.id === action.payload.id ? action.payload : s
        ),
      };

    case 'DELETE_SESSION':
      if (isSupabaseConfigured() && supabase) {
        supabase.from('sessions').delete().eq('id', action.payload).then();
        supabase.from('records').delete().eq('session_id', action.payload).then();
      }
      return {
        ...state,
        sessions: state.sessions.filter((s) => s.id !== action.payload),
        records: state.records.filter((r) => r.session_id !== action.payload),
        momDocuments: state.momDocuments.filter((m) => m.session_id !== action.payload),
      };

    case 'SET_RECORDS':
      return { ...state, records: action.payload };

    case 'SAVE_ATTENDANCE': {
      const { records: newRecords, auditReason } = action.payload;
      if (newRecords.length === 0) return state;
      if (isSupabaseConfigured() && supabase) {
        supabase.from('records').upsert(newRecords).then();
      }

      const sessionId = newRecords[0].session_id;
      const targetSession = state.sessions.find((s) => s.id === sessionId);

      const newAuditEntries: AuditLog[] = [];
      const now = new Date().toISOString();
      const existingMap = new Map(
        state.records.filter((r) => r.session_id === sessionId).map((r) => [r.member_id, r])
      );

      const memberMap = new Map(state.members.map((m) => [m.id, m]));

      newRecords.forEach((rec) => {
        const prev = existingMap.get(rec.member_id);
        if (prev && prev.status !== rec.status) {
          const member = memberMap.get(rec.member_id);
          newAuditEntries.push({
            id: `audit-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
            actor_id: state.auth.user?.id || 'unknown',
            actor_name: state.auth.user?.full_name || 'System User',
            actor_role: state.auth.user?.role || 'lead_admin',
            action_type: 'ATTENDANCE_EDITED',
            entity_type: 'ATTENDANCE',
            entity_id: rec.id,
            session_id: sessionId,
            session_name: targetSession?.name,
            member_id: rec.member_id,
            member_name: member?.name,
            previous_value: prev.status,
            new_value: rec.status,
            reason: auditReason || rec.remarks || 'Attendance corrected by lead',
            timestamp: now,
          });
        }
      });

      const newRecordIds = new Set(newRecords.map((r) => r.id));
      const newMemberIds = new Set(newRecords.map((r) => r.member_id));
      // Keep records from other sessions, plus existing session records not in newRecords (e.g. for single QR check-ins)
      const remainingRecords = state.records.filter(
        (r) => r.session_id !== sessionId || (!newRecordIds.has(r.id) && !newMemberIds.has(r.member_id))
      );

      return {
        ...state,
        records: [...remainingRecords, ...newRecords],
        auditLogs: [...newAuditEntries, ...state.auditLogs],
      };
    }

    case 'RESTORE_RECORD': {
      const { recordId, previousStatus } = action.payload;
      const updatedRecords = state.records.map((r) =>
        r.id === recordId ? { ...r, status: previousStatus, updated_at: new Date().toISOString() } : r
      );

      const targetRecord = state.records.find((r) => r.id === recordId);
      const member = state.members.find((m) => m.id === targetRecord?.member_id);
      const session = state.sessions.find((s) => s.id === targetRecord?.session_id);

      const restoreAudit: AuditLog = {
        id: `audit-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        actor_id: state.auth.user?.id || 'unknown',
        actor_name: state.auth.user?.full_name || 'Master Admin',
        actor_role: 'master_admin',
        action_type: 'ATTENDANCE_RESTORED',
        entity_type: 'ATTENDANCE',
        entity_id: recordId,
        session_id: session?.id,
        session_name: session?.name,
        member_id: member?.id,
        member_name: member?.name,
        previous_value: targetRecord?.status,
        new_value: previousStatus,
        reason: 'Restored from audit log by Master Admin',
        timestamp: new Date().toISOString(),
      };

      return {
        ...state,
        records: updatedRecords,
        auditLogs: [restoreAudit, ...state.auditLogs],
      };
    }

    case 'ADD_MOM': {
      const audit: AuditLog = {
        id: `audit-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        actor_id: state.auth.user?.id || 'unknown',
        actor_name: state.auth.user?.full_name || 'System User',
        actor_role: state.auth.user?.role || 'lead_admin',
        action_type: 'MOM_UPLOADED',
        entity_type: 'MOM',
        entity_id: action.payload.id,
        session_id: action.payload.session_id,
        new_value: `Uploaded MoM document: ${action.payload.document_name}`,
        timestamp: new Date().toISOString(),
      };

      return {
        ...state,
        momDocuments: [action.payload, ...state.momDocuments.filter((m) => m.session_id !== action.payload.session_id)],
        auditLogs: [audit, ...state.auditLogs],
      };
    }

    case 'UPDATE_MOM': {
      const audit: AuditLog = {
        id: `audit-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        actor_id: state.auth.user?.id || 'unknown',
        actor_name: state.auth.user?.full_name || 'System User',
        actor_role: state.auth.user?.role || 'lead_admin',
        action_type: 'MOM_REPLACED',
        entity_type: 'MOM',
        entity_id: action.payload.id,
        session_id: action.payload.session_id,
        new_value: `Updated MoM document: ${action.payload.document_name} (v${action.payload.version || 1})`,
        timestamp: new Date().toISOString(),
      };

      const exists = state.momDocuments.some(
        (m) => m.id === action.payload.id || m.session_id === action.payload.session_id
      );

      const updatedMomDocs = exists
        ? state.momDocuments.map((m) =>
            m.id === action.payload.id || m.session_id === action.payload.session_id
              ? action.payload
              : m
          )
        : [action.payload, ...state.momDocuments];

      return {
        ...state,
        momDocuments: updatedMomDocs,
        auditLogs: [audit, ...state.auditLogs],
      };
    }

    case 'DELETE_MOM':
      return {
        ...state,
        momDocuments: state.momDocuments.filter((m) => m.id !== action.payload),
      };

    case 'SET_MOMS': {
      const map = new Map<string, MeetingMinutes>();
      state.momDocuments.forEach((m) => map.set(m.session_id, m));
      action.payload.forEach((m) => map.set(m.session_id, m));
      return {
        ...state,
        momDocuments: Array.from(map.values()),
      };
    }

    case 'ADD_AUDIT_LOG':
      return { ...state, auditLogs: [action.payload, ...state.auditLogs] };

    case 'UPDATE_USER_ACCOUNT': {
      const targetUsername = action.payload.username.toLowerCase();
      const exists = state.userAccounts.some(
        (u) => u.id === action.payload.id || u.username.toLowerCase() === targetUsername
      );
      const updatedAccounts = exists
        ? state.userAccounts.map((u) =>
            u.id === action.payload.id || u.username.toLowerCase() === targetUsername
              ? action.payload
              : u
          )
        : [...state.userAccounts, action.payload];
      const isCurrentUser =
        state.auth.user &&
        (state.auth.user.id === action.payload.id ||
          state.auth.user.username.toLowerCase() === targetUsername);
      return {
        ...state,
        userAccounts: updatedAccounts,
        auth: isCurrentUser ? { ...state.auth, user: action.payload } : state.auth,
      };
    }

    case 'ADD_USER_ACCOUNT':
      return { ...state, userAccounts: [...state.userAccounts, action.payload] };

    case 'DELETE_USER_ACCOUNT': {
      const target = action.payload.toLowerCase().trim();
      const isCurrentUser =
        state.auth.user && state.auth.user.username.toLowerCase().trim() === target;
      return {
        ...state,
        userAccounts: state.userAccounts.filter(
          (u) => u.username.toLowerCase().trim() !== target
        ),
        auth: isCurrentUser ? { isAuthenticated: false, user: null } : state.auth,
      };
    }

    case 'SET_USER_ACCOUNTS': {
      let nextAuth = state.auth;
      if (state.auth.user) {
        const refreshedSelf = action.payload.find(
          (u) => u.username.toLowerCase() === state.auth.user!.username.toLowerCase()
        );
        if (refreshedSelf) {
          nextAuth = { ...state.auth, user: refreshedSelf };
        }
      }
      return { ...state, userAccounts: action.payload, auth: nextAuth };
    }

    case 'UPDATE_SETTINGS':
      return {
        ...state,
        settings: { ...state.settings, ...action.payload, updated_at: new Date().toISOString() },
      };

    case 'LOGIN':
      return {
        ...state,
        auth: { isAuthenticated: true, user: action.payload },
      };

    case 'LOGOUT':
      return {
        ...state,
        auth: { isAuthenticated: false, user: null },
      };

    case 'ADD_TOAST':
      return { ...state, toasts: [...state.toasts, action.payload] };

    case 'REMOVE_TOAST':
      return {
        ...state,
        toasts: state.toasts.filter((t) => t.id !== action.payload),
      };

    case 'TOGGLE_SIDEBAR':
      return { ...state, sidebarOpen: !state.sidebarOpen };

    case 'SET_SIDEBAR':
      return { ...state, sidebarOpen: action.payload };

    default:
      return state;
  }
}

interface AppContextType {
  state: AppState;
  dispatch: React.Dispatch<Action>;
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  isPrimaryMasterAdmin: () => boolean;
  isMasterAdmin: () => boolean;
  isPresident: () => boolean;
  isGeneralSecretary: () => boolean;
  isLeadAdmin: () => boolean;
  isCoLead: () => boolean;
  isMoMScribe: () => boolean;
  isMember: () => boolean;
  canManageSession: (session: AttendanceSession) => boolean;
  canDeleteSession: (session: AttendanceSession) => boolean;
  canCreateSession: () => boolean;
  canMarkAttendanceForDomain: (domain: ECellDomain) => boolean;
  canUploadMoM: (session: AttendanceSession) => boolean;
  canViewSession: (session: AttendanceSession) => boolean;
  canAddMemberToDomain: (domain: ECellDomain) => boolean;
  canEditMember: (member: Member) => boolean;
  canDeleteMember: (member: Member) => boolean;
  isLeadMember: (member: Member) => boolean;
  isSelf: (member: Member) => boolean;
  syncFromCloud: () => Promise<boolean>;
  changeUserPassword: (
    username: string,
    newPassword: string,
    options?: { updatedBy?: string; isCustom?: boolean; mustChange?: boolean }
  ) => Promise<{ ok: boolean; cloudSynced: boolean; error?: string }>;
  removeUserAccount: (
    targetUser: UserAccount
  ) => Promise<{ ok: boolean; cloudSynced: boolean; error?: string }>;
  getApplicableMembersForSession: (session: AttendanceSession) => Member[];
  getMemberAttendancePercentage: (memberId: string) => number | null;
  getOverallAttendancePercentage: (domainFilter?: ECellDomain | 'ALL') => number | null;
  getSessionMoM: (sessionId: string) => MeetingMinutes | undefined;
  canUpdateActionItem: (item: ActionItem, session?: AttendanceSession) => boolean;
  updateTaskStatus: (
    sessionId: string,
    taskId: string,
    newStatus: 'Pending' | 'In Progress' | 'Completed'
  ) => Promise<boolean>;
}

const AppContext = createContext<AppContextType | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(appReducer, undefined, initializeState);

  // Persistence to localStorage
  // Cloud synchronization with Supabase (real-time & multi-device sync)
  const syncFromCloud = useCallback(async (): Promise<boolean> => {
    if (!isSupabaseConfigured() || !supabase) return false;

    try {
      const [sessRes, recRes, memRes] = await Promise.all([
        supabase.from('sessions').select('*'),
        supabase.from('records').select('*'),
        supabase.from('members').select('*'),
      ]);

      // Extract cloud-synced credentials vault if present and exclude it from regular sessions
      let mergedVault = loadLocalVault();
      if (sessRes.data) {
        const vaultRow = sessRes.data.find((s: any) => s.id === CREDENTIALS_VAULT_SESSION_ID);
        if (vaultRow) {
          const cloudVault = parseVaultFromSession(vaultRow);
          mergedVault = mergeVaults(mergedVault, cloudVault);
          saveLocalVault(mergedVault);
        }

        const realSessions = sessRes.data.filter(
          (s: any) => s.id !== CREDENTIALS_VAULT_SESSION_ID
        );
        dispatch({ type: 'SET_SESSIONS', payload: realSessions });

        // Extract cloud-synced MoM documents attached to sessions
        const cloudMoMs: MeetingMinutes[] = [];
        realSessions.forEach((sess: any) => {
          if (sess.description && sess.description.includes('__ECELL_MOM__:')) {
            try {
              const marker = '__ECELL_MOM__:';
              const jsonStr = sess.description.substring(sess.description.indexOf(marker) + marker.length);
              const parsed = JSON.parse(jsonStr);
              cloudMoMs.push(parsed);
            } catch (e) {
              console.warn('Could not parse cloud MoM:', e);
            }
          }
        });
        if (cloudMoMs.length > 0) {
          dispatch({ type: 'SET_MOMS', payload: cloudMoMs });
        }
      }

      if (!memRes.error && memRes.data && memRes.data.length > 0) {
        // Merge cloud members with default core leads (excluding removed accounts)
        const initialCore = generateAllMembers();
        const cloudMemberIds = new Set(memRes.data.map((m: any) => m.id));
        const mergedMembers: Member[] = [...memRes.data];
        initialCore.forEach((coreMember) => {
          const coreUname = (coreMember.username || '').toLowerCase();
          if (
            !cloudMemberIds.has(coreMember.id) &&
            !isAccountRemovedInVault(coreUname, mergedVault)
          ) {
            mergedMembers.push(coreMember);
          }
        });
        dispatch({ type: 'SET_MEMBERS', payload: mergedMembers });

        // Synchronize User Accounts so every active cloud member has a valid login across all devices
        const coreAccounts = generateUserAccounts().filter(
          (acc) => !isAccountRemovedInVault(acc.username, mergedVault)
        );
        const coreUsernames = new Set(coreAccounts.map((a) => a.username.toLowerCase()));
        const allAccounts: UserAccount[] = coreAccounts.map((acc) =>
          applyVaultToAccount(acc, mergedVault)
        );

        mergedMembers.forEach((member) => {
          const uname = (member.username || member.name.toLowerCase().replace(/\s+/g, '.')).trim().toLowerCase();
          if (!coreUsernames.has(uname) && !isAccountRemovedInVault(uname, mergedVault)) {
            const baseAccount: UserAccount = {
              id: `user-${member.id}`,
              full_name: member.name,
              username: uname,
              role:
                member.role === 'Domain Lead'
                  ? 'lead_admin'
                  : member.role === 'Domain Co-Lead'
                  ? 'co_lead'
                  : member.role === 'President'
                  ? 'president'
                  : member.role === 'General Secretary'
                  ? 'general_secretary'
                  : member.role === 'Master Admin'
                  ? 'master_admin'
                  : 'member',
              domain: member.department,
              email: member.email,
              password: DEFAULT_PASSWORD,
              temp_password: DEFAULT_PASSWORD,
              status: member.status === 'inactive' ? 'disabled' : 'active',
              must_change_password: false,
              created_at: member.created_at || new Date().toISOString(),
            };
            allAccounts.push(applyVaultToAccount(baseAccount, mergedVault));
            coreUsernames.add(uname);
          }
        });
        dispatch({ type: 'SET_USER_ACCOUNTS', payload: allAccounts });
      } else if (!memRes.error && memRes.data && memRes.data.length === 0) {
        // Seed cloud database with initial core leads ONLY if cloud table is confirmed empty
        const initialCore = generateAllMembers();
        supabase.from('members').upsert(initialCore).then();
        const coreAccounts = generateUserAccounts()
          .filter((acc) => !isAccountRemovedInVault(acc.username, mergedVault))
          .map((acc) => applyVaultToAccount(acc, mergedVault));
        dispatch({ type: 'SET_USER_ACCOUNTS', payload: coreAccounts });
      }

      if (recRes.data) {
        dispatch({ type: 'SET_RECORDS', payload: recRes.data });
      }
      return true;
    } catch (err) {
      console.warn('Supabase sync notice:', err);
      return false;
    }
  }, []);

  useEffect(() => {
    syncFromCloud();

    // Subscribe to Supabase Realtime channel for instant cross-device multi-client updates
    let channel: any = null;
    if (isSupabaseConfigured() && supabase) {
      channel = supabase
        .channel('ecell-live-sync')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'members' },
          () => {
            syncFromCloud();
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'sessions' },
          () => {
            syncFromCloud();
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'records' },
          () => {
            syncFromCloud();
          }
        )
        .subscribe();
    }

    // Auto-sync when window gains focus or on background interval
    const handleFocus = () => syncFromCloud();
    window.addEventListener('focus', handleFocus);
    const interval = setInterval(syncFromCloud, 8000);

    return () => {
      window.removeEventListener('focus', handleFocus);
      clearInterval(interval);
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
    };
  }, [syncFromCloud]);

  // Local Persistence (Direct Supabase mutations are executed on specific actions to prevent write storms)
  useEffect(() => {
    saveToStorage(STORAGE_KEYS.MEMBERS_V3, state.members);
  }, [state.members]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.SESSIONS_V3, state.sessions);
  }, [state.sessions]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.RECORDS_V3, state.records);
  }, [state.records]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.MOM_V3, state.momDocuments);
  }, [state.momDocuments]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.AUDIT_V3, state.auditLogs);
  }, [state.auditLogs]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.ACCOUNTS_V4, state.userAccounts);
  }, [state.userAccounts]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.SETTINGS_V3, state.settings);
  }, [state.settings]);

  useEffect(() => {
    saveToStorage(STORAGE_KEYS.AUTH_V4, state.auth);
  }, [state.auth]);

  const addToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 7)}`;
    dispatch({ type: 'ADD_TOAST', payload: { ...toast, id } });
    setTimeout(() => {
      dispatch({ type: 'REMOVE_TOAST', payload: id });
    }, toast.duration || 4000);
  }, []);

  const user = state.auth.user;

  // Primary Master Admin is Parth Amilkanthwar (founder & root owner)
  const isPrimaryMasterAdmin = useCallback(() => {
    return user?.role === 'master_admin' && user?.username === 'parth.amilkanthwar';
  }, [user]);

  // Master Admin access includes Parth Amilkanthwar, Vanshika Thakare, and Ayush Deshmukh
  const isMasterAdmin = useCallback(() => {
    if (!user) return false;
    return (
      user.role === 'master_admin' ||
      user.username === 'parth.amilkanthwar' ||
      user.username === 'vanshika.thakare' ||
      user.username === 'ayush.deshmukh'
    );
  }, [user]);

  // General Secretary has the exact same rights as President
  const isPresident = useCallback(() => {
    return user?.role === 'president' || user?.role === 'general_secretary';
  }, [user]);

  const isGeneralSecretary = useCallback(() => {
    return user?.role === 'general_secretary';
  }, [user]);

  const isLeadAdmin = useCallback(() => {
    return user?.role === 'lead_admin' || user?.role === 'co_lead';
  }, [user]);

  const isCoLead = useCallback(() => {
    return user?.role === 'co_lead';
  }, [user]);

  const isMember = useCallback(() => {
    return user?.role === 'member';
  }, [user]);

  // Check if a member is a Core Committee Lead or Co-Lead
  const isLeadMember = useCallback((m: Member): boolean => {
    const coreUsernames = [
      'parth.amilkanthwar',
      'sarthak.mehta',
      'yashraj.ghate',
      'ayush.deshmukh',
      'aryan.ingale',
      'samarth.dhatrak',
      'vanshika.thakare',
      'rohan.kalokhe',
    ];
    return (
      m.role !== 'Member' ||
      m.id.startsWith('lead-') ||
      m.member_id.startsWith('EC-CORE-') ||
      coreUsernames.includes(m.username || '')
    );
  }, []);

  // Check if member is the currently authenticated user
  const isSelf = useCallback(
    (m: Member): boolean => {
      if (!user) return false;
      return (
        (!!m.username && user.username.toLowerCase() === m.username.toLowerCase()) ||
        (!!m.email && user.email.toLowerCase() === m.email.toLowerCase()) ||
        user.full_name.toLowerCase() === m.name.toLowerCase()
      );
    },
    [user]
  );

  // Master Admin can edit anyone (except only Parth can edit Parth's profile); Each user can edit their OWN profile; Leads can edit Co-Leads & members of their own domain; Co-Leads can edit members of their own domain
  const canEditMember = useCallback(
    (targetMember: Member) => {
      if (!user) return false;
      if (isMasterAdmin()) {
        // Protect Parth Amilkanthwar's profile so only Parth himself can edit it
        if (targetMember.username === 'parth.amilkanthwar' && user.username !== 'parth.amilkanthwar') {
          return false;
        }
        return true;
      }
      if (isSelf(targetMember)) return true;
      if (isLeadMember(targetMember)) {
        // Domain Lead can edit Domain Co-Lead in their vertical
        if (
          user.role === 'lead_admin' &&
          user.domain === targetMember.department &&
          targetMember.role === 'Domain Co-Lead'
        ) {
          return true;
        }
        return false;
      }
      if (user.role === 'lead_admin' || user.role === 'co_lead') {
        return user.domain === targetMember.department && targetMember.role === 'Member';
      }
      return false;
    },
    [user, isMasterAdmin, isSelf, isLeadMember]
  );

  // ONLY Master Admin can remove core leads; Leads can remove Co-Leads & members of their domain; Co-Leads can remove members of their domain
  const canDeleteMember = useCallback(
    (targetMember: Member) => {
      if (!user) return false;
      if (isSelf(targetMember)) return false;
      if (isLeadMember(targetMember)) {
        if (!isMasterAdmin()) {
          // Domain Lead can remove Domain Co-Lead in their vertical
          if (
            user.role === 'lead_admin' &&
            user.domain === targetMember.department &&
            targetMember.role === 'Domain Co-Lead'
          ) {
            return true;
          }
          return false;
        }
        if (targetMember.username === 'parth.amilkanthwar' || targetMember.role === 'Master Admin') {
          return false;
        }
        return true;
      }
      if (isMasterAdmin()) return true;
      if (user.role === 'lead_admin' || user.role === 'co_lead') {
        return user.domain === targetMember.department && targetMember.role === 'Member';
      }
      return false;
    },
    [user, isMasterAdmin, isSelf, isLeadMember]
  );

  // Can user add a member to a domain?
  const canAddMemberToDomain = useCallback(
    (targetDomain: ECellDomain) => {
      if (!user) return false;
      if (user.role === 'master_admin') return true;
      if (user.role === 'president' || user.role === 'general_secretary') return true;
      if (user.role === 'lead_admin' || user.role === 'co_lead') {
        return user.domain === targetDomain;
      }
      return false;
    },
    [user]
  );

  const canMarkAttendanceForDomain = useCallback(
    (domain: ECellDomain) => {
      if (!user) return false;
      if (user.role === 'master_admin') return true;
      if (user.role === 'president' || user.role === 'general_secretary') return false; // Read-only by default
      if (user.role === 'lead_admin' || user.role === 'co_lead') {
        if (domain === 'All Domains') return true;
        if (domain === 'General E-Cell / Core Committee') return true;
        if (domain === 'Core Leads') return true;
        return user.domain === domain;
      }
      return false;
    },
    [user]
  );

  const canManageSession = useCallback(
    (session: AttendanceSession) => {
      if (!user) return false;
      if (user.role === 'master_admin') return true;
      if (user.role === 'president' || user.role === 'general_secretary') return false;
      if (user.role === 'lead_admin' || user.role === 'co_lead') {
        if (session.domain === 'All Domains') return true;
        if (session.domain === 'General E-Cell / Core Committee') return true;
        if (session.domain === 'Core Leads') return true;
        if (session.session_type === 'Random Meeting' || (session as any).is_random_meeting) return true;
        return user.domain === session.domain;
      }
      return false;
    },
    [user]
  );

  const canDeleteSession = useCallback(
    (session: AttendanceSession): boolean => {
      if (!user) return false;
      if (isMasterAdmin()) return true;
      const isCreator =
        (!!session.created_by && session.created_by.toLowerCase() === user.username.toLowerCase()) ||
        (!!session.created_by_name && session.created_by_name.toLowerCase() === user.full_name.toLowerCase()) ||
        session.created_by === user.id;
      return Boolean(isCreator);
    },
    [user, isMasterAdmin]
  );

  const canCreateSession = useCallback((): boolean => {
    if (!user) return false;
    if (user.role === 'member') return false;
    return true;
  }, [user]);

  const canUploadMoM = useCallback(
    (session: AttendanceSession) => {
      if (!user) return false;
      if (user.role === 'master_admin') return true;
      if (user.role === 'president' || user.role === 'general_secretary') return false;
      if (user.role === 'lead_admin' || user.role === 'co_lead') {
        if (session.domain === 'All Domains') return true;
        if (session.domain === 'General E-Cell / Core Committee') return true;
        if (session.domain === 'Core Leads') return true;
        return user.domain === session.domain;
      }

      // Check configured domain scribe in settings
      const assignedScribe = state.settings.domain_mom_scribes?.[session.domain];
      if (assignedScribe) {
        if (
          user.username.toLowerCase() === assignedScribe.toLowerCase() ||
          user.full_name.toLowerCase() === assignedScribe.toLowerCase()
        ) {
          return true;
        }
      }

      const uName = (user.username || '').toLowerCase().trim();
      const fName = (user.full_name || '').toLowerCase().trim();
      const uId = (user.id || '').toLowerCase().trim();

      if (assignedScribe) {
        if (uId === assignedScribe.toLowerCase() || `user-${uId}` === assignedScribe.toLowerCase()) {
          return true;
        }
      }

      // Official Domain MoM Scribes designated by leadership:

      // 2. Public Relations & Marketing: Harshit Patil (harshit.patil)
      // 3. Event Production & Curation: Ayush Gosavi (ayush.gosavi)
      // 4. Technical & Data Management: Chinmay Gurav (chinmay.gurav)
      // 5. Content Development: Aditi Kadam (aditi.kadam)
      // 6. Graphics Design: Akshara Chillarge (akshara.chillarge)
      // 7. Social Media: Savani Patki (savani.patki)
      const officialScribeMap: Record<string, { username: string; keywords: string[] }> = {
        'Finance Management': { username: 'ovee.pawar', keywords: ['ovee', 'pawar'] },
        'Public Relations & Marketing': { username: 'harshit.patil', keywords: ['harshit', 'patil'] },
        'Event Production & Curation': { username: 'ayush.gosavi', keywords: ['ayush.gosavi', 'gosavi'] },
        'Technical & Data Management': { username: 'chinmay.gurav', keywords: ['chinmay', 'gurav'] },
        'Content Development': { username: 'aditi.kadam', keywords: ['aditi.kadam', 'kadam'] },
        'Graphics Design': { username: 'akshara.chillarge', keywords: ['akshara', 'chillarge'] },
        'Social Media': { username: 'savani.patki', keywords: ['savani', 'patki'] },
      };

      for (const [domainName, scribeInfo] of Object.entries(officialScribeMap)) {
        const matchesUser =
          uName === scribeInfo.username ||
          scribeInfo.keywords.some((kw) => fName.includes(kw));

        if (matchesUser) {
          if (
            session.domain === domainName ||
            session.domain === 'All Domains' ||
            session.domain === 'General E-Cell / Core Committee'
          ) {
            return true;
          }
        }
      }

      if (
        (user.username.toLowerCase() === 'ovee.pawar' || user.full_name.toLowerCase().includes('ovee')) &&
        (session.domain === 'Finance Management' || session.domain === 'All Domains')
      ) {
        return true;
      }

      // 2. Event Production & Curation: Ayush Gosavi (ayush.gosavi)
      if (
        (user.username.toLowerCase() === 'ayush.gosavi' || user.full_name.toLowerCase().includes('gosavi')) &&
        (session.domain === 'Event Production & Curation' || session.domain === 'All Domains')
      ) {
        return true;
      }

      return false;
    },
    [user, state.settings.domain_mom_scribes]
  );

  const isMoMScribe = useCallback(() => {
    if (!user) return false;
    const uName = (user.username || '').toLowerCase().trim();
    const fName = (user.full_name || '').toLowerCase().trim();

    const officialScribes = [
      { username: 'ovee.pawar', keywords: ['ovee', 'pawar'] },
      { username: 'harshit.patil', keywords: ['harshit', 'patil'] },
      { username: 'ayush.gosavi', keywords: ['ayush.gosavi', 'gosavi'] },
      { username: 'chinmay.gurav', keywords: ['chinmay', 'gurav'] },
      { username: 'aditi.kadam', keywords: ['aditi.kadam', 'kadam'] },
      { username: 'akshara.chillarge', keywords: ['akshara', 'chillarge'] },
      { username: 'savani.patki', keywords: ['savani', 'patki'] },
    ];

    if (
      officialScribes.some(
        (s) => uName === s.username || s.keywords.some((kw) => fName.includes(kw))
      )
    ) {
      return true;
    }
    
    const scribes = Object.values(state.settings.domain_mom_scribes || {});
    return scribes.some(
      (s) =>
        s &&
        (s.toLowerCase() === user.username.toLowerCase() ||
          s.toLowerCase() === user.full_name.toLowerCase())
    );
  }, [user, state.settings.domain_mom_scribes]);

  const canViewSession = useCallback(
    (session: AttendanceSession) => {
      if (!user) return false;
      if (
        user.role === 'master_admin' ||
        user.role === 'president' ||
        user.role === 'general_secretary'
      )
        return true;
      if (session.domain === 'All Domains') return true;
      if (session.session_type === 'Random Meeting' || (session as any).is_random_meeting) return true;
      if (user.role === 'lead_admin' || user.role === 'co_lead') {
        if (session.domain === 'General E-Cell / Core Committee') return true;
        if (session.domain === 'Core Leads') return true;
        return user.domain === session.domain;
      }
      if (canUploadMoM(session)) return true;
      return user.domain === session.domain;
    },
    [user, canUploadMoM]
  );

  const getApplicableMembersForSession = useCallback(
    (session: AttendanceSession): Member[] => {
      if (session.session_type === 'Random Meeting' || (session as any).is_random_meeting) {
        const sessRecordMemberIds = new Set(
          state.records.filter((r) => r.session_id === session.id).map((r) => r.member_id)
        );
        return state.members.filter((m) => sessRecordMemberIds.has(m.id));
      }
      if (session.domain === 'All Domains') {
        return state.members;
      }
      if (session.domain === 'General E-Cell / Core Committee' || session.domain === 'Core Leads') {
        return state.members.filter(
          (m) =>
            m.role === 'Master Admin' ||
            m.role === 'President' ||
            m.role === 'General Secretary' ||
            m.role === 'Domain Lead' ||
            m.role === 'Domain Co-Lead' ||
            m.department === 'Core Leads'
        );
      }
      // Domain specific: filter members assigned to this domain
      const domainMembers = state.members.filter((m) => m.department === session.domain);
      if (domainMembers.length === 0) {
        return state.members.filter(
          (m) => m.department === session.domain || m.name.includes(session.created_by_name)
        );
      }
      return domainMembers;
    },
    [state.members, state.records]
  );

  const getSessionMoM = useCallback(
    (sessionId: string) => {
      return state.momDocuments.find((m) => m.session_id === sessionId);
    },
    [state.momDocuments]
  );

  const getMemberAttendancePercentage = useCallback(
    (memberId: string) => {
      const memberRecords = state.records.filter((r) => r.member_id === memberId);
      const applicableRecords = memberRecords.filter((r) => r.status !== 'excused' && r.status !== 'unmarked');
      if (applicableRecords.length === 0) return null;
      const attended = applicableRecords.filter(
        (r) => r.status === 'present' || r.status === 'late'
      ).length;
      return Math.round((attended / applicableRecords.length) * 100);
    },
    [state.records]
  );

  const getOverallAttendancePercentage = useCallback(
    (domainFilter?: ECellDomain | 'ALL') => {
      let filteredRecords = state.records;

      if (domainFilter && domainFilter !== 'ALL') {
        const domainMemberIds = new Set(
          state.members
            .filter((m) =>
              domainFilter === 'Core Leads'
                ? m.department === 'Core Leads' ||
                  m.role === 'Domain Lead' ||
                  m.role === 'Domain Co-Lead' ||
                  m.role === 'Master Admin' ||
                  m.role === 'President' ||
                  m.role === 'General Secretary'
                : m.department === domainFilter
            )
            .map((m) => m.id)
        );
        filteredRecords = state.records.filter((r) => domainMemberIds.has(r.member_id));
      }

      const applicable = filteredRecords.filter((r) => r.status !== 'excused' && r.status !== 'unmarked');
      if (applicable.length === 0) return null;
      const attended = applicable.filter(
        (r) => r.status === 'present' || r.status === 'late'
      ).length;
      return Math.round((attended / applicable.length) * 100);
    },
    [state.records, state.members]
  );

  const changeUserPassword = useCallback(
    async (
      targetUsername: string,
      newPassword: string,
      options?: { updatedBy?: string; isCustom?: boolean; mustChange?: boolean }
    ): Promise<{ ok: boolean; cloudSynced: boolean; error?: string }> => {
      const cleanUsername = targetUsername.toLowerCase().trim();
      const trimmedPass = newPassword.trim();
      if (trimmedPass.length < 6) {
        return { ok: false, cloudSynced: false, error: 'Password must be at least 6 characters long.' };
      }

      const now = new Date().toISOString();
      const entry = {
        password: trimmedPass,
        updated_at: now,
        updated_by: options?.updatedBy || state.auth.user?.full_name || cleanUsername,
        is_custom: options?.isCustom ?? true,
        must_change_password: options?.mustChange ?? false,
      };

      const { cloudSynced, error } = await saveUserCredentialToCloud(cleanUsername, entry);

      const existingAccount =
        state.userAccounts.find((u) => u.username.toLowerCase() === cleanUsername) ||
        (state.auth.user?.username.toLowerCase() === cleanUsername ? state.auth.user : undefined);

      if (existingAccount) {
        const updatedAccount: UserAccount = {
          ...existingAccount,
          password: trimmedPass,
          temp_password: trimmedPass,
          must_change_password: entry.must_change_password,
          password_updated_at: now,
          password_updated_by: entry.updated_by,
          is_custom_password: entry.is_custom,
        };
        dispatch({ type: 'UPDATE_USER_ACCOUNT', payload: updatedAccount });

        dispatch({
          type: 'ADD_AUDIT_LOG',
          payload: {
            id: `audit-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
            actor_id: state.auth.user?.id || existingAccount.id,
            actor_name: state.auth.user?.full_name || existingAccount.full_name,
            actor_role: state.auth.user?.role || existingAccount.role,
            action_type: entry.is_custom ? 'PASSWORD_CHANGED' : 'PASSWORD_RESET',
            entity_type: 'USER',
            entity_id: existingAccount.id,
            member_name: existingAccount.full_name,
            new_value: entry.is_custom
              ? 'User updated their login password'
              : 'Administrator issued a new temporary credential',
            timestamp: now,
          },
        });
      }

      return { ok: true, cloudSynced, error };
    },
    [state.userAccounts, state.auth.user]
  );

  const removeUserAccount = useCallback(
    async (
      targetUser: UserAccount
    ): Promise<{ ok: boolean; cloudSynced: boolean; error?: string }> => {
      const cleanUsername = targetUser.username.toLowerCase().trim();
      if (cleanUsername === 'parth.amilkanthwar') {
        return {
          ok: false,
          cloudSynced: false,
          error: 'The Primary Master Admin account cannot be removed.',
        };
      }
      if (state.auth.user && state.auth.user.username.toLowerCase().trim() === cleanUsername) {
        return {
          ok: false,
          cloudSynced: false,
          error: 'You cannot remove your own currently signed-in account.',
        };
      }

      const actorName = state.auth.user?.full_name || 'Master Admin';
      const { cloudSynced, error } = await removeUserFromVault(cleanUsername, actorName);

      dispatch({ type: 'DELETE_USER_ACCOUNT', payload: cleanUsername });
      dispatch({
        type: 'ADD_AUDIT_LOG',
        payload: {
          id: `audit-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
          actor_id: state.auth.user?.id || 'admin',
          actor_name: actorName,
          actor_role: state.auth.user?.role || 'master_admin',
          action_type: 'USER_REMOVED',
          entity_type: 'USER',
          entity_id: targetUser.id,
          member_name: targetUser.full_name,
          previous_value: `${targetUser.role} (@${targetUser.username})`,
          new_value: `Removed user account @${targetUser.username}`,
          reason: `Account removed from User Management by ${actorName}`,
          timestamp: new Date().toISOString(),
        },
      });

      return { ok: true, cloudSynced, error };
    },
    [state.auth.user]
  );

  const canUpdateActionItem = useCallback(
    (item: ActionItem, session?: AttendanceSession): boolean => {
      if (!user) return false;
      if (user.role === 'master_admin') return true;
      if (session && canUploadMoM(session)) return true;

      const assignee = (item.assigned_to_name || '').toLowerCase().trim();
      const uFull = (user.full_name || '').toLowerCase().trim();
      const uName = (user.username || '').toLowerCase().trim();
      const uFirst = uFull.split(/\s+/)[0] || '';
      const uDomain = (user.domain || '').toLowerCase().trim();

      if (assignee) {
        if (uFull && assignee.includes(uFull)) return true;
        if (uFull && uFull.includes(assignee) && assignee.length >= 4) return true;
        if (uName && assignee.includes(uName)) return true;
        if (uFirst.length >= 3 && assignee.split(/[\s,/&]+/).includes(uFirst)) return true;
        if (
          uDomain &&
          (assignee.includes(uDomain) ||
            assignee === 'all' ||
            assignee === 'everyone' ||
            assignee === 'team')
        ) {
          return true;
        }
      }

      return false;
    },
    [user, canUploadMoM]
  );

  const updateTaskStatus = useCallback(
    async (
      sessionId: string,
      taskId: string,
      newStatus: 'Pending' | 'In Progress' | 'Completed'
    ): Promise<boolean> => {
      const mom = state.momDocuments.find((m) => m.session_id === sessionId);
      const session = state.sessions.find((s) => s.id === sessionId);
      if (!mom || !session) return false;

      const updatedActionItems = (mom.action_items || []).map((item) =>
        item.id === taskId ? { ...item, status: newStatus } : item
      );

      const updatedMoM: MeetingMinutes = {
        ...mom,
        action_items: updatedActionItems,
        updated_at: new Date().toISOString(),
      };

      try {
        const momPayload = JSON.stringify(updatedMoM);
        const cleanDesc = session.description && session.description.includes('__ECELL_MOM__:')
          ? session.description.split('__ECELL_MOM__:')[0].trim()
          : (session.description || '').trim();

        const updatedDescription = cleanDesc
          ? `${cleanDesc}\n\n__ECELL_MOM__:${momPayload}`
          : `__ECELL_MOM__:${momPayload}`;

        const updatedSession: AttendanceSession = {
          ...session,
          description: updatedDescription,
          updated_at: new Date().toISOString(),
        };

        if (isSupabaseConfigured() && supabase) {
          const { error: sessErr } = await supabase
            .from('sessions')
            .update({
              description: updatedSession.description,
              updated_at: updatedSession.updated_at,
            })
            .eq('id', session.id);
          if (sessErr) console.error('Cloud task status update error:', sessErr);
        }

        dispatch({ type: 'UPDATE_SESSION', payload: updatedSession });
        dispatch({ type: 'UPDATE_MOM', payload: updatedMoM });

        addToast({
          type: 'success',
          title: 'Task Status Updated',
          message: `Task marked as "${newStatus}" and synced across devices.`,
        });
        return true;
      } catch (err) {
        console.error('Error updating task status:', err);
        addToast({
          type: 'error',
          title: 'Update Failed',
          message: 'Could not sync task status. Please check your network.',
        });
        return false;
      }
    },
    [state.momDocuments, state.sessions, addToast, dispatch]
  );

  return (
    <AppContext.Provider
      value={{
        state,
        dispatch,
        addToast,
        isPrimaryMasterAdmin,
        isMasterAdmin,
        isPresident,
        isGeneralSecretary,
        isLeadAdmin,
        isCoLead,
        isMoMScribe,
        isMember,
        canManageSession,
        canDeleteSession,
        canCreateSession,
        canMarkAttendanceForDomain,
        canUploadMoM,
        canViewSession,
        canAddMemberToDomain,
        canEditMember,
        canDeleteMember,
        isLeadMember,
        isSelf,
        syncFromCloud,
        changeUserPassword,
        removeUserAccount,
        getApplicableMembersForSession,
        getSessionMoM,
        getMemberAttendancePercentage,
        getOverallAttendancePercentage,
        canUpdateActionItem,
        updateTaskStatus,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
