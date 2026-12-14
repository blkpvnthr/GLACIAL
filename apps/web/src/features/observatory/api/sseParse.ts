/**
 * Pure, renderer-free incremental parser for a `text/event-stream` (SSE) body — the transport
 * the Observatory live telemetry now rides (replacing the WebSocket proxy) so it works on hosts
 * without long-lived server sockets (e.g. Vercel Functions). Unit-tested in sseParse.test.ts.
 *
 * It is fed the decoded text accumulated so far and returns every COMPLETE event plus the
 * leftover (an unterminated trailing event) to carry into the next chunk. It fabricates nothing:
 * a comment-only chunk (`: keepalive`) yields no event, and `data:` payloads are returned
 * verbatim for the caller to JSON.parse (malformed frames are the caller's concern).
 */
export interface SseEvent {
  /** The concatenated `data:` lines of one event (verbatim; caller parses JSON). */
  data: string
  /** The `id:` line, when present — the resume cursor (Last-Event-ID on reconnect). */
  id?: string
}

/** Strip exactly one optional leading space after the field colon (per the SSE spec). */
function fieldValue(line: string, prefix: string): string {
  const raw = line.slice(prefix.length)
  return raw.startsWith(' ') ? raw.slice(1) : raw
}

/**
 * Parse all complete events (separated by a blank line) from `buffer`, returning them plus the
 * unterminated remainder. Events carrying no `data:` line (pure comments/keepalives) are dropped.
 */
export function parseSseStream(buffer: string): { events: SseEvent[]; rest: string } {
  const chunks = buffer.split('\n\n')
  const rest = chunks.pop() ?? '' // last chunk has no terminator yet → carry forward
  const events: SseEvent[] = []

  for (const chunk of chunks) {
    const dataLines: string[] = []
    let id: string | undefined
    for (const line of chunk.split('\n')) {
      if (line.startsWith('data:')) dataLines.push(fieldValue(line, 'data:'))
      else if (line.startsWith('id:')) id = fieldValue(line, 'id:')
      // `:` comment lines and unknown fields are ignored.
    }
    if (dataLines.length === 0) continue // comment-only chunk → not an event
    const event: SseEvent = { data: dataLines.join('\n') }
    if (id !== undefined) event.id = id
    events.push(event)
  }
  return { events, rest }
}
