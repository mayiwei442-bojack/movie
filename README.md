# 电影排行榜

网页支持本地电影海报和 TMDB 电影搜索。推荐 Node.js 24.16 或更高版本，无需安装依赖。

## 配置 TMDB

1. 复制项目中的 `.env.example`，命名为 `.env`。
2. 在 `.env` 中填写 `TMDB_ACCESS_TOKEN`（API 读访问令牌）或 `TMDB_API_KEY`（API 密钥），填写其中一项即可。两项同时填写时优先使用读访问令牌。
3. 在项目目录运行 `node server.cjs`，打开 http://127.0.0.1:3000。
4. 打开“电影海报”，在来源中选择 TMDB。

修改 `.env` 后需要重启服务。服务只监听本机，凭据保存在服务端，不会返回给网页。不要提交或分享 `.env` 文件。

服务启动时优先使用 `TMDB_PROXY` 或 `HTTPS_PROXY`。如果未指定，Windows 下会自动读取已启用的本机 HTTP 代理（127.0.0.1 或 localhost）。代理端口或开关变化后，请重启服务。可在 `.env` 中设置 `TMDB_PROXY=direct` 使用直连。

直接打开 `index.html` 时仍可使用本地海报库。TMDB 搜索需要通过本地服务访问，并需要能够连接 TMDB API 和图片服务。

TMDB 数据和图片的使用受 [TMDB 条款](https://developer.themoviedb.org/docs/faq)约束。非商业使用需要按其要求署名，商业用途需联系 TMDB。项目中原有本地海报的再分发授权尚未确认。
