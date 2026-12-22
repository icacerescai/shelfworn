import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { test } from 'node:test'

test('a malformed URL does not crash the local website preview', async () => {
  const script = `
    import { request } from 'node:http'
    import { serve } from './web/tools/serve.mjs'
    const server = serve()
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const port = server.address().port
    const status = await new Promise((resolve, reject) => {
      request({ host: '127.0.0.1', port, path: '/%ZZ' }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)) }).on('error', reject).end()
    })
    server.close()
    if (status !== 400) throw new Error('expected 400, got ' + status)
  `
  await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { timeout: 10000 })
})
