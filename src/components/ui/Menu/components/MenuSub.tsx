import { ChevronRight } from 'lucide-react'
import { createPortal } from 'react-dom'

import { useMenuSub } from '@/components/ui/Menu/hooks/useMenuSub'
import { SUBMENU_ICON_SIZE } from '@/components/ui/Menu/logic/config'
import { popoverContainer } from '@/components/ui/Menu/logic/helpers'
import type { MenuSubProps } from '@/components/ui/Menu/types'

/** A menu item that holds more items, shown beside it. */
export function MenuSub({ label, icon, children }: MenuSubProps) {
    const sub = useMenuSub()

    return (
        <div
            className="menu-sub"
            onPointerEnter={sub.hover}
            onPointerLeave={sub.closeSoon}
        >
            <button
                ref={sub.itemRef}
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={sub.isOpen}
                tabIndex={-1}
                className="menu-item"
                onClick={sub.click}
                onKeyDown={sub.itemKeyDown}
            >
                {icon && <span className="menu-icon">{icon}</span>}
                <span className="grow truncate">{label}</span>
                <ChevronRight size={SUBMENU_ICON_SIZE} />
            </button>

            {sub.isOpen &&
                createPortal(
                    <div
                        ref={sub.ref}
                        className="menu"
                        role="menu"
                        aria-label={label}
                        data-submenu=""
                        style={{ visibility: 'hidden' }}
                        onPointerEnter={sub.keep}
                        onKeyDown={sub.listKeyDown}
                    >
                        {children}
                    </div>,
                    popoverContainer(sub.itemRef.current),
                )}
        </div>
    )
}
