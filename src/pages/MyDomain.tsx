import { useMemo, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  XCircle,
  Clock,
  FileText,
  Download,
  ChevronRight,
  TrendingUp,
  AlertTriangle,
  ExternalLink,
  CheckSquare,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatDate, getStatusBgColor, getStatusLabel, getLocalTodayIso } from '../lib/utils';
import { createGoogleCalendarUrl, downloadIcsFile } from '../utils/calendarSync';

export default function MyDomain() {
  const navigate = useNavigate();
  const {
    state,
    getMemberAttendancePercentage,
    updateTaskStatus,
    canUpdateActionItem,
  } = useApp();
  const { user } = state.auth;
  const userDomain = user?.domain || 'Event Production & Curation';
  const threshold = state.settings.low_attendance_threshold || 75;
  const todayIso = getLocalTodayIso();
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);

  // Find linked member profile strictly by username, email, or exact name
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

  // Sessions relevant to user's domain: their domain OR All Domains
  const relevantSessions = useMemo(() => {
    return state.sessions
      .filter(
        (s) =>
          s.domain === userDomain ||
          s.domain === 'All Domains' ||
          s.domain === 'General E-Cell / Core Committee' ||
          (user?.role !== 'member' && s.domain === 'Core Leads')
      )
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [state.sessions, userDomain, user?.role]);

  const upcomingSessions = useMemo(
    () =>
      relevantSessions
        .filter((s) => {
          const st = s.status.toLowerCase();
          return (
            (st === 'scheduled' || st === 'upcoming' || st === 'in progress') &&
            s.date >= todayIso
          );
        })
        .sort((a, b) => a.date.localeCompare(b.date)),
    [relevantSessions, todayIso]
  );
  const completedSessions = useMemo(
    () => relevantSessions.filter((s) => s.status === 'Completed'),
    [relevantSessions]
  );

  // User's attendance records for relevant sessions
  const userAttendanceRecords = useMemo(() => {
    if (!linkedMember) return [];
    return state.records.filter((r) => r.member_id === linkedMember.id);
  }, [state.records, linkedMember]);

  const userAttendanceMap = useMemo(() => {
    return new Map(userAttendanceRecords.map((r) => [r.session_id, r]));
  }, [userAttendanceRecords]);

  // Attendance Rate calculation (matches overall system percentage excluding excused & unmarked)
  const personalAttendanceStats = useMemo(() => {
    const totalMeetingsHeld = completedSessions.length;
    const applicable = userAttendanceRecords.filter(
      (r) => r.status !== 'excused' && r.status !== 'unmarked'
    );
    const attended = applicable.filter(
      (r) => r.status === 'present' || r.status === 'late'
    ).length;
    const missed = applicable.filter((r) => r.status === 'absent').length;

    const linkedPct = linkedMember ? getMemberAttendancePercentage(linkedMember.id) : null;
    const pct =
      linkedPct !== null
        ? linkedPct
        : totalMeetingsHeld > 0
        ? Math.round((attended / totalMeetingsHeld) * 100)
        : null;

    return {
      totalMeetingsHeld,
      attended,
      missed,
      applicableCount: applicable.length,
      pct,
    };
  }, [completedSessions.length, userAttendanceRecords, linkedMember, getMemberAttendancePercentage]);

  // Action items assigned to this member from MoMs
  const myAssignedTasks = useMemo(() => {
    if (!user) return [];
    const sessionMap = new Map(state.sessions.map((s) => [s.id, s]));
    const uFull = (user.full_name || '').toLowerCase().trim();
    const uName = (user.username || '').toLowerCase().trim();
    const uFirst = uFull.split(/\s+/)[0] || '';

    const tasks: Array<{
      id: string;
      task: string;
      assigned_to_name: string;
      due_date: string;
      status: 'Pending' | 'In Progress' | 'Completed';
      sessionId: string;
      sessionName: string;
      domain: string;
      isOverdue: boolean;
      canUpdate: boolean;
    }> = [];

    (state.momDocuments || []).forEach((mom) => {
      const sess = sessionMap.get(mom.session_id);
      (mom.action_items || []).forEach((item) => {
        const assignee = (item.assigned_to_name || '').toLowerCase().trim();
        const isAssignedToMe = Boolean(
          assignee &&
            ((uFull && assignee.includes(uFull)) ||
              (uFull && uFull.includes(assignee) && assignee.length >= 4) ||
              (uName && assignee.includes(uName)) ||
              (uFirst.length >= 3 && assignee.split(/[\s,/&]+/).includes(uFirst)))
        );

        if (isAssignedToMe) {
          const isOverdue =
            item.status !== 'Completed' && Boolean(item.due_date && item.due_date < todayIso);
          tasks.push({
            ...item,
            sessionId: mom.session_id,
            sessionName: sess?.name || mom.document_name || 'Meeting',
            domain: mom.domain || sess?.domain || userDomain,
            isOverdue,
            canUpdate: canUpdateActionItem(item, sess),
          });
        }
      });
    });

    return tasks.sort((a, b) => {
      if (a.status === 'Completed' && b.status !== 'Completed') return 1;
      if (a.status !== 'Completed' && b.status === 'Completed') return -1;
      return (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31');
    });
  }, [state.momDocuments, state.sessions, user, todayIso, userDomain, canUpdateActionItem]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-dark-card border border-dark-border rounded-2xl p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-accent-primary/10 text-accent-light border border-accent-primary/20">
              {userDomain}
            </span>
            <span className="text-xs text-gray-400">AY 2026–27 Vertical Roster</span>
          </div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">My Domain Workspace</h1>
          <p className="text-sm text-gray-400 mt-1">
            Track scheduled domain sessions, verify personal attendance, and access official Minutes of Meeting
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="p-3 bg-dark-bg rounded-xl border border-dark-border text-right">
            <span className="text-[11px] text-gray-400 block uppercase font-semibold">
              Personal Attendance
            </span>
            <span
              className={`text-2xl font-black ${
                personalAttendanceStats.pct === null
                  ? 'text-gray-300'
                  : personalAttendanceStats.pct >= threshold
                  ? 'text-status-success'
                  : personalAttendanceStats.pct >= 50
                  ? 'text-status-late'
                  : 'text-status-absent'
              }`}
            >
              {personalAttendanceStats.pct !== null ? `${personalAttendanceStats.pct}%` : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Low Attendance Personal Warning Banner */}
      {personalAttendanceStats.applicableCount > 0 &&
        personalAttendanceStats.pct !== null &&
        personalAttendanceStats.pct < threshold && (
          <div className="p-4 rounded-xl bg-status-absent/10 border border-status-absent/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-status-absent flex-shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-status-absent">
                  Low Attendance Warning ({personalAttendanceStats.pct}% — Below {threshold}% Required)
                </h3>
                <p className="text-xs text-gray-300 mt-0.5">
                  You have attended {personalAttendanceStats.attended} of {personalAttendanceStats.applicableCount}{' '}
                  recorded sessions. Maintain at least {threshold}% attendance to remain eligible for official
                  certificates and Letters of Recommendation (LORs).
                </p>
              </div>
            </div>
            <Link
              to="/attendance/history"
              className="px-3.5 py-2 rounded-lg bg-status-absent/20 hover:bg-status-absent/30 border border-status-absent/40 text-xs font-semibold text-red-200 whitespace-nowrap self-end sm:self-auto"
            >
              Inspect History
            </Link>
          </div>
        )}

      {/* 4 Attendance & Domain Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-dark-card border border-dark-border rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-gray-400 font-semibold uppercase">Meetings Conducted</span>
            <Calendar className="h-5 w-5 text-blue-400" />
          </div>
          <div className="text-3xl font-extrabold text-white mt-3">{personalAttendanceStats.totalMeetingsHeld}</div>
          <p className="text-xs text-gray-500 mt-1">Total held for {userDomain}</p>
        </div>

        <div className="bg-dark-card border border-status-success/30 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-status-success font-semibold uppercase">Present (Attended)</span>
            <CheckCircle2 className="h-5 w-5 text-status-success" />
          </div>
          <div className="text-3xl font-extrabold text-status-success mt-3">
            {personalAttendanceStats.attended}
          </div>
          <p className="text-xs text-gray-500 mt-1">Sessions attended</p>
        </div>

        <div className="bg-dark-card border border-status-absent/30 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-status-absent font-semibold uppercase">Absent (Missed)</span>
            <XCircle className="h-5 w-5 text-status-absent" />
          </div>
          <div className="text-3xl font-extrabold text-status-absent mt-3">
            {personalAttendanceStats.missed}
          </div>
          <p className="text-xs text-gray-500 mt-1">Sessions missed</p>
        </div>

        <div className="bg-dark-card border border-accent-primary/40 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-accent-light font-semibold uppercase">Attendance Rate</span>
            <TrendingUp className="h-5 w-5 text-accent-light" />
          </div>
          <div
            className={`text-3xl font-extrabold mt-3 ${
              personalAttendanceStats.pct === null
                ? 'text-gray-300'
                : personalAttendanceStats.pct >= threshold
                ? 'text-status-success'
                : personalAttendanceStats.pct >= 50
                ? 'text-status-late'
                : 'text-status-absent'
            }`}
          >
            {personalAttendanceStats.pct !== null ? `${personalAttendanceStats.pct}%` : '—'}
          </div>
          <p className="text-xs text-gray-500 mt-1">
            {personalAttendanceStats.pct === null
              ? 'No attendance marked yet'
              : personalAttendanceStats.pct >= threshold
              ? `Above ${threshold}% required`
              : `Below ${threshold}% threshold`}
          </p>
        </div>
      </div>

      {/* ─── MY ASSIGNED ACTION ITEMS ─────────────────────────────────────────── */}
      <div className="bg-dark-card border border-dark-border rounded-xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <CheckSquare className="h-4 w-4 text-accent-light" />
            <span>My Assigned Action Items ({myAssignedTasks.length})</span>
          </h2>
          <Link
            to="/tasks"
            className="text-xs text-accent-light hover:underline font-semibold flex items-center gap-1"
          >
            <span>Open Task Board</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {myAssignedTasks.length === 0 ? (
          <p className="text-xs text-gray-500 p-4 bg-dark-bg rounded-lg border border-dark-border text-center">
            No MoM action items are currently assigned to you.
          </p>
        ) : (
          <div className="space-y-2">
            {myAssignedTasks.map((t) => (
              <div
                key={`${t.sessionId}-${t.id}`}
                className="p-3 bg-dark-bg rounded-xl border border-dark-border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-white">{t.task}</span>
                    {t.isOverdue && (
                      <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-status-absent/20 text-status-absent border border-status-absent/30">
                        Overdue
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-gray-400 mt-0.5 flex items-center gap-2 flex-wrap">
                    <Link
                      to={`/sessions/${t.sessionId}`}
                      className="text-accent-light hover:underline"
                    >
                      {t.sessionName}
                    </Link>
                    <span>•</span>
                    <span className="font-mono">Due: {t.due_date || 'TBD'}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-auto flex-shrink-0">
                  <select
                    value={t.status}
                    disabled={updatingTaskId === t.id || !t.canUpdate}
                    onChange={async (e) => {
                      try {
                        setUpdatingTaskId(t.id);
                        await updateTaskStatus(
                          t.sessionId,
                          t.id,
                          e.target.value as 'Pending' | 'In Progress' | 'Completed'
                        );
                      } finally {
                        setUpdatingTaskId(null);
                      }
                    }}
                    className={`text-xs px-2.5 py-1 rounded-lg font-bold border cursor-pointer focus:outline-none transition-colors ${
                      t.status === 'Completed'
                        ? 'bg-status-success/20 text-status-success border-status-success/40'
                        : t.status === 'In Progress'
                        ? 'bg-blue-500/20 text-blue-400 border-blue-500/40'
                        : 'bg-amber-500/20 text-status-late border-amber-500/40'
                    }`}
                  >
                    <option value="Pending" className="bg-dark-card text-status-late">To Do (Pending)</option>
                    <option value="In Progress" className="bg-dark-card text-blue-400">In Progress</option>
                    <option value="Completed" className="bg-dark-card text-status-success">Completed</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ─── UPCOMING SESSIONS ──────────────────────────────────────────────────── */}
      <div className="bg-dark-card border border-dark-border rounded-xl p-5 shadow-sm space-y-4">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
          <Clock className="h-4 w-4 text-blue-400" />
          <span>Upcoming Sessions for {userDomain}</span>
        </h2>

        {upcomingSessions.length === 0 ? (
          <p className="text-xs text-gray-500 p-4 bg-dark-bg rounded-lg border border-dark-border text-center">
            No upcoming sessions scheduled for your domain at this moment.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {upcomingSessions.map((session) => (
              <div
                key={session.id}
                onClick={() => navigate(`/sessions/${session.id}`)}
                className="p-4 bg-dark-bg border border-dark-border hover:border-accent-primary/60 rounded-xl transition-all cursor-pointer flex flex-col justify-between group"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-accent-primary/10 text-accent-light">
                      {session.domain}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-blue-500/15 text-blue-400">
                      SCHEDULED
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-white group-hover:text-accent-light transition-colors">
                    {session.name}
                  </h3>
                  <p className="text-xs text-gray-400 mt-1">
                    {formatDate(session.date)} · {session.start_time} - {session.end_time} · {session.location}
                  </p>
                </div>

                <div className="mt-3 pt-3 border-t border-dark-border flex items-center justify-between text-xs text-gray-500 gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        window.open(createGoogleCalendarUrl(session), '_blank');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-dark-card hover:bg-dark-hover border border-dark-border text-[11px] text-blue-300 transition-colors cursor-pointer"
                      title="Add to Google Calendar"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>Google Cal</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        downloadIcsFile(session);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-dark-card hover:bg-dark-hover border border-dark-border text-[11px] text-emerald-300 transition-colors cursor-pointer"
                      title="Download Calendar Invite (.ics)"
                    >
                      <Download className="h-3 w-3" />
                      <span>.ics Invite</span>
                    </button>
                  </div>
                  <span className="text-accent-light font-semibold flex items-center gap-1 group-hover:underline">
                    <span>View Agenda</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ─── COMPLETED MEETINGS & ATTENDANCE STATUS ROSTER ───────────────────────── */}
      <div className="bg-dark-card border border-dark-border rounded-xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-dark-border flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-status-success" />
              <span>Completed Meeting History & MoM</span>
            </h2>
            <p className="text-xs text-gray-400">
              Verify your attendance record and read the executive meeting minutes
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-dark-bg text-gray-400 uppercase tracking-wider border-b border-dark-border">
              <tr>
                <th className="p-3.5">Date</th>
                <th className="p-3.5">Session Name</th>
                <th className="p-3.5">Scope</th>
                <th className="p-3.5">Your Attendance</th>
                <th className="p-3.5">Minutes of Meeting</th>
                <th className="p-3.5 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-border">
              {completedSessions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-gray-500">
                    No completed sessions recorded yet.
                  </td>
                </tr>
              ) : (
                completedSessions.map((s) => {
                  const rec = userAttendanceMap.get(s.id);
                  const mom = state.momDocuments.find((m) => m.session_id === s.id);

                  return (
                    <tr
                      key={s.id}
                      onClick={() => navigate(`/sessions/${s.id}`)}
                      className="hover:bg-dark-hover/40 cursor-pointer transition-colors"
                    >
                      <td className="p-3.5 whitespace-nowrap text-gray-300">
                        {formatDate(s.date)}
                      </td>
                      <td className="p-3.5 font-bold text-white">
                        <div>{s.name}</div>
                        <div className="text-[10px] text-gray-500">{s.location}</div>
                      </td>
                      <td className="p-3.5 text-gray-400">
                        <span className="px-2 py-0.5 rounded-md bg-dark-bg border border-dark-border">
                          {s.domain}
                        </span>
                      </td>
                      <td className="p-3.5">
                        {rec ? (
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${getStatusBgColor(
                              rec.status
                            )}`}
                          >
                            {getStatusLabel(rec.status)}
                          </span>
                        ) : (
                          <span className="text-gray-500">Not Applicable</span>
                        )}
                      </td>
                      <td className="p-3.5">
                        {mom ? (
                          <div className="flex items-center gap-1.5 text-accent-light font-semibold">
                            <FileText className="h-3.5 w-3.5" />
                            <span className="truncate max-w-[140px]">{mom.document_name}</span>
                          </div>
                        ) : (
                          <span className="text-status-late text-[11px] font-medium">Pending</span>
                        )}
                      </td>
                      <td className="p-3.5 text-right">
                        <span className="inline-flex items-center text-accent-light font-semibold">
                          <span>Inspect</span>
                          <ChevronRight className="h-3.5 w-3.5 ml-1" />
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
