import type { useScanDialog } from '@/pages/project/hooks/useScanDialog'
import type { ProjectLink } from '#shared/project.ts'
import type { ScannedRoute } from '#shared/scan.ts'

export interface ScanDialogProps {
    onClose: () => void
}

export interface RouteRow {
    key: string
    route: ScannedRoute
    isChecked: boolean
    where: string
}

export interface ScanResultsProps {
    dialog: ReturnType<typeof useScanDialog>
    onClose: () => void
}

export interface ProjectCard {
    link: ProjectLink
    name: string
    isMissing: boolean
    fetched: string
    synced: string
}
