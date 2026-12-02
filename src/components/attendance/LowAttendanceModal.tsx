import { useState, useMemo } from 'react';
import {
  AlertTriangle,
  X,
  MessageCircle,
  Copy,
  Search,
  CheckCircle2,
  Phone,
  Mail,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Member } from '../../types';
import {
  buildLowAttendanceNoticeText,
  buildMailtoAlertUrl,
  buildWhatsAppAlertUrl,
} from '../../utils/attendanceAlerts';

interface LowAttendanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultDomain?: string;
}

export default function LowAttendanceModal({
  isOpen,
  onClose,
  defaultDomain = 'ALL',
}: LowAttendanceModalProps) {
  if (!isOpen) return null;
  return <LowAttendanceModalContent onClose={onClose} defaultDomain={defaultDomain} />;
}

function LowAttendanceModalContent({
  onClose,
  defaultDomain,
}: {
  onClose: () => void;
  defaultDomain: string;
}) {
  const { state, getMemberAttendancePercentage, addToast } = useApp();
  const { members, settings } = state;
  const user = state.auth.user;

  const threshold = settings.low_attendance_threshold || 75;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDomain, setSelectedDomain] = useState<string>(defaultDomain);
  const [copiedMemberId, setCopiedMemberId] = useState<string | null>(null);

  // Compute members with attendance below threshold
  const lowAttendanceMembers = useMemo(() => {
    return members
      .filter((m) => m.status === 'active')
      .map((member) => {
        const pct = getMemberAttendancePercentage(member.id);
        const memberRecords = state.records.filter((r) => r.member_id === member.id);
        const applicable = memberRecords.filter(
          (r) => r.status !== 'excused' && r.status !== 'unmarked'
        );
        const attended = applicable.filter(
          (r) => r.status === 'present' || r.status === 'late'
        ).length;

        return {
          member,
          pct: pct ?? 0,
          hasData: pct !== null,
          attended,
          total: applicable.length,
        };
      })
      .filter((item) => item.hasData && item.pct < threshold)
      .sort((a, b) => a.pct - b.pct);
  }, [members, getMemberAttendancePercentage, state.records, threshold]);

  // Filter by domain & search
  const filteredList = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return lowAttendanceMembers.filter(({ member }) => {
      if (selectedDomain !== 'ALL' && member.department !== selectedDomain) return false;
      if (q) {
        const matchName = member.name.toLowerCase().includes(q);
        const matchDept = member.department.toLowerCase().includes(q);
        const matchPhone = (member.phone || '').includes(q);
        const matchEmail = (member.email || '').toLowerCase().includes(q);
        if (!matchName && !matchDept && !matchPhone && !matchEmail) return false;
      }
      return true;
    });
  }, [lowAttendanceMembers, selectedDomain, searchQuery]);

  const senderName = user?.full_name || 'E-Cell Leadership';
  const senderRole = user?.role ? user.role.replace('_', ' ').toUpperCase() : 'COORDINATOR';

  const handleCopyNotice = (item: { member: Member; pct: number; attended: number; total: number }) => {
    const text = buildLowAttendanceNoticeText({
      ...item,
      threshold,
      senderName,
      senderRole,
    });
    navigator.clipboard.writeText(text);
    setCopiedMemberId(item.member.id);
    addToast({
      type: 'success',
      title: 'Notice Copied',
      message: `Personalized warning notice for ${item.member.name} copied to clipboard.`,
    });
    setTimeout(() => setCopiedMemberId(null), 2500);
  };

  const handleOpenWhatsApp = (item: { member: Member; pct: number; attended: number; total: number }) => {
    const params = {
      ...item,
      threshold,
      senderName,
      senderRole,
    };
    const waUrl = buildWhatsAppAlertUrl(params);
    if (waUrl) {
      window.open(waUrl, '_blank', 'noopener,noreferrer');
    } else {
      navigator.clipboard.writeText(buildLowAttendanceNoticeText(params));
      addToast({
        type: 'info',
        title: 'Phone Number Missing',
        message: `Notice copied to clipboard. Please paste into WhatsApp chat for ${item.member.name}.`,
      });
    }
  };

  const handleCopySummary = () => {
    if (filteredList.length === 0) return;
    const lines = [
      `*E-Cell RSCOE — Low Attendance Summary (< ${threshold}%)*`,
      `Domain: ${selectedDomain === 'ALL' ? 'All Domains' : selectedDomain}`,
      `Total Below Threshold: ${filteredList.length}`,
      `Date: ${new Date().toLocaleDateString('en-IN')}`,
      '',
      ...filteredList.map(
        (it, idx) =>
          `${idx + 1}. ${it.member.name} (${it.member.department}) — *${it.pct}%* (${it.attended}/${it.total})`
      ),
    ];

    navigator.clipboard.writeText(lines.join('\n'));
    addToast({
      type: 'success',
      title: 'Summary Copied',
      message: 'Consolidated low-attendance list copied to clipboard.',
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="bg-dark-card border border-dark-border rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-5 border-b border-dark-border flex items-center justify-between bg-dark-bg/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-status-absent/15 border border-status-absent/30 flex items-center justify-center text-status-absent">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2 flex-wrap">
                <span>Low Attendance Warning Notices</span>
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-full bg-status-absent/20 text-status-absent border border-status-absent/30">
                  {lowAttendanceMembers.length} below {threshold}%
                </span>
              </h2>
              <p className="text-xs text-gray-400">
                Send WhatsApp alerts, dispatch email warnings, or copy personalized notices for members below the threshold.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-dark-hover transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="p-4 bg-dark-bg/80 border-b border-dark-border flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 w-full sm:w-auto flex-1 flex-wrap">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
              <input
                type="text"
                placeholder="Search member name, email..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-dark-card border border-dark-border rounded-lg text-xs text-white placeholder-gray-500 focus:outline-none focus:border-accent-primary"
              />
            </div>

            <select
              value={selectedDomain}
              onChange={(e) => setSelectedDomain(e.target.value)}
              className="px-3 py-1.5 bg-dark-card border border-dark-border rounded-lg text-xs text-white focus:outline-none focus:border-accent-primary cursor-pointer"
            >
              <option value="ALL">All Domains</option>
              {Array.from(new Set(lowAttendanceMembers.map((i) => i.member.department))).map(
                (dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                )
              )}
            </select>
          </div>

          <button
            onClick={handleCopySummary}
            disabled={filteredList.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-dark-card hover:bg-dark-hover border border-dark-border text-xs text-gray-200 hover:text-white transition-colors cursor-pointer disabled:opacity-40 self-end sm:self-auto"
          >
            <Copy className="h-3.5 w-3.5 text-accent-light" />
            <span>Copy Group Summary</span>
          </button>
        </div>

        {/* Member List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {filteredList.length === 0 ? (
            <div className="p-12 text-center text-gray-400">
              <CheckCircle2 className="h-10 w-10 text-status-success mx-auto mb-2 opacity-80" />
              <div className="font-semibold text-white">No Low Attendance Members</div>
              <div className="text-xs text-gray-500 mt-1">
                All active members matching this filter meet or exceed the {threshold}% attendance threshold.
              </div>
            </div>
          ) : (
            filteredList.map((item) => {
              const mailtoUrl = buildMailtoAlertUrl({
                ...item,
                threshold,
                senderName,
                senderRole,
              });

              return (
                <div
                  key={item.member.id}
                  className="p-3.5 bg-dark-bg border border-dark-border hover:border-gray-600/40 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition-colors"
                >
                  {/* Left: Info */}
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-status-absent/15 text-status-absent border border-status-absent/30 flex items-center justify-center font-bold text-xs flex-shrink-0">
                      {item.pct}%
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-white text-xs flex items-center gap-2 flex-wrap">
                        <span>{item.member.name}</span>
                        <span className="text-[10px] text-gray-400 font-mono">
                          ({item.member.member_id})
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-400 flex items-center gap-2 flex-wrap mt-0.5">
                        <span>{item.member.department}</span>
                        <span>•</span>
                        <span className="text-status-absent font-semibold">
                          {item.attended} of {item.total} sessions attended
                        </span>
                        {item.member.phone && (
                          <>
                            <span>•</span>
                            <span className="font-mono text-gray-500 flex items-center gap-1">
                              <Phone className="h-2.5 w-2.5" />
                              <span>{item.member.phone}</span>
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Actions */}
                  <div className="flex items-center gap-2 self-end lg:self-auto flex-shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleCopyNotice(item)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-dark-card hover:bg-dark-hover border border-dark-border text-xs text-gray-300 hover:text-white transition-colors cursor-pointer"
                      title="Copy personalized warning message to clipboard"
                    >
                      {copiedMemberId === item.member.id ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-status-success" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedMemberId === item.member.id ? 'Copied' : 'Copy'}</span>
                    </button>

                    {mailtoUrl && (
                      <a
                        href={mailtoUrl}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 font-semibold text-xs transition-all cursor-pointer"
                        title={`Email notice to ${item.member.email}`}
                      >
                        <Mail className="h-3.5 w-3.5" />
                        <span>Email Alert</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => handleOpenWhatsApp(item)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
                      title="Open WhatsApp chat with prefilled notice"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>WhatsApp</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-dark-border bg-dark-bg/60 flex items-center justify-between text-xs text-gray-400">
          <span>
            Threshold: <strong>{threshold}%</strong> (Configurable in Settings)
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-dark-card hover:bg-dark-hover border border-dark-border text-white text-xs font-semibold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
