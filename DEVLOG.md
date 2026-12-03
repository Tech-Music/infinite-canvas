# DEVLOG

按 `AI_RULES.md` 维护。每条记录写清：做了什么、为什么、怎么验证、遗留风险。优化前先读最近条目。

## 2026-12-03 建立规则与基线

- 建立 `AI_RULES.md`，固定搜索、技术文档、界面、日志、DEVLOG、代码审查的执行顺序。
- 建立本日志；后续每个功能、Bug、优化和审查结论都追加在这里。
- 当前基线：已完成赞助商渠道移除、首屏按路由懒加载、内置号池（DSH 后端/凭据库/邮箱+密码+2FA 认证进程）接入；号池数据位于 `data/account-pool`。
- 已知风险：号池首次初始化依赖 GitHub/PyPI 网络；当前复用系统 Python 3.14，固定后端声明 3.13，需在真实账号上复核图片生成链路。
- 本轮任务：确认图片来源与 data 存储边界、优化账号池 UI、补文件日志、ponytail 标准审查、推送 GitHub。

## 2026-12-03 数据与日志

- 生成图片确认：本地模式经 HTTP StorageAdapter 写入 `data/assets/images`（缩略图 `data/assets/previews`），账号池后端自己的图片在 `data/account-pool/source/data/images`；浏览器 localforage 只用于纯 Web。
- 本地模式 `preferences` 从 IndexedDB 改为工作区 `preferences` 集合，画布视图、归档偏好等写入 `data/preferences`。
- 模型/生成设置与提示词来源从 localStorage 改为 Zustand 异步 StateStorage，写入工作区 `preferences`；启动时在渲染前 rehydrate。提示词缓存也改走 `storage.preferences`。
- 保留浏览器 localStorage 的仅主题、侧栏折叠、图片工具条可见性等设备级 UI 偏好。
- 日志：`data/logs/canvas.log`，Winston File transport，`maxsize` 5MB、`maxFiles` 3、`tailable`；加入启动、就绪、停止、号池启动/导入/认证/代理/失败日志，日志文本与字段统一脱敏 Token、邮箱、密码。
- 文档依据：mgc7 查了 Zustand 自定义异步 StateStorage、Winston File transport 轮转参数、shadcn Tabs/Card 组合。

## 2026-12-03 账号池 UI

- 方向：Operate 模式，不对称双栏（主操作 + 网络/安全侧栏），用分隔线和表格行组织信息，不用营销式三卡片或大标题。
- 页面结构：状态条（阶段、运行环境、待授权/入池/额度）、导入区、待授权列表、已入池表格、代理与数据安全侧栏。
- 交互：启动/刷新、导入并授权、仅暂存、全部授权、单个授权、刷新额度、删除确认、添加内置号池渠道、保存代理；补齐空状态、加载骨架和错误提示。
- 使用 `styles.channels` 获取设置面板语义色，避免 `--channel-*` 未定义导致边框和状态色失效。
- 自检修复：禁用主按钮在深色下文字不可见（补 `:disabled` 语义色）；390/768 下导入说明改为上下排列；补充 textarea/状态 aria；辅助文字从 tertiary 提升到 secondary 对比度；空状态图标改为用户组图标。
- 数据迁移：把浏览器 IndexedDB 里旧的 7 个 `prompt-source:*` 缓存写入工作区 `data/preferences`，恢复首页素材；旧缓存保留未删。
- 主题改为 `preferencesStateStorage` 持久化，并在启动时先 rehydrate；已验证浅色主题写入 data 后刷新仍生效。
- 存储写入加同 key 串行队列，避免快速设置变更时后写先到；配置/提示词/主题持久化加 `skipHydration`，由启动流程统一水合。
- Impeccable 检测器：`detect --json` 返回空数组；视觉检查覆盖 1440/1024/768/390、浅深主题。
- ponytail 审查级别：标准（新功能 + 数据存储改动）。发现并修复：禁用主按钮文字不可见、辅助文字对比度不足、提示词缓存迁移缺失、异步持久化自动水合竞态、写入顺序竞态。

## 2026-12-03 审查、日志补充与推送

- Impeccable 检测器复跑返回空数组；人工审计按 Operate 模式检查 1440/1024/768/390、浅深主题、禁用/空/待授权状态。评分约 19/20；剩余 P3：账号列表用 div 网格而不是语义 table，设置面板内可接受。
- 日志补充：账号池暂存、删除暂存、删除账号、刷新额度、渠道准备均写 `data/logs/canvas.log`；号池后端日志按 5MB 轮转一份 `.1`，并脱敏邮箱、JWT、`sk-` 和 Bearer。
- 数据位置结论：CLI 本地模式生成图片写入 `data/assets/images`，缩略图 `data/assets/previews`；账号池后端自己的图片在 `data/account-pool/source/data/images`；设置/主题/提示词缓存在 `data/preferences`。纯 Web 才使用浏览器存储；侧栏折叠、图片工具条可见性等设备级 UI 偏好仍在 localStorage。
- 旧提示词缓存已从浏览器 IndexedDB 迁入 `data/preferences`，首页素材恢复；旧浏览器缓存保留未删。
- Git：在 fork 现有历史上按四阶段提交（部署清理、赞助商/懒加载、号池/日志、data 持久化/文档），推送到 `Tech-Music/infinite-canvas` main，远端最新 `3325602`。
- 遗留风险：账号池需真实账号验证登录、额度刷新和图片生成；当前系统 Python 3.14 与固定后端 3.13 的兼容性需复核；首次初始化依赖 GitHub/PyPI 网络。

## 2026-12-03 账号池接入、画布菜单与右键

- 账号池页改为 `max-w-[1080px]` 居中、桌面 `px-7 py-6`、手机 `px-4 py-4`，解决内容贴边；待授权行改为“邮箱一行 + 错误原因下一行”，避免长错误把邮箱挤没。
- 账号池自动接入：新增 `/api/pool` 的 `models` 动作读取号池模型；前端 `ensurePoolChannel` 在导入/授权成功后自动创建或补齐“内置号池”渠道、写入用户 Key 和模型，按钮改为「连接内置号池」。
- 401/400 认证失败映射为中文可执行提示；`vault` 列表也做显示映射，旧记录无需重写。保留用户已有的 1 条失败待授权记录，未删除；已删除本轮测试账号。
- 画布左上角菜单新增「删除画布」，复用删除确认弹窗；项目页挂载弹窗并在删除后返回画布列表。
- 画布空白处右键新增「新建节点」菜单，复用 `canvas.create` 菜单；节点和连线右键仍走原菜单。
- 修复删除流程：项目删除成功后页面卸载导致 scope 中止，`deleteProjects` 曾返回 false 使确认弹窗残留；改为删除成功即返回 true，复测弹窗关闭并回到列表。
- 侧栏折叠、图片工具条偏好改存 `data/preferences`，首次读取时迁移旧 localStorage 并删除旧键；侧栏写入已验证。
- 验证：3 个真实账号已在池中，内置渠道补充 15 个模型（含 `gpt-image-2`）；右键创建文本节点成功；临时画布删除后弹窗关闭、原画布 1/2 保留。
- 审查：ponytail 标准级；修复 scope 中止导致删除弹窗残留、待授权长错误挤压邮箱、401/400 提示不可执行。
- Impeccable 检测器对本次 UI 文件复跑仍返回空数组；1440 视觉复查内容居中留白，待授权邮箱完整可见，错误原因单独一行。
- 删除验证：临时画布删除后确认弹窗关闭并返回 `/canvas`，用户原有画布 1/2 保留；右键在空白处成功创建文本节点。
- 账号池验证：真实账号 3 个已入池，内置渠道补齐 15 个模型（含 `gpt-image-2`）；失败待授权记录保留，未误删用户账号。

## 2026-12-03 GPT Image 2.6 与模型收口

- 根因：`gpt-image-2` 不是账号问题，是提取时漏掉了 DSH 的 `backend-gif-patch`，固定后端只声明 `gpt-image-2`；账号均为 free 套餐。
- 接回补丁：复制 `backend-gif-patch.ts`，启动/修复时对固定源码应用 `pool-gif-v3`，新增 `gpt-image-2.6`、`2.6-flare`、`2.6-sunburst` 到模型目录并支持对应请求。
- 验证：内置号池用 `gpt-image-2.6` 生成一张 1024×1024 图片，HTTP 200、约 22.7 秒、图片 1,058,059 字节；消耗 1 次免费额度，确认 free 账号可用 2.6。
- 渠道默认模型：原来的 `groupId::gpt-image-2` 自动升级为 `gpt-image-2.6`，只在内置号池分组内生效，不覆盖用户选择的其他渠道。
- 模型收口：自动连接改为合并新增模型而不是只在空分组时写入；过滤 `chatgpt_alpha_model_external_access_reserved_*`；状态条显示内置模型数量。
- 当前内置渠道 16 个模型，含 2.6 三个变体；`2.6-flare` / `2.6-sunburst` 未单独实测。

## 2026-12-03 GIF、代理回显与插件下载

- GIF：调用脚本接收 `outputFormat`、`frameCount`、`frameDurationMs`，GIF 请求固定单张并发送 `output_format=gif`、`frame_count`、`frame_duration_ms`；生成设置、画布节点元数据、重试参数和结果 MIME 已贯通。GIF 模式隐藏透明背景和生成张数，切到非 2.6 模型时自动按普通图片显示。
- 后端直测：`gpt-image-2.6`、5 帧、每帧 200ms，HTTP 200、80,107 字节、`GIF89a`、约 67.4 秒；GIF 请求带参考图会被脚本拒绝。
- 代理回显：号池代理本来就写在 `data/account-pool/source/config.json`，之前只是设置页没有读取；新增 `getProxy` 和页面加载回显，`POST /api/pool {action:"proxy"}` 无 `proxy` 字段时返回已保存值，实测为 `http://127.0.0.1:7897`。
- 插件下载：默认市场 `raw.githubusercontent.com` 直连失败；本地服务新增 Node `http`/`https` CONNECT 代理下载，读取账号池已保存代理，失败再直连。实测 `/api/plugins/index` 返回 200，安装 `canvas-plugin-api-stats@1.0.0` 返回 200，随后删除测试插件。
- 2.5：固定后端源码和 `pool-gif-v3` 补丁只声明 `gpt-image-2` 与 2.6 变体，没有 2.5；渠道里看到的 2.5 来自对应渠道自己的服务，不是内置号池。
- 缓存：`data/preferences` 约 3.8MB，其中提示词缓存约 3.7MB；这是磁盘占用，打开提示词库时才解析，不是常驻大内存。
- 审查：ponytail 标准级（新增网络下载 + 用户设置 + 数据流），修复 GIF 在切换模型后仍隐藏透明背景/张数的问题；插件代理不记录代理地址和凭据，仅记录目标主机。
- Impeccable 检测器对 `image-settings-panel.tsx`、`config-account-pool.tsx` 返回空数组。
- 未验证：GIF 从网页按钮到入画布的完整一次生成（只做了后端直测和 UI/数据流检查）；2.6-flare / 2.6-sunburst 的 GIF；纯 Web 插件市场仍走浏览器直连，不经过本地代理。

## 2026-12-03 造型台与 GIF 开关修复

- GIF 开关根因：画布图片节点的 `buildNodeConfig` 没有读取节点自己的 `outputFormat` / 帧参数，关闭后仍回落到全局 `outputFormat:"gif"`，所以开关保持开启并继续隐藏透明背景和生成张数。补上节点配置后，画布切到 2.6、关闭 GIF，开关保持关闭，透明背景和生成张数恢复；浏览器实测通过，测试节点模型已恢复为原来的 `gpt-image-2`。
- 造型台：新增内置独立页「造型」和画布「扩展节点与工具 → 造型台」全屏面板，共用同一套素材选择与生成组件。页面覆盖人物、服装、姿势、发型、场景、其他六类，包含 12 个上游素材库、搜索、角度切换、已选参考编号、人物/画风/景别/比例/张数设置和可编辑提示词。
- 素材目录：运行时读取 `https://posewear.pages.dev/` 的 app 哈希与 12 个目录文件，图片按 `pwimg.0vo.pro` 或条目绝对地址加载；不复制图片进仓库。目录解析修正了缺少 `assets/` 前缀导致 JSON 拉到 404 页面、报 `Unexpected token '<'` 的问题。
- 生成：通过宿主插件模型能力 `ctx.models.generateImage` 复用当前渠道；显式传 `outputFormat:"png"`，避免继承全局 GIF 后带参考图报错。结果经 `ctx.images.store` 写入本地图片存储并 `registerMediaAsset` 加入「我的资产」；面板模式另提供「插入画布」。实测选择人像参考、`gpt-image-2.6`、1:1 生成 1 张成功，结果为 1254×1254 PNG，已写入 `data/assets/images`。
- 插件 SDK：`GenerateImageInput` 新增可选 `outputFormat`（png/gif），默认 PNG；模型调用选项类型补齐 GIF 帧字段，解决此前 GIF 代码的类型缺口。
- 上游规则：AGENTS.md 新增「上游项目与集成」，记录 PoseWear、chatgpt2api、chatgpt2api-dsh 地址、许可和升级检查点；页面保留来源链接与图片版权说明。
- 审查：ponytail 标准级（新增页面、网络目录、生成与数据写入）。修复目录 URL、GIF 状态回落、移动端右栏塌陷和主按钮不可见；远程图片地址限制为 http/https；未新增数据删除或凭据读取。
- Impeccable 检测器对 `components/posewear`、`image-settings-panel.tsx`、`canvas-node-prompt-panel.tsx` 返回空数组；桌面 1280 和手机 390 已截图检查。手机端改为页面自然滚动，生成按钮吸底。
- 类型检查：workbench 仍有多处既有类型错误；本次新增的 posewear、`services/api/image`、插件 SDK 相关错误已清零。
- 未验证：画布造型台面板的「插入画布」按钮尚未实际生成并插入；上游 12 个库只抽查人像/服装，其余目录切换和远程图片稳定性待验收。





## 2026-12-04 造型台复刻、筛选与姿势角度

- 参考 PoseWear 的目录结构和 studio 逻辑，造型台重做为：左侧分类/素材库入口 → 筛选弹窗 → 中间画布式参考/结果板 → 右侧生成设置。参考卡片和结果卡片可以在中间拖动、整理、清空；面板模式继续提供「插入画布」。
- 筛选：目录条目增加 `filters` 和 `search`，按库提供系列、分类、角度、颜色、单品、类型、发长、发型、情绪、强度、朝代等筛选；颜色/单品从上游英文关键词和描述推导，和原项目的筛选口径一致。搜索范围包含标题、描述、英文、标签和筛选值。
- 角度：姿势/深度、场景、光影、道具、家具、表情、历代服饰、发型等条目的全部角度都会显示为卡片按钮；选择时直接使用该角度的参考图，不再默认只取正面。
- 设置：补齐原项目的 12 种画风、9 种景别（含七分身）、自动比例和 1:1–9:16。参考图直接使用上游原图 URL（与已验证成功的人像生成一致），不再转 data URL，避免额外体积。
- 姿势提示词：明确参考图编号和所选角度，要求保持镜头方向、身体朝向和构图，不要因为方形画幅改成正面肖像；人物参考和姿势参考同时存在时，明确面部只取人物参考。
- 验证：人像筛选（类型/发长/发型）和姿势筛选（系列/分类/角度）在浏览器可用；人物+侧面姿势的提示词包含「侧面角度」；画布面板生成结果后「插入画布」成功插入图片节点，随后已撤销测试节点。
- 生成失败记录：本轮复测人物+侧面姿势、仅侧面姿势均返回 `MODEL_FAILED`；检查账号池发现 3 个 free 账号剩余额度均为 0，失败原因是额度耗尽，不是姿势或参考图链路。已加入可读错误提示，额度恢复后继续验证侧面姿势出图。
- ChatGPT2API：本轮没有远程下载；账号池仍使用已有的 DSH 适配代码和 `data/account-pool`。AGENTS.md 已明确它是号池固定源码的上游，不是单独的开发依赖，开发时不要额外下载。
- 审查：ponytail 标准级（新页面、筛选、远程素材、生成数据流）；Impeccable 检测器对 posewear 目录返回空数组；桌面 1280、手机 390 和筛选弹窗已截图检查。
- 类型检查：本次 posewear 相关类型错误为 0；workbench 仍有既有类型错误。
