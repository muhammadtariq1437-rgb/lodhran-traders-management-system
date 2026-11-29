export class AppError extends Error {
  constructor(message: string, public code: string = "BAD_REQUEST", public details?: unknown) {
    super(message);
  }
}
export class PermissionError extends AppError {
  constructor(message = "You do not have permission to perform this action.") { super(message, "FORBIDDEN"); }
}
export class NotFoundError extends AppError {
  constructor(message = "Record not found.") { super(message, "NOT_FOUND"); }
}
export type ActionResult<T = unknown> = { ok: true; data: T; message?: string } | { ok: false; error: string; fieldErrors?: Record<string, string[]> };
