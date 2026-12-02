import { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Calendar,
  AlertTriangle,
  CheckSquare,
  ExternalLink,
  Download,
  Clock,
  MessageCircle,
  ChevronRight,
  CheckCircle2,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatDate, getLocalDateOffsetIso, getLocalTodayIso } from '../../lib/utils';
import { createGoogleCalendarUrl, downloadIcsFile } from '../../utils/calendarSync';
import LowAttendanceModal from '../attendance/LowAttendanceModal';

export default function NotificationsBell() {
  const navigate = useNavigate();
  const {
    state,
    canViewSession,
    getMemberAttendancePercentage,
    addToast,
  } = useApp();
  const user = state.auth.user;

  const [isOpen, setIsOpen] = useState(false);
  const [isLowAttendanceModalOpen, setIsLowAttendanceModalOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const todayIso = getLocalTodayIso();
  const tomorrowIso = getLocalDateOffsetIso(1);
  const weekEndIso = getLocalDateOffsetIso(7);
  const threshold = state.settings.low_attendance_threshold || 75;

  // Close popover on outside click
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  // 1. Upcoming Scheduled / In-Progress sessions within the next 7 days
  const upcomingReminders = useMemo(() => {
    return state.sessions
      .filter((s) => {
        const st = s.status.toLowerCase();
        const isActiveStatus = st === 'scheduled' || st === 'in progress' || st === 'upcoming';
        return isActiveStatus && s.date >= todayIso && s.date <= weekEndIso && canViewSession(s);
      })
      .sort((a, b) => a.date.localeCompare(b.date) || (a.start_time || '').localeCompare(b.start_time || ''));
  }, [state.sessions, todayIso, weekEndIso, canViewSession]);

  // 2. Low Attendance Alerts (personal for Member; vertical/club count for Admins/Leads)
  const linkedMember = useMemo(() => {
    if (!user) return null;
    return (
      state.members.find(
        (m) =>
          (m.username && m.username.toLowerCase() === user.username.toLowerCase()) ||
          (m.email && m.email.toLowerCase() === user.email.toLowerCase()) ||
          m.name.toLowerCase() === user.full_name.toLowerCase()
      ) || null
    );
  }, [state.members, user]);

  const personalLowAttendance = useMemo(() => {
    if (!linkedMember) return null;
    const pct = getMemberAttendancePercentage(linkedMember.id);
    if (pct !== null && pct < threshold) {
      return pct;
    }
    return null;
  }, [linkedMember, getMemberAttendancePercentage, threshold]);

  const canManageAlerts =
    user?.role === 'master_admin' ||
    user?.role === 'president' ||
    user?.role === 'general_secretary' ||
    user?.role === 'lead_admin' ||
    user?.role === 'co_lead';

  const scopedLowAttendanceCount = useMemo(() => {
    if (!canManageAlerts || !user) return 0;
    const isLeadScoped = user.role === 'lead_admin' || user.role === 'co_lead';
    return state.members
      .filter((m) => m.status === 'active' && (!isLeadScoped || m.department === user.domain))
      .filter((m) => {
        const pct = getMemberAttendancePercentage(m.id);
        return pct !== null && pct < threshold;
      }).length;
  }, [canManageAlerts, user, state.members, getMemberAttendancePercentage, threshold]);

  // 3. Pending / Overdue MoM Action Items assigned to user (or overdue in domain)
  const pendingTasksForUser = useMemo(() => {
    if (!user) return [];
    const uFull = (user.full_name || '').toLowerCase().trim();
    const uName = (user.username || '').toLowerCase().trim();
    const uFirst = uFull.split(/\s+/)[0] || '';

    const items: Array<{
      id: string;
      task: string;
      dueDate: string;
      sessionId: string;
      domain: string;
      isOverdue: boolean;
    }> = [];

    (state.momDocuments || []).forEach((mom) => {
      (mom.action_items || []).forEach((item) => {
        if (item.status === 'Completed') return;
        const assignee = (item.assigned_to_name || '').toLowerCase().trim();
        const isMine = Boolean(
          assignee &&
            ((uFull && assignee.includes(uFull)) ||
              (uName && assignee.includes(uName)) ||
              (uFirst.length >= 3 && assignee.split(/[\s,/&]+/).includes(uFirst)))
        );
        const isOverdue = Boolean(item.due_date && item.due_date < todayIso);
        const isLeadOverdue =
          canManageAlerts &&
          isOverdue &&
          (user.role === 'master_admin' ||
            user.role === 'president' ||
            user.role === 'general_secretary' ||
            mom.domain === user.domain);

        if (isMine || isLeadOverdue) {
          items.push({
            id: item.id,
            task: item.task,
            dueDate: item.due_date,
            sessionId: mom.session_id,
            domain: mom.domain || 'General',
            isOverdue,
          });
        }
      });
    });

    return items.sort((a, b) => (a.isOverdue === b.isOverdue ? 0 : a.isOverdue ? -1 : 1));
  }, [state.momDocuments, user, todayIso, canManageAlerts]);

  // Auto-toast once per login session if there is a meeting TODAY
  useEffect(() => {
    if (!user || upcomingReminders.length === 0) return;
    const todayMeetings = upcomingReminders.filter((s) => s.date === todayIso);
    if (todayMeetings.length === 0) return;

    const flagKey = `ecell_today_reminder_${user.username}_${todayIso}`;
    if (!sessionStorage.getItem(flagKey)) {
      sessionStorage.setItem(flagKey, 'shown');
      const first = todayMeetings[0];
      addToast({
        type: 'info',
        title: `Session Reminder Today (${first.start_time})`,
        message: `${first.name} (${first.domain}) at ${first.location || 'Campus'}.`,
      });
    }
  }, [user, upcomingReminders, todayIso, addToast]);

  const totalBadgeCount =
    upcomingReminders.length +
    (canManageAlerts ? (scopedLowAttendanceCount > 0 ? 1 : 0) : personalLowAttendance !== null ? 1 : 0) +
    (pendingTasksForUser.length > 0 ? 1 : 0);

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        title="Reminders, Low Attendance Alerts & Tasks"
        className="relative flex items-center justify-center p-2 rounded-xl bg-dark-bg border border-dark-border text-gray-300 hover:text-white hover:border-accent-primary/40 transition-all cursor-pointer"
        aria-label="Open notifications and reminders"
      >
        <Bell className={`h-4 w-4 ${totalBadgeCount > 0 ? 'text-amber-400' : 'text-gray-400'}`} />
        {totalBadgeCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-status-absent text-white text-[10px] font-bold flex items-center justify-center shadow">
            {totalBadgeCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-dark-card border border-dark-border rounded-2xl shadow-2xl z-50 overflow-hidden animate-scale-in">
          <div className="px-4 py-3 border-b border-dark-border bg-dark-bg/60 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-accent-light" />
              <span className="text-xs font-bold text-white uppercase tracking-wider">
                Alerts & Reminders
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-dark-hover cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="max-h-[75vh] overflow-y-auto divide-y divide-dark-border">
            {/* 1. Upcoming Meeting Reminders */}
            <div className="p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-blue-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Upcoming Meetings ({upcomingReminders.length})</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    navigate('/sessions');
                  }}
                  className="text-[11px] text-accent-light hover:underline cursor-pointer"
                >
                  View All
                </button>
              </div>

              {upcomingReminders.length === 0 ? (
                <p className="text-[11px] text-gray-500 py-1">
                  No meetings scheduled over the next 7 days.
                </p>
              ) : (
                <div className="space-y-2">
                  {upcomingReminders.slice(0, 4).map((sess) => {
                    const dayTag =
                      sess.date === todayIso
                        ? 'TODAY'
                        : sess.date === tomorrowIso
                        ? 'TOMORROW'
                        : formatDate(sess.date, 'MMM dd');

                    return (
                      <div
                        key={sess.id}
                        className="p-2.5 rounded-xl bg-dark-bg border border-dark-border hover:border-blue-500/40 transition-colors space-y-2"
                      >
                        <div
                          onClick={() => {
                            setIsOpen(false);
                            navigate(`/sessions/${sess.id}`);
                          }}
                          className="cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                                sess.date === todayIso
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                  : 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                              }`}
                            >
                              {dayTag} · {sess.start_time}
                            </span>
                            <span className="text-[10px] text-gray-500 truncate">
                              {sess.domain}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-white mt-1 line-clamp-1">
                            {sess.name}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 pt-1 border-t border-dark-border/60">
                          <button
                            type="button"
                            onClick={() => window.open(createGoogleCalendarUrl(sess), '_blank')}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-dark-card hover:bg-dark-hover border border-dark-border text-[10px] text-blue-300 font-medium cursor-pointer"
                          >
                            <ExternalLink className="h-2.5 w-2.5" />
                            <span>Google Cal</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadIcsFile(sess)}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-dark-card hover:bg-dark-hover border border-dark-border text-[10px] text-emerald-300 font-medium cursor-pointer"
                          >
                            <Download className="h-2.5 w-2.5" />
                            <span>.ics Invite</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Low Attendance Alerts */}
            <div className="p-3.5 space-y-2">
              <span className="text-[11px] font-bold text-status-late uppercase tracking-wider flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Attendance Threshold Alerts (&lt; {threshold}%)</span>
              </span>

              {canManageAlerts ? (
                scopedLowAttendanceCount > 0 ? (
                  <div className="p-3 rounded-xl bg-status-absent/10 border border-status-absent/30 space-y-2">
                    <p className="text-xs text-gray-200">
                      <strong className="text-status-absent">{scopedLowAttendanceCount} active member(s)</strong>{' '}
                      {user?.role === 'lead_admin' || user?.role === 'co_lead'
                        ? `in ${user.domain} are`
                        : 'are'}{' '}
                      currently below the {threshold}% attendance requirement.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        setIsLowAttendanceModalOpen(true);
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs cursor-pointer transition-colors"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>Send WhatsApp / Email Notices</span>
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-status-success flex items-center gap-1.5 py-1">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>All monitored members meet the {threshold}% requirement.</span>
                  </p>
                )
              ) : personalLowAttendance !== null ? (
                <div
                  onClick={() => {
                    setIsOpen(false);
                    navigate('/my-domain');
                  }}
                  className="p-3 rounded-xl bg-status-absent/10 border border-status-absent/30 cursor-pointer hover:border-status-absent/60 transition-colors"
                >
                  <p className="text-xs font-semibold text-status-absent">
                    Personal Attendance Warning: {personalLowAttendance}%
                  </p>
                  <p className="text-[11px] text-gray-300 mt-1">
                    Your attendance is below the {threshold}% requirement. Attend upcoming sessions to stay eligible for certificates & LORs.
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-status-success flex items-center gap-1.5 py-1">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Your attendance meets the {threshold}% club standard.</span>
                </p>
              )}
            </div>

            {/* 3. Pending / Overdue Action Items */}
            <div className="p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-accent-light uppercase tracking-wider flex items-center gap-1.5">
                  <CheckSquare className="h-3.5 w-3.5" />
                  <span>Action Items ({pendingTasksForUser.length})</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    navigate('/tasks');
                  }}
                  className="text-[11px] text-accent-light hover:underline cursor-pointer flex items-center gap-0.5"
                >
                  <span>Task Board</span>
                  <ChevronRight className="h-3 w-3" />
                </button>
              </div>

              {pendingTasksForUser.length === 0 ? (
                <p className="text-[11px] text-gray-500 py-1">
                  No pending or overdue MoM action items assigned to you.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {pendingTasksForUser.slice(0, 4).map((t) => (
                    <button
                      key={`${t.sessionId}-${t.id}`}
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        navigate('/tasks');
                      }}
                      className="w-full text-left p-2.5 rounded-xl bg-dark-bg border border-dark-border hover:border-accent-primary/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-white line-clamp-1">
                          {t.task}
                        </span>
                        {t.isOverdue && (
                          <span className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded bg-status-absent/20 text-status-absent">
                            OVERDUE
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-gray-400 flex items-center gap-1.5 mt-1">
                        <Clock className="h-2.5 w-2.5" />
                        <span>Due: {t.dueDate || 'TBD'}</span>
                        <span>•</span>
                        <span className="truncate">{t.domain}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Low Attendance Notice Dispatcher */}
      <LowAttendanceModal
        isOpen={isLowAttendanceModalOpen}
        onClose={() => setIsLowAttendanceModalOpen(false)}
        defaultDomain={
          user?.role === 'lead_admin' || user?.role === 'co_lead' ? user.domain : 'ALL'
        }
      />
    </div>
  );
}
