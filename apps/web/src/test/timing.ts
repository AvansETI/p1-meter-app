/**
 * For the first wait after rendering a page or opening a modal, and for a lazy chart, and only
 * there (#157). Such a wait covers a cold Ionic render or chunk plus mocked requests: up to 1.5 s on an idle machine,
 * more than the default 1 s on a busy one. Stays below the 5 s test timeout.
 */
export const PAGE_LOAD = { timeout: 4000 };
