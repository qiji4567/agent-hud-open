export type HubRequest = (method: string, params?: unknown) => Promise<unknown>;

export async function webRequest(method: string, params?: unknown) {
  const change = method === "hub.change";
  const response = change
    ? await fetch("/api/change", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Agent-Hub": "1" },
        body: JSON.stringify(params),
      })
    : await fetch("/api/state", { cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
