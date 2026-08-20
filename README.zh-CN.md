# dsh-balance-badge

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web UI 的**左下角**加一个实时显示 **DeepSeek API 余额**的小徽标。可自由拖动、位置记忆、每 30 秒自动刷新，全程**不修改任何官方文件、不需要重启服务器**。

[English](README.md) | [中文](README.zh-CN.md)

## 功能

- 🎯 左下角小徽标，实时显示余额（如 `余额 ¥14.65`）
- 🔄 每 30 秒自动轮询刷新；标签页隐藏时暂停、切回立即刷新
- 🖱️ 可**自由拖动**到界面任意位置，位置保存在 `localStorage`，刷新后仍在原地
- 📍 未拖动前自动停靠在侧边栏"设置"按钮上方，不遮挡任何 UI
- 🟢🟠🔴 圆点颜色表示：可用 / 不可用 / 查询失败
- 🔑 复用 harness 已存的 `DEEPSEEK_API_KEY`（Models 设置页填的那个），**无需任何额外配置**，Key 只留在服务器端、不出本机
- 🧩 官方 dist / node_modules **零改动**，升级不会丢失

## 效果截图

![Harness Web UI 左下角的余额徽标](docs/screenshot.png)

> 📸 **占位**——安装后自己截一张图（比如截界面左下角），保存为 `docs/screenshot.png` 并提交即可。

## 工作原理

1. **小代理接口**：宿主插件在 harness 自己的 webServer 上注册一条精确路由 `GET /api/balance`。它通过凭据服务解析 `DEEPSEEK_API_KEY`（取值顺序：环境变量 > `~/.dsh/.credentials.yaml` > `.env`，与 LLM 提供商同源），再代理 DeepSeek 官方接口 `GET https://api.deepseek.com/user/balance`，把结果原样返回给浏览器。接口做了 loopback 校验（只接受 127.0.0.1/localhost）。
2. **index tap 注入**：dsh 每次返回 `index.html` 前会按注册顺序运行一系列"页面变换"（官方自己也在用）。本插件注册一个 tap，把一段零依赖的原生 JS 脚本"缝"进 `</body>` 前。所以徽标代码不落盘在前端包里，刷新页面即有，升级也冲不掉。
3. **补丁热更新**：插件文件放在 `~/.dsh/profiles/web/`（dsh 官方留给用户的扩展位）。dsh 用 chokidar 监听该目录的 `cordis.patch.yml`，文件一变就增量挂载新插件——**全程零重启**。

```
页面徽标（可拖动，位置记忆）
   │  每 30 秒 fetch
   ▼
/api/balance（宿主插件小代理，Key 在服务器端）
   │  Bearer 转发
   ▼
api.deepseek.com/user/balance ──▶ 余额 JSON ──▶ 徽标渲染「余额 ¥14.65」
```

## 安装

1. 把 `balance-plugin.mjs` 复制到 dsh 的 web profile 目录：

   - Windows：`C:\Users\<你的用户名>\.dsh\profiles\web\`
   - macOS / Linux：`~/.dsh/profiles/web/`

2. 编辑该目录下的 `cordis.patch.yml`，把仓库里的 `cordis.patch.yml` 中的 insert 块合并进去：

   ```yaml
   - insert:
       - id: api-balance
         name: ./balance-plugin.mjs?v=1
   ```

3. 等 2~3 秒（补丁热更新自动生效），**刷新浏览器页面（F5）**，左下角即出现余额徽标。

> 安装依赖：dsh 的 webServer 路由、index tap、凭据服务与补丁热更新（HMR）。已在 dsh `0.1.0-rc.6`（Node 24 / Windows）验证。

## 使用

- **拖动**：按住徽标拖到任意位置，松手即记忆；刷新页面后仍在原地
- **悬停**：显示详细状态（可用/不可用 · 每 30 秒自动刷新）
- **隐藏暂停**：切到其他标签页自动暂停轮询，切回立即刷新

## 验证与调试

- 接口自测：浏览器或命令行访问 `http://127.0.0.1:3080/api/balance`，应返回类似

  ```json
  {"ok":true,"is_available":true,"balance_infos":[{"currency":"CNY","total_balance":"14.65","granted_balance":"0.00","topped_up_balance":"14.65"}]}
  ```

- 徽标显示"余额 —"：检查 `DEEPSEEK_API_KEY` 是否已配置（设置 → Models，或 `~/.dsh/.credentials.yaml`）、本机能否访问 `api.deepseek.com`
- 修改插件代码后，把补丁里的 `?v=1` 递增（`?v=2`、`?v=3`…）即可强制热重载（Node ESM 模块缓存按 URL 区分，数字变了才会重新 import）

## 卸载

1. 从 `~/.dsh/profiles/web/cordis.patch.yml` 删除 `api-balance` 那一行
2. 删除 `balance-plugin.mjs`
3. 刷新页面

## 许可

[MIT](LICENSE)
