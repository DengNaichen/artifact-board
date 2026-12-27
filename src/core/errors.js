export class AppError extends Error {
  constructor(message, status = 400, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export function parseInput(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError('Invalid input.', 400, result.error.issues);
  return result.data;
}

export function errorResponse(error) {
  if (!error.status) console.error(error);
  return {
    error: error.status ? error.message : 'Unable to complete the request.',
    status: error.status ?? 500,
    ...(error.details ? { details: error.details } : {}),
  };
}
