import assert from 'node:assert/strict'
import { test } from 'node:test'

import { lineDiff } from './lineDiff'

const show = (before: string, after: string) =>
    lineDiff(before, after).map(
        (line) =>
            `${
                {
                    same: ' ',
                    added: '+',
                    removed: '-',
                }[line.kind]
            }${line.text}`,
    )

test('marks changed lines and keeps the shared ones once', () => {
    assert.deepEqual(show('a\nb\nc', 'a\nB\nc\nd'), [' a', '-b', '+B', ' c', '+d'])
})

test('a side with nothing is all added or all removed', () => {
    assert.deepEqual(show('', 'a\nb'), ['+a', '+b'])
    assert.deepEqual(show('a', ''), ['-a'])
})
