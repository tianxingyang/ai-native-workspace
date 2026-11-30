# T3 Code 源码参考：CoSeat 的 Agent 适配层

参考快照：上游 main 71b2abecf15d29f9a973b505652cc1c39e4771ef。仅源码阅读，未引入代码、依赖、运行配置或凭据。

| 源码 | CoSeat 可以采用的做法 |
| --- | --- |
| [ProviderAdapter](https://github.com/pingdotgg/t3code/blob/71b2abecf15d29f9a973b505652cc1c39e4771ef/packages/provider-core/src/server/ProviderAdapter.ts) · [Providers 设计约束](https://github.com/pingdotgg/t3code/blob/71b2abecf15d29f9a973b505652cc1c39e4771ef/docs/internals/03_providers.md#L173-L196) | 适配器声明操作能力；应用以自己的 Task、Run、成员和线程 ID 为准。厂商会话和 turn 只是绑定到执行实例的引用。同一接口的两个账户不能共用可变会话状态。只支持经验证的操作，不伪装「只读」「可恢复」或「可取消」。 |
| [ACP 会话运行器](https://github.com/pingdotgg/t3code/blob/71b2abecf15d29f9a973b505652cc1c39e4771ef/packages/provider-acp/src/server/AcpSessionRuntime.ts#L1747-L1776) · [Grok 薄适配](https://github.com/pingdotgg/t3code/blob/71b2abecf15d29f9a973b505652cc1c39e4771ef/packages/provider-grok/src/server/adapter.ts#L63-L105) | 复用 ACP stdio 连接、能力握手和事件归一；厂商差异留在独立适配器。恢复过程的历史回放不能当成本轮进度或再发群消息。先使用已公开的能力，不照搬厂商私有 RPC、兼容分支或猜测的恢复信号。 |
| [ACP 取消与事件收尾](https://github.com/pingdotgg/t3code/blob/71b2abecf15d29f9a973b505652cc1c39e4771ef/packages/provider-acp/src/server/AcpSessionRuntime.ts#L2502-L2585) · [ACP 权限与变更路径](https://github.com/pingdotgg/t3code/blob/71b2abecf15d29f9a973b505652cc1c39e4771ef/packages/provider-acp/src/server/clientPolicy.ts#L98-L171) | 取消通知发出、收到厂商终止结果、本地进程确实停止，是不同事实。操作路径无法判断时不能当作没有修改；不自动批准未知请求。CoSeat 不把厂商的审批项当作自己发放的权限。 |
| [Windows 实例环境合并](https://github.com/pingdotgg/t3code/blob/71b2abecf15d29f9a973b505652cc1c39e4771ef/packages/provider-core/src/server/instanceEnvironment.ts#L6-L33) | 参考环境变量名在 Windows 下的大小写去重。CoSeat 用显式白名单构建子进程环境，不直接继承这一 helper 的默认环境；不同订阅/API 模式和实例密钥不混用。 |

## 不照搬

- T3 Code 的跨厂商委派可参考生命周期，但不替代 CoSeat 的群/线程受众、任务归属、两种调度模式或发布回执。OpenViking 与权限仍由 CoSeat 的记忆网关决定。厂商事件只报运行事实，不能直接变成群消息、转授权或完成凭证。
- 不整包引入 T3 控制面、依赖栈、授权逻辑、品牌或默认配置。按各厂商官方接口及允许的使用场景设计；别的产品使用某条路径，不是 CoSeat 同样获得许可的依据。
- 上游快照的[根许可证](https://github.com/pingdotgg/t3code/blob/71b2abecf15d29f9a973b505652cc1c39e4771ef/LICENSE)是 MIT。如果后续确实复用代码，先核对具体文件与第三方依赖的许可，记录上游固定提交、路径、改动并保留适用的版权和许可声明。本次未复制源码。

先按 [ADR 0004](adr/0004-official-agent-provider-interfaces.md) 接一条薄的 Codex App Server 生命周期；再做共享 ACP 层。验证是防止重放、错发和错误权限声明的工程检查，不是调度对比题库。
