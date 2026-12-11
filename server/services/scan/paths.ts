/** `{id}`, `<id>`, `:id(\\d+)` and `{id:[0-9]+}` all become `:id`. */
export function toPathVariables(path: string): string {
    return path
        .replace(/\{\*?(\w+)(?::[^}]*)?\}/g, ':$1')
        .replace(/<(?:\.\.\.)?(\w+)(?::[^>]*)?>/g, ':$1')
        .replace(/:(\w+)(?:\([^)]*\))?\??/g, ':$1')
}

/** Joins path pieces with one `/` between them, a leading `/`, and no trailing `/`. */
export function joinPaths(...pieces: string[]): string {
    const joined = pieces
        .map((piece) => piece.trim())
        .filter(Boolean)
        .join('/')
        .replace(/\/{2,}/g, '/')
    const path = toPathVariables(`/${joined}`.replace(/\/{2,}/g, '/'))

    return path.length > 1 ? path.replace(/\/$/, '') : path
}
