/** What the server said of a refused request, already in the interface's language, if anything. */
export const errorText = (failure: unknown) => (failure as { data?: { message?: string } }).data?.message;
