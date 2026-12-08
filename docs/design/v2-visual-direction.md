# cf-blog 管理端 · v2 视觉方向规范（ngx-admin / Eva Design System）

> 版本 **v2.23（锁版）** · 2026-12-07（v2.1 起所有色值、字号、圆角、间距已对照官方源码核实，见附录 A；v2.2 修正侧栏折叠态内边距、选中竖条、焦点环 offset；**v2.3 补齐焦点环「第一类/第二类」落地细则与深色实色环；v2.4 补纯 CSS 条的百分比基准坑；v2.5 收 team-lead 拍板裁定与深色表消歧；v2.6 对齐 `.chart-fill` 命名并按实读代码修正旧 CSS 冲突清单；v2.7 修正图表事实（全站不出 SVG 面积图）；v2.8 撤销伪 bug + 左竖条规则；v2.9 补行号与 SVG 零存在的机械验收；v2.10 竖条改 3px/4px 分档 + 三重区隔；v2.11 锁版；v2.12 弃用裸行号；v2.13–v2.16 竖条往返 5 次后定稿 4px/3px（**按改动面最小收敛**）；v2.16 用通用判据替代元素枚举、toast info 图标本期不做；v2.17 撤回错误指派；v2.18 补第一类焦点前提；v2.19 焦点扩四类 + 竖条维度分两层；v2.20 补三种失效类型表；v2.21 细分②③并给出③类排查句；v2.22 补「修复验收标准 = 给出检索方式」；**v2.23 补「重复内容按维护方分类处置」**，见附录 C）
> 替代关系：**本文整体替代 v1（Apple HIG）方案**。`admin/src/styles/tokens.css`、`ui.css`、`admin/design/preview.html` 按本文整体改写，**不并行保留两套**。信息架构、页面清单、交互逻辑仍以 `admin-ui-design.md` 为准（该文件第 5 章「设计令牌」作废，以本文为准）。
> 参考实现：ngx-admin（Akveo）+ Nebular + Eva Design System 默认 Light / Dark 主题。
> 硬约束：**不引入任何新 npm 依赖**。全部视觉由纯 CSS + 内联 SVG + 现有 React 能力实现。
> 落地状态：本文只定方向与取值，不改代码。

**为什么换方向**：v1 按 Apple HIG 做的是「消费品/iOS 观感」——大圆角、毛玻璃、含蓄阴影、宽留白、17px 起跳的字号。后台管理页的用户心智是「工作台」：信息密度高、扫描为主、状态要一眼可辨。ngx-admin 的观感（小圆角、1px 边框分层、冷灰蓝底 + 纯白卡片、13–15px 基线、紧凑按钮）正是这种心智的成熟解。

**一个必须先说清的纠正**：ngx-admin 的按钮**不是**全圆角。Nebular 提供三种 shape：`shape-rectangle`（`0.25rem`，**默认**）、`shape-semi-round`（`0.75rem`）、`shape-round`（`1.5rem`，pill）。参考截图里显示为 pill 的「CONTACT US / LEARN MORE / STAR US」是营销 banner 里显式指定 shape 的少数按钮；**表格行操作、工具栏、表单按钮默认都是 4px 方角**。本文据此区分「普通按钮 4px」与「pill 仅用于主 CTA / 标签 / 分段控件」，详见 5.1。

---

## 0. 阅读指引与事实边界

### 0.1 本文能改什么

| 范围 | 是否由本文决定 |
|---|---|
| 色值、字号、圆角、边框、间距、栅格、图表外观、图标风格 | ✅ 本文定稿 |
| 页面信息架构、路由、字段、接口调用 | ❌ 以 `admin-ui-design.md` 为准 |
| 组件 API 签名（`Badge` / `Segmented` / `Pagination` / `Field` 等） | ❌ 保持 `admin/src/ui/components.tsx` 现有签名不变 |
| class 命名 | ⚠️ 沿用现有 `ui-` 前缀与既有类名，本文只规定它们的外观 |

### 0.2 项目事实基线（视觉方案不得越界）

来自 `admin/src/types.ts`、`schema.sql`、`src/routes/admin/*`：

- **真实实体**：`posts`（draft/published/archived）、`pages`（+ `nav_items`）、`comments`（pending/approved/spam/deleted）、`media_assets` + `media_locations`（provider/health）、`analytics`（days/topPaths/referers/devices/countries/uv）、`publish_jobs`（pending/processing/completed/failed）、`settings`（modules/site/media）、`backups`。
- **不存在**：分类表、独立标签表、`posts.cover` 封面字段、批量操作接口、多用户/角色、评论嵌套层级（只有 `parent_id` 一层）。
- **数据可用性分页（关键，决定图表方案）**：

| 页面 | 调用的接口 | 是否含时间序列 |
|---|---|---|
| 仪表盘 `#/dashboard` | 仅 `dashboardApi.get()` → `/api/admin/dashboard` | ❌ **`DashboardData` 没有 `days[]`**，只有计数与最近 N 条 |
| 访问统计 `#/analytics` | `analyticsApi.get(days)` → `/api/admin/analytics?days=` | ✅ 有 `days[]`、`uv[]`、`topPaths`、`referers`、`devices`、`countries` |

> 结论（v2.7 修正，实读代码核实）：**全站不画趋势曲线/面积图**。仪表盘无 `days[]`（画不出）；统计页虽有 `days[]`，但现有实现是**横向 CSS 条**，团队已裁定本期不引入 SVG 图表（见 §7.7）。两页的实际图形态都只有「横条 / 表格」。

- **视觉后果**：不做「分类管理」「标签管理」「封面上传区」「批量选择列」的视觉设计。

### 0.3 与上一版的取舍总览

一句话概括：**卡片圆角 16→4px、阴影→1px 边框、17px 基线→13/15px 双基线、244px 文字侧栏→56px 图标栏（Eva compact 精确值）、主色 #007aff→#3366ff、卡片内边距 24→`16px 24px`**。完整对照见第 10 章。

---

## 1. 设计原则（5 条，作为后续所有取舍的判据）

1. **层级靠「色差 + 边框」，不靠阴影。** 页面底 `#edf1f7`（`basic-300`），卡片 `#ffffff`（`basic-100`），1px 边框 `#e4e9f2`（`basic-400`）。Eva 源码里 `card-shadow: none` 是显式设定，不是遗漏——这是必须遵守的原始决策。阴影只给浮层。
2. **密度优先于呼吸感。** 表格行高 48px（紧凑 40px），卡片内边距 `1rem 1.5rem`（16/24px），卡片间距 `1.5rem`（24px）。中文 13–15px 是基线。任何为了「好看」而放大的间距都属于返工点。
3. **形状分两类，不许混用。** 容器（卡片/输入框/下拉/弹窗）= **4px**（Eva 全系统唯一的基础圆角 `0.25rem`）；操作（标签/chip/分段控件/主 CTA）= **pill**。表格行操作与工具栏按钮坚持 4px，这样「密」与「重」的对比才成立。
4. **语义色只表达状态，不表达装饰。** 蓝 = 主操作/选中，绿 = 成功/增长，红 = 错误/危险，橙 = 警告/待处理，青蓝 = 信息进行中。每种色有「实底」「浅底（8%）」「文字」三种用法，文字用法必须自证对比度（第 3 章）。
5. **数据密而不挤。** 数字列右对齐 + `font-variant-numeric: tabular-nums`；次要信息降级到 `text-hint`；但不得用 11px 以下字号堆信息。

### 1.1 明确「避免什么」

| 避免 | 原因 |
|---|---|
| 卡片/输入框 `border-radius > 4px`、毛玻璃 `backdrop-filter` | Eva 全系统只有 `0.25rem` 一个基础值；毛玻璃是 v1 残留 |
| 静态卡片带 `box-shadow` | Eva 显式 `card-shadow: none` |
| `#8f9bb3`（`basic-600`）作为正文/次要文字 | 白底 2.80:1，不达 AA（3.2） |
| 所有按钮都做成 pill | 见文首纠正；表格行操作必须 4px |
| 中文标题用 700 | Eva 的 heading 是 700，但那是 Open Sans 拉丁字；中文 700 在 15px 下笔画粘连，统一降 600 |
| 把 `#0095ff` 当正文信息文字 | 白底 3.11:1 |
| 给表格同时加斑马纹 + 网格线 + 悬停高亮 + 边框 | 选一种：横线为主、悬停变色为辅 |
| 在仪表盘画趋势曲线 | 无时间序列数据源（见 0.2） |
| 图表用 3D / 阴影 / 多重描边 | 参考图是扁平渐变面积图 |

---

## 2. 配色定稿

### 2.1 取值来源与推导规则

全部色值来自 **Nebular `default` / `dark` 主题的 `color-basic-100…1100` 灰阶**（源码核实，见附录 A）。这套灰阶本身就是一个 **H≈220–229 的冷蓝灰家族**，`#3366ff`（H225）是它的天然主色——这就是参考图「顺眼」的根本原因：**所有中性色与强调色同色温**，不是靠单个颜色好看。

Eva 的语义分组规则（直接沿用，好处是落地时变量名与官方文档一一对应）：

```
background-basic-color-1 = basic-100   卡片、弹窗
background-basic-color-2 = basic-200   表头、卡片内嵌分区
background-basic-color-3 = basic-300   页面底
background-basic-color-4 = basic-400   进度槽、滚动条
border-basic-color-1..5   = basic-100 / 200 / 300 / 400 / 500
text-basic-color          = basic-800
text-hint-color           = basic-600（本文修正，见 3.2）
```

深色主题**不是简单取反**：Nebular dark 把 `background-basic-color-1` 映射到 `basic-800`、`-2`→`basic-900`、`-3`→`basic-1000`、`border-basic-color-4`→`basic-1100`，`text-basic-color`→`basic-100`。本文沿用这套映射。

### 2.2 基础灰阶（两套主题共用，唯一真源）

| Token | HEX | HSL | 备注 |
|---|---|---|---|
| `basic-100` | `#ffffff` | 0 0% 100% | |
| `basic-200` | `#f7f9fc` | 216 45% 98% | |
| `basic-300` | `#edf1f7` | 216 38% 95% | **页面底色** |
| `basic-400` | `#e4e9f2` | 219 35% 92% | **卡片边框** |
| `basic-500` | `#c5cee0` | 220 30% 83% | |
| `basic-600` | `#8f9bb3` | 220 19% 63% | Eva 的 `text-hint` 原值；**本文不用于浅色正文** |
| `basic-700` | `#2e3a59` | 222 31% 27% | 白底 11.26:1 |
| `basic-800` | `#222b45` | 225 34% 20% | **正文色 / 深色卡片底** |
| `basic-900` | `#192038` | 224 39% 16% | 深色表头 / 浮层 |
| `basic-1000` | `#151a30` | 229 39% 14% | **深色页面底** |
| `basic-1100` | `#101426` | 227 43% 11% | 深色卡片边框 |

### 2.3 语义色（Nebular 精确值，两套主题共用色相）

| Token | HEX | HSL | Eva 用途 |
|---|---|---|---|
| `primary-400` | `#598bff` | 222 100% 67% | 深色主题 hover（Nebular `color-primary-hover`） |
| `primary-500` | `#3366ff` | 225 100% 60% | 默认主色 |
| `primary-600` | `#274bdb` | 225 69% 50% | 浅色主题 hover/focus/active |
| `success-500` | `#00d68f` | 160 100% 42% | |
| `success-600` | `#00b887` | 160 100% 36% | |
| `info-500` | `#0095ff` | 205 100% 50% | |
| `info-600` | `#006fd6` | 209 100% 42% | 白底 4.95:1，**可直接作文字** |
| `warning-500` | `#ffaa00` | 40 100% 50% | |
| `warning-600` | `#db8b00` | 38 100% 43% | |
| `danger-500` | `#ff3d71` | 344 100% 62% | |
| `danger-600` | `#db2c66` | 340 71% 52% | |

透明刻度（Eva 原生，直接可用）：

| Token | 值 |
|---|---|
| `primary-transparent-100` | `rgba(51, 102, 255, 0.08)` |
| `primary-transparent-200` | `rgba(51, 102, 255, 0.16)` |
| `primary-transparent-300` | `rgba(51, 102, 255, 0.24)` |
| `primary-transparent-400` | `rgba(51, 102, 255, 0.32)` |
| `basic-transparent-100` | `rgba(143, 155, 179, 0.08)` |
| `basic-transparent-200` | `rgba(143, 155, 179, 0.16)` |
| `basic-transparent-600` | `rgba(143, 155, 179, 0.48)`（Eva 的 `text-disabled`） |

### 2.4 浅色主题最终令牌（`[data-theme="light"]` / 默认）

> 命名规则：保留 Eva 官方语义名（便于对照官方文档），加 `--cf-` 前缀避免与任何第三方冲突。落地时 `tokens.css` 直接输出这一段。

| 语义组 | 变量 | 值 | 对应 |
|---|---|---|---|
| **primary** | `--cf-color-primary` | `#3366ff` | `primary-500` |
| | `--cf-color-primary-hover` | `#274bdb` | `primary-600` |
| | `--cf-color-primary-active` | `#274bdb` | `primary-600` |
| | `--cf-color-primary-text` | `#274bdb` | 浅底文字用 `primary-600`（白底 6.74:1） |
| | `--cf-color-primary-tint` | `rgba(51,102,255,.08)` | `primary-transparent-100` |
| | `--cf-color-primary-outline` | `rgba(51,102,255,.32)` | `primary-transparent-400`（Eva `outline`） |
| **success** | `--cf-color-success` | `#00d68f` | `success-500` |
| | `--cf-color-success-strong` | `#00b887` | `success-600` |
| | `--cf-color-success-text` | **`#00875a`** | ⚠️ **偏离 Eva 的修正值**（见 3.2） |
| | `--cf-color-success-tint` | `rgba(0,214,143,.08)` | |
| **info** | `--cf-color-info` | `#0095ff` | |
| | `--cf-color-info-strong` | `#006fd6` | `info-600`（白底 4.95:1） |
| | `--cf-color-info-text` | **`#006fd6`** | 白底 4.95:1 ✅ |
| | `--cf-color-info-tint` | `rgba(0,149,255,.08)` | |
| **warning** | `--cf-color-warning` | `#ffaa00` | |
| | `--cf-color-warning-strong` | `#db8b00` | |
| | `--cf-color-warning-text` | **`#a35f00`** | ⚠️ 修正值（见 3.2） |
| | `--cf-color-warning-tint` | `rgba(255,170,0,.12)` | |
| **danger** | `--cf-color-danger` | `#ff3d71` | |
| | `--cf-color-danger-hover` | `#db2c66` | `danger-600`，白字 4.60:1 ✅ |
| | `--cf-color-danger-text` | **`#d6294f`** | ⚠️ 修正值（见 3.2） |
| | `--cf-color-danger-tint` | `rgba(255,61,113,.10)` | |
| **text** | `--cf-text-basic` | `#222b45` | `basic-800`，白底 **14.00:1** |
| | `--cf-text-hint` | **`#5f6b85`** | ⚠️ **偏离 Eva**（Eva 是 `#8f9bb3` 2.80:1），白底 **5.35:1** |
| | `--cf-text-subtle` | `#7b8794` | 图形/刻度用，白底 3.66:1 |
| | `--cf-text-disabled` | `rgba(143,155,179,.48)` | Eva `basic-transparent-600`；禁用态豁免对比度 |
| | `--cf-text-control` | `#ffffff` | `basic-100`，实底按钮文字 |
| **background** | `--cf-bg-basic-1` | `#ffffff` | 卡片/弹窗 |
| | `--cf-bg-basic-2` | `#f7f9fc` | 表头/内嵌分区 |
| | `--cf-bg-basic-3` | `#edf1f7` | **页面底** |
| | `--cf-bg-basic-4` | `#e4e9f2` | 进度槽/滚动条 |
| | `--cf-bg-hover` | `rgba(51,102,255,.08)` | 行/导航悬停 |
| | `--cf-bg-backdrop` | `rgba(0,0,0,.32)` | Eva/CDK 遮罩原值 `rgba(0,0,0,0.32)` |
| **border** | `--cf-border-basic-1` | `#ffffff` | |
| | `--cf-border-basic-2` | `#f7f9fc` | |
| | `--cf-border-basic-3` | `#edf1f7` | 分隔线（`divider-color`） |
| | `--cf-border-basic-4` | `#e4e9f2` | **卡片边框**（`card-border-color`） |
| | `--cf-border-basic-5` | `#c5cee0` | |
| | `--cf-border-control` | **`#7b8794`** | ⚠️ **修正值**：可交互控件边框（见 3.2） |
| | `--cf-border-control-hover` | `#6b7794` | 4.48:1 |
| | `--cf-border-primary` | `#3366ff` | 聚焦 |
| **card** | `--cf-card-bg` | `#ffffff` | `card-background-color` |
| | `--cf-card-border` | `#e4e9f2` | `card-border-color` = `border-basic-color-4` |
| | `--cf-card-radius` | `4px` | `card-border-radius` = `border-radius` = `0.25rem` |
| | `--cf-card-shadow` | `none` | Eva 显式值 |
| | `--cf-card-divider` | `#edf1f7` | `divider-color` = `border-basic-color-3` |
| **chart** | `--cf-chart-1` | `#3366ff` | 主序列 |
| | `--cf-chart-2` | `#00d68f` | 次序列 |
| | `--cf-chart-3` | `#ffaa00` | 第三序列 |
| | `--cf-chart-4` | `#7b8794` | 对比序列（`#8f9bb3` 对白 2.80 不达标） |
| | `--cf-chart-grid` | `#edf1f7` | 网格线 |
| | `--cf-chart-axis` | `#7b8794` | 刻度文字（3.66:1 ✅） |

### 2.5 深色主题最终令牌（`[data-theme="dark"]`）

| 语义组 | 变量 | 值 | 说明 |
|---|---|---|---|
| **primary** | `--cf-color-primary` | `#3366ff` | **不改为亮蓝**：Eva dark 仍用 `primary-500` 作 `color-primary-default`，白字 4.68:1 ✅（v2.0 曾误改为 `#3d6cff`，实测仅 4.39:1，已回退） |
| | `--cf-color-primary-hover` | `#274bdb` | ⚠️ Nebular dark 的 hover 是 `primary-400 #598bff`，对白字只有 3.20:1 → **按钮 hover 改用 600** |
| | `--cf-color-primary-text` | `#598bff` | 深底文字 6.36:1 ✅ |
| | `--cf-color-primary-tint` | `rgba(51,102,255,.16)` | |
| **success** | `--cf-color-success` | `#00d68f` | |
| | `--cf-color-success-text` | `#00d68f` | 深底 8.02:1 ✅（浅底才需要改深） |
| | `--cf-color-success-tint` | `rgba(0,214,143,.16)` | |
| **info** | `--cf-color-info` | `#0095ff` | |
| | `--cf-color-info-text` | `#0095ff` | 深底 5.09:1 ✅ |
| **warning** | `--cf-color-warning` | `#ffaa00` | |
| | `--cf-color-warning-text` | `#ffaa00` | 深底 7.34:1 ✅ |
| **danger** | `--cf-color-danger` | `#ff3d71` | |
| | `--cf-color-danger-text` | `#ff3d71` | 深底 4.90:1 ✅ |
| **text** | `--cf-text-basic` | `#ffffff` | `basic-100`（Eva dark 的 `text-basic-color`），卡片上 **14.00:1** |
| | `--cf-text-hint` | `#8f9bb3` | **深底 5.01:1 ✅**（同一个值浅底不达标、深底达标） |
| | `--cf-text-subtle` | `#8f9bb3` | |
| | `--cf-text-disabled` | `rgba(143,155,179,.48)` | |
| **background** | `--cf-bg-basic-1` | `#222b45` | `basic-800` 卡片 |
| | `--cf-bg-basic-2` | `#192038` | `basic-900` 表头 |
| | `--cf-bg-basic-3` | `#151a30` | `basic-1000` **页面底** |
| | `--cf-bg-basic-4` | `#101426` | `basic-1100` |
| | `--cf-bg-hover` | `rgba(51,102,255,.16)` | |
| | `--cf-bg-backdrop` | `rgba(0,0,0,.48)` | |
| **border** | `--cf-border-basic-4` | `#101426` | 卡片边框（Eva dark 映射），对卡片 1.30:1（装饰性） |
| | `--cf-border-control` | **`#8f9bb3`** | 深色控件边框，对卡片 **5.01:1** ✅ |
| | `--cf-border-primary` | `#598bff` | |
| **card** | `--cf-card-bg` | `#222b45` | |
| | `--cf-card-border` | `#101426` | |
| **浮层** | `--cf-popover-bg` | `#192038` | 下拉/弹窗（`background-basic-2`） |
| **chart** | `--cf-chart-1/2/3/4` | `#598bff` / `#00d68f` / `#ffaa00` / `#8f9bb3` | |
| | `--cf-chart-grid` | `#2e3a59` | |
| | `--cf-chart-axis` | `#8f9bb3` | 5.01:1 ✅ |

### 2.6 深浅色切换策略

保持 v1 已实现的机制，行为不变：

```css
:root, :root[data-theme="light"] { /* 2.4 */ }
:root[data-theme="dark"] { /* 2.5 */ }
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) { /* 2.5 */ }
}
```

**深色主题必须保留**：Nebular dark 是一等主题，且后台夜间审稿是真实场景。允许 Phase 3 拆两步交付——先浅色全量 + 深色令牌就位，再补深色视觉走查。

### 2.7 旧变量别名（避免旧页面白屏）

`tokens.css` 现有 `--fg / --bg / --muted / --line / --surface / --accent / --danger / --ok / --warn / --info` 被 `admin.css` 消费，保留为别名并重新指向：

```css
--fg: var(--cf-text-basic);
--bg: var(--cf-bg-basic-1);
--muted: var(--cf-text-hint);
--line: var(--cf-border-basic-4);
--surface: var(--cf-bg-basic-3);
--accent: var(--cf-color-primary);
--danger: var(--cf-color-danger-text);
--ok: var(--cf-color-success-text);
--warn: var(--cf-color-warning-text);
--info: var(--cf-color-info-text);
```

---

## 3. 对比度校验（逐条实测，不报喜不报忧）

判定：正文/UI 文字 ≥ **4.5:1**；大字（≥18.66px，或 ≥14px 且 700 字重）≥ **3:1**；非文字控件/图形 ≥ **3:1**（WCAG 1.4.11）。禁用态按 WCAG 1.4.3 例外豁免。

### 3.1 浅色主题达标项

| 前景 | 背景 | 实测 | 结论 |
|---|---|---|---|
| `#222b45` `text-basic` | `#ffffff` 卡片 | **14.00:1** | ✅ AAA |
| `#222b45` | `#edf1f7` 页面 | **12.35:1** | ✅ AAA |
| `#2e3a59` | `#ffffff` | **11.26:1** | ✅ AAA |
| `#ffffff` | `#3366ff` 主按钮 | **4.68:1** | ✅ AA |
| `#ffffff` | `#274bdb` 悬停 | **6.74:1** | ✅ AA |
| `#274bdb` 链接 | `#ffffff` | **6.74:1** | ✅ AA |
| `#006fd6` `info-600` | `#ffffff` | **4.95:1** | ✅ AA（Eva `info-600` 直接可作文字） |
| `#5f6b85` `text-hint` | `#ffffff` | **5.35:1** | ✅ AA |
| `#5f6b85` | `#edf1f7` | **4.72:1** | ✅ AA |
| `#5f6b85` | `#f7f9fc` | **5.07:1** | ✅ AA |

### 3.2 ⚠️ 不达标项与修正（本文与 Eva 原值的全部偏离点）

| Eva 原值 | 场景 | 实测 | 修正 | 偏离理由 |
|---|---|---|---|---|
| `#8f9bb3`（`text-hint`） | 白底正文/次要文字 | **2.80:1** | **`#5f6b85`**（5.35:1 ✅） | Eva 的 hint 色不满足 AA。**这是全系统唯一必须改的正文色**。`#8f9bb3` 保留给图标、深色主题次要文字（深底 5.01 ✅） |
| `#8f9bb3` | `#edf1f7` 页面底 | **2.47:1** | 同上 | — |
| `#00d68f`（`success-500`） | 白底成功文字 | **1.91:1** | **`#00875a`**（4.55:1 ✅） | Eva 没提供可作文字的绿。深色主题下 `#00d68f` 本身 8.02:1，无需改 |
| `#00d68f` 配白字 | 成功实心按钮 | **1.91:1** | **不提供**成功实心按钮 | 只用「浅底 + 深字」标签 |
| `#ff3d71`（`danger-500`） | 白字按钮底 | **3.41:1** | 按钮文字固定 **14px/700**（Nebular `text-button-font-weight: 700`；14px+700 构成大字，3.41 ✅ 满足 3:1），或改用 `#db2c66`（4.60:1 ✅） | Eva 的 danger 实心按钮白字本就只够大字标准 |
| `#ff3d71` | 白底危险文字 | **3.41:1** | **`#d6294f`**（4.90:1 ✅） | — |
| `#ffaa00`（`warning-500`） | 白底文字 / 白字 | **1.91:1** | 文字 **`#a35f00`**（5.01:1 ✅）；实心底用 `#222b45` 黑字（7.34:1 ✅） | Eva 的 warning 实心按钮本就用深色文字，照抄 |
| `#0095ff`（`info-500`） | 白底文字 | **3.11:1** | **`#006fd6`**（4.95:1 ✅，Eva 原生 `info-600`） | — |
| `#3366ff` | `#edf1f7` 上的文字 | **4.13:1** | 用 `--cf-color-primary-text` = `#274bdb` | — |
| `#3366ff` | `rgba(51,102,255,.08)` 浅底 | **4.11:1** | 同上 | — |
| `#e4e9f2`（`card-border-color`） | 输入框默认边框 | **1.22:1** | 卡片边框**保留** `#e4e9f2`（装饰）；**控件边框改 `#7b8794`**（3.66:1 ✅） | ⚠️ Eva 的 `color-control-focus-border` 用 `basic-500 #c5cee0`，对白仅 **1.58:1**，作控件边框同样不达标。参考图的浅边框是装饰性分隔，不能直接搬给输入框 |
| `#c5cee0` | 控件边框 | **1.58:1** | **`#7b8794`** | 同上 |
| `rgba(143,155,179,.48)` | 禁用文字 | **2.13:1** | 保留 | 禁用态豁免 |

### 3.3 深色主题校验

| 前景 | 背景 | 实测 | 结论 |
|---|---|---|---|
| `#ffffff` `text-basic` | `#222b45` 卡片 | **14.00:1** | ✅ |
| `#ffffff` | `#151a30` 页面 | **16.09:1** | ✅ |
| `#8f9bb3` `text-hint` | `#222b45` | **5.01:1** | ✅ |
| `#8f9bb3` | `#101426` | **6.53:1** | ✅ |
| `#598bff` 主色文字 | `#222b45` | **6.36:1** | ✅ |
| `#ffffff` | `#3366ff` 主按钮 | **4.68:1** | ✅（**不要用 `#3d6cff`**，那只 4.39） |
| `#ffffff` | `#598bff` hover 底 | **3.20:1** | ❌ → **深色主按钮 hover 改用 `#274bdb`** |
| `#00d68f` | `#222b45` | **8.02:1** | ✅ |
| `#0095ff` | `#222b45` | **5.09:1** | ✅ |
| `#ffaa00`（深色 `warning-text`） | `#222b45` | **7.34:1** | ✅ |
| `#a35f00`（浅色 `warning-text`，深色主题**不使用**） | `#222b45` | **2.80:1** | ❌ 仅作对照：说明修正是按主题分开的，不可跨主题复用 |
| `#ff3d71` | `#222b45` | **4.90:1** | ✅ |
| `#8f9bb3` 控件边框 | `#222b45` | **5.01:1** | ✅ |
| `#101426` 卡片边框 | `#222b45` | **1.30:1** | ⚠️ 装饰性可接受（深色靠色差分层，见 5.4） |

### 3.4 三条硬规则（交给体验/前端）

1. **文字颜色永不直接使用 `-500` 实底刻度**（primary/success/info/warning/danger 的 500），一律走 `-text` 刻度。这条能一次性消灭 80% 的对比度返工。
2. **卡片边框与控件边框是两个变量。** `--cf-card-border`（`#e4e9f2`）只用于卡片；`--cf-border-control`（`#7b8794`）用于输入框、下拉、次按钮。
3. **深色主题的按钮 hover 不要用 `primary-400`**，它对白字只有 3.20:1。用 `primary-600`。

---

## 4. 字体阶梯

### 4.1 字体栈

```css
--cf-font-primary: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue",
  "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC",
  "Source Han Sans SC", Arial, sans-serif;
--cf-font-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas,
  "Cascadia Mono", "Liberation Mono", monospace;
```

Nebular 原生是 `Open Sans, sans-serif`。**本项目不引入 Web Font**（Worker 体积敏感 + 中文字体文件过大），改为系统 sans 起始、中文回落 `PingFang SC` / `Microsoft YaHei`。视觉损失可接受：Eva 的字号/字重节奏比字体本身更决定观感。

### 4.2 字号阶梯（经 Nebular `default.scss` 核实）

| Eva 名称 | 字号 | 行高 | 字重（Eva 原值） | **本项目取值** | 用途 |
|---|---|---|---|---|---|
| `caption` | 12px / 0.75rem | 16px | 400 | 400 | 辅助说明、时间戳 |
| `caption-2` | 12px / 0.75rem | 16px | 600 | 600 | 图表刻度、小标签 |
| `label` | 12px / 0.75rem | 16px | **700** | **600** | 表单标签（中文 700 过重，降 600） |
| `paragraph-2` | 13px / 0.8125rem | 18px | 400 | 400 | **表格单元格、列表项（最常用）** |
| `paragraph` | 15px / 0.9375rem | 20px | 400 | 400 | 正文段落（卡片说明、长文预览） |
| `subtitle-2` | 13px / 0.8125rem | 24px | 600 | 600 | 强调行、表格首列 |
| `subtitle` | 15px / 0.9375rem | 24px | 600 | 600 | **卡片标题（`card-header-text`）** |
| `heading-6` | 18px / 1.125rem | 24px | 700 | **600** | 区块标题 |
| `heading-5` | 22px / 1.375rem | 32px | 700 | 600 | **页面 H1 / 抽屉标题** |
| `heading-4` | 26px / 1.625rem | 32px | 700 | 600 | 弹窗标题 |
| `heading-3` | 30px / 1.875rem | 40px | 700 | 600 | 极少用 |
| `heading-2` | 32px / 2rem | 40px | 700 | 600 | 极少用 |
| `heading-1` | 36px / 2.25rem | 48px | 700 | 600 | 极少用 |
| `button`（medium） | 14px / 0.875rem | 16px | **700** | 700 | **按钮文字（保留 700，这是 danger 按钮达标依据）** |
| `button`（small） | 12px | 16px | 700 | 700 | 紧凑按钮、表格行操作 |
| `button`（tiny） | 10px | 12px | 700 | — | **不采用**（中文 10px 不可读） |
| **`metric`（本项目扩展）** | 24px | 32px | 600 | 600 | 指标卡数字 |
| **`metric-sm`（本项目扩展）** | 20px | 24px | 600 | 600 | 密集指标行 |

**本项目的重要收窄**：Eva 的 `heading-1..3`（30–36px/700）在后台纯浪费空间，本项目 **H1 用 `heading-5`（22px/600）**，页面标题区高度控制在 56px 内。这是与 Eva 原值的第二处有意偏离——中文后台的标题不需要营销级尺寸。

### 4.3 三条排印规则

1. **中文标题统一 600，按钮文字保留 700。** 600 是中文无衬线的视觉上限；按钮用 700 有两个好处：更接近 Eva 观感，且让 14px 文字满足 WCAG「大字」判定（≥14px + 700 → 3:1），这正是 `#ff3d71` 危险按钮能达标的机制。
2. **所有数字 `font-variant-numeric: tabular-nums;`**，`.ui-table__num`、`.ui-stat__value`、图表刻度、分页数字全部加。这是「数据密集后台」专业感的直接来源。
3. **中文正文行高最小 18px**（13px 字）。Eva 的 `paragraph-2` 是 13/18，正好可用；不允许 13/16（中文会挤）。

---

## 5. 形状与层级规格

### 5.1 圆角（经 Nebular 源码核实）

Nebular 只有一个全局 `border-radius` 与三种按钮 shape：

| 对象 | 圆角 | 依据 |
|---|---|---|
| 全局 `--cf-radius` | **4px** | `border-radius: 0.25rem` |
| 卡片 `nb-card` | **4px** | `card-border-radius: border-radius` |
| 输入框 / 下拉 `nbInput` / `nb-select` | **4px** | `border-radius` |
| 弹窗 / 下拉面板 / 抽屉 | **4px** | `popover-border-radius: border-radius` |
| **普通按钮**（工具栏、表格行操作、表单） | **4px** | `shape-rectangle` 是默认形态 |
| 半圆按钮（`shape-semi-round`） | 12px / 0.75rem | 可选，本文**不启用** |
| **主 CTA / 标签 / chip / 分段控件 / 头像** | **pill（24px / 1.5rem）** | `shape-round` = `1.5rem`；`nb-tag` 亦为 `1.5rem` |
| 复选框 / 单选 | 3px | |
| 代码块 / 内嵌图片容器 | 4px | |

> **落地判定**：只有「一屏最多一个」的主操作（新建文章、保存、发布）与 badge/tag/segmented 用 pill；其余按钮全部 4px。搞成「全站 pill」，ngx-admin 的方正骨架就塌了。

### 5.2 边框与分隔线（Nebular 精确值）

| 对象 | 值 | 依据 |
|---|---|---|
| 卡片边框 | `1px solid #e4e9f2` | `card-border-width: 0.0625rem` + `card-border-color: border-basic-color-4` |
| 卡片头分隔 | `1px solid #edf1f7` | `card-divider-color: divider-color` = `border-basic-color-3` |
| 卡片头内边距 | `1rem 1.5rem`（16/24px） | `card-padding` |
| 卡片下外边距 | `1.875rem`（30px）→ **本项目 24px** | `card-margin-bottom` |
| 表格横线 | `1px solid #edf1f7` | 同 divider |
| 表格竖线 | **不画** | |
| 控件边框（默认） | `1px solid #7b8794` | ⚠️ 修正值（Eva 用 `basic-500`，1.58:1 不达标） |
| 控件边框（悬停） | `1px solid #6b7794` | |
| 控件边框（聚焦） | `1px solid #3366ff` + `outline: 3px solid rgba(51,102,255,.32)` + **`outline-offset: 1px`** | Eva `outline-width: 0.375rem`（6px）偏重，收窄到 3px。⚠️ 见 5.2 注：半透明环在页面底只 1.6:1，必须加 offset 让内部实色边承担 3:1 |
| 侧栏右缘 | `1px solid #e4e9f2` | |
| 选中态左竖条宽度 | **4px** | Nebular compact 态 `.menu-item a.active::before` 实测 `width: 4px` |
| **竖条符号的唯一性规则** | 见 §5.2 注 D | **两层结构**：主依据 = ① 形状（框 vs 带，唯一与色觉无关）② 色相（同系才需处理）；**冗余 = 宽度（位置 4px / 提示 3px，永不单独承担可达性）** |

> **焦点分类总表（四类，v2.19 定稿）**
>
> | 类 | 判定（按**失效机制**，非按元素枚举） | 可辨性来源 | 已知元素 |
> |---|---|---|---|
> | 第一类 | 有实色边框 **且边框色 ≠ 填充色** | 边框转 `#3366ff`（4.68:1） | `.ui-input` / `.ui-select` / `.ui-btn` 次要 / `.ui-segmented__item` |
> | 第二类 | 无边框的自研组件 | `inset 0 0 0 2px #3366ff` | `.ui-icon-btn` / `.ui-nav-item` / `.ui-link` / `.ui-btn--plain` / `.ui-toast__close` |
> | 第三类 | 业务裸元素（无 `ui-` 类名） | `:where()` 兜底 + **各容器补实色内环** | 表格内链接 / `.ui-section__head > a` / PageEditor 返回按钮 |
> | **第四类** | **实心按钮：边框色 = 填充色** | **白色内环 `inset 0 0 0 2px #ffffff`** | `.ui-btn--primary` / `.ui-btn--destructive-solid` / `.login button` |
>
> **⚠️ 分类原则：按失效机制分，不按元素枚举。** 前三稿我都是"想到哪些元素就列哪些"，于是先后漏掉第三类（裸元素）与第四类（实心按钮）。机制式判据才不会漏——新增元素只需判断「它属于哪种失效机制」。
>
> **⚠️ 第四类能通过全部静态检查**：有 `border`、有 `outline`、无大圆角、无违规 `box-shadow`。问题不是"值不对"，而是**"聚焦时没有任何变化"——没有静态规则能查出"缺少变化"**。只有并排截图能发现。

> **三种失效类型与可检出性（v2.21，frontend-engineer 补充并细分）**
>
> 验收时必须区分以下三种失效，**可检出性依次降低**：
>
> | # | 失效类型 | 本质 | 例子 | `grep` 能查出？ | 检出手段 |
> |---|---|---|---|---|---|
> | ① | **没写规则** | 缺失 | 焦点根本没写 `:focus-visible` | ✅ 能 | `grep` |
> | ② | **写了但没生效** | 声明被压制 | `:where()` 特异性 0，被 `.ui-table a` 盖掉（第三类） | ❌ 不能 | **DevTools 看 computed style**（比对声明值 vs 生效值） |
> | ③ | **写了、生效了、但无效** | 值 == 默认值（空操作） | 边框转色目标 == 当前值（第四类实心按钮） | ❌ **完全不能** | **并排读声明**（DevTools 看不出——它显示的就是生效值，只是与之前相同） |
>
> **②与③的区别是决定性的**：
> - ② 是**声明没生效** → DevTools 里该属性被划掉（strikethrough）；
> - ③ 是**声明生效了但没变化** → DevTools 显示为正常生效值，**看不出问题**。
>
> ⚠️ **只写"②③ 靠截图"仍会漏掉 ③**：截图对比「聚焦前后」这一对，前提是**有人想到去截这一对**。第四类的实际发现过程是「核还有哪些容器带 `a`/`button` 规则时把声明并排读」，截图只是事后验证。
>
> **③ 类别的可执行排查句（v2.21 新增，可机械执行）**
>
> > **对每条 `:focus-visible` 规则，把它的声明值与该元素默认态的对应声明值逐一比对。只要有一项相等，该项就是空操作。**
>
> 按此句可机械化扫出全部 ③ 类，不依赖"想到去截图"。本项目实测：
>
> | 选择器 | 默认态 | 聚焦态 | 判定 |
> |---|---|---|---|
> | `.ui-btn--primary` | `border-color: primary` | `border-color: primary` | **相等 → 空操作** ❌ |
> | `.ui-btn--destructive-solid` | `border-color: danger` | `border-color: danger` | **相等 → 空操作** ❌ |
> | `.login button` | `border-color: primary` | `border-color: primary` | **相等 → 空操作** ❌ |
> | `.ui-input` | `border-color: #7b8794` | `border-color: #3366ff` | 不等 → 有效 ✅ |
>
> **验收动作按类型分工**：① `grep`；② DevTools computed style；③ 声明并排比对 + 聚焦前后截图。

> **注 B-0 · 第一类的前提条件（v2.18，前端实测补充）**
>
> 「第一类＝有实色边框的控件，靠边框转 `#3366ff` 承担可辨性」有一个**隐含前提：边框色 ≠ 填充色**。
>
> | 元素 | 边框 | 填充 | 边框转色效果 |
> |---|---|---|---|
> | `.ui-btn` 次要（透明底 + `#7b8794`） | ≠ 填充 | — | ✅ 可见 |
> | `.ui-input` / `.ui-select` | `#7b8794` | 白 | ✅ 可见 |
> | **`.ui-btn--primary`** | `#3366ff` | `#3366ff` | ❌ **转成自己，空操作** |
> | **`.ui-btn--destructive-solid`** | `#ff3d71` | `#ff3d71` | ❌ **空操作** |
> | **`.login button`** | `#3366ff` | `#3366ff` | ❌ **空操作** |
>
> **判定规则（替代"有边框 → 第一类"的简化归类）**
>
> > **第一类只适用于「边框色 ≠ 填充色」的元素。实心按钮（边框与填充同色）一律用白色内环：`box-shadow: inset 0 0 0 2px var(--cf-text-control)`。**
>
> 按此规则，`--primary` / `--destructive-solid` / 将来新增的 `--success-solid` 等**自动落对类**，无需每次重新判定。
>
> ⚠️ **这类缺陷无法被 `grep` 检出**：它有 `border`、有 `outline`、无大圆角，所有机械检查都通过，**只有并排截图（聚焦前 vs 聚焦后）能看出来**。已列入 §11.3 人工验收。

> **注 B 补充 · 第三类：裸元素（v2.14）**
>
> 除「有实色边框的控件（第一类）」与「无边框组件（第二类）」外，还有**第三类：业务模块直接写的裸元素**——统计页「打开」链接、PageEditor 的「返回列表 / 前台查看」等 `<a>` / `<button>`，它们没有 `ui-` 类名。
>
> `ui.css` 已用最低特异性兜底：
>
> ```css
> :where(a, button, input, select, textarea, summary, [tabindex]):focus-visible {
>   outline: 3px solid var(--cf-color-primary-outline);
>   outline-offset: 1px;
> }
> ```
>
> ⚠️ **` :where()` 特异性为 0**，任何具名规则（如 `.ui-table a`）都能盖掉它。因此裸元素若处在有具名规则的容器内，会**只剩 1.56:1 的半透明环**。已在 `ui.css` 补 `:where(td, th) a:focus-visible` 的实色内环。**新增任何容器级 `a` / `button` 规则时，必须同步补该容器的 focus-visible 实色内环**——这是第三类的落地约束。
>
> | 类 | 判定 | 可辨性来源 |
> |---|---|---|
> | 第一类 | 有实色 border 的控件 | 边框转 `#3366ff`（4.68:1） |
> | 第二类 | 无边框的自研组件（`.ui-icon-btn` / `.ui-nav-item` / `.ui-link` / `.ui-btn--plain` / `.ui-toast__close`） | `box-shadow: inset 0 0 0 2px #3366ff` |
> | **第三类** | **业务裸元素**（无 `ui-` 类名） | `:where()` 兜底 + **各容器补实色内环** |

> **注 B · 焦点环为什么还要 `outline-offset: 1px`**：`rgba(51,102,255,.32)` 叠加在白底上合成 `#beceff`（对白 **1.56:1**）、叠加在页面底 `#edf1f7` 上合成 `#b1c5fa`（**1.51:1**）——**半透明环单独看达不到非文字 3:1**。Eva 的做法是让输入框/按钮自身边框在聚焦时变 `#3366ff`（白底 4.68:1、页面底 4.13:1 ✅），由**实色边**承担可辨性，半透明环只做视觉强调。因此：
> - 有实色边框的控件（输入框、次按钮）：聚焦时边框转 `#3366ff` + 环；
> - **无边框的纯图标按钮 / 导航项**（侧栏图标、顶栏图标、表格行内链接）：光靠半透明环不够，必须 **`outline-offset: 1px`**，让 `#3366ff` 边框线与元素之间留 1px 空隙，形成「内外双色环」，外圈半透明、内圈靠元素自身边框或 `box-shadow: inset` 补实色。
> 这是文档级最容易被判不过的一条，写 CSS 时不要省 `outline-offset`。
| 导航选中左竖条 | **`4px solid #3366ff`**（独立伪元素，无边框） | 位置符号 |

> **注 D · 左竖条「符号唯一性」规则（v2.16 · 最终定稿 4px / 3px）**
>
> **锁版口径（与 team-lead 裁定、`v2-ux-spec.md` 一致，三方已收敛）**
>
> | 元素（选择器） | 宽度 | 做法 |
> |---|---|---|
> | `.ui-nav-item[aria-current="page"]::before` | **4px** 主色 | 独立伪元素贴栏左缘，`border: 0` |
> | 表格选中行 | **4px** 主色 | 同上 |
> | `.notice` | **3px** info | 保留其余三边 `1px` 边框 |
> | `.ui-toast--ok` / `.ui-toast--danger` | **3px** 语义色 | 有全边框，不孤立 |
> | **`.ui-toast--info`** | ❌ 不用竖条 | `border: 1px solid rgba(0,149,255,.24)`；**左侧图标本期不做**（见注 D-1） |
>
> **通用判据（比列举元素更耐用，替代"三重区隔"的枚举写法）**
>
> > **凡是用颜色区分两种语义，必须再有一个非颜色维度区分**（形状 / 位置 / 宽度 / 图标 / 文字）。
> >
> > 而**真正危险的只有「同色系 + 不同语义」**这一种组合——色相撞车时，用户无法靠颜色判断它是不是同一类东西。
>
> 按此判据回看本项目：
>
> | 组合 | 是否危险 | 处置 |
> |---|---|---|
> | `.ui-toast--ok`（绿）vs `--danger`（粉） | ❌ 不危险 | 色相相隔远；且**文字内容本身不同**（「已保存」vs「删除失败」），已构成非颜色维度 |
> | **`.ui-toast--info`（`#0095ff`）vs 主色（`#3366ff`）** | ✅ **危险** | **同色系 + 不同语义**（一个是"提示消息"，一个是"你被选中"），颜色无法区分 → **必须换形状**（去竖条） |
> | 位置符号 vs 提示标记 | ❌ 不冲突 | 「框 vs 带」已是非颜色维度 |
>
> 这样写的好处：**新增任何语义色时，只需判断"是否与主色同系"，不必重新枚举所有元素**。
>
> **维度分层（比"三条并列"更准，v2.19 采纳 frontend-engineer 的层级划分）**
>
> 三条维度**不是并列同等**，而是「两条主依据 + 一条冗余」：
>
> | 层级 | 维度 | 能否单独达标 | 说明 |
> |---|---|---|---|
> | **主依据** | **形状**（框 vs 带） | ✅ **可以** | 唯一与色觉完全无关的维度 |
> | **主依据** | **色相**（同系才需处理） | 需与形状并存 | 正常色觉的主要线索 |
> | **冗余** | 宽度 4px / 3px | ❌ **永不单独** | 不承担可达性；保留唯一理由是成本为零 |
>
> **一句话：形状是主依据，宽度是冗余。**
>
> 这个分层解释了此前为何反复 5 次：把三条并列时，每轮都在争"哪条有效"；分成两层后，「宽度是否有效」变成一个无关问题——问一次就结束。

> **关于宽度 4px/3px**
>
> 宽度**不承担可达性**（1px 差肉眼不可辨）。保留分档的理由是**改动面最小**：`ui.css` 需改 4 处数值；若回到统一 3px，则需改 2 份文档 + 让 team-lead 两次裁定失效 + 撤回前端已做的改动。**按"改动面最小"原则，4px/3px 胜出。**
>
> **红线（三条，可机械验证）**
> 1. 位置符号必须 `border: 0` 且为独立伪元素；
> 2. 提示标记必须至少三边有 `1px` 边框包裹；
> 3. **不得以宽度不同宣称已满足无障碍**——形状（框 vs 带）才是达标依据。
>
> **历史（本条往返 5 次，请先读完再质疑）**：v2.8 保留 3px → v2.9 统一 4px（纯审美）→ v2.10 分档（载错：宽度差不可辨）→ v2.12 统一 3px（论据自噬）→ v2.13 恢复分档 → v2.14 又统一 3px（偷换成本）→ **v2.16 定稿 4px/3px（改动面最小）**。
>
> 每次反复的根因都不是"哪个更对"，而是**没先问"这个改动的收益方是谁、改动面有多大"**。宽度之争从一开始就不是技术问题。

> **注 D-1 · `.ui-toast--info` 的左侧图标本期不做**
>
> 规范原写「去竖条 + 左侧 16px 语义图标」。**前端实测后确认图标本期无法落地**，原因有二：
>
> 1. `components.tsx` 的 Toast 组件签名不接收 `tone → icon` 映射，改签名不在本期范围；
> 2. 纯 CSS 方案只能用 `::before` + Unicode，而 §8.2 限定 Unicode 仅用于非导航位置且「极少量」，图标位不适合。
>
> **裁定：本期只做「去竖条 + 1px 全边框」，图标留待后续。**
>
> **可接受性依据**：图标在本条中的职责是"与主色蓝区分"。而「去竖条 + 全边框」已把 `.ui-toast--info` 从「孤立色带」变成「框」，**与位置符号的「带」形成形状差异**——通用判据所要求的非颜色维度已经存在，图标只是增强，不是必需品。
>
> 若后续要补图标，正确做法是**给 Toast 组件加 `tone` 映射**（组件层），而不是用 `::before` 塞字符（样式层冒充语义）。


### 5.3 阴影（Eva 一档 + 本项目一档）

Eva 原生只有 `shadow: 0 0.5rem 1rem 0 rgba(44, 51, 73, 0.1)`。沿用并补一档：

```css
--cf-shadow:       0 8px 16px 0 rgba(44, 51, 73, 0.10);   /* Eva 原值：下拉/popover/toast */
--cf-shadow-modal: 0 12px 32px 0 rgba(44, 51, 73, 0.18);  /* 弹窗专用，本项目扩展 */
/* 深色 */
--cf-shadow:       0 8px 16px 0 rgba(0, 0, 0, 0.45);
--cf-shadow-modal: 0 16px 40px 0 rgba(0, 0, 0, 0.60);
--cf-card-shadow:  none;
```

使用对象：下拉面板、`<dialog>`、抽屉、Toast、tooltip。**静态卡片、按钮、输入框、侧栏一律无阴影**（焦点环是 `outline`，不是装饰阴影）。

### 5.4 无阴影下如何建立层级

四层，靠「底色 + 边框 + 圆角 + 内边距」：

```
Layer 0  页面底      #edf1f7  (basic-300)
Layer 1  卡片        #ffffff  (basic-100)  + 1px #e4e9f2 + 4px 圆角
Layer 2  卡片内嵌    #f7f9fc  (basic-200)  + 无边框           ← 表头、代码块、分组底
Layer 3  浮层        #ffffff  + 1px #e4e9f2 + 4px 圆角 + shadow
```

规则：
- **相邻层至少差一个可视信号**：底→卡靠「白 vs 灰蓝 + 边框」；卡→内嵌靠「白 vs 极浅灰」；卡→浮层靠「阴影」。
- 卡片内表格**不要再套外框**（框套框会出脏边），表格与卡片共边，靠横线分隔。
- 侧栏与内容区之间只放 1px 竖线，无阴影。
- 选中态 = **4px 左竖条（独立伪元素）+ 8% 主色浅底**，不用反白、不用阴影。
- **深色主题下边框几乎看不见（1.30:1），层级主要靠 `#151a30 → #222b45 → #192038` 的明度差**。深色卡片的边框作用是「描出边界」而非「分隔」，不要为了让边框可见而调亮它（会显脏）。

---

## 6. 间距与栅格（经 Nebular 核实）

### 6.1 间距标尺

```css
--cf-space-1: 4px;
--cf-space-2: 8px;
--cf-space-3: 12px;
--cf-space-4: 16px;
--cf-space-5: 20px;
--cf-space-6: 24px;   /* 1.5rem，卡片 gutter */
--cf-space-8: 32px;
--cf-space-9: 36px;   /* 2.25rem，Nebular layout-padding */
--cf-space-12: 48px;
```

### 6.2 ngx-admin / Nebular 布局基线（可直接对照）

| 项 | Nebular/ngx-admin 原值 | 本项目取值 |
|---|---|---|
| 卡片 gutter | **1.5rem（24px）** | **照抄 24px** |
| 布局内边距 | `2.25rem 2.25rem 0.75rem`（36/36/12px） | 收窄为 `24px 24px 32px`（桌面） |
| 卡片内边距 | `1rem 1.5rem`（16/24px） | **照抄** |
| 卡片下间距 | `1.875rem`（30px） | 收窄为 24px |
| 顶栏高度 | **4.75rem（76px）** | 收窄为 **64px** |
| 侧栏展开宽 | **16rem（256px）** | **240px** |
| 侧栏折叠宽 | **3.5rem（56px）** | **照抄 56px** |
| 侧栏内边距 | `1.25rem`（20px，**仅展开态**） | 展开态照抄；**折叠态用 18px**（见 6.2 注） |
| 菜单项图标右边距 | `0.5rem` | 照抄 8px |
| 按钮 medium padding | `0.6875rem 1.125rem`（11/18px） | **照抄** |

> **注 A · 侧栏内边距分两态**（与 Nebular 一致）：Nebular 的 `sidebar-padding: 1.25rem`(20px) 只作用在 `.scrollable`，compacted 态下外层 padding 会被清零，菜单项自身 padding 是 `menu-item-padding: 0.75rem 1rem`，图标靠 `justify-content:center` 居中。落到本项目（不用 Nebular 运行时）：
> - **展开态**：`padding: 0 20px`，菜单项 `12px 16px`，图标 20px + 文字 13px；
> - **折叠态**：`padding: 0 18px`（`(56 − 20) / 2`），图标精确居中。
>
> ⚠️ 若折叠态沿用 20px，则 `56 − 2×20 = 16px` 小于图标 20px，图标会被裁。**20px 是展开态值，不能直接套到 56px 折叠态。**

> 关于「60px 侧栏」：Nebular 的 compact 精确值是 **3.5rem = 56px**。v2.0 写的 60px 是估算，**以 56px 为准**（若叠加 20px 侧栏内边距，菜单项图标区实际约 60px，观感与参考图一致）。

### 6.3 本项目关键组合

| 位置 | 值 |
|---|---|
| 页面内容区内边距 | 桌面 `24px 24px 32px`；≤1024px `20px 16px 24px`；≤720px `16px 12px 20px` |
| 卡片内边距 | **`16px 24px`** |
| 卡片间距（gutter） | **24px**（窄屏 16px） |
| 表格单元格 | `12px 16px`；**`td:first-child { padding-left: 24px }`、`td:last-child { padding-right: 24px }`**（与卡片内边距 24px 对齐，否则表格相对卡片头缩进 8px 出脏边） |
| 表格行高 | **48px** 常规 / **40px** `ui-table--compact` |
| 表头行高 | 40px，底 `#f7f9fc` |
| 控件高度 | **36px** 常规 / 28px 小 / 44px 触屏 |
| 按钮内边距 | `11px 18px`（medium）/ `7px 14px`（small） |
| 表单字段间距 | 字段间 16px，label 与控件 6px，控件与提示 4px |
| 侧栏 | 折叠 **56px** / 展开 **240px**；图标项高 44px，图标 20px |
| 顶栏高度 | **64px** |
| 页面标题区底距 | 24px |

### 6.4 栅格策略

**桌面（≥1280px，设计基准 1440px）**

- 内容区**全宽**，左右内边距 24px（**不再用 v1 的 1180px 居中窄容器**——参考图是全宽卡片网格，这是本次最容易被忽略的改动）。
- 指标卡网格：`grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 24px;`
- 内容网格（主区 + 侧区）：
  ```css
  .dashboard-grid { display: grid; gap: 24px;
    grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); }
  ```
- 编辑器三栏：`grid-template-columns: minmax(0,1fr) minmax(0,1fr) 300px;`

**中屏（1024–1279px）**：内容网格降单列（主区上、侧区下），内边距 24px，侧栏保持 56px。

**窄屏（≤1024px）**：侧栏收起为顶部横向图标条或抽屉，内边距 20px，指标卡 `minmax(160px,1fr)`。

**移动（≤720px）**：单列，内边距 16px，gutter 16px；表格转卡片（沿用现有 `@media` 方案）；编辑器三栏堆叠，预览 `min-height:40vh`；按钮全宽 `.ui-btn--block`。

### 6.5 密集度基线（验收数字）

| 指标 | 目标 |
|---|---|
| 一屏（1440×900，扣顶栏 64px + 内边距）可见表格行数 | ≥ 12 行 |
| 仪表盘首屏可见卡片数 | ≥ 6 块 |
| 13px 字使用占比 | ≥ 60% |
| 22px 以上字号出现次数 | 仅页面 H1、弹窗标题、指标数字 |
| 卡片内边距与表格左右内边距 | 必须对齐到同一垂直基准（24px） |

---

## 7. 图表视觉语言（纯 CSS / 内联 SVG，禁止图表库）

### 7.1 现实约束：先看数据源再选图形

| 页面 | 可用数据 | **允许的图形** | **禁止** |
|---|---|---|---|
| 仪表盘 `#/dashboard` | `posts{draft,published,archived}`、`comments{pending,approved}`、`media.total`、`pages{draft,published}`、`jobs[]{status,total}`、`providers[]{provider,healthy}`、`recentPosts`、`recentComments`、`backups` | 指标卡数字、**纯 CSS 水平条**（jobs 分布占比）、状态点列表（provider 健康）、表格（最近文章/留言/备份） | ❌ 趋势曲线、面积图、时间轴、sparkline（**无 `days[]`**） |
| 访问统计 `#/analytics` | `days[]`、`uv[]`、`topPaths`、`referers`、`devices`、`countries`、`totals{pv,uv,days}`、`rangeDays` | **横向 CSS 条**（PV 逐日——这是全页唯一的图形态）、表格（UV 趋势 / Top 路径 / 来源 / 设备 / 地域，现状即表格，保持） | ❌ **SVG 折线/面积图**（团队已裁定不出面积图，见 §7.7）、地图、热力图、漏斗、环形 |

> 仪表盘若想要「有趋势感」的东西，唯一诚实的做法是：指标卡下方放 **`jobs` 状态堆叠条**或 **`recentPosts` 更新时间列表**——不要伪造 30 天曲线。这条写进验收清单。

### 7.2 允许的实现手段

| 图形 | 实现 |
|---|---|
| ~~折线/面积~~ | **本期不采用**（见 §7.7）。若将来确需，唯一允许的实现是内联 `<svg>` + `<path d="M…C…">` + `<linearGradient>`，且渐变 id 必须带图表前缀 |
| 柱状/水平条 | 纯 CSS（**三层嵌套**：`.chart-row > .chart-track > .chart-fill`，见 §7.2 注 C）或 SVG `<rect>` |
| 环形占比 | SVG `<circle>` + `stroke-dasharray`，或 CSS `conic-gradient` |
| 图例 | HTML `<span>` 8px 圆点 + 文字 |
| hover 提示 | React state + 绝对定位 tooltip，**不做** SVG 内嵌 JS |

> **注 C · 纯 CSS 条的百分比基准坑（必须三层嵌套）**
>
> **裁定（team-lead 已拍板）**：纯 CSS 横条**必须**包一层 `.chart-track`，由内层元素只承载填充。现有 JSX 缺少轨道容器（旧 `.chart-bar` 直接作为 grid 子元素渲染；已于 Phase 3 改为 `.chart-track > .chart-fill`），用户看不出「满格在哪」。补轨道是为了提供**满格参照**；百分比基准**本来就是对的**（`.chart-row` 已是 grid）。**这是本期唯一允许的业务 JSX 微调**（1 个 `div`，不碰 key / 状态 / 逻辑）。
>
> **类名命名（与 `v2-ux-spec.md` 对齐）**：填充层用 **`.chart-fill`**，**不再用旧的 `.chart-bar`**。理由：`admin.css` 里存在旧规则 `.chart-bar { background: var(--accent) }`，若保留同名但改语义，会出现「一个类两套含义」的冲突。`.chart-fill` 语义单一，旧 `.chart-bar` 规则可整体废弃。**落地时若 `admin.css` 仍有 `.chart-bar`，必须删除，不要与新规则并存。**
>
> **适用范围（实读代码核实）**：项目里「已有 CSS 横条」**只有一处** —— 统计页 PV 逐日（`AnalyticsDashboard.tsx:83–91` 的 `.chart` / `.chart-row` / `.chart-bar`）。这条裁定只作用于它。
>
> 另外两处在设计上常用横条、但**代码里实际是 `<table>`**，不属于本裁定的应用对象：
> - 统计页 Top 路径 / 来源 / 设备 / 地域（`AnalyticsDashboard.tsx:106–151`，四个 `<table>`）
> - 仪表盘「发布任务分布」（`Dashboard.tsx:109–124`，`<table>` 状态/数量；整个文件无任何 `.chart*` 类名）
>
> 若将来要把这两处改成横条，那是**新增形态**（把表格换成横条），不是「给已有横条补包裹」——工作量与风险高一级，需单独排期，**不属于「本期唯一允许的 JSX 微调」**。当前表格形态完全可用且带精确数值，不阻塞交付。
>
> **实读代码后的准确描述（v2.8 修正）**：`.chart-row` **已经是 `display: grid; grid-template-columns: 88px minmax(0, 1fr) 56px`**，`.chart-bar` 是 `1fr` 列的唯一子元素，因此**百分比基准本来就是对的**——v2.4 至 v2.7 写的「`width:%` 相对整行、百分比基准错误」是**伪 bug，已撤销**。
>
> **真实缺陷只有一个：没有槽。** `.chart-bar` 直接作为 grid 子元素渲染彩色块，没有轨道容器、没有 `overflow: hidden`，用户看不出「满格在哪」，条悬浮在空中。补 `.chart-track` 是为了给出**满格参照**，不是为了修基准。
>
> 正确结构：
>
> ```html
> <div class="chart-row">                          <!-- grid: 88px / 1fr / 56px -->
>   <span class="chart-label">2026-12-01</span>
>   <div class="chart-track">                      <!-- 新增：占据 1fr 列，提供满格参照 -->
>     <div class="chart-fill" style="width:65%"></div>   <!-- 填充 -->
>   </div>
>   <span class="chart-value">654</span>
> </div>
> ```
>
> ```css
> /* ⚠️ .chart-row 已是 grid，track 是 1fr 列的子元素，会自然填满该列 —— 不要写 flex:1 */
> .chart-track { height: 8px; background: var(--cf-bg-basic-4);   /* #e4e9f2 */
>                border-radius: 9999px; overflow: hidden; }
> .chart-fill  { height: 100%; background: var(--cf-chart-1);
>                border-radius: 9999px; min-width: 2px; }
> ```
>
> **验收方法**：某项数据为 `0%` 时槽应可见（灰色）；为 `100%` 时槽应被完全覆盖。（注意：此方法验证的是**槽是否存在**，不是基准是否正确——基准本来就是对的。）
>
> SVG 方案可绕开此问题（`<rect>` 的 `width` 本身就是坐标系单位），但若用 CSS 就必须按上面三层写。


### 7.3 曲线平滑做法

对每段取中点作控制点（比 Catmull-Rom 全解更稳，不会过冲越过 0 基线）：

```ts
const d = points.reduce((acc, p, i, a) => {
  if (i === 0) return `M${p.x},${p.y}`;
  const prev = a[i - 1];
  const cx = (prev.x + p.x) / 2;
  return `${acc} C${cx},${prev.y} ${cx},${p.y} ${p.x},${p.y}`;
}, "");
```

面积路径 = 曲线 + `L${lastX},${baselineY} L${firstX},${baselineY} Z`。

硬规则：**y 轴从 0 起**；单点数据不画曲线直接画圆点；控制点不得超出数据极值 ±10% 画布高度。

### 7.4 渐变面积（对应 ngx-admin 的 ECharts 观感）

```html
<linearGradient id="grad-pv" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0%"   stop-color="#3366ff" stop-opacity="0.28" />
  <stop offset="100%" stop-color="#3366ff" stop-opacity="0.02" />
</linearGradient>
```

- 面积 `fill="url(#grad-pv)"`；描边 2px 取 `--cf-chart-1`。
- 双序列叠加各 0.18 透明度，**上层最后绘制**。
- 深色主题 `stop-opacity` 提到 `0.36 → 0.02`。
- ⚠️ **`<linearGradient>` 的 `id` 必须带图表前缀**（`grad-pv-` / `grad-uv-`）。同页多个图表 id 重名会让所有面积图同色，这是纯 SVG 方案最高频的 bug。

### 7.5 坐标轴与网格线

| 元素 | 规格 |
|---|---|
| 网格线 | 水平 1px `#edf1f7`（深色 `#2e3a59`），4 条含 0 基线；**不画垂直网格线** |
| 0 基线 | 1px `#c5cee0` |
| 轴线 | 不画 Y 轴、不画 X 轴 |
| 刻度文字 | 12px/600（`caption-2`），`#7b8794`（白底 3.66:1 ✅；**不要用 `#8f9bb3`**，2.80 不达标）。深色 `#8f9bb3`（5.01 ✅） |
| 刻度数量 | Y 轴 4 个；X 轴按宽度自适应（30 天每 5 天 1 个） |
| 数值格式 | >1000 用 `1.2k`，>1e6 用 `1.2m` |

### 7.6 图例

8px 圆点 + 6px 间距 + 文字；项间 16px；文字 12px（`caption`）`#5f6b85`（达 AA）。可点击切换序列显隐，不做动画。

---

### 7.7 本期图表裁定：不出 SVG 折线/面积图

**裁定（v2.7，实读代码 + 团队一致）**：本项目**本期不实现 SVG 折线图或渐变面积图**。

理由：

1. **现有代码里没有任何 SVG 图表**。`AnalyticsDashboard.tsx` 与 `Dashboard.tsx` 均无 `<svg>`、无 `<path d=>`、无 `<linearGradient>`；`ui.css` 也没有 `.chart-track/.chart-fill`。唯一的图形态是统计页 PV 逐日的 **CSS 横向条**。
2. **改动面不成比例**。把 PV 逐日从横条改成 SVG 面积图，需要新增：坐标轴刻度计算、viewBox 自适应（ResizeObserver 或纯 CSS 比例）、平滑贝塞尔路径生成、渐变 id 唯一化、hover 命中区（SVG 命中检测比 DOM 麻烦）。这已超出「视觉层重做」的范畴，属于新功能开发。
3. **横条对 30 天数据可读性更好**。逐日一条横条 + 日期 + 精确数值，可直接读出「哪天最高」，不需要靠曲线斜率猜。且天然满足「数字要能精确读」的后台诉求。
4. **§7.3–§7.6 的 SVG 规则保留为「未来实现的形状约束」**，不是本期任务。若将来确需面积图，按那些规则实现（含 `grad-*` id 前缀要求），届时再评估。

> **给前端的红线**：本期**不要写** `<svg>` 图表代码，也不要为了「看起来更像 ngx-admin」自行新增。ngx-admin 的曲线图是 ECharts（第三方库），本项目无此依赖——这是合理的设计差异，不是缺陷。

## 8. 图标风格

### 8.1 Eva Icons 特征

- **24×24 画布**，图形占 20×20（四周 2px 安全边）。
- **1.5px 描边**，`stroke-linecap: round`、`stroke-linejoin: round`。
- 单色线性，不填充（少数状态图标有填充版）。
- 展示尺寸：侧栏/按钮内 **20px**，大图标 24px，小图标 16px。

### 8.2 落地方式（无图标库）

**方案 A（推荐）：内联 SVG 组件** `admin/src/ui/icons.tsx`

```tsx
type IconProps = { size?: number; className?: string };
export function IconPosts({ size = 20, className }: IconProps): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round"
      className={className} aria-hidden="true" focusable="false">
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M15 3v4h4" />
      <path d="M9 12h6M9 16h6" />
    </svg>
  );
}
```

要点：`stroke="currentColor"`（颜色由 CSS 继承，深色主题无需两套图标）；`viewBox` 固定 `0 0 24 24`；`aria-hidden` + 外层 `aria-label` 提供名称。

**图标清单（16 个足够）**：仪表盘、文章、页面、媒体、留言、统计、任务、设置、搜索、关闭、更多、展开/收起、删除、上调 ▲、下调 ▼、外部链接。

**方案 B（兜底）**：仅非导航位置允许 `▲ ▼ ⌕ ⋯ × ⚠`。禁止 emoji（跨平台字形不一致、有颜色）。

### 8.3 组合规则

- 侧栏折叠：图标 20px 居中，`aria-label` + `title` 给名称。
- 侧栏展开：图标 20px + 文字 13px，间距 8px（`menu-item-icon-margin: 0 0.5rem 0 0`）。
- 按钮内图标：16px + 间距 8px。
- 图标按钮：图标 20px，点击区 36×36，悬停底 `rgba(51,102,255,.08)`。
- 图标与文字用 `flex + align-items: center` 对齐，不用 `vertical-align: middle`。

---

## 9. 组件视觉规范（关键 12 个）

| 组件 | 默认 | 悬停 | 聚焦 | 禁用 | 备注 |
|---|---|---|---|---|---|
| `.ui-btn` 次要 | 透明底 + `1px #7b8794` + **4px 圆角** + `14px/700` `#222b45`，padding `11px 18px` | 底 `#f7f9fc`，边框 `#6b7794` | `outline: 3px solid rgba(51,102,255,.32)`，`outline-offset: 1px` | 底 `#f7f9fc`，文字 `rgba(143,155,179,.48)`，边框 `#e4e9f2` | |
| `.ui-btn--primary` | 底 `#3366ff`，白字；**pill**（主 CTA）/ **4px**（工具栏） | 底 `#274bdb` | 同 `.ui-btn` 次要（有边框，§5.2 第一类） | 底 `#e4e9f2`，文字 muted | 每屏只有一个 pill 主 CTA |
| `.ui-btn--destructive-solid` | 底 `#ff3d71`，白字 **14px/700** | 底 `#db2c66` | 有边框，§5.2 第一类 | 同上 | 700 字重是 3.41:1 达标的依据 |
| `.ui-input` / `.ui-select` | 白底 + `1px #7b8794` + **4px** + 15px 字 + 36px 高，padding `7px 16px` | 边框 `#6b7794` | 边框 `#3366ff` + `outline 3px rgba(51,102,255,.32)` + offset 1px | 底 `#f7f9fc`，文字 muted | 错误：边框 `#d6294f` + outline `rgba(214,41,79,.24)` |
| `.ui-card` | 白底 + `1px #e4e9f2` + **4px** + **无阴影**；padding `16px 24px` | 静态卡**不响应** | — | — | 可点击卡悬停边框转 `#7b8794` |
| `.ui-card__header` | 与体同色，`1px #edf1f7` 下分隔，15px/600 | — | — | — | 可选用 `#f7f9fc` 底（Eva `card-header-basic`） |
| `.ui-badge` | **pill** + 12px/600 + `2px 8px` | — | — | — | 浅底 8% + 深字：ok `rgba(0,214,143,.08)`/`#00875a`；warn `rgba(255,170,0,.12)`/`#a35f00`；danger `rgba(255,61,113,.10)`/`#d6294f`；info `rgba(0,149,255,.08)`/`#006fd6`；neutral `#f7f9fc`/`#5f6b85` + `1px #e4e9f2` |
| `.ui-table` | 表头 `#f7f9fc` / 12px/600 `#5f6b85` / 40px；行 48px，13px/400，横线 `#edf1f7` | 行底 `rgba(51,102,255,.08)` | 行内链接/行内按钮见 §5.2 第二类 | — | 数字列右对齐 + tabular-nums |
| `.ui-sidebar` | **宽 56px**，白底，右缘 1px `#e4e9f2`，图标 20px `#5f6b85` | 项底 `rgba(51,102,255,.08)`，图标 `#222b45` | **§5.2 第二类双环**（图标项无边框） | — | 选中：底 `rgba(51,102,255,.08)` + 图标 `#3366ff` + 左缘 **4px** `#3366ff`；展开 240px 用 `:hover`/`:focus-within` 悬浮覆盖；聚焦见 §5.2 第二类 |
| `.ui-dialog` | 白底 + **4px** + `--cf-shadow-modal`，宽 420/560 两档 | — | — | — | 遮罩 `rgba(0,0,0,.32)` |
| `.ui-segmented` | 外层 **pill** 底 `#f7f9fc` + 1px `#e4e9f2`，高 32，内项 pill | 项底 `rgba(51,102,255,.08)` | 见 §5.2 第一类 | — | 选中项：白底 + 1px `#e4e9f2` + 600 字重（**统一用它，不用实底反白**） |
| `.ui-pagination` | 数字 tabular-nums，按钮 small 4px | — | — | 首/末页禁用 | |
| `.ui-stat` | 卡片 + 数字 24px/600 tabular-nums；**预留**涨跌槽（`.ui-stat__delta`），**当前不渲染** | — | — | — | ⚠️ 见 §9.1 涨跌裁定 |
| 纯 CSS 条（jobs 分布） | 槽 `#e4e9f2` 高 8px 圆角 pill，填充按状态色；**必须三层嵌套**（见 §7.2 注 C） | — | — | — | 唯一允许在仪表盘出现的「图形」 |
| **`.ui-icon-btn`（无边框图标按钮）** | 透明底、无边框，图标 20px，点击区 36×36 | 底 `rgba(51,102,255,.08)` | **§5.2 第二类双环**：`outline: 3px solid rgba(51,102,255,.32); outline-offset: 1px; box-shadow: inset 0 0 0 2px #3366ff` | 图标 `rgba(143,155,179,.48)` | 顶栏主题切换、前台链接、`⋯` 更多、分页箭头、侧栏图标项**全部属此类** |
| **`.ui-link`（行内链接）** | `#274bdb`，hover 加下划线 | 下划线 | **§5.2 第二类双环** | `rgba(143,155,179,.48)` | 表格行内文章链接、空态操作 |
> **§9 聚焦列的读法（防止只实现一类）**：表中「§5.2 第一类」= 有实色边框的控件（边框转 `#3366ff` 承担 4.68:1，半透明环仅强调）；「§5.2 第二类」= 无边框元素（双环：`outline-offset: 1px` + `box-shadow: inset 0 0 0 2px #3366ff`）。
>
> ⚠️ **纯图标按钮是最高风险项**：顶栏主题切换、前台链接、`⋯` 更多、分页箭头、侧栏图标项都是 `border: 1px solid transparent` 或无边框。**「边框转色」在这类元素上根本看不见**；若前端统一套成第一类，聚焦态只剩 1.56:1 的半透明环，等于失效。
>
> **对照表**（深色主题） | 第一类：边框转 `#6999ff`（对 `#222b45` 5.07:1 ✅） | 第二类：`outline: 3px solid #6999ff` **实色**，不用半透明（45% 实色叠深底仅 2.30:1 ❌）。

---

### 9.1 `.ui-stat__delta` 涨跌色裁定（可执行判断依据）

**当前状态：无数据源，不渲染。**

依据：`DashboardData`（`admin/src/types.ts`）与 `AnalyticsSummary` 均**没有 delta / 环比 / 同比字段**。逐字段核对：

| 类型 | 实际字段 | 是否含涨跌 |
|---|---|---|
| `DashboardData` | `posts{draft,published,archived}`、`comments{pending,approved}`、`media{total}`、`pages{draft,published}`、`jobs[]{status,total}`、`providers[]{provider,healthy}`、`recentPosts[]`、`recentComments[]`、`backups[]` | ❌ 全是绝对值 |
| `AnalyticsSummary` | `days[]`、`topPaths[]`、`referers[]`、`devices[]`、`countries[]`、`uv[]`、`rangeDays`、`totals{pv,uv,days}` | ❌ 全是绝对值与分桶计数 |

**落地规则（三条，前端按此实现）：**

1. `.ui-stat__delta` 的 CSS **保留**（`--cf-color-success-text` / `--cf-color-danger-text`），但 DOM **不渲染**任何箭头（`▲▼`）与百分比文本。
2. 若产品需要展示「最近 7 天新增 2 篇草稿」这类**区间说明**，只能作为普通静态说明文字，使用 `caption` 12px + `--cf-text-hint`（`#5f6b85`），**不得使用涨跌色**——因为它描述的是"区间内新增量"，不是"与上一周期的对比变化"，用绿/红会误导用户以为是环比。
3. 将来后端补齐 delta 字段后才启用，且启用时必须：**箭头 + 文字 + 颜色**三重编码（不能只靠颜色），并保证绿 `#00875a` / 红 `#d6294f` 达 AA。

> 一句话给前端：**看到 `.ui-stat__delta` 这个类名，不代表要写颜色；它在新数据源到位前是一个空槽。**

---

## 10. 与上一版 Apple 方案的差异对照表（复核用）

| 维度 | v1（Apple HIG） | **v2.1（ngx-admin / Eva，已核实）** | 影响面 |
|---|---|---|---|
| 主色 | `#007aff` | **`#3366ff`**（`primary-500`） | 全站 |
| 主色 hover | `#0062cc` | **`#274bdb`**（`primary-600`；深色主题也用 600，因 400 对白仅 3.20） | 按钮、链接 |
| 页面底 | `#f5f5f7` | **`#edf1f7`**（`basic-300`） | 全局色温 |
| 卡片 | 白 + `shadow-sm` + 16px 圆角 | **白 + 1px `#e4e9f2` + 4px 圆角 + `card-shadow: none`** | 所有卡片 |
| 卡片内边距 | 24px | **`16px 24px`**（`1rem 1.5rem`） | 所有卡片 |
| 卡片下间距 | 16px | **24px**（gutter 1.5rem；Nebular 原值 30px，已收窄） | 网格 |
| 阴影 | 4 档 | **2 档**（`--cf-shadow` / `--cf-shadow-modal`），Eva 原值 `0 8px 16px rgba(44,51,73,.1)` | 浮层 |
| 材质 | 毛玻璃 `backdrop-filter` | **移除**，实底 + 边框 | 顶栏、弹窗 |
| 圆角谱 | 6/8/10/12/16/20 | **全局 4px** + 半圆 12px（不用）+ pill 24px | 全局 |
| 按钮圆角 | 8–10px | **普通按钮 4px**；仅主 CTA/badge/segmented 用 pill | 全局 |
| 字号基线 | 14–15px，正文 15px | **13px（`paragraph-2`）表格基线，15px（`paragraph`）段落基线** | 全局密度 |
| 卡片标题 | 17px/600 | **15px/600（`subtitle`）** | 标题体系 |
| 页面 H1 | 28px/600 | **22px/600（`heading-5` 降重）** | 标题体系 |
| 按钮字重 | 500–600 | **700**（Eva `text-button-font-weight`，也是 danger 按钮对比度达标依据） | 所有按钮 |
| 字体 | SF Pro 优先 | **系统 sans → PingFang SC → Microsoft YaHei**，不引 Web Font | 全局 |
| 侧栏 | 244px 文字导航 | **56px 图标栏**（`3.5rem`）+ 悬浮/聚焦展开到 240px | 骨架 |
| 顶栏 | 毛玻璃 + 面包屑 | **64px 实底**（Nebular 76px，已收窄） | 壳层 |
| 内容宽度 | `max-width:1180px` 居中 | **全宽 + 24px 内边距** | 布局 |
| 表格行高 | 44–48px | **48px / 紧凑 40px**，表头 40px，表头底 `#f7f9fc` | 列表页 |
| 控件高度 | 32/36/44 | **28/36/44**（36 = `0.6875rem 1.125rem` padding + 20px 行高） | 表单 |
| 语义色 | iOS 系统色 | **Eva `#00d68f`/`#0095ff`/`#ffaa00`/`#ff3d71`** + 各带 `-text` 修正 | 状态、图表 |
| 语义文字色 | 直接用系统色 | **强制 `-text` 刻度**（`#00875a`/`#006fd6`/`#a35f00`/`#d6294f`） | 一次性解决对比度 |
| 次要文字 | `rgba(60,60,67,.6)` | **`#5f6b85`**（Eva `#8f9bb3` 只有 2.80，已改） | 全局 |
| 深色主题 | `#0b0b0d` / `#1c1c1e` | **`#151a30` / `#222b45` / `#192038`**（Nebular dark 映射） | 全局 |
| 图标 | 内联 SVG，无线宽约定 | **24 画布 / 1.5px / 圆头 / currentColor / 16 个以内** | 全局 |
| 图表 | 纯 CSS 柱 | **全站唯一图形态：统计页 PV 逐日的横向 CSS 条（三层结构）；其余一律表格** | 统计页 |
| 动效 | spring + 220ms | **150ms ease-out**，去掉 spring，只做 opacity/transform | 全局 |

---

## 11. 交付清单与交接要点

### 11.1 Phase 3 产出文件

| 文件 | 动作 |
|---|---|
| `admin/src/styles/tokens.css` | 按 2.4/2.5/2.7、4.2、5.1、5.3、6.1 重写；**整体替换，不保留 v1 取值** |
| `admin/src/styles/ui.css` | 按 5/9 章重写；移除大圆角、毛玻璃、静态阴影 |
| `admin/src/ui/icons.tsx` | **新建**，16 个内联 SVG |
| `admin/design/preview.html` | 重做：56px 侧栏 + 64px 顶栏 + 卡片网格 + 表格 + 状态色板 + 一个 SVG 面积图样例 |
| `admin/src/App.tsx` | 壳层改「顶栏 + 折叠侧栏 + 内容区」（路由/行为不变） |

### 11.2 最容易做错的 5 个点

1. **输入框边框照抄参考图。** `#e4e9f2`（1.22）与 Eva 的 `#c5cee0`（1.58）都不达 3:1。控件边框必须 `#7b8794`。
2. **全站按钮做成 pill。** 只有主 CTA/badge/segmented 用 pill，表格行操作和工具栏是 4px。
3. **侧栏常驻文字导航。** 必须 56px 图标栏，展开用 `:hover`/`:focus-within` 悬浮覆盖，不写 JS、不挤压内容。
4. **在仪表盘画趋势曲线。** 没有 `days[]`。仪表盘只放指标卡 + CSS 条 + 状态表。
5. **SVG `linearGradient` id 重名。** 同页多图会互相覆盖渐变，表现为「所有面积图同色」。必须加前缀。

### 11.3 验收清单（视觉层）

- [ ] 页面底 `#edf1f7`，卡片纯白 + 1px `#e4e9f2` + **4px** 圆角 + **无阴影**
- [ ] 普通按钮 4px，主 CTA pill；输入框 4px
- [ ] 表格行高 48px（紧凑 40px），表头底 `#f7f9fc`
- [ ] 侧栏 56px 仅图标，选中项竖条为 **4px 且 `border: 0` 独立伪元素**；`.notice`/toast 竖条 **3px 且至少三边有边框**（「框 vs 带」是达标依据，不是宽度）
- [ ] 所有文字色来自 `-text` 刻度，抽查 5 处 AA 达标
- [ ] 深色三级表面 `#151a30` / `#222b45` / `#192038` 可辨
- [ ] **全站无趋势曲线/无面积图**；统计页 PV 逐日为三层结构横条，0% 时槽可见、100% 时槽被覆盖
- [ ] 图标 1.5px 线性、圆头、`currentColor`
- [ ] **副本按维护方分类处置**：由**人**维护的重复内容（如预览页里复制的注释）→ **必须全仓搜关键词同步**；由**工具**生成的产物（如预览页渲染的 `pv*-<时间戳>.html`、`.workbuddy/`）→ **必须加 `.gitignore` 隔离，不手工删**（删了会再生成）
- [ ] **修复验收标准**：每修好一处缺陷，必须同时给出「该类缺陷的检索方式」（`grep` 句式 / 比对句式 / DevTools 路径），否则只算临时处置
- [ ] **③ 类空操作机械排查**：对每条 `:focus-visible`，比对其声明值与默认态对应值，**任一项相等即空操作**（详见 §5.2 三种失效类型）
- [ ] **焦点可见性并排截图**：三类手法（半透明环 / 实色内环 / 边框转色）并排，覆盖 `.ui-btn--primary`、`.ui-btn--destructive-solid`、`.login button`、`.ui-icon-btn`、表格内链接。**不接受只报对比度数值——必须看图**（实心按钮白内环无法被 `grep` 检出）
- [ ] `admin/package.json` 依赖未变更
- [ ] **`grep -rn '<svg\|<path\|linearGradient' admin/src/modules/` 应为空**（全站无 SVG 图表，见 §7.7）

---

## 附录 A · 核实方法与取值来源

本文色值/字号/圆角/间距均从 **`@nebular/theme` v17.0.0 的发布产物**与 **ngx-admin `master` 源码**直接读取，不是凭印象：

| 值 | 来源文件 | 原始 token |
|---|---|---|
| `#3366ff` / `#274bdb` / `#598bff` | `styles/prebuilt/default-custom-properties.css` | `--color-primary-500 / -600 / -400` |
| `#00d68f` / `#00b887` / `#0095ff` / `#006fd6` / `#ffaa00` / `#db8b00` / `#ff3d71` / `#db2c66` | 同上 | `--color-{success,info,warning,danger}-{500,600}` |
| `#ffffff…#101426` 11 级灰阶 | 同上 | `--color-basic-100…1100` |
| `rgba(51,102,255,.08…48)` | 同上 | `--color-primary-transparent-100…600` |
| 深色表面映射 | 同上（`dark-custom-properties.css`） | `--background-basic-color-1/2/3` → `basic-800/900/1000`；`--border-basic-color-4` → `basic-1100`；`--text-basic-color` → `basic-100` |
| 全字号阶梯 | `styles/themes/_default.scss` | `text-caption / caption-2 / label / paragraph / paragraph-2 / subtitle / subtitle-2 / heading-1…6 / button-*` |
| `border-radius: 0.25rem` | 同上 + `styles/themes/_mapping.scss` | `border-radius`、`card-border-radius`、`button-rectangle-border-radius` |
| `card-padding: 1rem 1.5rem`、`card-margin-bottom: 1.875rem`、`card-shadow: none` | `styles/themes/_mapping.scss` | `card-*` |
| `shape-round: 1.5rem` | `styles/prebuilt/default.css` | `[nbButton].shape-round`、`nb-tag`、`nbInput.shape-round` |
| `header-height: 4.75rem`、`sidebar-width: 16rem`、`sidebar-width-compact: 3.5rem`、`layout-padding: 2.25rem 2.25rem 0.75rem` | `styles/themes/_mapping.scss` | 同上 |
| `shadow: 0 0.5rem 1rem 0 rgba(44,51,73,.1)` | `styles/themes/_default.scss` | `shadow` |
| `outline-width: 0.375rem`、`outline-color: color-basic-transparent-200` | 同上 | `outline-*` |
| 按钮 medium padding `0.6875rem 1.125rem`、`text-transform: uppercase` | `styles/themes/_mapping.scss` | `button-filled-medium-padding` |
| `divider-color: border-basic-color-3` | `styles/themes/_mapping.scss` + `components/card/_card.component.theme.scss` | `card-divider-color`、`nb-card-theme` mixin |
| ngx-admin 主题定制（`card-margin-bottom` 等） | ngx-admin `src/app/@theme/styles/themes.scss` | `nb-register-theme(...)` |

**与 Eva 原值的全部有意偏离（4 处，均在 3.2 说明）**：① `text-hint` `#8f9bb3`→`#5f6b85`（AA）；② success/warning/danger/info 的**文字**刻度改用更深值（AA）；③ 控件边框不使用 `basic-500`（3:1）；④ 普通按钮不用 `shape-round`（`shape-round` 只给主 CTA/标签/分段控件）。其余全部照抄。

---

## 附录 B · v2.2 修订记录（与 `v2-ux-spec.md` 对账后）

| # | 位置 | v2.1 | **v2.2** | 触发来源 |
|---|---|---|---|---|
| 1 | §6.2 侧栏内边距 | 「照抄 20px」 | **展开态 20px / 折叠态 18px**（见注 A）。20px 套在 56px 上会让 `56−40=16px < 20px` 裁掉图标 | UX spec §1.3 |
| 2 | §5.2 选中左竖条 | 3px | **4px**（Nebular compact `.menu-item a.active::before` 实测 `width:4px`） | 复核源码 |
| 3 | §5.2 焦点环 | 仅 `outline: 3px solid rgba(51,102,255,.32)` | **+ `outline-offset: 1px`**；并区分「有实色边框的控件」与「纯图标按钮/导航项」两种用法（见注 B）。半透明环叠加后仅 1.51–1.56:1，单独不满足 3:1 | 自查（原方案有可访问性缺口） |
| 4 | §6.3 表格单元格 | `12px 16px`，首末列 24px（表述含糊） | 补显式 CSS：`td:first-child{padding-left:24px}` / `td:last-child{padding-right:24px}` | UX spec §1.6 |
| 5 | §9 `.ui-stat` | 「涨跌 `#00875a`/`#d6294f`」 | 改为**「预留槽位、当前不渲染」**：`DashboardData` 与 `AnalyticsSummary` 均无 delta 字段，样式就位、数据不造 | UX spec 事实核对 |

**同时确认的 UX spec 取值偏差**：`v2-ux-spec.md` 表格横线写 `#edf1f7`（= `basic-300`）与本文 §5.2「表格横线 `1px solid #edf1f7`」一致，无需改。表头 sticky `top:64px` 与本文顶栏 64px 一致，无需改。

---

## 附录 C · v2.3 增补（焦点环落地细则）

| # | 位置 | 变更 | 触发 |
|---|---|---|---|
| 1 | §9 组件表 | 新增 `.ui-btn` 聚焦列区分「第一类/第二类」；新增 `.ui-icon-btn`、`.ui-link` 两行；表格后加「聚焦列读法」说明 | UX 指出无边框按钮会被统一套成「边框转色」→ 聚焦态完全不可见 |
| 2 | §9 `.ui-sidebar` | 左竖条 3px → **4px**；聚焦列改指第二类 | 与 §5.2 对齐（Nebular compact `::before width:4px`） |
| 3 | §9 深色聚焦 | 补深色对照：第一类边框转 `#6999ff`（对 `#222b45` 5.07:1）；第二类用 `outline: 3px solid #6999ff` **实色**，不用半透明（45% 叠 `#151a30` 仅 **2.30:1** ❌） | 与 UX spec §5.1 深色方案一致 |
| 4 | §5.2 注 B | 焦点环数值更正为 `#beceff` / **1.56:1**（白底）、`#b1c5fa` / **1.51:1**（页面底） | 手算误报 1.66/1.58，经 team-lead 与 UX 双人复算更正 |

**深色焦点环实测**（本轮新增）：

| 方案 | 合成/前景 | 背景 | 对比度 | 判定 |
|---|---|---|---|---|
| 半透明 45% `#6999ff` | `#3b538d` | `#151a30` | **2.30:1** | ❌ 不可用 |
| 实色 `#6999ff` | — | `#151a30` | **6.22:1** | ✅ |
| 实色 `#6999ff` | — | `#222b45` 卡片 | **5.07:1** | ✅ |
| 实色 `#6999ff` | — | `#192038` 浮层 | **5.82:1** | ✅ |

> **结论**：深色主题的焦点环一律用实色 `#6999ff`，**不要用半透明**——深底上半透明会大幅衰减（2.30:1），这是与浅色主题不同的处置。

### C.1 v2.4 增补：纯 CSS 条的百分比基准坑

| # | 位置 | 变更 | 触发 |
|---|---|---|---|
| 5 | §7.2 新增注 C | 纯 CSS 条必须**三层嵌套** `.chart-row > .chart-track > .chart-fill`；给出 HTML/CSS 片段与「0% / 100% 双向验证法」 | UX 指出：单层 `width:%` 以整行为基准 + 槽色与填充同元素会导致「槽与填充同色、百分比基准错误」，且这是本期唯一需改 JSX 的地方 |
| 6 | §7.2 手段表 / §9 纯 CSS 条行 | 同步加「三层嵌套」指向 | 同上 |

> 说明：本条不改变任何视觉取值，只把「允许用纯 CSS 条」这个许可补上**正确实现的形状**。SVG `<rect>` 方案天然无此问题，但仪表盘 jobs 分布按 §7.1 白名单优先用 CSS 条（更轻），故必须写清嵌套。

### C.2 v2.5 增补

| # | 位置 | 变更 | 触发 |
|---|---|---|---|
| 7 | §7.2 注 C | 顶部加 **team-lead 拍板裁定**：横条必须包 `.chart-track`，并注明这是本期唯一允许的 JSX 微调；同时明确填充层类名用 `.chart-fill`（旧 `.chart-bar` 须删除，避免一类别义） | team-lead 裁定闭合 + UX spec §6A.2 命名对齐 |
| 8 | §3.3 深色表 | 拆行消歧：原表 `#a35f00 \| #222b45 \| 7.34:1` 一行里 7.34 实为 `#ffaa00` 的值；现拆为 `#ffaa00` 7.34 ✅ 与 `#a35f00` **2.80 ❌（仅作对照，深色不得使用）** 两行 | team-lead 批量复算时发现排版歧义 |

> 关于**批量复算**：team-lead 用脚本复算了文档内全部「X:1」声明，关键值（`#598bff` 白字 3.20、`#db2c66` 4.60、`#101426` 1.30、`#a35f00` 白底 5.01、`#3366ff` 对页面底 4.13）**全部与实算一致**，未发现数值错误。唯一命中项是上表第 8 条的排版歧义，已修。

### C.3 旧 CSS 与新规范的语义冲突（落地实况核对，v2.6 修正）

> ⚠️ 本小节 v2.5 初稿曾据 `v2-ux-spec.md` 的转述写了「`.card` 有 `border-radius:8px` 字面量、`.notice` 有 `border-left:3px`」两处，**经实读 `admin/src/admin.css` 与 `admin/src/styles/ui.css` 核对后，其中 `.card` 一条不成立**。以下为核对后的真实状况。

**已核对结论（2026-12-07，Phase 3 进行中）**

| 文件 | 状态 | 结论 |
|---|---|---|
| `admin/src/admin.css` | 已瘦身至 **29 行**，只剩 `box-sizing` / `body{margin}` / `#root{min-height}` 三条基础规则 | **不存在** `.card` / `.notice` / `.chart-bar` 等旧样式。「admin.css 旧规则打架」这个前提**在本期已不成立**——文件名里 `tokens.css → admin.css → ui.css` 的顺序也说明了旧规则已被清空 |
| `admin/src/styles/ui.css` | 已按 v2 令牌重写（1800+ 行），`.card` 用的是 `var(--cf-card-radius)`、`box-shadow: none` | `.card` 字面量圆角**不存在**，无需重写 |

**仍然真实存在的两处冲突**

| 位置 | 冲突 | 处置 |
|---|---|---|
| `.chart-bar`（**Phase 3 已完成**：现为 `.chart-track > .chart-fill`） | 单层元素既承载宽度又承载填充色 | 按 §7.2 注 C 改三层 `.chart-row > .chart-track > .chart-fill`，**填充层改名 `.chart-fill`**，`.chart-bar` 规则删除；JSX 加一层 div（唯一允许的微调） |
| `.notice` / `.ui-toast--ok` / `--danger`（选择器定位） | 使用 `border-left: 3px solid` 作为语义色标记 | 与 v2「左竖条只表示当前选中位置」的空间线索约定冲突。**处置：待定**——`.notice` 与 toast 是**页面级提示**，不是列表行，语义上与「选中位置」不重叠。但为保持全站「竖条 = 你在哪」的唯一性，建议改为 **`4px` 顶边**或**左侧图标 + 淡色底**。此项**需 UX 裁决**，我不单方改（见下方第 3 点） |

**规律（写进 Phase 3 拆卸顺序）**

旧 CSS 里凡是**字面数值**（`px` 硬编码圆角、边框宽度、字号）和**装饰性边框**，靠重映射变量无效，必须显式重写属性。排查方法：

```bash
# 1. 找出所有字面数值（应当只有 0 / 100% / 1px 边框 / 变量引用）
rg -n "border-radius://s*[0-9]" admin/src/styles/ui.css
rg -n "font-size://s*[0-9]"    admin/src/styles/ui.css
# 2. 找出所有 border-left / border-top 标记式用法
rg -n "border-(left|top):\s*[1-9]" admin/src/styles/ui.css
```

凡命中项，逐个判断「保留 / 改为变量 / 删除」，再动新样式。否则会出现「变量改了但页面没变」的假象。

**一点方法论上的自省**：这三条里有两条（`.card`、`.notice`）是我从 UX 的转述里直接采信、没有实读代码就写进文档的。`.notice` 恰好真实存在，`.card` 则完全不对——`admin.css` 早已瘦身到 29 行。**结论：涉及「现有代码有什么」的断言，必须以实读文件为准，不能以协作者的描述为准。**这条同样适用于本附录其他章节的参照性描述。

### C.4 v2.7：图表事实按代码修正（一次连错的自我更正）

**错在哪**：v2.1–v2.6 的 §7 一直把「统计页 = SVG 贝塞尔 + 渐变面积图」当作既定事实写下去，并在 §7.1 白名单里把「水平条（Top 路径/Referer/设备/国家）」列为统计页的图形。实读 `AnalyticsDashboard.tsx` 与 `Dashboard.tsx` 后，两条都不对：

| 断言 | 实读结果 |
|---|---|
| 统计页有 SVG 面积图 | ❌ 代码里没有任何 `<svg>` / `<path d=>` / `<linearGradient>` |
| 统计页 Top 路径等用水平条 | ❌ 是四个 `<table>`（`:106–151`） |
| 仪表盘 jobs 用横条 | ❌ 是 `<table>` 状态/数量（`Dashboard.tsx:109–124`），整个文件无 `.chart*` |
| 唯一真实横条 | ✅ 统计页 PV 逐日（`:83–91` 的 `.chart` / `.chart-row` / `.chart-bar`；`.chart-row` 为 grid，列宽 `88px / 1fr / 56px`） |

**修了 6 处**：§0.2 结论行、§7.1 白名单行、§7.2 手段表、§7.2 适用范围、§10 差异表「图表」行、§11.3 验收清单。并新增 **§7.7「本期图表裁定：不出 SVG 折线/面积图」**，给了 4 条理由（现有代码无 SVG、改动面不成比例、横条对 30 天数据更可读、SVG 规则降级为未来实现约束）。

**根因**：我把「ngx-admin 有这个图」直接映射成「本项目应该有这个图」，又把「设计上应该有」写成了「代码里已经有」。这是本附录第三次同类错误（前两次：`.chart-track` 适用范围、`.card` 字面量圆角）。

**已确立的写作规则（自用）**：
1. 涉及「现有代码有什么」——**必须先 `rg` 实读文件**，不能以转述或参考实现推断；
2. 涉及「本期要做成什么」——**与现有代码的差距要显式写出**（新增 / 改造 / 保持），不能只写目标形态；
3. 表格类断言逐行核对，宁可少写一行，不写成「设计期望值」。

### C.5 v2.8：撤销一个自己造出来的 bug，并补竖条规则

**（1）「百分比基准错误」是伪 bug，已撤销**

v2.4–v2.7 我一直写「`.chart-bar` 的 `width:%` 相对整行计算，百分比基准错误」。实读 `.chart-row` 规则：

```css
.chart-row { display: grid; grid-template-columns: 88px minmax(0, 1fr) 56px; align-items: center; }
```

`.chart-row` **早已是 grid**，`.chart-bar` 是 `1fr` 列的唯一子元素 —— **百分比基准本来就是对的**。

真实缺陷只有一个：**`.chart-bar` 没有轨道容器，条是悬空的纯色块，用户看不出「满格在哪」**。补 `.chart-track` 是为了提供满格参照，不是为了修基准。

连带修正：`flex: 1` 是 flex 布局的惯性写法，在 grid `1fr` 子元素上**不必要**，已从片段中删除。

**（2）左竖条符号唯一性规则**（UX 裁决，已写入 §5.2 注 D）

4 处 `border-left` 中只删 1 处：`.ui-toast--info` 因为 info 蓝与主色 `#3366ff` 同色系，最容易误读为选中态 → 去竖条改全边框。其余保留；位置符号 **4px**、提示标记 **3px**（宽度差不承担可达性，见 §5.2 注 D）。

**（3）这是第 4 次同类错误，我要诚实记账**

| 版本 | 错误 | 性质 |
|---|---|---|
| v2.4 | 把 `.chart-track` 适用面泛化到「三处横条」 | 未核代码，凭设计意图推断 |
| v2.6 | 写「`.card` 有字面量圆角 8px」 | 信协作者转述，未实读 |
| v2.7 | 写「统计页有 SVG 面积图」 | 把参考实现当本项目现状 |
| v2.8 | 写「`width:%` 百分比基准错误」 | **自己造了一个不存在的 bug**，并据此设计了修复方案 |

第 4 条最严重：前三条是"没查清"，这一条是**基于错误前提产出了看起来合理的方案**，而方案本身碰巧仍有价值（补槽确实该做），所以更难被发现。若 UX 没有继续追，这个伪 bug 会一路传到验收清单里，变成一条永远无法验证的"修复项"。

**已加的第 4 条自用规则**：
4. **凡是给某个现象命名了「原因」，必须指认到具体文件的具体行号**；指不出来就不许写进文档。本条规则若在 v2.4 就存在，「百分比基准错误」从一开始就写不出来——因为我指不出任何一行 CSS 支持它。

### C.6 v2.9：竖条宽度定稿 + 加入第四条写作规则与机械验收

**（1）竖条宽度：v2.8 的「4px / 3px 分档」被 UX 否决，改为统一 4px**（⚠️ 该结论已被 v2.16 推翻，此处仅存历史记录）

v2.8 我提议「位置符号 4px、提示标记 3px，用宽度差区隔」。UX 裁决改为**全部 4px**：同宽才能让 `.notice` 与侧栏读起来是同一套语言，宽度不一反而像两个未统一的系统。**区隔靠「是否孤立（保留三边边框）+ 色相是否同系」**，不靠宽度。已采纳，§5.2 注 D 已改写。

⚠️ **v2.12 更正：本文不再引用裸行号。** `ui.css` 在 Phase 3 期间持续变动（本日三次测量为 2344 / 2391 / 2405 行），任何行号提交即失效。所有定位改用**选择器名**（`.notice` / `.chart-row` / `.ui-toast--info`）。若确需行号，唯一可靠形式是「选择器 + 当时的 commit hash」。

**（2）加入第四条写作规则（UX 提出，我采纳）**

> **「已实现」与「设计目标」必须分栏写，不能混在同一格。** 且「已实现」列必须带**文件行号**。

带行号这一条是关键：它强制作者打开文件，也让任何人 5 秒能验证。v2.8 的伪 bug（「百分比基准错误」）就是因为"现状"列靠记忆填、没有行号锚定，才写得出来。

**（3）新增机械验收（可 `grep` 执行，取代"评审时留意"）**

```bash
grep -rn '<svg\|<path\|linearGradient' admin/src/modules/   # 应为空（§7.7 全站无 SVG 图表）
```

已写入 §11.3 验收清单。同类可机械化的检查建议：

| 检查 | 命令 | 期望 |
|---|---|---|
| 无 SVG 图表 | `grep -rn '<svg\|<path\|linearGradient' admin/src/modules/` | 空 |
| 无大圆角残留 | `grep -rn 'border-radius://s*//(8//|10//|12//|16//|20//)px' admin/src/styles/` | 空 |
| 无静态卡片阴影 | `grep -rn 'box-shadow' admin/src/styles/ui.css` | 仅浮层 2 处 |
| 控件边框用对值 | `grep -rn 'border.*#e4e9f2' admin/src/styles/ui.css` | 不含 input/select/btn |

### C.7 v2.10：竖条宽度定稿为 3px/4px 分档 + 三重区隔（推翻 v2.9 的「统一 4px」）

**v2.9 的错误**：我写「竖条全部统一 4px，靠是否孤立 + 色相区隔」。这条会让宽度维度消失，退回**只靠色相**区分「提示」与「选中」——是三处选择里最差的。

**正确方案（UX 提出并升级，本文采纳）**：三重区隔，缺一不可。

| 维度 | 规则 | 为什么必须有 |
|---|---|---|
| ① 宽度 | 位置符号 **4px** / 提示标记 **3px** | ⚠️ **已推翻**：1px 差不可辨，宽度**不承担可达性**。真正的色弱兜底是「框 vs 带」形状差异（见 §5.2 注 D）。`.notice` info 蓝、`toast--ok` 绿、`toast--danger` 粉，在红绿色盲眼中绿与粉接近同类灰黄，色相无法区分「提示」与「选中」；因此需要非色彩维度，但该维度是形状而非宽度；3px vs 4px 不是有效差异下成立 |
| ② 是否孤立 | 提示标记保留其余三边 1px 边框 | 有框读作「框」，无框读作「带」 |
| ③ 色相 | `.ui-toast--info` 与主色同系 → **换形状**（左侧图标），不做宽度微调 | 蓝对蓝，宽度再调也分不清 |

**连带修正 4 处**：§5.2 表（导航竖条 `3px`→`4px`）、§5.2 注 D 全节、§5.4 选中态（`3px`→`4px`）、§11.3 验收清单。

**这条错误的教训（第 5 次同类）**：我提出宽度分档时只把它当「视觉精致度」的建议，UX 却指出它是**可访问性维度**——色盲用户看不出绿与粉的差别，宽度是唯一稳定的信号。我缺的不是事实核对，而是**从可访问性角度审视自己方案的习惯**。已加入自用规则第 5 条：

> 5. **凡是「用颜色区分语义」的方案，必须同时给出一个不依赖色觉的区分维度**（宽度 / 形状 / 位置 / 文字）。

这条如果早存在，v2.9「统一 4px」我根本写不出来——它把唯一的非色彩维度给抹掉了。

### C.8 v2.11 锁版记录

**Phase 1（视觉方向）锁版日期：2026-12-07。此后不再修订，除非 Phase 3/4 发现实现不可行。**

| 裁定 | 最终口径 | 拍板 |
|---|---|---|
| 竖条宽度 | 位置符号 **4px** / 提示标记 **3px**，`.ui-toast--info` 删竖条改左图标 | team-lead（v2.11，撤销 v2.9 统一 4px） |
| 统计页图表 | **不做 SVG 面积图**（§7.7） | team-lead + UX，实测 `grep '<svg\|<path\|linearGradient' admin/src/modules/` 为空 |
| 仪表盘 jobs | **保持表格**，`.stat-bar` 不进本期 | team-lead + UX |
| 图表唯一图形态 | 统计页 PV 逐日三层横条 `.chart-track > .chart-fill` | 实读代码 + 三方一致 |
| 焦点环 | 第一类（有边框）/ 第二类（无边框双环）；深色用实色 `#6999ff` | 源码核实 + UX 复算 |
| 侧栏 | 折叠 56px / 展开 240px / 折叠内边距 18px | Nebular 源码 `3.5rem` |
| 圆角 | 容器全 4px；pill 仅主 CTA + badge + 分段 + tag | Nebular `border-radius: 0.25rem` |

**team-lead 实测背书（v2.11）**：全站无 SVG、无大圆角残留、`box-shadow` 仅在浮层 4 处、旧变量别名完整。

**五条自用写作规则（本轮沉淀，供 Phase 4 验收参考）**

1. 涉及「现有代码有什么」→ 必须先 `rg` 实读，不以转述或参考实现推断；
2. 涉及「本期要做成什么」→ 必须显式写出与现有代码的差距（新增 / 改造 / 保持）；
3. 表格类断言逐行核对，宁可少写一行，不写"设计期望值"；
4. 给某个现象命名了「原因」，**必须指认到具体文件的具体行号**；指不出来不许写进文档；
5. 凡是「用颜色区分语义」的方案，必须同时给出一个**不依赖色觉的区分维度**（宽度 / 形状 / 位置 / 文字）。

### C.9 v2.12：解锁修订两处（锁版后由实现事实触发的必要更正）

**为什么解锁**：v2.11 锁版建立在对实现的两个误判之上，Phase 3 的实际代码证明两处都不成立。锁版的意义是"不再来回改口径"，不是"错误也照旧"——因此做一次定向修订，只改这两处。

#### （1）竖条：宽度分档站不住，真正载体是「框 vs 带」

**v2.11 的错误**：把可达性押在宽度差（4px/3px）上。**复核后该理由不成立**——1px 的边框宽度差在细边框上几乎不可辨，不足以承担"色弱用户可区分"的责任。

**真正成立的载体是形状**：

| 符号 | 形态 | 色弱可辨？ |
|---|---|---|
| 位置符号 | 伪元素 `::before`，贴栏边缘，**外侧无边框** → 一条独立的「带」 | ✅ |
| 提示标记 | 有全边框/三边边框包裹 → 一个「框」，竖条只是其中一边加粗 | ✅ |

「框 vs 带」是形状差异，与色觉无关。

**实测**：`ui.css` 三处 `border-left` 均为 **3px**（`.ui-toast--ok` 绿、`.ui-toast--danger` 红、`.notice` info）；`.ui-nav-item[aria-current="page"]::before` 为 **3px** 独立伪元素。**实现已是最终形态**，文档改为与之一致。

**最终红线（可机械验证）**：位置符号必须**无边框、独立**；提示标记必须**有边框包裹**。不得用宽度差宣称已无障碍。

#### （2）弃用裸行号，改用选择器定位

`ui.css` 在 Phase 3 期间持续变动（同日三次测量：**2344 / 2391 / 2405** 行）。任何裸行号提交即失效。我与 UX 曾就 `.notice` 是 `1712` 还是 `1713` 互相更正过一次——**那次更正本身是无效功**。

**修订**：全文所有 `ui.css:NNNN` 引用改为**选择器名**（`.notice` / `.chart-row` / `.ui-toast--info`）。若确需行号，唯一可靠形式是「选择器 + 当时的 commit hash」。

**第 4 条写作规则随之修订**：

> ~~给某个现象命名了「原因」，必须指认到具体文件的具体行号。~~
> **给某个现象命名了「原因」，必须指认到具体文件 + 具体选择器 / 函数名；不引裸行号（文件在变）。**

这条规则的原意是"强制打开文件"，选择器同样能做到，且比行号稳定。

#### （3）同步核实的已完成项

| 项 | 状态 |
|---|---|
| `.chart-track > .chart-fill` 三层 | ✅ Phase 3 已实现，旧 `.chart-bar` 已删除 |
| `.ui-toast--info` 去竖条改全边框 | ✅ 已实现（`border: 1px solid rgba(0,149,255,.24)`） |
| `.chart-track` 注释措辞 | ✅ 已为「百分比基准本身正确，但没有槽」，与订正口径一致 |
| `.ui-toast--ok/--danger`、`.notice` 竖条 | ✅ 均 3px，实现符合最终口径 |

**结论**：本条修订**不改变实现**，只让文档追上实现并修正两个站的错的判断依据。

### C.10 v2.13：竖条回到 4px/3px 并锁定 + 两条新规则

#### （1）竖条：恢复 4px/3px，三重区隔并存

v2.12 我基于"1px 宽度差在细边框上不可辨"退回统一 3px。**该论据不成立**——它同时否定了"统一更好看"这个审美收益本身（若宽度差不可辨，则统一带来的整齐感也无实质差别），却被只用来否掉无障碍维度。这是**用同一个论据两边取利**。

**最终口径（team-lead 拍板锁定）**：三重区隔**并存**，不是二选一——

| 维度 | 作用 |
|---|---|
| ① 色相（info 换形状） | 正常色觉 |
| ② 是否孤立（框 vs 带） | 色弱兜底（形状差异） |
| ③ 宽度（4px / 3px） | 附加冗余信号 |

**实现需改动：无。** 位置符号（侧栏/表格选中）为 **4px**；`.notice` / `.ui-toast--ok` / `--danger` **保持 3px，禁止改 4px**。当前 `ui.css` 已是最终态。

#### （2）预览页 `preview.html` 的 SVG 样张：删除

`admin/design/preview.html` 含 **26 处 `path d=`、2 处 `linearGradient`**，以及 `areaChart()` / `areaPath()` 函数。它是**设计样张**，不进 `admin/src`、不影响 `build:admin` 体积。

按 §7.7「本期不做 SVG 图表」，**样张也应删除改为横条**，理由：

- 保留样张会让下一个人以为"设计上允许面积图"，把本次返工原因重新埋回去；
- 预览页的职责是"展示已定稿的视觉"，不是"展示被否决的方案"。

⚠️ **必须同时删除注释**：`preview.html:1359` 写着「访问统计（唯一允许画 SVG 面积图的地方：有 days[] 与 uv[]）」。只删代码不删注释 = 埋雷。

#### （3）新增两条写作规则（分别来自 frontend-engineer 与 ux-ui-designer）

> **规则 7（frontend-engineer 提出）**：**推翻旧结论时，消息开头必须显式写「本条推翻 X 的 Y 结论」。** 本轮前端同时收到 8 条更新、其中 3 条互相推翻，推翻关系分散在长文里，他必须读完全部才能排出时序。显式标注让冲突当场暴露，而非事后 `grep` 代码对账。

> **规则 8（ux-ui-designer 提出）**：**当"审美"与"无障碍"冲突时，禁止用"审美收益"撤销无障碍维度；且用来反驳的论据不能同时否定该审美的收益。** 本轮正反双方都犯了这条——我用"宽度差不可辨"否掉无障碍，那同时也否掉了"统一更好看"。

#### （4）风险表补充项

`frontend-engineer` 指出一类坑值得进 §7 风险：**「布局容器类型变了（flex→grid），但子元素规则没跟上」**。本轮 `.chart-row` 从 flex 变 grid 后，`.chart-track` 若仍写 `flex: 1` 就是无效声明（grid 子元素不需要）。已在 §7.2 注 C 保留该提醒。

**本轮我的错误定性**：第 7 次同类，但这次是**论据错误**——为了得出某个结论，用了一个会反噬自身的论据。规则 8 正是针对它。

### C.11 v2.14：竖条回到 3px（实现事实）+ 焦点第三类

#### （1）竖条：4px/3px 分档从未被实现，且 1px 差不可辨

**实读 `ui.css`**：`.ui-nav-item[aria-current="page"]::before` = 3px、`.notice` = 3px、`.ui-toast--ok/--danger` = 3px、`.ui-toast--info` 无竖条。**「位置 4px」这个值从未出现在代码里**。

UX 独立复核得出同一结论，并指出一个更关键的逻辑点：**我 v2.9 用「3px vs 4px 几乎不可辨」反对分档，v2.10 又用同一事实支持分档——同一理由先反对后支持，自相矛盾。**

**最终口径（v2.14）**：

- **宽度统一 3px，零代码改动**；
- 有效区隔只有两条：① 是否孤立（框 vs 带，色弱兜底）② 色相（info 撞主色换形状）；
- **宽度差不构成有效维度**，不得据此宣称无障碍达标。

**这条的正确答案是"不用改代码"。** v2.13 曾要求导航竖条 3→4px，现已撤销——那是为了迁就一个纸面方案而修改正常工作的实现。

#### （2）焦点补第三类：业务裸元素

前端报告 `ui.css` 里 `:where(a, button, ...):focus-visible` 的**特异性为 0**，任何具名规则（如 `.ui-table a`）都能盖掉，导致统计页「打开」、PageEditor「返回列表/前台查看」这类裸 `<a>` 只剩 1.56:1 半透明环。已补 `:where(td, th) a:focus-visible` 实色内环。

**已写入 §5.2 注 B 补充**，三类判定表：

| 类 | 判定 | 可辨性来源 |
|---|---|---|
| 第一类 | 有实色 border 的控件 | 边框转 `#3366ff` |
| 第二类 | 无边框自研组件 | `inset box-shadow 2px #3366ff` |
| **第三类** | **业务裸元素（无 `ui-` 类名）** | `:where()` 兜底 + **各容器补实色内环** |

**新增约束**：每新增一条容器级 `a` / `button` 规则，必须同步补该容器的 `focus-visible` 实色内环。

#### （3）本轮我的错误定性（第 8 次）

**为了迁就纸面方案而修改正常工作的实现。** v2.13 我要求把 3px 改成 4px，依据是一个从未实现、且无法证明有效的分档。

这暴露了一个此前没有的倾向：**当文档与实现冲突时，我默认"改实现"而不是"改文档"**。正确顺序应是——

> **文档与实现冲突时，先判定哪一方是对的，再决定改谁。** 若冲突源于文档的纸面方案，改文档；若源于实现偏离定稿签名，改实现。**不得因为"文档是权威"就默认改代码。**

这条已加入附录 C.10 的规则序列（第 9 条）。

### C.12 v2.15：竖条定稿 4px/3px（往返 4 次的收敛记录）

#### （1）收敛结论

**位置符号 4px / 提示标记 3px**，与 team-lead v2.11 裁定一致。**提示标记（`.notice` / `.ui-toast--ok` / `--danger`）保持 3px，禁止改 4px**；位置符号（侧栏 / 表格选中）为 4px。**代码当前已是最终态，零改动。**

**可达性依据只有一条**：「框 vs 带」的形状差异。**宽度不承担可达性**，4px/3px 仅作冗余，保留理由是与既有裁定一致 + 改动成本 1 行。

#### （2）我为什么来回 4 次（诚实记录）

| 版本 | 结论 | 我的依据 | 错在哪 |
|---|---|---|---|
| v2.9 | 统一 4px | 「同宽才像同一套语言」 | **纯审美**，抹掉了唯一非色彩维度 |
| v2.10 | 4px/3px 分档 | 宽度差承担色弱可辨 | **载错**——1px 不可辨 |
| v2.12 | 统一 3px | 「宽度差不可辨」 | **论据自噬**——同一事实也否掉了审美收益 |
| v2.14 | 统一 3px | 「对齐实现、零改动」 | **偷换成本**——改文档不是零成本 |
| **v2.15** | **4px/3px** | 「与裁定一致，成本 1 行」 | — |

**根因**：可达性依据只有一条且早已确定（框 vs 带），**宽度之争本来就不是"哪个对"的问题，而是"谁改"的问题**。我前四次都把它当成技术论证，于是每轮都能找到新的"依据"，永远不收敛。

#### （3）两处规则修订

**规则 10（UX 提出，我采纳）**：凡在两个方案间反复来回时，先怀疑「必须二选一」这个前提本身，去检查两个方案能否并存。

**规则 11（我加限定，防止规则 10 变成反复的借口）**：**并存不是默认答案。** 检查能否并存前，先确认两个方案的收益是否真的独立。若某条维度已被证明不承担功能，它并存的价值只是"冗余美观"，**当且仅当并存成本为零时**才应保留。

**规则 12（本轮新增）**：**当两个方案的技术收益相同时，按「不推翻既有裁定」优先收敛。** 反复推翻裁定造成的可信度损失，大于 1 行代码的改动成本。

否则会陷入"永远能找到新依据、永远不收敛"的循环——本轮竖条往返 4 次即是实例。

### C.13 v2.16：竖条收敛 + 通用判据 + info 图标裁定

#### （1）竖条定稿 4px/3px，收敛依据改为「改动面最小」

三方（team-lead 裁定 / `v2-ux-spec.md` v2.12 / 本文）已一致为 **位置 4px / 提示 3px**。UX 补充了一条比我更有力的收敛理由：

| 方案 | 改动面 |
|---|---|
| 保持 3px | 改 2 份文档 + 让两次裁定失效 + 撤回前端已做改动 = **3 处** |
| **改成 4px** | 改 `ui.css` 4 处数值 = **1 处** |

**「改动面最小」比「裁定可信度」更硬**——前者可量化，后者是软理由。已作为定稿依据写入注 D。

UX 同时提出**成本归属判据**（本轮最有价值的一条）：

> **做任何取舍前先问：这个改动的收益方是谁？若收益方是"文档一致性"而非"用户"，它已降级为维护性决策，那就选改动面最小的那个。**

按此：4px 收益方是文档一致性 + 改动面 1 处 → 胜出。这条不需要"裁定可信度"这种软理由就能一次性终结往返。

#### （2）通用判据替代元素枚举

前端提出：与其枚举「位置符号 vs 提示标记」，不如给判据。已在注 D 落为：

> **凡是用颜色区分两种语义，必须再有一个非颜色维度区分。而真正危险的只有「同色系 + 不同语义」。**

并附本项目回看表：`.ui-toast--ok`（绿）vs `--danger`（粉）**不危险**（色相远 + 文字内容不同）；`.ui-toast--info` vs 主色 **危险**（同色系 + 不同语义）。

**好处**：新增任何语义色时只需判断「是否与主色同系」，不必重新枚举元素。这比"三重区隔"的写法耐用得多——那是我 enumerate 出来的，判据是推导出来的。

#### （3）`.ui-toast--info` 左侧图标：本期不做

前端实测：Toast 组件签名不接收 tone→icon 映射，改签名不在本期范围；CSS 侧只能 `::before` + Unicode，而 §8.2 限定 Unicode 仅用于非导航位置的极少量场景。

**裁定：只做「去竖条 + 1px 全边框」，图标留后续。**

**可接受性依据**：去竖条已把 info toast 从「孤立色带」变成「框」，与位置符号的「带」形成形状差异——**通用判据要求的非颜色维度已经存在**，图标只是增强。若后续要补，正确做法是给组件加 `tone` 映射（组件层），而非 `::before` 塞字符（样式层冒充语义）。

#### （4）规则新增（第 13 条）

> **规则 13（成本归属）**：取舍前先问收益方是谁。若收益方是"文档一致性"而非"用户"，它已降级为维护性决策——选改动面最小的方案。

#### （5）本轮我的错误定性（第 9 次，但这次是"没问谁受益"）

往返 5 次，每一版我都找到了新"技术依据"，却从未问过：**这个改动的收益方是谁？改动面多大？** 一旦问出这两个问题，5 次往返在第 1 次就能收敛。

### C.14 v2.17：撤回「提示标记 3→4px」的错误指派

**错误**：v2.15/v2.16 我在「待前端」清单里写了「竖条 2 处 3→4px（含 `.notice` / toast ok / toast danger）」——**这与 team-lead 锁定裁定相反**，且与我自己 §5.2 注 D 的表格（位置 4px / 提示 3px）**自相矛盾**。

**正确口径（team-lead 最终裁定，不可再变）**

| 元素 | 宽度 |
|---|---|
| 位置符号（侧栏选中、表格选中） | **4px** |
| `.notice` / `.ui-toast--ok` / `.ui-toast--danger`（提示标记） | **保持 3px，禁止改 4px** |
| `.ui-toast--info` | 无竖条 |

**代码当前已是最终态，零改动。**

**根因（team-lead 指出，我认同）**：我把「收敛」用错了地方。既有裁定是「**4px vs 3px 分档**」，不是「统一 4px」。我以"服从裁定、停止往返"为名，实际提出了**第四种方案（统一 4px）**，把分档彻底抹平。

另：「宽度不承担可达性」**不等于「可以随便统一」**。它仍是区分「这是位置」与「这是提示」的冗余信号，抹平它就是删掉一条信号。

**新增规则 14**：

> **收敛时必须校验「收敛的终点」是否等于「既有裁定的原文」。** 不得用"不再推翻"的旗号，把终点改成另一个未经裁定的新方案。

这条是对规则 12 的必要限定——规则 12 说"技术收益相同时服从既有裁定"，但我把"既有裁定"理解错了。规则 14 强制核对原文。

**本轮我的错误定性（第 10 次）**：**以收敛之名引入新方案。** 前 9 次是事实/论据/载体/成本问题，这次是**把"停止争论"本身变成了一个新的主张**。

### C.15 v2.18：第一类焦点的隐含前提（实心按钮）

**前端实测发现的第四类缺口**：`.ui-btn--primary` / `.ui-btn--destructive-solid` / `.login button` 被归为「第一类（有实色边框）」，但**它们的边框色与填充色相同**——「边框转主色」在它们身上是**空操作**，焦点完全不可见。

| 元素 | 边框 | 填充 | 结果 |
|---|---|---|---|
| `.ui-btn--primary` | `#3366ff` | `#3366ff` | 转成自己，无变化 |
| `.ui-btn--destructive-solid` | `#ff3d71` | `#ff3d71` | 无变化 |
| `.login button` | `#3366ff` | `#3366ff` | 无变化 |

**修法**：改用白色内环 `box-shadow: inset 0 0 0 2px var(--cf-text-control)`，在蓝/红实底上可见。

**判定规则（已写入 §5.2 注 B-0）**：

> **第一类只适用于「边框色 ≠ 填充色」的元素。实心按钮一律用白色内环。**

**方法论意义（重要）**：这是本项目**第一个无法被 `grep` 检出的缺陷**。它有 `border`、有 `outline`、无大圆角、无阴影——所有机械验收全绿，**只有并排截图（聚焦前/后）能看出来**。已写入 §11.3 人工验收项。

**这也说明我此前那条「机械验收替代人工评审」的主张有边界**：`grep` 能查"有没有写"，查不了"写了是否有效果"。**凡涉及"某属性是否产生视觉变化"的，只能靠截图对比。**

**本轮错误定性（第 11 次）**：**把分类当成充分条件。** 我定义了「第一类 = 有实色边框」，就默认归入该类即已覆盖，从未验证"该类的手法在该元素上是否起作用"。分类是**必要条件**，不是充分条件。

### C.16 v2.19：焦点扩为四类 + 竖条维度分层

#### （1）焦点从三类扩到四类

**第四类：实心按钮（边框色 = 填充色）**。`--primary` / `--destructive-solid` / `.login button` 被归为第一类，但第一类靠「边框转主色」，而**它们的边框本来就是主色**——转成自己是空操作，聚焦态无任何视觉变化。

修法：白色内环 `inset 0 0 0 2px #ffffff`（对 `#3366ff` 4.68:1、对 `#ff3d71` 3.41:1 大字档）。

**这类缺陷能通过全部静态检查**（有 border / 有 outline / 无大圆角 / shadow 合规），因为**问题不是"值不对"，而是"焦点态没有变化"——没有静态规则能查出"缺少变化"**。

#### （2）分类原则改为「按失效机制」，不再「按元素枚举」

前三稿我都是"想到哪些元素就列哪些"，先后漏掉第三类（裸元素）与第四类（实心按钮）。改为机制式判据后，新增元素只需判断「属于哪种失效机制」。

**规则 15（UX 提出，我采纳）**：

> **分类要按失效机制分，不要按元素枚举。** 枚举式清单必然漏，机制式判据才不漏。

#### （3）竖条维度改为「两层」而非「三条并列」

| 层级 | 维度 | 能否单独达标 |
|---|---|---|
| **主依据** | 形状（框 vs 带） | ✅ 唯一与色觉无关 |
| **主依据** | 色相（同系才需处理） | 需与形状并存 |
| **冗余** | 宽度 4px / 3px | ❌ 永不单独 |

**一句话：形状是主依据，宽度是冗余。**

这个分层解释了此前为何反复 5 次：三条并列时每轮都在争"哪条有效"；分两层后，「宽度是否有效」变成无关问题，问一次就结束。

#### （4）本轮错误定性（第 12 次）

**用枚举代替机制。** 我写的三类焦点、三重区隔、四处竖条，全都是"列举我已经想到的"，而不是"归纳失效的方式"。列举必然漏——因为它以作者想象力为边界。

这是这 12 次里第一次"错误类型本身可以被规则消除"的：规则 15 一旦执行，后续新增任何元素都能自动归位。

#### （5）验收清单强化

焦点项改为：**三类手法（半透明环 / 实色内环 / 边框转色）并排截图，覆盖 5 个代表元素，不接受只报对比度数值。**

### C.17 v2.20：三种失效类型与可检出性

frontend-engineer 补充了一个我此前只有模糊直觉、未形成清单的边界：

| # | 失效类型 | 例子 | `grep` 能查出？ | 检出手段 |
|---|---|---|---|---|
| ① | 没写规则 | 焦点根本没写 | ✅ 能 | `grep` |
| ② | 写了但被覆盖 | `:where()` 特异性 0（第三类） | ❌ 不能 | 读层叠 / 截图 |
| ③ | 写了但值是**空操作** | 边框转色目标 == 当前值（第四类） | ❌ **完全不能** | 并排读声明 + 截图 |

**第 ③ 类的本质**：它不是"没有值"，而是"**有值但无变化**"。所以能通过所有"是否存在"的检查，包括我此前列的 4 条机械验收。

**修正我此前的两个主张**：

1. 我曾说「用可 `grep` 的机械验收替代人工评审」——**该主张只对第 ① 类成立**；
2. 我曾说「分类是必要条件不是充分条件」——现在可以更精确：**"分类正确"只保证归对了失效机制，不保证该机制的修法在具体元素上有效**。

**已写入 §5.2**，并据此在 §11.3 分层安排验收：`grep` 做初筛，②③ 必须人工并排检查，③ 只能靠截图或并排读声明。

**方法论价值**：这条把"为什么反复查不出问题"从"不够仔细"变成了**可分类的技术事实**——不是审阅者疏忽，而是第 ③ 类在原理上无法被静态检查覆盖。承认这一点，才能正确设计验收流程（初筛 + 人工分层），而不是要求审阅者"更仔细"。

### C.18 v2.21：②③ 细分 + ③ 类机械排查句

frontend-engineer 指出 v2.20 的「②③ 都靠截图」仍会漏掉 ③，理由是**截图也需要先"想到去截哪一对"**。这个反驳成立。

#### （1）②与③的本质差异

| # | 本质 | DevTools 可见？ | 原因 |
|---|---|---|---|
| ② | 声明**没生效**（被压制） | ✅ 能看到被划掉 | 特异性冲突；computed style 显示的是胜出规则的值 |
| ③ | 声明**生效了但无变化**（值 == 默认值） | ❌ **看不出** | computed style 显示的就是生效值，只是与之前相同 |

**因此验收动作必须分开**：② 用 DevTools 比对声明值 vs 生效值；③ 只能并排读两个声明。

#### （2）③ 类的机械排查句（本轮最有价值的产出）

> **对每条 `:focus-visible` 规则，把它的声明值与该元素默认态的对应声明值逐一比对。只要有一项相等，该项就是空操作。**

按此句可机械扫出全部 ③ 类，不依赖灵感。本项目实测 4 个案例全部判定正确（3 个空操作 + 1 个有效）。

#### （3）修正 v2.20 的表述

v2.20 写「②③ 必须人工并排检查；③ 只能靠截图」。**修正为**：

- ② → DevTools computed style（可精确定位）
- ③ → **声明并排比对**（主要手段）+ 截图（验证手段）

把截图降为"验证"而非"发现"，因为发现靠的是比对声明。

#### （4）关于"我应该早点 grep"

frontend-engineer 说：「你的角色是定规范，定规范本来就要靠推理；我的角色是落地，落地必须靠事实。分工不同，方法本就该不同。」

这个分工说法我接受，但有一个前提必须成立：**推理的每一步都必须能被事实检验**。我之前的错误不是"用了推理"，而是**推理链中间某一步从未被验证，却当成已验证继续往下推**。规则 14（原因须指到声明）和这条 ③ 排查句，正是让"推理"随时可被"事实"证伪的机制。

### C.19 v2.22：修复的验收标准——必须给出该类缺陷的检索方式

frontend-engineer 把「症状 vs 病因」推进了一步：

> **第四类（实心按钮）是症状**：某处焦点看不见；
> **③ 类排查句是病因的检索方式**：任何「聚焦目标值 == 默认值」的地方都会犯同一个病。
>
> 所以修症状时必须同时问一句「这个病的检索方式是什么」，否则下一处还会犯。

**已写成验收清单项**：

> **每修好一处缺陷，必须同时给出「该类缺陷的检索方式」**（`grep` 句式 / 比对句式 / DevTools 路径），否则只算临时处置。

#### 本轮的实例佐证

已修正的注释错误共 4 处（3 个文件），其中**3 处**由"全仓关键词搜索"发现：

```bash
grep -rn "唯一可靠信号|唯一可靠的区分信号|靠宽度|宽度分档|宽度差" admin/src admin/design
```

- `ui.css` 2 处、`preview.html` 1 处 —— 后者的同类错误是我与 UX 之前都没发现的**独立复制**。

**结论**：修注释这个动作本身不会防止复发；**"按关键词全仓扫一遍"才防止复发**。这与「修症状」和「给检索方式」的区分完全对应。

#### 顺带发现的另一类复发风险（同源）

`admin/design/` 存在两个内容完全相同的文件：

```
preview.html          118672 bytes
pv-1796626215.html    118672 bytes   （diff 判定 IDENTICAL）
```

两份相同内容会各自演化——下次谁只改一份，就会出现「规格 / 版本 A / 版本 B」三方不一致。**这与注释错误是同一类风险：同一事实存在多个副本，副本间必然漂移。**

**处置建议**（待 team-lead 决定）：若为生成残余则删除；若为留档快照则应移到 `design/snapshots/` 并带明确日期标识。

### C.20 v2.23：重复内容的处置——按维护方分类

前端查清了 `admin/design/` 下重复文件的真相，纠正了我此前"C.19 顺带发现"里的两个错误假设。

#### （1）事实核对

| 我此前推测 | 实际 |
|---|---|
| 手工复制的副本 | ❌ 是预览工具每次渲染生成的，**文件名带 10 位 Unix 时间戳，每次换名** |
| 可能是留档快照 | ❌ 自动文件做不到"主动命名"，留档应另建 `snapshots/` |
| 建议删除 | ❌ **删了下次渲染还会生成**，手工删无意义 |

实测三次连续观测：`pv-1796626215` → `pvA-1796626242` → `pvB-1796626282`，同名同内容，后缀滚动。

#### （2）真正的风险点在"提交"而非"存在"

`git status` 显示 `admin/design/` 整体是未跟踪目录。一旦有人 `git add admin/design/`，时间戳副本与 `.workbuddy/` 会一并进入仓库——**那时才会出现"源文件 / 副本 A / 副本 B 各自演化"**。

处置：在根 `.gitignore` 加两条（已由前端完成）

```gitignore
admin/design/pv*.html      # 预览工具临时产物
admin/design/.workbuddy/   # localStorage 镜像
```

**验证未误伤源文件**：`git check-ignore preview.html` 无命中，源文件仍正常跟踪。

#### （3）修正我的判据：处置方向取决于"谁维护"

我此前只写「两份相同内容会各自演化」——只描述现象，没给处置。正确分类是：

| 副本类型 | 维护方 | 处置 | 本项目实例 |
|---|---|---|---|
| **内容副本** | **人** | 必须**手工同步**（全仓搜关键词） | `preview.html` 里复制的注释 vs `ui.css` |
| **生成产物** | **工具** | 必须**加 gitignore 隔离** | `pv*-<时间戳>.html`、`.workbuddy/` |

**两者处置方向相反**：人维护的要去改，工具生成的不要去改（改了也会被下次生成覆盖）而是排除在版本控制外。

#### （4）本轮我的错误（第 13 次，但性质较轻）

**用现象替代判据。** 「重复内容有风险」是对的，但由此直接推论「应删除」是错的——因为我没有先问"这个副本由谁维护"。与第 12 次（用枚举代替机制）同源：**都在缺少分类维度的情况下直接给结论**。
