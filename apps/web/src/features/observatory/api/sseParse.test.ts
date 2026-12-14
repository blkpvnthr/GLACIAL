import { describe, it, expect } from 'vitest'
import { parseSseStream } from './sseParse'

describe('parseSseStream (incremental text/event-stream reader)', () => {
  it('parses a single complete data event and leaves no remainder', () => {
    const { events, rest } = parseSseStream('data: hello\n\n')
    expect(events).toEqual([{ data: 'hello' }])
    expect(rest).toBe('')
  })

  it('captures the id: line as the resume cursor alongside the data', () => {
    const { events, rest } = parseSseStream('id: 5\ndata: {"seq":5}\n\n')
    expect(events).toEqual([{ id: '5', data: '{"seq":5}' }])
    expect(rest).toBe('')
  })

  it('joins multiple data: lines of one event with newlines (SSE spec)', () => {
    const { events } = parseSseStream('data: a\ndata: b\n\n')
    expect(events).toEqual([{ data: 'a\nb' }])
  })

  it('splits multiple events in one buffer', () => {
    const { events, rest } = parseSseStream('data: a\n\ndata: b\n\n')
    expect(events).toEqual([{ data: 'a' }, { data: 'b' }])
    expect(rest).toBe('')
  })

  it('buffers an incomplete trailing event as rest (no terminator yet)', () => {
    const { events, rest } = parseSseStream('data: a\n\ndata: part')
    expect(events).toEqual([{ data: 'a' }])
    expect(rest).toBe('data: part')
  })

  it('ignores comment-only chunks (keepalive colon lines)', () => {
    const { events, rest } = parseSseStream(': keepalive\n\n')
    expect(events).toEqual([])
    expect(rest).toBe('')
  })

  it('strips exactly one leading space after the field colon', () => {
    expect(parseSseStream('data:hello\n\n').events).toEqual([{ data: 'hello' }])
    expect(parseSseStream('data:  hello\n\n').events).toEqual([{ data: ' hello' }])
  })
})
