import assert from 'node:assert/strict'
import { test } from 'node:test'

import { toSendableJson } from '@/utils/json/jsonStyle'
import { buildProjectItems, groupOf } from '@/utils/project/build'
import { collectionSnapshot, docsFileName } from '@/utils/project/docsSync'
import { fetchedItems, planFetch } from '@/utils/project/fetchPlan'
import { exampleBody, fieldRules } from '@/utils/project/generate'
import { compare } from '@/utils/repository/compare'
import { normalise, parseFiles, toFiles } from '@/utils/repository/snapshot'
import type { ScannedField, ScannedRoute } from '#shared/scan.ts'
import type { HttpItem, Item } from '#shared/types.ts'

const fields: ScannedField[] = [
    {
        name: 'name',
        type: 'string',
        required: true,
        minLength: 3,
        maxLength: 20,
    },
    {
        name: 'age',
        type: 'integer',
        required: false,
        min: 18,
    },
    {
        name: 'address',
        type: 'object',
        required: true,
        fields: [
            {
                name: 'city',
                type: 'string',
                required: true,
            },
        ],
    },
]

const route = (method: string, path: string, body?: ScannedField[]): ScannedRoute => ({
    method,
    path,
    file: 'src/routes.ts',
    line: 3,
    framework: 'Express-style router',
    ...(body && { body }),
})

const options = {
    groupByResource: true,
    ruleComments: true,
}

const byId = (items: Item[]) => Object.fromEntries(items.map((item) => [item.id, item]))

const requests = (items: Record<string, Item>) =>
    Object.values(items).filter((item): item is HttpItem => item.kind === 'http')

test('rules read as words', () => {
    assert.deepEqual(fieldRules(fields[0]), ['required', 'string', '3 to 20 characters'])
    assert.deepEqual(fieldRules(fields[1]), ['optional', 'integer', 'at least 18'])
})

test('a commented example body still sends as plain JSON', () => {
    const text = exampleBody(fields, true)

    assert.match(text, /\/\/ required, string, 3 to 20 characters\n {2}"name": ""/)
    assert.deepEqual(JSON.parse(toSendableJson(text)), {
        name: '',
        age: 18,
        address: { city: '' },
    })
    assert.equal(exampleBody(fields, false).includes('//'), false)
})

test('groupOf skips api and version segments', () => {
    assert.equal(groupOf('/api/v1/users/:id'), 'users')
    assert.equal(groupOf('/'), '')
})

test('grouping is a choice', () => {
    const routes = [route('GET', '/users'), route('GET', '/orders')]
    const grouped = buildProjectItems('shop', routes, 'http://localhost:3000', 0, options)
    const flat = buildProjectItems('shop', routes, 'http://localhost:3000', 0, {
        ...options,
        groupByResource: false,
    })

    assert.equal(grouped.filter((item) => item.kind === 'folder').length, 2)
    assert.equal(flat.filter((item) => item.kind === 'folder').length, 0)
})

test('a fetch adds new routes, updates untouched bodies, offers edited ones, keeps gone ones', () => {
    const first = [
        route('POST', '/users', [fields[0]]),
        route('PUT', '/users/:id', [fields[0]]),
        route('DELETE', '/users/:id'),
    ]
    const items = byId(buildProjectItems('shop', first, 'http://localhost:3000', 0, options))
    const collectionId = Object.values(items).find((item) => item.kind === 'collection')!.id
    const put = requests(items).find((item) => item.request.method === 'PUT')!

    // Someone edits the PUT body by hand.
    items[put.id] = {
        ...put,
        request: {
            ...put.request,
            body: {
                type: 'raw',
                language: 'json',
                text: '{ "name": "mine" }',
            },
        },
    }

    const next = [
        route('POST', '/users', fields),
        route('PUT', '/users/:userId', fields),
        route('GET', '/orders'),
    ]
    const plan = planFetch(items, collectionId, first, next, options)

    assert.deepEqual(
        plan.added.map((added) => `${added.method} ${added.path}`),
        ['GET /orders'],
    )
    assert.deepEqual(
        plan.updated.map((change) => change.name),
        ['/users'],
    )
    assert.deepEqual(
        plan.edited.map((change) => change.name),
        ['/users/:id'],
    )
    assert.equal(plan.gone.length, 1)

    const renamed = plan.edited[0].next

    assert.equal(renamed.request.url, '{{baseUrl}}/users/:userId')
    assert.deepEqual(
        renamed.request.pathVariables?.map((row) => row.key),
        ['userId'],
    )

    const saved = byId(fetchedItems(plan, items, collectionId, new Set(), options))
    const post = requests(saved).find((item) => item.request.method === 'POST')!

    assert.match(post.request.body.type === 'raw' ? post.request.body.text : '', /"address"/)
    assert.equal(saved[put.id], undefined, 'an edited body is kept unless chosen')
    assert.ok(Object.values(saved).some((item) => item.kind === 'folder' && item.name === 'orders'))
})

test('a fetch after toggling comments rewrites untouched bodies only', () => {
    const routes = [route('POST', '/users', fields)]
    const items = byId(buildProjectItems('shop', routes, 'http://x', 0, options))
    const collectionId = Object.values(items).find((item) => item.kind === 'collection')!.id
    const plan = planFetch(items, collectionId, routes, routes, {
        ...options,
        ruleComments: false,
    })

    assert.deepEqual(
        plan.updated.map((change) => change.parts),
        [['body']],
    )
    assert.equal(plan.edited.length, 0)
})

test('docs/api sync: written once, then an edit in the file comes back as incoming', () => {
    const items = byId(buildProjectItems('shop', [route('GET', '/users')], 'http://x', 0, options))
    const collection = Object.values(items).find((item) => item.kind === 'collection')!
    const path = docsFileName(collection.name)
    const local = normalise(collectionSnapshot(items, collection.id, path))
    const files = toFiles(local)

    assert.deepEqual(Object.keys(files), ['shop.collection.json'])

    const edited = files[path].replace('"name": "/users"', '"name": "List users"')
    const theirs = normalise(parseFiles({ [path]: edited }))
    const comparison = compare(normalise(parseFiles(files)), local, theirs)

    assert.equal(comparison.incoming.length, 1)
    assert.equal(comparison.outgoing.length, 0)
    assert.equal(comparison.conflicts.length, 0)
})
