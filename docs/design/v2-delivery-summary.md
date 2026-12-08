# cf-blog 管理端 · v2 设计交付说明

> 版本 v2.0 · 2026-12-07
> 方向：ngx-admin / Nebular-Eva 风格（依据用户提供的参考截图与官方仓库 `akveo/ngx-admin`）
> 替代：本文取代 `docs/design/admin-ui-design.md`（v1，Apple HIG 方向）
> 团队：主理人编排 + 视觉方向（frontend-design-architect）/ 体验规范（ux-ui-designer）/ 前端落地（frontend-engineer）

---

## 1. 为什么重做

v1 按 Apple HIG 做：大圆角（16/20px）、毛玻璃、宽留白、17px 起跳字号、244px 文字侧栏。用户验收结论是**「不太符合后端管理页面的风格」**，并给出参考截图（ngx-admin）认为「很顺眼」。

**根因不是审美偏好，而是心智不匹配**：后台管理页是「工作台」，用户以扫描和批处理为主，需要高信息密度、明确边界、一眼可辨的状态；v1 的消费品观感与这个场景冲突。

v2 按参考截图的骨架与观感重做：

| 维度 | v1（Apple HIG） | v2（Nebular-Eva） |
|---|---|---|
| 侧栏 | 244px 常驻文字导航 | **56px 纯图标栏**，hover/`focus-within` 浮层展开 240px 覆盖不推挤 |
| 圆角 | 16 / 20px | **4px**（Eva 唯一基值）；仅主 CTA / badge / 分段 / tag 为 pill |
| 层级 | 阴影为主 | **1px 边框 + 色差**；阴影只给浮层（2 档） |
| 主色 | `#007aff` | **`#3366ff`**；页面底 `#edf1f7` |
| 字号基线 | 15–17px | **13–15px**，指标数字 20–24/600 |
| 栅格 | 1180px 居中 | **全宽 + 24px 内边距**，12 栅格，gutter 24px |
| 内容密度 | 宽留白 | 表格行高 48 / 紧凑 40 |

---

## 2. 交付物

### 2.1 文档（3 份）

| 文件 | 行数 | 职责 |
|---|---|---|
| `docs/design/v2-visual-direction.md` | 1647 | **视觉方向 v2.23**：色板（浅深两套，逐值标注源码出处）、对比度实测与修正、字号阶梯、形状与层级、栅格、图表裁定、图标方案、组件规范、验收清单。附录 A 取值来源 / B、C 全部版本往返记录 |
| `docs/design/v2-ux-spec.md` | 992 | **体验规范 v2.14**：布局骨架精确尺寸、10 页面区块划分表、组件交互 11 项、状态覆盖矩阵、无障碍（焦点四类）、数据对接表、旧类名接管映射（§6A）、高风险交互 20 条、自检清单 40 条 |
| `docs/design/admin-ui-design.md` | 671+ | v1 旧文档，已加「已被取代」横幅。保留其 §0 事实基线 / §3 页面清单作为事实参考 |

### 2.2 可交互预览

`admin/design/preview.html` — 单文件、**零依赖**（图标为内联 `<symbol>`，无 CDN）、11 个视图：

- 8 个真实路由：仪表盘 / 文章 / 特殊页面 / 媒体 / 留言 / 统计 / 发布流程 / 设置
- 编辑器（Markdown + 实时预览 + 发布设置）
- 状态陈列板（加载 / 空 / 空筛选 / 错误 / 成功 / 禁用 / 长内容 / 横向条 0%-100%）
- 登录页

支持深浅色切换（顶栏下拉，或 `?theme=dark` 强制），≤720px 响应式。

### 2.3 代码（7 个文件）

| 文件 | 动作 | 说明 |
|---|---|---|
| `admin/src/styles/tokens.css` | 重写 | Eva 令牌：11 级灰阶 + 5 族语义色 + 浅深两套 + **旧变量别名**（`--fg/--bg/--muted/--line/--surface` 等指向新值，旧页面不白屏） |
| `admin/src/styles/ui.css` | 重写 | 新壳层 + 全部组件外观 + **旧类名接管**（见 §3） |
| `admin/src/ui/icons.tsx` | 新建 | 19 个内联 SVG，24 画布 / 1.5px / `currentColor` |
| `admin/src/App.tsx` | 壳层重写 | 顶栏 + 图标栏；**`renderRoute()` 一行未动**；编辑器路由高亮父级列表项 |
| `admin/src/admin.css` | 385 → 32 行 | 只留 `* box-sizing` / `body margin` / `#root min-height` |
| `admin/src/main.tsx` | 引入顺序 | `tokens → admin → ui`（让 ui 天然胜出，不靠提高特异性对抗） |
| `.gitignore` | +4 行 | 隔离预览工具的时间戳产物 |

`admin/src/ui/components.tsx` 的 13 个组件签名**零改动**；**无任何新增 npm 依赖**。

---

## 3. 关键实现决策

### 3.1 旧类名接管（本次最关键的交付点）

用户决策「全站接管旧类名，业务页 JSX 一行不改」。实测 9 个业务页面只用到 5 类旧类名：`.toolbar`(15) / `.notice`(15) / `.card`(10) / `.cards`(2) / `.chart*`(5)。

**必须逐条重写属性，不能只改变量** —— `admin.css` 里的 `border-radius: 8px`、`border-left: 3px` 是字面量，映射 `--line`/`--surface` 改不动它们。这是最容易「卡片一半新一半旧」的地方。

同时保留功能语义红线：`.toolbar h2 { margin: 0 auto 0 0 }`（把按钮推到右侧的布局骨架）、`.card strong` 24px `tabular-nums`、`.card[role=button]` 的悬停与焦点。

### 3.2 图表：不做 SVG 面积图

项目零 SVG 存量、无图表库。两份文档最终裁定：**全站唯一图形态 = 统计页 PV 逐日三层横条**（`.chart-row > .chart-track > .chart-fill`，槽 `#e4e9f2` 8px pill），其余 5 处保持表格。

理由：30 天数据横条的精确数值可读性优于面积图，且零依赖下实现 SVG 需坐标轴 / 渐变 id / tooltip 约 200 行，收益只是「更像参考图」。

**三道防线验证**（UX 给出，比检查代码可靠）：某行改 0% 应见完整灰槽、100% 被纯蓝完全覆盖、50% 蓝灰各半。

### 3.3 焦点四类（本轮最有价值的缺陷修复）

| 类 | 判定（按失效机制，非按元素枚举） | 手法 |
|---|---|---|
| 一 | 有边框 **且边框色 ≠ 填充色** | 边框转 `#3366ff` |
| 二 | 无边框自研组件 | `inset 0 0 0 2px #3366ff` |
| 三 | 业务裸元素（直写 `<a>`/`<button>`） | `:where()` 特异性 0 会被具名规则盖掉，须各容器补内环 |
| 四 | **实心按钮：边框色 = 填充色** | `inset 0 0 0 2px #ffffff` |

第四类是**会骗过全部静态检查**的缺陷：它「有 border、有 outline、无大圆角、阴影合规」，所有 `grep` 与对比度脚本全过 —— 因为问题不是「值不对」，而是**聚焦时没有任何变化**（蓝底上边框转 `#3366ff` 的对比度是 **1.00**）。

### 3.4 竖条：三重区隔

| 元素 | 宽度 | 形态 |
|---|---|---|
| 位置符号（侧栏选中 / 表格选中） | **4px** | `border: 0` + 独立伪元素 = 「带」 |
| `.notice` / toast ok·danger | **3px** | 四边边框包裹 = 「框」 |
| `.ui-toast--info` | 无竖条 | 1px 全边框（info 蓝与主色同系，色相撞车） |

**形状（框 vs 带）才是色弱可达性的真正载体；宽度只是冗余信号。** 后续不得以「统一宽度」为由抹平分档。

### 3.5 对比度：修正 Eva 原值 5 处不达标

| 原值 | 白底对比度 | 修正 | 修正后 |
|---|---|---|---|
| `text-hint #8f9bb3` | 2.80 ❌ | `#5f6b85` | 5.35 ✅ |
| `success-500 #00d68f` | 1.91 ❌ | `#00875a` | 4.55 ✅ |
| `warning-500 #ffaa00` | 1.91 ❌ | `#a35f00` | 5.01 ✅ |
| `danger-500 #ff3d71` | 3.41 ❌ | `#d6294f` | 4.90 ✅ |
| `info-500 #0095ff` | 3.11 ❌ | `#006fd6` | 4.95 ✅ |
| 控件边框 `#c5cee0` | **1.58** ❌ | `#7b8794` | 3.66 ✅ |

**最隐蔽的一条**：参考图的浅边框 `#e4e9f2` 只有 **1.22:1**。照抄它做输入框边框会做出「看不见的输入框」——它只能做卡片装饰边框。

**按钮字重必须 700**：`danger` 实心按钮白字仅 3.41:1，靠 14px + 700 构成 WCAG「大字」才达标。不可为「中文 700 太粗」降到 600。

---

---

## 3.6 侧栏：完整导航 + 可切换（v2.15 方向变更）

> 本节记录一次**设计方向反转**：v2 初版是「56px 纯图标栏 + `:hover` 浮层展开」，用户验收后要求改为「默认展示图标与文字、显式控件切换、主体跟随」。

### 3.6.1 两态与驱动方式

| 状态 | 宽度 | 显示内容 |
|---|---|---|
| `expanded`（默认） | **240px** | 图标 20px + 文字 13px + 分组标题 + 底部提示 + 完整胶囊徽标 |
| `collapsed` | **56px** | 仅图标 20px 居中；文字 `display: none`；徽标退化为右上 8px 红点 |

**禁止 `:hover` / `:focus-within` 改变宽度**。用户实测暴露两个缺陷：① 想点某项时鼠标移入即展开，目标位移跑掉；② 键盘 Tab 穿行时反复弹跳。hover 只做行级高亮。

### 3.6.2 状态单一真源

```css
.ui-shell[data-sidebar="expanded"] { --cf-sidebar-current: 240px; }
.ui-shell[data-sidebar="collapsed"] { --cf-sidebar-current: 56px; }
.ui-shell {
  grid-template-columns: var(--cf-sidebar-current) minmax(0, 1fr);
  transition: grid-template-columns var(--cf-duration-base) var(--cf-ease-out);
}
```

过渡**只作用于列宽**，卡片自身不加 transition（否则同时缩放 + 重排会抖动）。

### 3.6.3 滚动常驻：shell 定高，各自滚动

```css
.ui-shell { height: 100vh; overflow: hidden; }   /* 不用 min-height */
.ui-sidebar { height: 100%; align-self: stretch; overflow-y: auto; }
.ui-main    { min-width: 0; overflow-y: auto; }
.ui-topbar  { /* 无 position: sticky —— 它是 grid 第一行，天然常驻 */ }
```

旧实现 `position: sticky` + `align-self: start` 让 grid 项高度收缩到内容高度，sticky 参照不足 → **滚动后图标断在半空**（用户图 1）。新方案里侧栏**物理上不参与滚动**，从机制上不可能脱落。

代价：滚动容器从 `window` 移到 `.ui-main`。已核实 `admin/src` 内**零** `window.scrollTo` / `scrollIntoView` 调用，无迁移成本。

### 3.6.4 三个只有运行时探针才能发现的缺陷

| 缺陷 | 症状 | 根因 | 为什么 `grep` 查不出 |
|---|---|---|---|
| **窄屏抽屉完全不可见** | `sidebar rect x=240`，抽屉被摆到视口外 | 窄屏 `grid-template-areas` 不含 `sidebar`，但 `.sidebar` 残留桌面 `grid-area: sidebar`，CSS 为不存在的区域**隐式建轨道**。`position: fixed` 不豁免 grid 定位 | `grid-area: sidebar` 本身是合法声明，错在**另一处**不含它 |
| **抽屉文字丢失** | 桌面收起后进窄屏，抽屉只剩图标 | `collapsed` 的 `display:none` 作用域超界，连带隐藏抽屉内文字 | `display:none` 是对的，错在**作用域** |
| **遮罩可能盖住抽屉** | 抽屉打开像"一片灰" | z-index 是相对关系问题 | 每个数值都合法 |

修法：
```css
@media (max-width: 1023px) {
  .ui-sidebar { grid-area: auto; }                     /* 必须，否则 fixed 抽屉位置不可预期 */
  .ui-shell[data-sidebar] .ui-sidebar .ui-nav-item__label,
  .ui-shell[data-sidebar] .ui-sidebar .ui-group-title,
  .ui-shell[data-sidebar] .ui-sidebar .ui-sidebar__hint-text { display: block; }  /* 抽屉恒显示文字 */
}
/* 层级：遮罩 89 < 抽屉 90 < 顶栏 100（汉堡是关闭入口，不能被盖住） */
```

**统一验证手段是运行时探针，不是 grep**：
```js
const s = document.querySelector('.ui-sidebar');
getComputedStyle(s).gridArea;  // 窄屏应为 'auto'
getComputedStyle(s).zIndex;    // 90（遮罩 89）
[...s.querySelectorAll('.ui-nav-item__label')].every(e => e.offsetWidth > 0);  // 抽屉内文字可见
```

### 3.6.5 验收结论

| 场景 | 结论 |
|---|---|
| 1440px expanded | ✅ 240px，品牌行 `cf-blog 管理端` + 右侧 `‹`，4 分组 8 项图标+文字，底部提示完整，选中竖条 4px |
| 1440px collapsed | ✅ 56px 仅图标，`›` 在 logo 下方居中，内容区左移填满（卡片 5 列→6 列），无横向溢出，无半截文字 |
| 390px 抽屉打开 | ✅ 240px 滑出，图标+文字+分组全部完整，遮罩覆盖内容，汉堡变 ✕，徽标显示数字 |
| 窄屏 collapsed 组合态 | ✅ 抽屉内文字强制显示（不受桌面 collapsed 影响） |

---

## 4. 验证结果

### 4.1 自动化检查（全部通过）

```
npm run typecheck        → exit 0
npm run typecheck:admin  → exit 0
npm run build:admin      → ✓ built，无 CSS 告警
                           CSS 50.20 kB (gzip 8.00) / JS 197.71 kB (gzip 61.43)
npm test                 → 9 files / 186 tests passed
```

### 4.2 机械验收（主理人独立执行）

| 检查 | 命令 | 结果 |
|---|---|---|
| 业务代码无 SVG 图表 | `grep -rn "<svg\|linearGradient" admin/src/modules/` | ✅ 空 |
| 无大圆角残留 | `grep -rnE "border-radius:\s*(8\|10\|12\|16\|20)px" admin/src/styles/` | ✅ 空 |
| 阴影仅浮层 | `grep -n "box-shadow" admin/src/styles/ui.css` | ✅ 仅 4 处（侧栏展开 / toast / 弹窗 / 抽屉），静态卡片全 `none` |
| 旧别名完整 | `grep "\-\-fg:\|\-\-bg:\|\-\-surface:"` | ✅ 全在，圆角全指 `--cf-radius` |
| 预览页无面积图 | `grep -c "linearGradient\|areaChart"` | ✅ 0（24 处 `<path>` 均为图标 `<symbol>`） |
| 竖条宽度 | `grep "width: 4px\|border-left: 3px"` | ✅ 位置 4px / 提示 3px |

### 4.3 视觉走查（frontend-design-architect 独立执行）

| # | 项 | 结论 |
|---|---|---|
| 1 | 圆角全 4px / 主 CTA pill | ✅ 通过（47 处 `border-radius` 全为变量引用） |
| 2 | 静态卡片无阴影 | ✅ 通过（`.ui-card`/`.stat`/`.card` 显式 `none`） |
| 3 | 输入框边框 `#7b8794` | ✅ 通过（`#e4e9f2` 未出现在 input/select/btn） |
| 4 | 字号基线 13–15px / 指标 20–24 600 tabular | ✅ 通过（`tabular-nums` 12 处） |
| 5 | 侧栏 56px 折叠 + 浮层展开不推挤 | ✅ 通过（`position: absolute`，grid 列宽恒定） |

### 4.4 人工截图验收（主理人执行）

| 页面 | 结论 |
|---|---|
| 仪表盘（1440） | ✅ 顶栏 + 图标栏 + 白卡冷灰蓝底 + 4px 圆角 + 无阴影 |
| 文章列表（1440 / 深色） | ✅ 表格对齐、徽标、方角行操作按钮、筛选栏单行同基线 |
| 统计页 | ✅ 三层横条：灰槽 + 蓝填充，日期/条/数值三列对齐 |
| 编辑器 | ✅ 元信息卡 + 左右分栏 + 右列 300px 发布设置 |
| 焦点可见性（并排） | ✅ primary/danger 白内环、次要按钮蓝边框，聚焦态清晰可辨 |
| 窄屏 390px（iframe 定宽） | ✅ 图标栏收为汉堡、筛选栏完整、表格转卡片带 `data-label` |

---

## 5. 本轮的协作问题（如实记录）

这轮用了 20+ 次往返才收敛，其中**大部分不是设计问题，是流程问题**。如实列出，供后续参考：

### 5.1 主要问题

| # | 问题 | 后果 | 已采取的纠正 |
|---|---|---|---|
| 1 | **我让两个设计角色各自维护文档、各自推翻对方，却没有一次性裁决** | 竖条宽度这一项烧掉 6 轮往返 | 跨文档冲突只由主理人出最终指令；角色见冲突先上报 |
| 2 | **同一细节下发过 3 个不同版本指令** | 前端「只能按版号最大猜」，猜错就返工 | 裁定改为一句话表格（三行全列），不只说其中一行 |
| 3 | **视觉方向连续 5 次同类错误**：泛化适用面 → 信转述 → 参考实现当现状 → **自造伪 bug** → 论据自噬 → 载体选错 | 其中「自造伪 bug」最危险：给出了「正确的行动 + 错误的原因」 | 沉淀 15 条写作规则，核心是「原因必须指认到具体声明」 |
| 4 | **体验规范 4 次把「设计期望」写成「代码现状」** | 前端按错前提改了 2 处、白做 1 处 | 所有「现有代码如何」的断言必须实读，`grep` 为准 |
| 5 | **我用 `--window-size=390` 直接截图判断窄屏溢出** | 误判 3 次，改了 3 个不存在的问题 | 窄屏验收必须用 iframe 定宽或设备模拟，`--window-size` 不触发移动端视口 |

### 5.2 三条沉淀（写进两份文档）

1. **涉及「现有代码有什么」→ 必须实读，不能靠转述或参考实现。**
2. **给现象命名了「原因」，必须能指认到具体文件的具体声明；指不出就不许写进文档。**（行号不可用——文件在变，改用「文件 + 选择器」）
3. **分类要按失效机制，不要按元素枚举。** 枚举式清单必然漏，以写作者的想象力为边界。

### 5.3 一条方法论

**每条视觉规范都应附带一个可执行的验证方式；没有验证方式的规范等于没有规范。**

本项目实际发现的所有真实缺陷，都是「有规则、有值、但没效果」——
`grep` 能查「有没有写」，查不了「写了是否起作用」。所以验收必须分三层：

| 层 | 手段 | 覆盖 |
|---|---|---|
| 1 | `grep` 关键词初筛 | ① 没写规则 |
| 2 | DevTools computed style | ② 写了但被覆盖 |
| 3 | 声明并排比对 + 聚焦前后截图 | ③ 生效但值为空操作 |

**只做第 1 层会漏掉本项目实际发现的全部真实缺陷。**

---

## 6. 已知遗留与待确认

| # | 项 | 说明 |
|---|---|---|
| 1 | `admin/design/` 是否入仓库 | 预览工具会生成 `pv*.html` 时间戳副本，已 gitignore 隔离；`preview.html` 本身保留可提交。是否需要整体忽略由用户定 |
| 2 | 深色主题覆盖度 | 令牌与主要页面已验证；如需按里程碑拆分，其余页面的深色走查可作第二阶段 |
| 3 | 零依赖下的 SVG 面积图 | 已裁定不做。若将来要做，须单独立项并含渐变 id 唯一性、tooltip、`prefers-reduced-motion` 三项测试 |
| 4 | 仪表盘 jobs 是否改横条 | 已裁定保持表格。改横条属新增形态，需单独排期 |
| 5 | 竖条宽度分档 | 已锁定 4px/3px。不得以「统一观感」为由抹平——**形状（框 vs 带）才是色弱可达性的载体** |

---

## 7. 阅读顺序建议

1. **想看效果** → 直接打开 `admin/design/preview.html`（双击即开，零依赖）
2. **想知道每个色值从哪来** → `v2-visual-direction.md` 附录 A
3. **想知道每页怎么排** → `v2-ux-spec.md` §2 页面区块划分表
4. **想改代码** → `v2-ux-spec.md` §6A（旧类名接管）+ §5（焦点四类）
5. **想知道哪些结论被推翻过** → 两份文档的附录 C（全部版本往返记录）
