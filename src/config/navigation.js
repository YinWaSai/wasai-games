/** Tab-scoped library browsing context. No form fields or contact details. */
export const LIBRARY_NAVIGATION = {
  storageKey: 'wasai-library-context-v1',
  restoreKey: 'wasai-library-restore-v1',
  historyKey: 'wasaiLibraryContext',
  maxAgeMs: 2 * 60 * 60 * 1000,
};
