export const SKIPPED_DIRECTORIES = new Set([
    'node_modules',
    '.git',
    '.hg',
    '.svn',
    'dist',
    'build',
    'out',
    'target',
    'vendor',
    'bin',
    'obj',
    '.next',
    '.nuxt',
    '.output',
    '.gradle',
    '.idea',
    '.vscode',
    '.venv',
    'coverage',
    '__pycache__',
])

export const SOURCE_EXTENSIONS = new Set([
    '.ts',
    '.tsx',
    '.js',
    '.jsx',
    '.mjs',
    '.cjs',
    '.java',
    '.go',
    '.rs',
    '.properties',
])

/** Test code calls APIs more than it serves them. */
export const TEST_FILE =
    /(\.(test|spec)\.[a-z]+$|_test\.go$|\.d\.ts$|(^|\/)(__tests__|tests?|e2e|mocks?)\/)/i

export const MAX_FILES = 4000
export const MAX_FILE_BYTES = 512 * 1024
export const MAX_ROUTES = 3000
export const MAX_DEPTH = 12

export const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const
