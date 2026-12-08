/**
 * Confine a worker's network access to its own origin.
 *
 * MediaPipe's task runner posts usage telemetry to a Google endpoint from
 * inside the worker, unconditionally, with no option to turn it off. It sends
 * no frames, but the coach promises that opting in contacts nobody, so the
 * analysis worker gets a fetch and XHR that refuse every other origin. The
 * worker only ever needs same-origin requests: the wasm runtime and the two
 * model files.
 */
export function sameOriginFetch(inner: typeof fetch, origin: string): typeof fetch {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), origin)
    if (url.origin !== origin) {
      return Promise.reject(new TypeError(`Blocked cross-origin request to ${url.origin}`))
    }
    return inner(input, init)
  }
}

export function installSameOriginGuard(scope: typeof globalThis = globalThis) {
  const origin = scope.location.origin
  scope.fetch = sameOriginFetch(scope.fetch.bind(scope), origin)

  if (typeof scope.XMLHttpRequest !== 'undefined') {
    const open = scope.XMLHttpRequest.prototype.open
    scope.XMLHttpRequest.prototype.open = function (
      this: XMLHttpRequest,
      ...args: Parameters<XMLHttpRequest['open']>
    ) {
      const url = new URL(String(args[1]), origin)
      if (url.origin !== origin)
        throw new TypeError(`Blocked cross-origin request to ${url.origin}`)
      return open.apply(this, args)
    } as XMLHttpRequest['open']
  }
}
