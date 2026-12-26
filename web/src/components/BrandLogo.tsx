import { cn } from "@/lib/utils";

export function SlatMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <rect x="7" y="4.5" width="13" height="3.5" rx="1.75" fill="var(--accent)" />
      <rect x="4" y="10.25" width="14" height="3.5" rx="1.75" fill="currentColor" />
      <rect x="4" y="16" width="10" height="3.5" rx="1.75" fill="currentColor" opacity="0.5" />
    </svg>
  );
}

export function SlatBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line-strong bg-surface-2 text-ink-1",
        className
      )}
    >
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-white/20"
        aria-hidden="true"
      />
      <SlatMark size={22} />
    </span>
  );
}
