import { isContainer, isRequest } from '@/pages/collections/logic/config'
import { addChild, confirmDelete } from '@/pages/collections/logic/helpers'
import {
    createFolder,
    createHttpRequest,
    createWebSocketRequest,
    duplicateRequest,
    openTab,
    useWorkspace,
} from '@/stores'
import { downloadCollection } from '@/utils'
import type { Item } from '#shared/types.ts'

export function useItemMenuItems(item: Item) {
    const items = useWorkspace((state) => state.items)

    function addRequest() {
        addChild(item, createHttpRequest)
    }

    function addSocket() {
        addChild(item, createWebSocketRequest)
    }

    function addFolder() {
        addChild(item, createFolder)
    }

    function exportKynova() {
        void downloadCollection(items, item.id, 'kynova')
    }

    function exportPostman() {
        void downloadCollection(items, item.id, 'postman')
    }

    function exportBruno() {
        void downloadCollection(items, item.id, 'bruno')
    }

    function duplicate() {
        if (!isRequest(item)) {
            return
        }

        const copy = duplicateRequest(item as Parameters<typeof duplicateRequest>[0])

        openTab({
            kind: 'item',
            id: copy.id,
        })
    }

    function remove() {
        void confirmDelete(item)
    }

    return {
        isContainer: isContainer(item),
        isCollection: item.kind === 'collection',
        isRequest: isRequest(item),
        addRequest,
        addSocket,
        addFolder,
        exportKynova,
        exportPostman,
        exportBruno,
        duplicate,
        remove,
    }
}
