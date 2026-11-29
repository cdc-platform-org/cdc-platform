/**
 * Knowledge base - the one error type of the library services (folders, documents, curator runs).
 * Exports: KnowledgeLibraryError.
 *
 * `status` is the HTTP status the admin routes answer with, `code` a stable machine word the admin UI can show.
 */
export class KnowledgeLibraryError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number = 422) {
    super(message);
    this.name = 'KnowledgeLibraryError';
  }
}
