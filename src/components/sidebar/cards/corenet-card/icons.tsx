/**
 * Icons drawn for the CORENET X card. Radix has no wrench, and the marks
 * need the design's stroke weights to read at 10–14 px.
 */

interface IconProps {
  size?: number;
  className?: string;
}

export function CheckMark({ size = 12, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      aria-hidden
      className={className}
    >
      <path
        d="M3 7.8l2.8 2.8L12 4.4"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CrossMark({ size = 10, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      aria-hidden
      className={className}
    >
      <path
        d="M3.5 3.5l8 8M11.5 3.5l-8 8"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function WarnIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      aria-hidden
      className={className}
    >
      <path
        d="M7.5 1.8l6.2 11H1.3z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path
        d="M7.5 6v3.2M7.5 11v.1"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function StopIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      aria-hidden
      className={className}
    >
      <circle
        cx="7.5"
        cy="7.5"
        r="6.3"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M5 5l5 5M10 5l-5 5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function WrenchIcon({ size = 12, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      aria-hidden
      className={className}
    >
      <path
        d="M9.8 1.8a3.3 3.3 0 0 0-3.4 4.6L2 10.8a1.4 1.4 0 0 0 2 2l4.4-4.4a3.3 3.3 0 0 0 4.6-3.4l-2 2-1.9-.5-.5-1.9z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function LockIcon({ size = 11, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      aria-hidden
      className={className}
    >
      <rect
        x="3"
        y="6.5"
        width="9"
        height="7"
        rx="1.2"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="M5 6.5V4.8a2.5 2.5 0 0 1 5 0v1.7"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  );
}

export function ReloadIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      aria-hidden
      className={className}
    >
      <path
        d="M12.5 7.5a5 5 0 1 1-1.5-3.6M12.5 2v3h-3"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
