'use client';

import { Button } from '@/components/ui';

/**
 * Toolbar for batch operations on selected admin list rows (#586).
 *
 * Buttons appear only while at least one row is selected, so the single-row
 * controls keep their names and the default admin layout is unchanged.
 */
export function AdminBatchToolbar({
  selectedCount,
  busy,
  onApprove,
  onReject,
  onExport,
  onDelete,
  onClear,
  deleteLabel = 'Delete',
}: {
  selectedCount: number;
  busy: boolean;
  onApprove?: () => void;
  onReject?: () => void;
  onExport: () => void;
  onDelete: () => void;
  onClear: () => void;
  deleteLabel?: string;
}) {
  if (selectedCount === 0) return null;
  return (
    <div
      role="toolbar"
      aria-label="Batch actions"
      data-testid="admin-batch-toolbar"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] p-2 text-sm"
    >
      <span className="px-1 text-xs text-[var(--color-ink-soft)]">
        {selectedCount} selected
      </span>
      {onApprove && (
        <Button disabled={busy} onClick={onApprove}>
          Approve
        </Button>
      )}
      {onReject && (
        <Button variant="danger" disabled={busy} onClick={onReject}>
          Reject
        </Button>
      )}
      <Button variant="ghost" disabled={busy} onClick={onExport}>
        Export
      </Button>
      <Button variant="ghost" disabled={busy} onClick={onDelete}>
        {deleteLabel}
      </Button>
      <Button variant="ghost" disabled={busy} onClick={onClear}>
        Clear selection
      </Button>
    </div>
  );
}
