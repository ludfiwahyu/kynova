import { Undo2 } from 'lucide-react'

import { Button, Input } from '@/components'
import { ICON_SIZE } from '@/pages/repository/logic/config'
import type { ChangeRowsProps } from '@/pages/repository/types'

export function ChangeRows({ rows, disabled, onToggle, onOpen, onDiscard }: ChangeRowsProps) {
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

                    <Button
                        variant="icon"
                        title="Discard changes"
                        aria-label={`Discard changes to ${row.label}`}
                        disabled={disabled}
                        icon={<Undo2 size={ICON_SIZE} />}
                        onClick={() => onDiscard(row)}
                    />
                </li>
            ))}
        </ul>
    )
}
