/**
 * A plain-text message to ALERT_WEBHOOK_URL (for example an ntfy.sh topic), at most once per
 * key per day per server instance. Without the variable it does nothing. Never throws.
 */
const sent = new Set<string>();

export async function alertOncePerDay(
  key: string,
  message: string,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<void> {
  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url) return;
  const dayKey = `${key}:${now.toISOString().slice(0, 10)}`;
  if (sent.has(dayKey)) return;
  sent.add(dayKey);
  try {
    await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: message,
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    // The log line is still there; an alert that cannot be sent is not worth failing the call.
  }
}
