/** The page that opens a pull request, or `null` when there is nothing to compare. */
export function pullRequestUrl(url: string, from: string, into: string): string | null {
    if (from === into) {
        return null
    }

    const web = url.replace(/\.git\/?$/, '').replace(/\/$/, '')

    if (new URL(web).hostname.includes('gitlab')) {
        const source = encodeURIComponent(from)
        const target = encodeURIComponent(into)

        return `${web}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${source}&merge_request%5Btarget_branch%5D=${target}`
    }

    return `${web}/compare/${into}...${from}`
}
