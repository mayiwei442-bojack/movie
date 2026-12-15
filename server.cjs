const http = require('node:http')
const fs = require('node:fs/promises')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')

try { process.loadEnvFile(path.join(__dirname, '.env')) } catch (error) { if (error.code !== 'ENOENT') throw error }
function windowsProxy() {
 if (process.platform !== 'win32') return
 const registry = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
 const read = name => execFileSync('reg.exe', ['query', registry, '/v', name], {
  windowsHide:true, encoding:'utf8', stdio:['ignore','pipe','ignore'], timeout:1500
 })
 try {
  if (!/REG_DWORD\s+0x1\s*$/i.test(read('ProxyEnable'))) return
  const value = read('ProxyServer').match(/REG_SZ\s+(.+)/i)?.[1].trim()
  const address = value?.split(';').find(part=>part.startsWith('https='))?.slice(6) || value
  if (/^(127\.0\.0\.1|localhost):\d{1,5}$/i.test(address)) return 'http://' + address
 } catch { return }
}
const proxy = process.env.TMDB_PROXY || process.env.HTTPS_PROXY || process.env.https_proxy || windowsProxy()
if (proxy && proxy !== 'direct') {
 if (!http.setGlobalProxyFromEnv) throw Error('请使用 Node.js 24.16 或更新版本启用代理')
 http.setGlobalProxyFromEnv({HTTPS_PROXY:proxy, NO_PROXY:process.env.NO_PROXY || process.env.no_proxy})
 console.log('TMDB 已启用代理')
}

// Only retry transient failures on these idempotent reads, including interrupted image bodies.
async function requestTMDB(url, headers, format) {
 for (let attempt=0; ; attempt++) {
  try {
   const response = await fetch(url, {headers, redirect:'error', signal:AbortSignal.timeout(10000)})
   const {status} = response
   if (response.ok) {
    const data = format === 'json' ? await response.json() : Buffer.from(await response.arrayBuffer())
    return {status, data, type:response.headers.get('content-type')}
   }
   await response.body?.cancel()
   if (attempt >= 2 || ![502,503,504].includes(status)) return {status}
  } catch (error) {
   const code = error.cause?.code
   if (attempt >= 2 || (error.name !== 'TimeoutError' &&
    !['UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','ECONNRESET','ETIMEDOUT','EAI_AGAIN'].includes(code))) throw error
  }
  await wait(250 * (attempt+1))
 }
}
const port = Number(process.env.PORT || 3000)
const token = process.env.TMDB_ACCESS_TOKEN
const key = process.env.TMDB_API_KEY
const files = new Map([['/', ['index.html', 'text/html; charset=utf-8']], ['/index.html', ['index.html', 'text/html; charset=utf-8']], ['/movies.js', ['movies.js', 'text/javascript; charset=utf-8']]])
files.set('/tmdb.svg', ['tmdb.svg','image/svg+xml'])
function reply(res, status, body, type = 'application/json; charset=utf-8') {
 res.writeHead(status, {'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store'})
 res.end(type.startsWith('application/json') ? JSON.stringify(body) : body)
}
async function handle(req, res) {
 if (req.method !== 'GET') return reply(res, 405, {error:'不支持的请求'})
 const url = new URL(req.url, 'http://localhost')
 if (files.has(url.pathname)) {
  const [name, type] = files.get(url.pathname)
  return reply(res, 200, await fs.readFile(path.join(__dirname, name)), type)
 }
 if (url.pathname === '/api/movies') {
  if (!token && !key) return reply(res, 503, {error:'请先配置 TMDB 访问令牌或 API 密钥'})
  const query = (url.searchParams.get('query') || '').trim()
  const page = Number(url.searchParams.get('page') || 1)
  if (query.length > 200 || !Number.isInteger(page) || page < 1 || page > 500) return reply(res, 400, {error:'搜索参数无效'})
  const endpoint = new URL(query ? 'https://api.themoviedb.org/3/search/movie' : 'https://api.themoviedb.org/3/movie/popular')
  endpoint.searchParams.set('language', 'zh-CN')
  endpoint.searchParams.set('page', page)
  if(query) { endpoint.searchParams.set('query', query); endpoint.searchParams.set('include_adult','false') }
  if(!token) endpoint.searchParams.set('api_key',key)
  const headers = {accept:'application/json'}
  if (token) headers.Authorization = 'Bearer '+token
  const {status,data} = await requestTMDB(endpoint, headers, 'json')
  if (!data) return reply(res, status, {error:status === 401 ? 'TMDB 凭据无效' : status === 429 ? '搜索频繁，请稍后重试' : 'TMDB 搜索暂时不可用'})
  return reply(res, 200, {page:data.page, total_pages:Math.min(data.total_pages,500), results:data.results.filter(m=>m.poster_path && /^\/[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(m.poster_path)).map(m=>({id:m.id,name:m.title,year:(m.release_date||'').slice(0,4),src:'/api/poster?path='+encodeURIComponent(m.poster_path),poster:true}))})
 }
 if (url.pathname === '/api/poster') {
  const poster = url.searchParams.get('path') || ''
  if (!/^\/[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(poster)) return reply(res, 400, {error:'海报地址无效'})
  const {data,type} = await requestTMDB('https://image.tmdb.org/t/p/w342'+poster, {}, 'image')
  if(!data || !type?.startsWith('image/')) return reply(res, 502, {error:'海报加载失败'})
  res.writeHead(200, {'Content-Type':type, 'Cache-Control':'public, max-age=86400', 'X-Content-Type-Options':'nosniff'})
  return res.end(data)
 }
 return reply(res, 404, {error:'未找到'})
}
http.createServer((req,res)=>handle(req,res).catch(error=>{
 const code=error.cause?.code || error.name
 console.warn('TMDB', code)
 const message = /TIMEOUT/i.test(code) ? '连接 TMDB 超时' :
  code==='ECONNREFUSED' && proxy && proxy!=='direct' ? '无法连接本机代理' :
  code==='ECONNRESET' ? 'TMDB 连接中断' : '无法连接 TMDB，请检查网络'
 if(!res.headersSent) reply(res,502,{error:message})
 else res.destroy()
})).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))
