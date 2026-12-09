/**
 * Exam violation evidence - shared error type.
 * Exports: EvidenceError.
 * The status and code are what the route sends back; the message is safe to show (no ids of other people, no storage keys).
 */
export class EvidenceError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'EvidenceError';
  }
}
