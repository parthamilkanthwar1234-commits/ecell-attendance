import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckSquare,
  Clock,
  AlertCircle,
  CheckCircle2,
  Search,
  User,
  ArrowRight,
  ExternalLink,
  ChevronRight,
  Columns3,
  List as ListIcon,
  Sparkles,
  Lock,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ActionItem, AttendanceSession } from '../types';
import { getLocalDateOffsetIso, getLocalTodayIso } from '../lib/utils';

interface FlattenedTask extends ActionItem {
  sessionId: string;
  sessionName: string;
  sessionDate: string;
  sessionObj?: AttendanceSession;
  domain: string;
  isOverdue: boolean;
  isDueSoon: boolean;
  canUpdate: boolean;
}

export default function TasksBoard() {
  const { state, updateTaskStatus, canUpdateActionItem } = useApp();
  const user = state.auth.user;

  // View mode: 'kanban' | 'table'
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDomain, setSelectedDomain] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [myTasksOnly, setMyTasksOnly] = useState<boolean>(false);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);

  // Flatten and enrich all action items from all MoMs
  const allTasks: FlattenedTask[] = useMemo(() => {
    const today = getLocalTodayIso();
    const threeDaysFromNow = getLocalDateOffsetIso(3);

    const sessionMap = new Map(state.sessions.map((s) => [s.id, s]));
    const list: FlattenedTask[] = [];

    (state.momDocuments || []).forEach((mom) => {
      const sess = sessionMap.get(mom.session_id);
      const items = mom.action_items || [];

      items.forEach((item) => {
        const isCompleted = item.status === 'Completed';
        const isOverdue = !isCompleted && Boolean(item.due_date && item.due_date < today);
        const isDueSoon =
          !isCompleted &&
          !isOverdue &&
          Boolean(item.due_date && item.due_date <= threeDaysFromNow);

        list.push({
          ...item,
          sessionId: mom.session_id,
          sessionName: sess?.name || mom.document_name || 'Meeting',
          sessionDate: sess?.date || mom.date || '',
          sessionObj: sess,
          domain: mom.domain || sess?.domain || 'General',
          isOverdue,
          isDueSoon,
          canUpdate: canUpdateActionItem(item, sess),
        });
      });
    });

    // Sort: incomplete overdue first, then due soon / chronological due date, completed last
    return list.sort((a, b) => {
      if (a.status === 'Completed' && b.status !== 'Completed') return 1;
      if (a.status !== 'Completed' && b.status === 'Completed') return -1;
      if (a.isOverdue && !b.isOverdue) return -1;
      if (!a.isOverdue && b.isOverdue) return 1;
      return (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31');
    });
  }, [state.momDocuments, state.sessions, canUpdateActionItem]);

  // Dynamic domain list covering configured domains + any domain from existing tasks
  const availableDomains = useMemo(() => {
    const set = new Set<string>(
      (state.settings.departments || []).filter((d) => d !== 'Unassigned')
    );
    allTasks.forEach((t) => {
      if (t.domain) set.add(t.domain);
    });
    return Array.from(set);
  }, [state.settings.departments, allTasks]);

  // Filter tasks
  const filteredTasks = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    const currentUserName = (user?.full_name || '').toLowerCase().trim();
    const currentUsername = (user?.username || '').toLowerCase().trim();
    const firstName = currentUserName.split(/\s+/)[0] || '';

    return allTasks.filter((t) => {
      if (selectedDomain !== 'ALL' && t.domain !== selectedDomain) return false;
      if (selectedStatus !== 'ALL' && t.status !== selectedStatus) return false;

      if (myTasksOnly) {
        const assignee = (t.assigned_to_name || '').toLowerCase().trim();
        const matchesMe = Boolean(
          assignee &&
            ((currentUserName && assignee.includes(currentUserName)) ||
              (currentUsername && assignee.includes(currentUsername)) ||
              (firstName.length >= 3 && assignee.split(/[\s,/&]+/).includes(firstName)))
        );
        if (!matchesMe) return false;
      }

      if (query) {
        const inTask = t.task.toLowerCase().includes(query);
        const inAssignee = (t.assigned_to_name || '').toLowerCase().includes(query);
        const inSession = t.sessionName.toLowerCase().includes(query);
        const inDomain = t.domain.toLowerCase().includes(query);
        if (!inTask && !inAssignee && !inSession && !inDomain) return false;
      }

      return true;
    });
  }, [allTasks, searchQuery, selectedDomain, selectedStatus, myTasksOnly, user]);

  // Metrics
  const metrics = useMemo(() => {
    const total = allTasks.length;
    const completed = allTasks.filter((t) => t.status === 'Completed').length;
    const inProgress = allTasks.filter((t) => t.status === 'In Progress').length;
    const pending = allTasks.filter((t) => t.status === 'Pending').length;
    const overdue = allTasks.filter((t) => t.isOverdue).length;
    const completionPct = total > 0 ? Math.round((completed / total) * 100) : 0;

    return { total, completed, inProgress, pending, overdue, completionPct };
  }, [allTasks]);

  const handleStatusChange = async (
    sessionId: string,
    taskId: string,
    newStatus: 'Pending' | 'In Progress' | 'Completed'
  ) => {
    try {
      setUpdatingTaskId(taskId);
      await updateTaskStatus(sessionId, taskId, newStatus);
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const getStatusBadgeClass = (status: string) => {
    switch (status) {
      case 'Completed':
        return 'bg-status-success/15 text-status-success border-status-success/30';
      case 'In Progress':
        return 'bg-blue-500/15 text-blue-400 border-blue-500/30';
      default:
        return 'bg-amber-500/15 text-status-late border-amber-500/30';
    }
  };

  return (
    <div className="space-y-6">
      {/* ─── Header ─── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2">
            <CheckSquare className="h-6 w-6 text-accent-light" />
            <span>Action Items & Task Board</span>
          </h1>
          <p className="text-xs sm:text-sm text-gray-400 mt-1">
            Track commitments, assignments, and deliverables recorded across official E-Cell meeting minutes (MoMs).
          </p>
        </div>

        {/* View Mode Switch */}
        <div className="flex items-center gap-1.5 p-1 bg-dark-card border border-dark-border rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('kanban')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
              viewMode === 'kanban'
                ? 'bg-accent-primary text-white shadow-sm'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <Columns3 className="h-3.5 w-3.5" />
            <span>Kanban Board</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
              viewMode === 'table'
                ? 'bg-accent-primary text-white shadow-sm'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            <ListIcon className="h-3.5 w-3.5" />
            <span>Table View</span>
          </button>
        </div>
      </div>

      {/* ─── Top Metrics Bar ─── */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="p-4 bg-dark-card border border-dark-border rounded-xl">
          <span className="text-xs text-gray-400 block font-medium">Total Action Items</span>
          <span className="text-2xl font-bold text-white mt-1 block">{metrics.total}</span>
        </div>

        <div className="p-4 bg-dark-card border border-amber-500/30 rounded-xl">
          <div className="flex items-center justify-between">
            <span className="text-xs text-status-late font-medium">To Do (Pending)</span>
            <Clock className="h-4 w-4 text-status-late" />
          </div>
          <span className="text-2xl font-bold text-status-late mt-1 block">{metrics.pending}</span>
        </div>

        <div className="p-4 bg-dark-card border border-blue-500/30 rounded-xl">
          <div className="flex items-center justify-between">
            <span className="text-xs text-blue-400 font-medium">In Progress</span>
            <Sparkles className="h-4 w-4 text-blue-400" />
          </div>
          <span className="text-2xl font-bold text-blue-400 mt-1 block">{metrics.inProgress}</span>
        </div>

        <div className="p-4 bg-dark-card border border-status-success/30 rounded-xl">
          <div className="flex items-center justify-between">
            <span className="text-xs text-status-success font-medium">Completed</span>
            <CheckCircle2 className="h-4 w-4 text-status-success" />
          </div>
          <span className="text-2xl font-bold text-status-success mt-1 block">{metrics.completed}</span>
        </div>

        <div className="p-4 bg-dark-card border border-accent-primary/40 rounded-xl col-span-2 sm:col-span-1">
          <span className="text-xs text-accent-light block font-medium">Completion Rate</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold text-accent-light">{metrics.completionPct}%</span>
            {metrics.overdue > 0 && (
              <span className="text-[11px] font-bold text-status-absent">
                ({metrics.overdue} Overdue)
              </span>
            )}
          </div>
          <div className="w-full bg-dark-bg h-1.5 rounded-full mt-2 overflow-hidden border border-dark-border">
            <div
              className="bg-accent-primary h-full transition-all duration-500"
              style={{ width: `${metrics.completionPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* ─── Filters & Search Toolbar ─── */}
      <div className="p-4 bg-dark-card border border-dark-border rounded-xl space-y-3 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Search Input */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Search tasks, assignees, meetings..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-dark-bg border border-dark-border rounded-lg text-xs text-white placeholder-gray-500 focus:outline-none focus:border-accent-primary transition-colors"
            />
          </div>

          {/* Domain Filter */}
          <div>
            <select
              value={selectedDomain}
              onChange={(e) => setSelectedDomain(e.target.value)}
              className="w-full px-3 py-2 bg-dark-bg border border-dark-border rounded-lg text-xs text-white focus:outline-none focus:border-accent-primary transition-colors cursor-pointer"
            >
              <option value="ALL">All Domains ({availableDomains.length})</option>
              {availableDomains.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full px-3 py-2 bg-dark-bg border border-dark-border rounded-lg text-xs text-white focus:outline-none focus:border-accent-primary transition-colors cursor-pointer"
            >
              <option value="ALL">All Statuses</option>
              <option value="Pending">To Do / Pending</option>
              <option value="In Progress">In Progress</option>
              <option value="Completed">Completed</option>
            </select>
          </div>

          {/* My Tasks Quick Toggle */}
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => setMyTasksOnly((prev) => !prev)}
              className={`w-full py-2 px-3 rounded-lg text-xs font-semibold border flex items-center justify-center gap-2 transition-all cursor-pointer ${
                myTasksOnly
                  ? 'bg-indigo-600/25 border-indigo-500/50 text-indigo-300'
                  : 'bg-dark-bg border-dark-border text-gray-400 hover:text-white'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              <span>{myTasksOnly ? 'Showing My Assigned Tasks' : 'Filter: Assigned to Me'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* ─── Main Content Views ─── */}
      {filteredTasks.length === 0 ? (
        <div className="p-12 text-center bg-dark-card border border-dark-border rounded-xl">
          <CheckSquare className="h-10 w-10 text-gray-600 mx-auto mb-3" />
          <h3 className="text-base font-bold text-white">No Action Items Found</h3>
          <p className="text-xs text-gray-400 mt-1 max-w-md mx-auto">
            {allTasks.length === 0
              ? 'No meeting action items have been recorded in Minutes of Meeting yet. Open a meeting session to create or edit MoMs with action items.'
              : 'No action items match your current filter or search criteria.'}
          </p>
          <div className="mt-4">
            <Link
              to="/sessions"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-accent-primary hover:bg-blue-600 text-white rounded-lg text-xs font-semibold transition-colors shadow-sm"
            >
              <span>View Meetings & Events</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      ) : viewMode === 'kanban' ? (
        /* ════════════ KANBAN BOARD VIEW ════════════ */
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-start">
          {/* Column 1: Pending */}
          <div className="bg-dark-card/90 border border-dark-border rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-dark-border">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-status-late" />
                <h3 className="font-bold text-xs uppercase tracking-wider text-white">To Do (Pending)</h3>
              </div>
              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-dark-bg text-status-late border border-amber-500/30">
                {filteredTasks.filter((t) => t.status === 'Pending').length}
              </span>
            </div>

            <div className="space-y-3 max-h-[calc(100vh-320px)] overflow-y-auto pr-1">
              {filteredTasks
                .filter((t) => t.status === 'Pending')
                .map((task) => (
                  <KanbanTaskCard
                    key={`${task.sessionId}-${task.id}`}
                    task={task}
                    isUpdating={updatingTaskId === task.id}
                    onStatusChange={handleStatusChange}
                  />
                ))}
            </div>
          </div>

          {/* Column 2: In Progress */}
          <div className="bg-dark-card/90 border border-dark-border rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-dark-border">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-400" />
                <h3 className="font-bold text-xs uppercase tracking-wider text-white">In Progress</h3>
              </div>
              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-dark-bg text-blue-400 border border-blue-500/30">
                {filteredTasks.filter((t) => t.status === 'In Progress').length}
              </span>
            </div>

            <div className="space-y-3 max-h-[calc(100vh-320px)] overflow-y-auto pr-1">
              {filteredTasks
                .filter((t) => t.status === 'In Progress')
                .map((task) => (
                  <KanbanTaskCard
                    key={`${task.sessionId}-${task.id}`}
                    task={task}
                    isUpdating={updatingTaskId === task.id}
                    onStatusChange={handleStatusChange}
                  />
                ))}
            </div>
          </div>

          {/* Column 3: Completed */}
          <div className="bg-dark-card/90 border border-dark-border rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-dark-border">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-status-success" />
                <h3 className="font-bold text-xs uppercase tracking-wider text-white">Completed</h3>
              </div>
              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-dark-bg text-status-success border border-status-success/30">
                {filteredTasks.filter((t) => t.status === 'Completed').length}
              </span>
            </div>

            <div className="space-y-3 max-h-[calc(100vh-320px)] overflow-y-auto pr-1">
              {filteredTasks
                .filter((t) => t.status === 'Completed')
                .map((task) => (
                  <KanbanTaskCard
                    key={`${task.sessionId}-${task.id}`}
                    task={task}
                    isUpdating={updatingTaskId === task.id}
                    onStatusChange={handleStatusChange}
                  />
                ))}
            </div>
          </div>
        </div>
      ) : (
        /* ════════════ TABLE VIEW ════════════ */
        <div className="bg-dark-card border border-dark-border rounded-xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-dark-bg text-gray-400 uppercase tracking-wider border-b border-dark-border">
                <tr>
                  <th className="p-3.5 w-12 text-center">#</th>
                  <th className="p-3.5">Task Description</th>
                  <th className="p-3.5">Assigned To</th>
                  <th className="p-3.5">Meeting / Domain</th>
                  <th className="p-3.5">Deadline</th>
                  <th className="p-3.5 text-center">Status</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-border">
                {filteredTasks.map((task, idx) => (
                  <tr key={`${task.sessionId}-${task.id}`} className="hover:bg-dark-hover/40 transition-colors">
                    <td className="p-3.5 text-center text-gray-500 font-medium">{idx + 1}</td>
                    <td className="p-3.5">
                      <div className="font-semibold text-white leading-snug">{task.task}</div>
                      {task.isOverdue ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-status-absent mt-0.5">
                          <AlertCircle className="h-3 w-3" />
                          <span>Overdue</span>
                        </span>
                      ) : task.isDueSoon ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-status-late mt-0.5">
                          <Clock className="h-3 w-3" />
                          <span>Due Soon</span>
                        </span>
                      ) : null}
                    </td>
                    <td className="p-3.5">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-accent-primary/20 text-accent-light flex items-center justify-center font-bold text-[10px]">
                          {task.assigned_to_name ? task.assigned_to_name.charAt(0) : '?'}
                        </div>
                        <span className="font-medium text-gray-200">
                          {task.assigned_to_name || 'Unassigned'}
                        </span>
                      </div>
                    </td>
                    <td className="p-3.5">
                      <div className="text-gray-300 font-medium">{task.sessionName}</div>
                      <div className="text-[10px] text-gray-500">{task.domain}</div>
                    </td>
                    <td className="p-3.5 font-mono text-gray-300">
                      <span
                        className={
                          task.isOverdue
                            ? 'text-status-absent font-bold'
                            : task.isDueSoon
                            ? 'text-status-late font-semibold'
                            : 'text-gray-300'
                        }
                      >
                        {task.due_date || 'No deadline'}
                      </span>
                    </td>
                    <td className="p-3.5 text-center">
                      {task.canUpdate ? (
                        <select
                          value={task.status}
                          disabled={updatingTaskId === task.id}
                          onChange={(e) =>
                            handleStatusChange(
                              task.sessionId,
                              task.id,
                              e.target.value as 'Pending' | 'In Progress' | 'Completed'
                            )
                          }
                          className={`text-[11px] font-bold px-2 py-1 rounded-lg border cursor-pointer focus:outline-none transition-colors ${getStatusBadgeClass(
                            task.status
                          )}`}
                        >
                          <option value="Pending" className="bg-dark-card text-status-late">To Do (Pending)</option>
                          <option value="In Progress" className="bg-dark-card text-blue-400">In Progress</option>
                          <option value="Completed" className="bg-dark-card text-status-success">Completed</option>
                        </select>
                      ) : (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg border ${getStatusBadgeClass(
                            task.status
                          )}`}
                          title="Only the assignee, domain lead, scribe, or Master Admin can change this task"
                        >
                          <Lock className="h-2.5 w-2.5 opacity-75" />
                          <span>{task.status === 'Pending' ? 'To Do' : task.status}</span>
                        </span>
                      )}
                    </td>
                    <td className="p-3.5 text-right">
                      <Link
                        to={`/sessions/${task.sessionId}`}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent-light hover:underline"
                        title="View Meeting Details & MoM"
                      >
                        <span>View MoM</span>
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Sub-component: Kanban Task Card ──────────────────────────────────────────
function KanbanTaskCard({
  task,
  isUpdating,
  onStatusChange,
}: {
  task: FlattenedTask;
  isUpdating: boolean;
  onStatusChange: (
    sessionId: string,
    taskId: string,
    newStatus: 'Pending' | 'In Progress' | 'Completed'
  ) => Promise<void>;
}) {
  return (
    <div className="p-3.5 bg-dark-bg border border-dark-border rounded-xl space-y-2.5 hover:border-gray-600/40 transition-all shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <h4 className="text-xs font-semibold text-white leading-snug line-clamp-3">
          {task.task}
        </h4>
        {task.isOverdue ? (
          <span className="shrink-0 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-status-absent/20 text-status-absent border border-status-absent/30">
            Overdue
          </span>
        ) : task.isDueSoon ? (
          <span className="shrink-0 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-status-late border border-amber-500/30">
            Due Soon
          </span>
        ) : null}
      </div>

      <div className="flex items-center gap-2 text-[10px] text-gray-400 flex-wrap">
        <span className="px-1.5 py-0.5 rounded bg-dark-card border border-dark-border text-gray-300">
          {task.domain}
        </span>
        <Link
          to={`/sessions/${task.sessionId}`}
          className="hover:text-accent-light flex items-center gap-0.5 truncate max-w-[140px]"
          title={task.sessionName}
        >
          <span>{task.sessionName}</span>
          <ChevronRight className="h-2.5 w-2.5 flex-shrink-0" />
        </Link>
      </div>

      <div className="pt-2 border-t border-dark-border flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="w-5 h-5 rounded-full bg-accent-primary/20 text-accent-light flex items-center justify-center font-bold text-[9px] flex-shrink-0">
            {task.assigned_to_name ? task.assigned_to_name.charAt(0) : '?'}
          </div>
          <span className="text-[11px] font-medium text-gray-300 truncate">
            {task.assigned_to_name || 'Unassigned'}
          </span>
        </div>

        {task.due_date && (
          <div
            className={`text-[10px] font-mono flex items-center gap-1 flex-shrink-0 ${
              task.isOverdue
                ? 'text-status-absent font-bold'
                : task.isDueSoon
                ? 'text-status-late font-semibold'
                : 'text-gray-400'
            }`}
            title={task.isOverdue ? 'Overdue deadline' : 'Due date'}
          >
            <Clock className="h-2.5 w-2.5" />
            <span>{task.due_date}</span>
          </div>
        )}
      </div>

      {/* Quick Move Buttons */}
      {task.canUpdate ? (
        <div className="pt-1 flex items-center justify-end gap-1">
          {task.status !== 'Pending' && (
            <button
              type="button"
              disabled={isUpdating}
              onClick={() => onStatusChange(task.sessionId, task.id, 'Pending')}
              className="px-2 py-0.5 rounded bg-dark-card hover:bg-dark-hover border border-dark-border text-[10px] font-medium text-gray-400 hover:text-white cursor-pointer transition-colors disabled:opacity-50"
            >
              ← To Do
            </button>
          )}
          {task.status !== 'In Progress' && (
            <button
              type="button"
              disabled={isUpdating}
              onClick={() => onStatusChange(task.sessionId, task.id, 'In Progress')}
              className="px-2 py-0.5 rounded bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-[10px] font-medium text-blue-400 cursor-pointer transition-colors disabled:opacity-50"
            >
              In Progress
            </button>
          )}
          {task.status !== 'Completed' && (
            <button
              type="button"
              disabled={isUpdating}
              onClick={() => onStatusChange(task.sessionId, task.id, 'Completed')}
              className="px-2 py-0.5 rounded bg-status-success/10 hover:bg-status-success/20 border border-status-success/30 text-[10px] font-medium text-status-success cursor-pointer transition-colors disabled:opacity-50"
            >
              ✓ Done
            </button>
          )}
        </div>
      ) : (
        <div className="pt-1 flex items-center justify-end text-[10px] text-gray-500 gap-1">
          <Lock className="h-2.5 w-2.5" />
          <span>Assigned to {task.assigned_to_name || 'another member'}</span>
        </div>
      )}
    </div>
  );
}
