import { Button, Input } from '@/components'
import type { ChangeRowsProps } from '@/pages/repository/types'

export function ChangeRows({ rows, disabled, onToggle, onOpen }: ChangeRowsProps) {
    return (
        <ul className="git-list">
            {rows.map((row) => (
                <li
                    className="git-row"
                    key={row.keys[0]}
                >
                    <Input
                        variant="plain"
                        type="checkbox"
                        aria-label={row.checkLabel}
                        checked={row.isChecked}
                        disabled={disabled}
                        onChange={() => onToggle(row)}
                    />

                    <span
                        className="git-mark"
                        data-type={row.type}
                    >
                        {row.mark}
                    </span>

                    <Button
                        variant="plain"
                        className="git-name truncate"
                        title={row.label}
                        onClick={() => onOpen(row)}
                    >
                        {row.label}
                    </Button>
                </li>
            ))}
        </ul>
    )
}
