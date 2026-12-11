import type { ProgressLineProps } from '@/components/ui/ProgressLine/types'

export function ProgressLine({ name, label, percent }: ProgressLineProps) {
    return (
        <div>
            <div
                role="progressbar"
                aria-label={name}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent ?? undefined}
                aria-valuetext={label}
                className="relative h-0.5 overflow-hidden rounded-full bg-hover"
            >
                {percent !== null ? (
                    <div
                        className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out"
                        style={{ width: `${percent}%` }}
                    />
                ) : (
                    <div className="response-progress-sweep h-full w-1/3 rounded-full bg-accent" />
                )}
            </div>

            <p className="mt-1 mb-0 text-right font-mono text-[11px] text-ink-3 tabular-nums">
                {label}
            </p>
        </div>
    )
}
