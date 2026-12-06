import { request, type ClientRequest, type IncomingMessage } from 'node:http'

export interface HttpCapture {
  status: number
  headers: Record<string, string>
  body: Buffer
  contentType: string
}

/** Real HTTP transport for route tests; the deadline covers the entire response body. */
export function requestHttp(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {},
): Promise<HttpCapture> {
  return new Promise((resolve, reject) => {
    let response: IncomingMessage | undefined
    let settled = false
    const headers = { ...init.headers }
    const hasHeader = (name: string) => Object.keys(headers).some((key) => key.toLowerCase() === name)
    if (init.body !== undefined) {
      if (!hasHeader('content-length')) headers['content-length'] = String(Buffer.byteLength(init.body))
      if (!hasHeader('content-type')) headers['content-type'] = 'text/plain;charset=UTF-8'
    }
    let req: ClientRequest
    try {
      req = request(url, { method: init.method ?? 'GET', headers, agent: false })
    } catch (cause) {
      reject(new Error(`HTTP request failed (${url}): ${cause instanceof Error ? cause.message : String(cause)}`, { cause }))
      return
    }
    const fail = (cause: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      response?.destroy()
      req.destroy()
      reject(new Error(`HTTP request failed (${url}): ${cause.message}`, { cause }))
    }
    const timer = setTimeout(() => fail(new Error(`timed out after ${init.timeoutMs ?? 15_000}ms`)), init.timeoutMs ?? 15_000)
    req.on('error', fail)
    req.on('response', (res) => {
      response = res
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('error', fail)
      res.on('aborted', () => fail(new Error('response aborted')))
      res.on('close', () => {
        if (!res.complete) fail(new Error('response closed before completion'))
      })
      res.on('end', () => {
        if (settled) return
        if (!res.complete) { fail(new Error('response ended before completion')); return }
        settled = true
        clearTimeout(timer)
        const responseHeaders: Record<string, string> = {}
        for (const [name, value] of Object.entries(res.headers)) {
          if (value !== undefined) responseHeaders[name] = Array.isArray(value) ? value.join(', ') : value
        }
        resolve({
          status: res.statusCode!,
          headers: responseHeaders,
          body: Buffer.concat(chunks),
          contentType: responseHeaders['content-type'] ?? '',
        })
      })
    })
    req.end(init.body)
  })
}
