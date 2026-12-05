/**
 * CNC studio: errors the routes answer with 422 (routes/cncDxf.ts handleError).
 * Exports: InvalidImageError (a picture or design the engine cannot use, with the reason for the user).
 */
export class InvalidImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidImageError';
  }
}
