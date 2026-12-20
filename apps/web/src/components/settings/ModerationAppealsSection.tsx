import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { FlickFusionApiError } from '@flickfusion/api-client';
import type { ModerationReportDto } from '@flickfusion/shared-types';
import { apiClient } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { useToast } from '../ui/toastContext';

export function ModerationAppealsSection() {
  const { user } = useAuthStore();
  const { showToast } = useToast();
  const [reports, setReports] = useState<ModerationReportDto[]>([]);
  const [appealDrafts, setAppealDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!user) return;
    apiClient.ai
      .listModerationQueue()
      .then((res) => setReports(res.reports))
      .catch(() => undefined);
  }, [user]);

  const isStaff = user?.role === 'ADMIN' || user?.role === 'MODERATOR';

  const handleAppeal = async (reportId: string) => {
    const note = (appealDrafts[reportId] ?? '').trim();
    if (note.length < 5) {
      showToast({ title: 'Enter at least 5 characters for your appeal', variant: 'error' });
      return;
    }
    try {
      const res = await apiClient.ai.appealReport(reportId, { appealNote: note });
      setReports((prev) => prev.map((r) => (r.id === reportId ? res.report : r)));
      showToast({ title: 'Appeal submitted for human review', variant: 'success' });
    } catch (err) {
      showToast({
        title: 'Appeal failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Try again',
        variant: 'error',
      });
    }
  };

  const handleReview = async (reportId: string, status: 'RESOLVED' | 'DISMISSED') => {
    try {
      const res = await apiClient.ai.reviewReport(reportId, {
        status,
        note: `Reviewed (${status})`,
      });
      setReports((prev) => prev.map((r) => (r.id === reportId ? res.report : r)));
      showToast({ title: `Report marked ${status}`, variant: 'success' });
    } catch (err) {
      showToast({
        title: 'Review failed',
        description: err instanceof FlickFusionApiError ? err.message : 'Requires Moderator role',
        variant: 'error',
      });
    }
  };

  return (
    <section className="ff-glass space-y-4 rounded-3xl p-6">
      <div className="flex items-center gap-2">
        <ShieldAlert className="h-5 w-5 text-[#A855F7]" />
        <div>
          <h2 className="font-display text-lg font-bold text-[#F8FAFC]">
            Safety Reports & Human Review Appeals
          </h2>
          <p className="text-xs text-[#94A3B8]">
            AI moderation flags are advisory only. Reports support human moderator review and appeals.
          </p>
        </div>
      </div>

      {reports.length === 0 ? (
        <p className="text-xs text-[#94A3B8]">No active reports or appeals on your account.</p>
      ) : (
        <div className="space-y-3">
          {reports.map((rep) => (
            <div key={rep.id} className="space-y-2 rounded-2xl bg-[#1C2033] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#F8FAFC]">
                  {rep.targetType} · {rep.reason}
                </span>
                <span className="rounded-full bg-[#8B5CF6]/20 px-2.5 py-0.5 text-[10px] font-semibold text-[#C084FC]">
                  {rep.status}
                </span>
              </div>
              {rep.appealNote && (
                <p className="text-[#CBD5E1]">Appeal note: {rep.appealNote}</p>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={appealDrafts[rep.id] ?? ''}
                  onChange={(e) =>
                    setAppealDrafts((prev) => ({ ...prev, [rep.id]: e.target.value }))
                  }
                  placeholder="Write appeal explanation..."
                  className="min-w-[200px] flex-1 rounded-xl bg-[#131625] px-3 py-1.5 text-xs text-[#F8FAFC] ring-1 ring-white/10"
                />
                <button
                  type="button"
                  onClick={() => void handleAppeal(rep.id)}
                  className="rounded-xl bg-[#8B5CF6] px-3 py-1.5 font-semibold text-white"
                >
                  Submit Appeal
                </button>
                {isStaff && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleReview(rep.id, 'RESOLVED')}
                      className="rounded-xl bg-[#22C55E] px-3 py-1.5 font-semibold text-white"
                    >
                      Resolve
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReview(rep.id, 'DISMISSED')}
                      className="rounded-xl bg-[#131625] px-3 py-1.5 text-[#94A3B8]"
                    >
                      Dismiss
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
