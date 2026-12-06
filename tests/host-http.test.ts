import { createServer, request, type RequestListener, type RequestOptions, type Server } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestHttp } from './__fixtures__/http.js'

vi.mock('node:http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:http')>()
  return { ...actual, request: vi.fn(actual.request) }
})

let server: Server | undefined
async function listen(handler: RequestListener): Promise<string> {
  server = createServer(handler)
  await new Promise<void>((resolve, reject) => {
    server!.once('error', reject)
    server!.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('missing address')
  return `http://127.0.0.1:${address.port}/probe`
}

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  if (server) {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()))
    server = undefined
  }
})

describe('host HTTP transport', () => {
  it('sends JSON and preserves status, lowercase headers and binary response bytes', async () => {
    const payload = Buffer.from([0, 255, 0x50, 0x4b, 128])
    let received = ''
    let contentType: string | undefined
    const url = await listen((req, res) => {
      contentType = req.headers['content-type']
      req.setEncoding('utf8')
      req.on('data', (chunk) => { received += chunk })
      req.on('end', () => {
        res.writeHead(409, { 'Content-Type': 'application/octet-stream', 'X-Probe': 'yes' })
        res.end(payload)
      })
    })
    const body = JSON.stringify({ text: '中文', revision: 4 })
    const captured = await requestHttp(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    expect(received).toBe(body)
    expect(contentType).toBe('application/json')
    expect(captured.status).toBe(409)
    expect(captured.headers['x-probe']).toBe('yes')
    expect(captured.contentType).toBe('application/octet-stream')
    expect(captured.body).toEqual(payload)
  })

  it('uses HTTP request for a fetch-restricted URL without relying on a fixed listening port', async () => {
    const url = await listen((_req, res) => res.end('ok'))
    const actual = await vi.importActual<typeof import('node:http')>('node:http')
    const restrictedUrl = 'http://127.0.0.1:10080/probe'
    // Route the socket to our ephemeral listener; the helper still receives the restricted URL.
    vi.mocked(request).mockImplementationOnce(((input: string, options: RequestOptions) => {
      expect(input).toBe(restrictedUrl)
      return actual.request(url, options)
    }) as typeof request)
    const fetchStub = vi.fn(() => { throw new Error('fetch must not be called') })
    vi.stubGlobal('fetch', fetchStub)
    expect((await requestHttp(restrictedUrl)).body.toString()).toBe('ok')
    expect(fetchStub).not.toHaveBeenCalled()
    expect(request).toHaveBeenCalledOnce()
  })

  it('rejects a connection reset with the URL and original cause', async () => {
    const url = await listen((req) => req.socket.destroy())
    await expect(requestHttp(url)).rejects.toMatchObject({
      message: expect.stringContaining(url),
      cause: expect.objectContaining({ code: 'ECONNRESET' }),
    })
  })

  it('rejects a truncated response rather than returning partial bytes', async () => {
    const url = await listen((_req, res) => {
      res.writeHead(200, { 'content-length': '100' })
      res.write('partial', () => res.destroy())
    })
    await expect(requestHttp(url)).rejects.toMatchObject({ message: expect.stringContaining(url) })
  })

  it.each([false, true])('times out and closes the socket (response started: %s)', async (started) => {
    let closed!: () => void
    const socketClosed = new Promise<void>((resolve) => { closed = resolve })
    const url = await listen((_req, res) => {
      res.on('close', closed)
      if (started) { res.writeHead(200); res.write('partial') }
    })
    await expect(requestHttp(url, { timeoutMs: 1000 })).rejects.toThrow(`HTTP request failed (${url}): timed out after 1000ms`)
    await socketClosed
  })

  it('includes malformed URLs in synchronous request errors', async () => {
    await expect(requestHttp('http://127.0.0.1:65536/')).rejects.toMatchObject({
      message: expect.stringContaining('http://127.0.0.1:65536/'),
      cause: expect.objectContaining({ code: 'ERR_INVALID_URL' }),
    })
  })
})
