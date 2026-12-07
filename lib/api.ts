/** Browser fetch for our JSON routes. Throws an Error with the server's message. */
export async function api<T>(path: string, init?: Omit<RequestInit, "body"> & { body?: unknown }): Promise<T> {
  const form = init?.body instanceof FormData;
  const res = await fetch(path, {
    ...init,
    headers: form || init?.body === undefined ? init?.headers : { "content-type": "application/json", ...init?.headers },
    body: form ? (init!.body as FormData) : init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error ?? "Something went wrong. Try again."), { code: data?.code, status: res.status });
  return data as T;
}
