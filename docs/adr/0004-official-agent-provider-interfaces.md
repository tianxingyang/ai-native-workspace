# ADR 0004：CoSeat 只通过官方接口接入 Agent

状态：接口路线选定，账户、权限、调用和计费未实测。2026-12-01（北京时间）核对公开文档与 VitoYang-PC 已安装命令。

## 接入方式

| Agent | CoSeat 接入 | 身份与计费 |
| --- | --- | --- |
| Codex | 首选官方 App Server 的 stdio 接口。它提供线程、流式事件、审批和中断；单次脚本才优先选官方 Codex SDK 或 CLI。CLI 只在明确配置的执行端运行，不内置到 CoSeat IM。 | 本地采用 App Server 托管的官方 ChatGPT 登录，或独立配置 OpenAI API 凭据。产品自己的 ChatGPT 订阅授权另走官方 Sign in with ChatGPT 资格与注册路线；开源本地方案不等同于任意远程托管也可用。 |
| Claude | 在执行端使用官方 Claude Agent SDK（TypeScript），对接会话、流式事件、工具许可和中断。原版 Claude Code 仍可由本人按 Anthropic 的原生流程使用，跟 CoSeat 自动化分开。 | 用 Anthropic Console API key 或支持的云提供商凭据。不是在 CoSeat 内跳转 Claude.ai 登录来使用 Pro/Max 的 Claude Code 额度，不转接订阅 token；若计划有独立 API credits，按 Anthropic 控制台的实际资格和可用余额。 |
| Antigravity | 官方编辑器式交互接入候选为 agy acp，按支持的产品与计划条件使用，先不对 CoSeat 开启消费订阅无人值守。真正后台执行选官方 Antigravity Python SDK，保持与 Agent 运行接口一致。 | 用户交互只经官方登录；后台 SDK 用 Gemini API key 或 Gemini Enterprise 的云身份。不能把 Google AI 的产品额度当作 API 额度。按 Google FAQ，不包裹消费版 agy -p 作为第三方后台，不自动切账号。 |
| Grok | 用 Grok Build 的官方 ACP（grok agent stdio），可和 Antigravity 共用协议层，但分别握手、适配能力和权限。直接 xAI API 作为独立模式，不把只接模型说成接好了 Grok Build。 | 有人交互时可用官方浏览器登录或设备码（确认具体 Build 权益）；无人值守选 xAI API key 并隔离凭据配置，确保选中真正要用的认证路径。Grok、X 订阅和 API 额度不默认互通。 |

## 执行边界

- 调度方式不决定认证方式。总调度与自主认领共用 RuntimeAdapter。厂商会话只执行获准任务；CoSeat 才能认领、变更审批状态、校验当前来源和受众、发布原线程回执。OpenViking 仍通过 CoSeat 记忆网关提供可读取的上下文。
- Worker 在独立目录按显式版本、启动方式、凭据种类、可用能力和工具范围启用。别把握手或 --help 当作模型调用成功。无官方能力就明确不支持，不能把会话中断请求已收当作执行已停止。不使用逆向网页接口、抓取 cookies/私有 token、未获厂商许可的桥接或自动账号轮换。
- 默认关闭。订阅和 API 是不同的显式配置。遇到额度耗尽、认证失败或后台不可用，记录阻塞；不静默切 API、不串账号、不随父会话继承广泛权限。凭据留在独立执行端，不能进群聊、日志或 OpenViking；开启新账户、真实资料或会计费流量前另行确定范围。
- 实现顺序：先用无正式数据的隔离工作目录验证 Codex App Server 的协议与最小生命周期，再复用 ACP 客户端验证 Grok、Antigravity 的能力与权限，Claude SDK 保持独立适配。不做调度比较题库，也不把接入顺序当作调度方案结论。

## T3 Code 源码参考

借鉴协议与生命周期的边界，不接手 CoSeat 的 IM、记忆、授权或调度。见[固定提交的源码导读](../t3-code-provider-reference.md)。

## 机器核对与来源

VitoYang-PC 命令检查：Codex CLI 0.172.0 提供 App Server stdio；Claude Code 2.1.332 已安装，但这不是 SDK 安装或凭据验证；Antigravity CLI 1.5.20 提供 ACP stdio；Grok Build 1.0.92 提供 ACP stdio。未读账号登录态、未新建 Agent 会话、无模型、未改凭据或部署。

- OpenAI：[Codex App Server](https://learn.chatgpt.com/docs/app-server) · [Sign in with ChatGPT 的订阅使用范围](https://developers.openai.com/siwc/token-sharing-open-source)。
- Anthropic：[Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) · [认证合规](https://code.claude.com/docs/en/legal-and-compliance) · [订阅的独立 API credits](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers)。
- Google：[Antigravity ACP](https://antigravity.google/docs/cli/acp/) · [后台 SDK](https://antigravity.google/docs/sdk/overview/) · [消费版限制](https://antigravity.google/docs/faq)。
- xAI：[Grok Build ACP](https://docs.x.ai/build/cli/headless-scripting#acp) · [认证方式](https://docs.x.ai/build/enterprise#authentication)。
