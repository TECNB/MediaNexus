# 任务日志 UI

## 范围与契约

- 任务详情默认展示五阶段：已创建 → 下载中 → 整理中 → 入库中 → 已完成；下载进度合并，异常单独保留。
- DEBUG 详情为任务本地的显示开关，默认关闭；任务身份变化重置，无写请求或全站调试开关。
- 沿用 OpenListTaskCenterLog 和既有 before/after 分页 API，不依赖新增后端字段。
- 旧资源日志地址已通过 LegacyResourceIngestRedirect 指向任务中心，无需修改旧页；Quark、automation、字幕及共享 OperationalLogPanel 不改动。
- 未读全历史明确提示并提供读取全部历史；缺阶段、缺时间、阶段倒退时不伪造耗时或 STRM/Emby/可读性验收结果。
- 复制与下载从最新页逐页读取全部可访问旧历史，生成带边界记录 ID 的快照，包含 DEBUG 且不受显示筛选影响；任何分页读取失败均不生成部分导出。
- 结构化 detail 递归按契约字段白名单显示/导出，普通日志按安全文本规则脱敏，屏蔽凭据、链接与签名查询。安全优先，可能隐藏整段包含敏感关键词的旧日志。

## 验证

- 使用现有 node:test + TypeScript transpile/VM 方式，无新增依赖或 package scripts。
- `node --experimental-strip-types --test test/task-log.test.ts`：正常/失败/legacy/debug、精度、分页/失败边界、脱敏及本地 switch 渲染测试。
- `npx eslint src/lib/task-log.ts src/components/operation-log/task-log-panel.tsx src/pages/tasks/detail.tsx test/task-log.test.ts --max-warnings 0`
- `npm run build -- --outDir <session-scratch>/pat-task-build`（用户明确要求构建，产物在 scratch）。
- 浏览器工具不可用，键盘实际操作、窄屏布局、剪贴板/下载和真实后端联调由父代理验收。
- 按用户限制不提交、不推送、不部署、不递归委派。
