'use client';

import { useState, type DragEvent } from 'react';

import { Card } from '@/components/ui';

export interface VoucherFolderControlsProps {
  folders: string[];
  counts: {
    all: number;
    uncategorized: number;
    folders: Record<string, number>;
  };
  activeFolder: string | null;
  error: string | null;
  onSelect: (folder: string | null) => void;
  onCreate: (name: string) => boolean;
  onDelete: (name: string) => void;
  onDropVoucher: (voucherId: string, folder: string | null) => void;
}

export function VoucherFolderControls({
  folders,
  counts,
  activeFolder,
  error,
  onSelect,
  onCreate,
  onDelete,
  onDropVoucher,
}: VoucherFolderControlsProps) {
  const [name, setName] = useState('');

  function drop(event: DragEvent<HTMLButtonElement>, folder: string | null) {
    event.preventDefault();
    const voucherId = event.dataTransfer.getData('text/plain');
    if (voucherId) onDropVoucher(voucherId, folder);
  }

  function folderButton(folder: string | null, label: string, count: number) {
    return (
      <button
        key={folder ?? '__uncategorized'}
        type="button"
        aria-pressed={activeFolder === folder}
        onClick={() => onSelect(folder)}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(event) => drop(event, folder)}
        className={`min-h-11 rounded-lg border px-3 py-2 text-sm ${
          activeFolder === folder
            ? 'border-[var(--color-brand)] bg-[var(--color-canvas)] font-semibold'
            : 'border-[var(--color-line)] bg-[var(--color-surface)]'
        }`}
      >
        {label} <span className="text-xs">({count})</span>
      </button>
    );
  }

  return (
    <Card className="space-y-3 p-4">
      <div>
        <h2 className="font-medium">Voucher folders</h2>
        <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
          Drag a voucher onto a folder, or use its folder selector to move it.
          Folders are saved in this browser for this wallet only.
        </p>
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (onCreate(name)) setName('');
        }}
      >
        <label className="sr-only" htmlFor="new-voucher-folder">
          New folder name
        </label>
        <input
          id="new-voucher-folder"
          value={name}
          maxLength={40}
          onChange={(event) => setName(event.target.value)}
          placeholder="New folder"
          className="min-h-11 min-w-48 flex-1 rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm"
        />
        <button
          type="submit"
          className="min-h-11 rounded-lg bg-[var(--color-brand)] px-4 py-2 text-sm font-medium text-[var(--color-brand-text)]"
        >
          Add folder
        </button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
      <div
        aria-label="Voucher folder drop targets"
        className="flex flex-wrap gap-2"
      >
        {folderButton(null, 'All vouchers', counts.all ?? 0)}
        {folderButton('', 'Uncategorized', counts.uncategorized ?? 0)}
        {folders.map((folder) => (
          <div key={folder} className="flex items-center gap-1">
            {folderButton(folder, folder, counts.folders[folder] ?? 0)}
            <button
              type="button"
              onClick={() => onDelete(folder)}
              aria-label={`Delete ${folder} folder`}
              className="min-h-11 min-w-11 rounded-lg border border-[var(--color-line)] px-2 text-sm"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </Card>
  );
}
