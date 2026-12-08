import {
    type KeyboardEvent,
    type MouseEvent,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from 'react'

import { FADE_IN, MOVES, SUBMENU_CLOSE_DELAY } from '@/components/ui/Menu/logic/config'
import { focusItem, placeSubmenu } from '@/components/ui/Menu/logic/helpers'
import { enter } from '@/utils'

/** A list that opens beside a menu item: on hover, a click, Enter or the right arrow. */
export function useMenuSub() {
    const itemRef = useRef<HTMLButtonElement>(null)
    const ref = useRef<HTMLDivElement>(null)
    const timer = useRef<number | undefined>(undefined)
    // Opened by the keyboard or a click, the list takes the focus; opened by hover, it does not.
    const takesFocus = useRef(false)
    const [isOpen, setOpen] = useState(false)

    useEffect(() => () => window.clearTimeout(timer.current), [])

    useLayoutEffect(() => {
        const menu = ref.current

        if (!isOpen || !menu) {
            return
        }

        const { left, top } = placeSubmenu(
            itemRef.current!.getBoundingClientRect(),
            menu.offsetWidth,
            menu.offsetHeight,
        )

        menu.style.left = `${left}px`
        menu.style.top = `${top}px`
        menu.style.visibility = 'visible'
        enter(menu, FADE_IN)

        if (takesFocus.current) {
            focusItem(menu, () => 0)
        }
    }, [isOpen])

    function keep() {
        window.clearTimeout(timer.current)
    }

    function close() {
        keep()

        if (ref.current?.contains(document.activeElement)) {
            itemRef.current?.focus()
        }

        setOpen(false)
    }

    function hover() {
        keep()

        if (!isOpen) {
            takesFocus.current = false
            setOpen(true)
        }
    }

    // A short wait, so the pointer can cross from the item to the list.
    function closeSoon() {
        keep()
        timer.current = window.setTimeout(close, SUBMENU_CLOSE_DELAY)
    }

    function openAndFocus() {
        keep()
        takesFocus.current = true
        setOpen(true)

        if (ref.current) {
            focusItem(ref.current, () => 0)
        }
    }

    // The parent menu closes on a click on an item; this item only opens its list.
    function click(event: MouseEvent) {
        event.stopPropagation()
        openAndFocus()
    }

    function itemKeyDown(event: KeyboardEvent) {
        if (event.key === 'ArrowRight') {
            event.preventDefault()
            openAndFocus()
        }
    }

    // Keys stay in this list, so the parent menu does not act on them too.
    function listKeyDown(event: KeyboardEvent) {
        const move = MOVES[event.key]

        if (move) {
            event.preventDefault()
            event.stopPropagation()
            focusItem(ref.current!, move)
        } else if (event.key === 'ArrowLeft' || event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            close()
        }
    }

    return {
        itemRef,
        ref,
        isOpen,
        keep,
        hover,
        closeSoon,
        click,
        itemKeyDown,
        listKeyDown,
    }
}
