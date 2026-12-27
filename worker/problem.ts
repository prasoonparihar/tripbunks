/** An expected problem, explained in words the person can act on. */
export class Problem extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
  }
}

export async function readJson<T>(request: Request): Promise<Partial<T>> {
  const body = await request.text();
  if (body.length > 20_000) throw new Problem(413, 'That is too much text.');
  try {
    const value: unknown = JSON.parse(body);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Partial<T>;
  } catch {
    // Falls through to the same message as any other malformed request.
  }
  throw new Problem(400, 'That request did not make sense. Refresh the page and try again.');
}
