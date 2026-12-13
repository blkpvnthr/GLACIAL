// Shared test support for the chart components. NOT a test file.
// jsdom has no ResizeObserver, so we install a recording mock that lets tests assert
// observe/disconnect calls and manually drive a resize.
import { vi } from 'vitest'

export class MockResizeObserver {
  static instances: MockResizeObserver[] = []
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
  callback: ResizeObserverCallback

  constructor(cb: ResizeObserverCallback) {
    this.callback = cb
    MockResizeObserver.instances.push(this)
  }

  /** Simulate a container resize to `width` px. */
  fire(width: number): void {
    this.callback(
      [{ contentRect: { width } } as unknown as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    )
  }

  static reset(): void {
    MockResizeObserver.instances = []
  }

  static last(): MockResizeObserver | undefined {
    return MockResizeObserver.instances[MockResizeObserver.instances.length - 1]
  }
}

export function installResizeObserverMock(): void {
  MockResizeObserver.reset()
  vi.stubGlobal('ResizeObserver', MockResizeObserver)
}
