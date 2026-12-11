import { gsap } from 'gsap'
import { flushSync } from 'react-dom'

/** Decelerates gently, so the movement stays visible all the way into place. */
const EASE_ENTER = 'power3.out'

const EASE_LEAVE = 'power2.in'

/** For things already on screen that travel: they pick up speed, then settle. */
const EASE_MOVE = 'power3.inOut'

/** Handed back to the stylesheet afterwards: a leftover transform would move popovers inside. */
const CLEAR = 'transform,translate,rotate,scale,opacity'

export function prefersReducedMotion(): boolean {
    return (
        typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    )
}

export interface Movement {
    /** Where it starts, in pixels right of its place (negative: left). */
    x?: number
    /** Where it starts, in pixels below its place (negative: above). */
    y?: number
    /** Seconds. */
    duration?: number
}

/** Fades an element in as it appears, settling into place from `x` and `y`. */
export function enter(element: Element, { x = 0, y = 0, duration = 0.22 }: Movement = {}): void {
    if (prefersReducedMotion()) {
        return
    }

    const moves = x !== 0 || y !== 0

    gsap.fromTo(
        element,
        {
            opacity: 0,
            ...(moves
                ? {
                      x,
                      y,
                  }
                : {}),
        },
        {
            opacity: 1,
            ...(moves
                ? {
                      x: 0,
                      y: 0,
                  }
                : {}),
            duration,
            ease: EASE_ENTER,
            overwrite: true,
            clearProps: CLEAR,
        },
    )
}

/**
 * Slides an element from where it was to where it is now, after the layout moved it
 * (`dx`, `dy`: old position minus new). Lists use it so their rows glide into place.
 */
export function glide(element: Element, dx: number, dy = 0, duration = 0.28): void {
    if (prefersReducedMotion() || (dx === 0 && dy === 0)) {
        return
    }

    gsap.fromTo(
        element,
        {
            x: dx,
            y: dy,
        },
        {
            x: 0,
            y: 0,
            duration,
            ease: EASE_ENTER,
            overwrite: true,
            clearProps: CLEAR,
        },
    )
}

/**
 * Fades an element out before it goes, moving towards `x` and `y`, and resolves when it
 * is done. The element takes no clicks meanwhile, so nothing is chosen on its way out.
 */
export function leave(
    element: Element,
    { x = 0, y = 0, duration = 0.14 }: Movement = {},
): Promise<void> {
    if (prefersReducedMotion()) {
        return Promise.resolve()
    }

    ;(element as HTMLElement).style.pointerEvents = 'none'

    const moves = x !== 0 || y !== 0

    return new Promise((resolve) => {
        gsap.to(element, {
            opacity: 0,
            ...(moves
                ? {
                      x,
                      y,
                  }
                : {}),
            duration,
            ease: EASE_LEAVE,
            overwrite: true,
            onComplete: resolve,
            onInterrupt: resolve,
        })
    })
}

/** Elements that glide to their new place when a panel is moved to another side. */
const LAYOUT_FLIP = '[data-layout-flip]'

/**
 * Runs `update`, which moves panels to another side, and slides every `[data-layout-flip]`
 * element from where it was to where it lands, fading up as it goes; a new one fades in.
 */
export function flipLayout(update: () => void, duration = 0.5): void {
    if (prefersReducedMotion()) {
        update()

        return
    }

    const before = new Map(
        [...document.querySelectorAll(LAYOUT_FLIP)].map((element) => [
            element,
            element.getBoundingClientRect(),
        ]),
    )

    flushSync(update)

    for (const element of document.querySelectorAll(LAYOUT_FLIP)) {
        const was = before.get(element)

        if (!was) {
            enter(element, { duration })
            continue
        }

        const now = element.getBoundingClientRect()
        const dx = was.left - now.left
        const dy = was.top - now.top

        if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(was.width - now.width) < 1) {
            continue
        }

        gsap.fromTo(
            element,
            {
                x: dx,
                y: dy,
                opacity: 0.35,
            },
            {
                x: 0,
                y: 0,
                opacity: 1,
                duration,
                ease: EASE_MOVE,
                overwrite: true,
                clearProps: CLEAR,
            },
        )
    }
}
