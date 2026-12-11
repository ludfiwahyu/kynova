import { routeKey } from '@/pages/project/logic/helpers'
import type { ProjectCard, RouteRow } from '@/pages/project/types'
import type { ProjectLink } from '#shared/project.ts'
import type { ScanResult } from '#shared/scan.ts'
import type { Item } from '#shared/types.ts'

export function toRouteRows(result: ScanResult, chosen: Set<string>): RouteRow[] {
    return result.routes.map((route) => ({
        key: routeKey(route),
        route,
        isChecked: chosen.has(routeKey(route)),
        where: `${route.file}:${route.line}`,
    }))
}

export function summaryText(result: ScanResult): string {
    const routes = `${result.routes.length} ${result.routes.length === 1 ? 'route' : 'routes'}`
    const files = `${result.filesRead} ${result.filesRead === 1 ? 'file' : 'files'}`
    const frameworks = result.frameworks.length > 0 ? ` (${result.frameworks.join(', ')})` : ''

    const withBody = result.routes.filter((route) => route.body?.length).length
    const rules = withBody > 0 ? ` ${withBody} with body rules.` : ''

    return `Found ${routes} in ${files}${frameworks}.${rules}`
}

export function importLabel(count: number): string {
    return `Link and import ${count} ${count === 1 ? 'request' : 'requests'}`
}

export const noRoutesText = (result: ScanResult) =>
    result.routes.length === 0
        ? 'No routes found. Kynova reads Express, Fastify, Koa, Hono and NestJS (TypeScript or JavaScript), Spring (Java), Go (net/http, gin, echo, fiber, chi, gorilla) and Rust (axum, actix-web, Rocket).'
        : null

const when = (time: number | null, never: string) =>
    time ? new Date(time).toLocaleString() : never

export function toProjectCards(links: ProjectLink[], items: Record<string, Item>): ProjectCard[] {
    return links.map((link) => {
        const collection = items[link.collectionId]

        return {
            link,
            name: collection?.name ?? 'Collection deleted',
            isMissing: !collection,
            fetched: `Fetched from code: ${when(link.fetchedAt, 'never')}`,
            synced: `docs/api synced: ${when(link.syncedAt, 'never')}`,
        }
    })
}

export const countLabel = (count: number, one: string, many: string) =>
    `${count} ${count === 1 ? one : many}`
