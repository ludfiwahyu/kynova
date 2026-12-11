export type FieldType = 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object' | 'unknown'

/** One field of a request body, with the rules its validation declares. */
export interface ScannedField {
    name: string
    type: FieldType
    required: boolean
    /** Length of a string, or number of items of an array. */
    minLength?: number
    maxLength?: number
    /** Value of a number. */
    min?: number
    max?: number
    /** `email`, `uuid`, `url`, `date`. */
    format?: string
    pattern?: string
    enum?: string[]
    /** Fields of a nested object, or of each item of an array of objects. */
    fields?: ScannedField[]
}

/** One endpoint found in a project's source code. */
export interface ScannedRoute {
    /** Upper case, such as `GET`. */
    method: string
    /** The full path with `:name` for path variables, such as `/api/users/:id`. */
    path: string
    /** The source file, relative to the scanned folder, with `/` separators. */
    file: string
    line: number
    framework: string
    /** The JSON body's fields, when the handler names a class, struct or schema the scan could read. */
    body?: ScannedField[]
}

export interface ScanResult {
    /** The folder's name, used as the collection name. */
    name: string
    routes: ScannedRoute[]
    filesRead: number
    /** Frameworks that produced at least one route. */
    frameworks: string[]
    /** What the scan could not do, in words fit to show. */
    notes: string[]
}
