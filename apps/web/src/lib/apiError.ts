export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Not found') => new ApiError(what, 404, 'not_found');
export const forbidden = (what = 'Not allowed') => new ApiError(what, 403, 'forbidden');
export const badRequest = (what: string) => new ApiError(what, 400, 'bad_request');
export const signInRequired = () =>
  new ApiError('Sign in to use friends and challenges.', 401, 'sign_in_required');
export const offline = () =>
  new ApiError("Can't reach Gauntlet. Check your connection.", 0, 'offline');
