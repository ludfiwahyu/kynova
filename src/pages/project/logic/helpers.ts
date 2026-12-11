import { COMPILED_BASE_URL, COMPILED_FRAMEWORKS, NODE_BASE_URL } from '@/pages/project/logic/config'
import type { ScannedRoute } from '#shared/scan.ts'

export const routeKey = (route: ScannedRoute) => `${route.method} ${route.path}`

/** The address a development server of the found frameworks usually has. */
export function defaultBaseUrl(frameworks: string[]): string {
    return frameworks.length > 0 && frameworks.every((name) => COMPILED_FRAMEWORKS.has(name))
        ? COMPILED_BASE_URL
        : NODE_BASE_URL
}
