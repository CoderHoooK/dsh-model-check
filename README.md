# dsh-model-check

判断 DeepSeek Harness (DSH) 里配置的每个模型是否真正可用的小插件。host + client 双面：

- **工具**：注册 `check_models` 工具——枚举所有已注册 provider（`ctx.llm.listProviders()`）各自公示的模型（`ctx.llm.listModels()`），对每个模型发起一次**极小的真实补全请求**（默认 `maxTokens: 64`，且模型支持时显式关闭思考），报告每个模型的状态、失败码、耗时与 token 用量。
- **Web 浮窗**：在 Web 页面右下角渲染一个可最小化/展开的小窗（注册进 `shell.overlay` 浮层槽，点击穿透直到进入窗口本身，不影响页面其它任务）。展开时列出所有 provider 的模型复选框，可「测试全部」或「测试选中」，结果表格就地显示；最小化后收成一个小徽标，显示最近一次汇总。

探测走与真实对话完全相同的 `ctx.llm.stream()` 通道——适配器自己按请求解析连接与凭据，所以一个失败的探测报出的失败码（`AUTH`、`MISSING_CREDENTIAL`、`RATE_LIMIT`、`QUOTA`、`TIMEOUT`、`UNKNOWN_MODEL`…）就是真实对话会遇到的同一个失败。

## 状态语义

| status | 含义 |
|---|---|
| `ok` | 探针完成并返回了可见文本回复 |
| `error` | provider 侧失败（鉴权、限流、配额、网关错误等），`code` 为稳定失败码 |
| `timeout` | 超过配置的 `timeoutMs` 无响应 |
| `invalid` | 模型标识无法解析（如未配置的 model id），未发起网络请求 |
| `cancelled` | 调用方在探测完成前取消了本次调用 |

## 安装

在 DSH 安装目录（本仓库 checkout 根）执行，把 `<路径>` 换成插件目录：

```sh
dsh plugin --profile web add <路径>
```

`dsh plugin` 是对 profile 目录里 pnpm 的转发层：安装成功后会按 `dsh.bundle` 声明自动把 `dsh-model-check` 追加到 `dsh.profile.bundles`。Git 分发同样支持：

```sh
dsh plugin --profile web add github:<owner>/<repo>
```

> 注意：bundle 变化需要**重启目标 profile** 才生效（`package.json` 里新增的 `dsh.client` 段会在启动时扫描并挂载浏览器 bundle）。重启后，页面右下角会出现「模型检查」小窗；在对话里问“检查一下我配置的模型是否可用”则会触发 `check_models` 工具。

## HTTP 路由

Web 浮窗通过同源 fetch 调用以下 host 路由（仅本机回环；均带 `Cache-Control: no-store`）：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/model-check/status` | 已注册 provider 及其公示模型列表 |
| POST | `/model-check/run` | 运行探测批次；body：`{ providers?, models?, maxTokens?, timeoutMs? }`，返回完整 `ModelCheckResult` |

路由在 `webServer` 服务存在时注册（`ctx.inject(['webServer'])`），headless 等无 Web 的组合自动跳过。

## 配置

`cordis.patch.yml` 中的行 id 是 `model-check`，整段 `config` 覆盖式替换：

| 字段 | 默认 | 说明 |
|---|---|---|
| `enabled` | `true` | 总开关；`false` 时不注册工具 |
| `maxTokens` | `64` | 每个探针的输出上限（token） |
| `prompt` | `Reply with exactly the single word: ok` | 探针提示词 |
| `timeoutMs` | `30000` | 单模型超时（毫秒） |
| `concurrency` | `3` | 并发探测数（1–8） |
| `providers` | `[]` | provider 过滤；空 = 所有已注册 provider |
| `models` | `[]` | model id 过滤；空 = 所选 provider 公示的全部模型 |

也可以在 profile 的 `cordis.patch.yml` 里按 id 覆盖（需要重述所需键）：

```yaml
- id: model-check
  config:
    maxTokens: 32
    timeoutMs: 60000
    providers: ['deepseek-official']
```

## 工具参数（按调用覆盖）

`check_models` 支持按调用传 `providers`、`models`、`max_tokens`、`timeout_ms` 过滤/调整；不传则用配置默认值。

## 开发与验证

构建采用官方双程序布局：`tsconfig.host.json`（Node 侧）与 `tsconfig.client.json`（浏览器侧，含 DOM/JSX），共享纯类型 `src/wire.ts`；`tsdown.config.ts` 复用 checkout 的 `clientBundle` 预设，把浏览器侧打进 `lib/client.js`（`window.__ModuleLoader__.load` 包装、CSS Modules 内联、平台模块走模块表、纯度门禁）。devDependencies 用 `link:` 指向本机 Harness checkout（不随包分发）；共享运行时声明为 peerDependencies，运行期由 profile 的安装闭包 / 浏览器模块表提供。

```sh
pnpm typecheck   # tsc host + client --noEmit
pnpm build       # tsc host/client emit + tsdown（lib/index.js + lib/client.js）
pnpm test        # vitest：单元 + 真实服务组合 + 真实 Loader/patch + 真实 HTTP + client 注册/校验
```

验证矩阵：

- 单元测试覆盖探针的状态分类（ok/error/timeout/invalid/cancelled）、枚举与过滤、汇总与渲染。
- 组合测试用真实 `SystemPrompt` + `ToolRuntime` + `LlmRuntime` + 内存假适配器，驱动真实工具注册表执行 `check_models`。
- 真实 HTTP 测试：真实 `WebServer`（随机端口）+ 上述组合，用真实 fetch 打 `/model-check/status` 与 `/model-check/run`（含 400/405 分支）。
- Loader 测试用官方 `boot()`（真实 cordis-plugin-loader）从 `cordis.yml` 挂载本包，断言 `check_models` 注册成功。
- Client 测试（jsdom）断言 `shell.overlay` 注册的 id/order、fiber 卸载/重载清理，以及 wire 校验拒绝畸形响应。
- 真实任务：`dsh --profile headless "调用 check_models 检查所有已配置模型"`（需要可用的凭据）。
- `dsh --profile <scratch> --dump-config` 确认 `model-check` 层以正确 id/name/config 出现；GUI 重启后检查右下角小窗。

## 注意事项

- 每次探测都是**真实计费请求**，只是输出上限很小；批量检查前建议先用 `providers`/`models` 过滤出关心的模型。
- 一个 provider 若公示模型列表为空，会作为提示（note）记录而不是报错——没有模型可探测。
- 推理模型默认会关闭思考（模型支持 `off` effort 时）以保证小输出上限内产生可见文本；无 reasoning 元数据的手写 gateway 模型保持 provider 默认。
- 浏览器浮窗状态（最小化/展开、勾选）只存在于当前页面；刷新后恢复默认。
