import { isValidHex, normalizeHex, pickTextColor, type InvitationTypeKind } from '@invite/shared';

interface TypeBadgeProps {
  kind: InvitationTypeKind;
  name: string;
  color: string;
  className?: string;
}

function TypeGlyph({ kind }: { kind: InvitationTypeKind }) {
  if (kind === 'vip') {
    return (
      <svg
        className="h-3.5 w-3.5 shrink-0"
        viewBox="0 0 16 16"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M8 1.5l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.3l-3.8 2 .7-4.3-3.1-3 4.3-.6L8 1.5z" />
      </svg>
    );
  }
  if (kind === 'regular') {
    return (
      <svg className="h-3 w-3 shrink-0" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <circle cx="8" cy="8" r="6" />
      </svg>
    );
  }
  return (
    <svg className="h-3 w-3 shrink-0" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 1.5L14.5 8 8 14.5 1.5 8 8 1.5z" />
    </svg>
  );
}

export function TypeBadge({ kind, name, color, className = '' }: TypeBadgeProps) {
  const safeBg = isValidHex(color) ? normalizeHex(color) : '#1D4ED8';
  const fg = pickTextColor(safeBg);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${className}`}
      style={{ backgroundColor: safeBg, color: fg }}
    >
      <TypeGlyph kind={kind} />
      <span>{name}</span>
    </span>
  );
}
