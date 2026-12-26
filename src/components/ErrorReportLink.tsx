import { errorReportUrl } from '@/lib/error-reporting';

export function ErrorReportLink({
  digest,
}: {
  digest?: string | undefined;
}) {
  return (
    <a
      href={errorReportUrl(digest)}
      target="_blank"
      rel="noreferrer"
      className="text-sm font-medium text-[var(--color-brand)] underline underline-offset-2"
    >
      Report a bug
    </a>
  );
}
