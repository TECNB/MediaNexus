---
layer: project
load: always
priority: P0
trigger: 在 MediaNexus 前端仓库执行开发、调试、审查或规格工作时常驻生效
summary: MediaNexus 前端仓库入口，提供 Media 根公共规则与前端实施／UI 导航指针及外部文档事实源
key_rules:
  - 公共工作约定、Matt 工作流与提交集成规范统一引用 Media 根 AGENTS.md 及 rules/
  - 编写或审查前端页面、组件与 API 封装前读取 CODING_STANDARDS.md 与 ui-patterns.md
  - 外部产品文档目录 iCloud AI-Coding-Docs/Media 为功能需求事实源
  - 提交身份与中文 Conventional Commit 已由本地 Git hooks 强制拦截，详见 ../rules/commit-standards.md
---

# MediaNexus 项目入口

本仓库是 Media 项目群的前端应用；公共工作流与提交边界见 [Media 根入口](../AGENTS.md)。

## 按需规范导航

- **认证、部署与 Matt 工作流**：[Media 专属工作约定](../rules/media-working-agreements.md)、[Matt 共用适配](../rules/matt-workflow.md)、[需求记录规范](../rules/requirements.md)、[本地 tracker](../rules/local-tracker.md)。
- **前端编码与 UI 导航**：改页面、组件或接口前读取 [前端实施与审查规范](docs/agents/project/CODING_STANDARDS.md)、[UI 导航](docs/agents/project/ui-patterns.md) 及 [GLOSSARY.md](GLOSSARY.md)。
- **提交与集成**：[提交与集成规范](../rules/commit-standards.md)（`TECNB <3489044730@qq.com>` 与英文前缀 + 中文摘要已由本地 Git hooks 强制校验）。

## External Product Docs

- 功能需求事实源：`/Users/tengenchang/Library/Mobile Documents/com~apple~CloudDocs/AI-Coding-Docs/Media`（与仓内历史文档冲突时以此为准）。
