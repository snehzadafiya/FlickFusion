import type { PresenceStatus } from '@flickfusion/shared-types';

const STATUS_META: Record<PresenceStatus, { label: string; dotClass: string }> = {
  ONLINE: { label: 'Online', dotClass: 'bg-[#22C55E]' },
  AWAY: { label: 'Away', dotClass: 'bg-amber-400' },
  DO_NOT_DISTURB: { label: 'Do Not Disturb', dotClass: 'bg-[#EF4444]' },
  OFFLINE: { label: 'Offline', dotClass: 'bg-slate-500' },
};

export function PresenceBadge({
  status,
  showLabel = true,
}: {
  status: PresenceStatus;
  showLabel?: boolean;
}) {
  const meta = STATUS_META[status] ?? STATUS_META.OFFLINE;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8]">
      <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
      {showLabel && <span>{meta.label}</span>}
    </span>
  );
}
