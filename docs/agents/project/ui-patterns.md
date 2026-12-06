---
layer: project
load: on-demand
priority: P2
trigger: 查找 MediaNexus 布局、导航、基础控件、资源搜索、控制台或 API 入口时
summary: MediaNexus 前端代码与 UI 入口导航表，供改 UI 前定位真实组件与调用方
---

# 前端代码与 UI 导航

改 UI 前读组件接口与真实调用，再按需求组合；不把历史示例字段或单个页面布局推广为全局规则。

| 场景 | 入口 | 核对重点 |
|---|---|---|
| 布局与导航 | src/layouts/admin-layout.tsx、src/components/layout/sidebar.tsx、src/router/index.tsx | 管理员与用户路由、当前布局、返回及导航上下文 |
| 基础控件 | src/components/ui/、src/lib/utils.ts | 现有 Radix/shadcn 风格、cn、原生按钮与键盘语义 |
| 资源搜索 | src/pages/resources/index.tsx、src/components/resources/ | 分类／模式、请求取消、卡片反馈与高级选项 |
| API 封装 | src/lib/api/、src/lib/axios.ts、src/lib/java-api.ts | 每个能力的真实 client、响应包装与错误处理 |
| 控制台 | src/pages/dashboard/ | 正式页面与原型入口区分；保留用户已有改动 |
| 业务类型 | src/types/ | 后端 DTO、枚举、可空字段和表单适配 |

不要从已退役的占位页面或初始化文档推断当前功能；先检查路由和当前调用方。
