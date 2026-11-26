# everyone-content 架构

## 项目结构

```text
everyone-content/
├── frontend/                 React 工作台，使用 Vite 构建
│   ├── src/                   应用入口、账号管理、API 请求与全局样式
│   │   ├── pages/             数据、发布、指数、博主、采集、帐号页面
│   │   └── components/        画像编辑、采集设置、发布登记、页面缓存和共用组件
│   ├── public/                品牌与静态资源
│   └── dist/                  构建生成的前端产物
├── server/                   Node.js 本地服务，提供 API 和前端产物
├── bin/                      采集命令启动入口
├── collector/                采集程序
│   ├── core/                  任务规划、执行、存储和结果整理
│   └── sources/
│       ├── douyin-index/      抖音指数协议、客户端和授权读取
│       └── platform/          抖音、小红书和 B 站创作后台的会话读取与快照采集
├── video-analysis/           视频截图工具，独立于采集流程
├── lib/                      账号、画像版本、数据库连接、作品与定时调度
├── db/                       SQLite 表结构和迁移
├── vendor/maitian/            带来源版本记录的采集器、Chrome 驱动和发布适配器
├── skills/                   Agent 执行的业务流程
├── .agents/
│   └── skills/                供 Agent 发现的同步副本
├── prompts/                  账号画像模板
├── runtime/                  本机授权、采集文件、画像草稿与快照
├── docs/                     文档
└── tests/                    API、采集与前端回归测试
```

## 采集数据流

```text
工作台手动采集 / 本地定时调度 / CLI
  → 采集程序
  → planner：按账号配置和授权生成任务
  → runner：领取任务、检查每日采集次数上限并向对应来源发起请求
  → store：保存请求记录、原始响应和解析数据
  → 读取层：按账号生成指数发现结果、博主数据和创作后台指标
  → 本地 API → 工作台
```

工作台手动采集、定时采集和日志重试共用子进程入口与全局互斥锁。采集入口按账号和来源检查本地凭证及来源运行状态，runner 按可用来源和采集范围领取任务。话题榜、视频榜和博主追踪共用指数授权和请求额度。服务每 30 秒及平台连接成功后检查定时任务，复用指数会话也会触发检查。定时任务在 `collection_schedule_runs` 中按账号、采集范围和时点去重。旧版 `index` 定时按原范围和额度继续执行，新增范围各自默认关闭。[来源检查](../collector/core/availability.ts) · [定时调度](../lib/collection-scheduler.ts)

轮次结果由 runner 汇总各账号的完成、缓存、失败与延后任务，进度接口按轮次编号返回结果状态。创作后台适配器先判定平台返回的授权与业务错误，再提取指标。重新登记凭据清除对应任务的成功标记，由下一次实际请求验证新会话，同日已有快照可继续查看。[轮次结果](../collector/core/status.ts) · [登录状态](../lib/platform-login.ts)

扫码窗口打开登录页前读取浏览器标识，扫码后从浏览器上下文读取会话，兼容平台登录成功后的页面跳转。B 站沿用官方登录页，按创作中心总览请求的 URL 读取会话。连接页使用各来源保存的凭据请求平台的当前帐号接口。平台 ID、昵称和帐号号按凭证文件版本缓存于 `collection_credential_identities`。替换凭证后重新识别，共用会话复用同一快照身份。帐号身份查询独立于采集轮次。[登录窗口](../lib/platform-login.ts) · [平台身份适配](../collector/sources/platform/identity.ts) · [身份缓存](../lib/platform-identities.ts)

任务常规执行窗口、快照版本、趋势分日与每日额度使用同一采集日边界。博主任务按采集日去重，话题和视频按上游有效期去重。日期任务发现新版即重新排队。有效期落后时，同一采集日可额外复查一次，队列继续显示当日成功状态。失败退避与最小请求间隔独立控制请求重试。[采集日](../lib/time.ts) · [执行](../collector/core/runner.ts)

全平台粉丝净增图固定展示截至当天的最近 30 个采集日。各平台用相邻两天的粉丝快照计算净增，缺任一天的快照时该平台的当日净增留空。[数据页](../frontend/src/pages/Monitor.tsx)

每日用量和可配置上限使用来源与平台帐号 ID。尚待识别时按凭证文件版本记账，识别后归入平台帐号。请求预留时写入额度归属，后续换号仍保留原归属。旧库只回填当日且现有凭证文件在请求前已存在的记录，每轮次数和请求间隔继续按来源控制。[额度实现](../collector/core/budget.ts) · [数据库迁移](../db/migrate.ts)

指数采集的原始响应与解析数据压缩保存于 `runtime/collection/objects/`，SQLite 记录文件路径和 SHA256，并保存作品、作者、话题及指标观测。采集时间、来源有效日期和统计窗口分别记录。未知指标保留 `null`，平台 ID 以字符串保存。数据库时间以 UTC 空格格式存储，界面按北京时间显示。

话题榜和视频榜分别读取满足当前关键词的最新完整有效期。达人由同一期入选视频按作者汇总，近 30 天指数之和为总体，总体除以视频数为平均。博主走达友域（`author_*` 任务），作品按抖音 itemId 与关键词域合并为同一作品，官方标记与精确发布时间跨域共享。服务从博主登记和任务状态推导待处理项，在登记、连接恢复、采集结束和周期检查时继续派发。[有效期投影](../collector/core/projection.ts) · [结果生成](../collector/core/discovery.ts) · [博主链路](../collector/core/bloggers.ts)

工作台提醒由 `GET /api/notices` 按账号从运行态计算。顶栏铃铛在鼠标悬停、触屏点击或键盘激活时展开，显示登录失效、来源暂停、任务停用和最近一轮失败或部分失败，轮询及采集状态刷新时更新。前端用近 30 天入库的博主作品计算未读数，浏览器按账号保存每位博主的已读水位。打开博主详情会将该博主的水位更新到最新一条。[提醒数据](../lib/notices.ts) · [提醒面板与已读状态](../frontend/src/components/Notices.tsx)

## 自有平台与发布

`lib/platforms.ts` 是前后端共用的平台元数据与能力注册表。`server/platforms.ts` 处理平台连接、作品登记及发布工程；`lib/platform-data.ts` 校验工程和持久化事实；`lib/platform-jobs.ts` 将操作登记到现有 `task_runs`，并在主服务的定时检查中派发任务。

登记表单把通用文案和各平台的单独调整生成为文案快照：平台使用的文案字段和封面比例由注册表声明，字数范围与标签上限取自上游校验规格。工程目录、成片和封面经 `GET /api/files` 浏览本机目录选择，以工程目录内的相对路径登记。[登记表单](../frontend/src/components/PublishForm.tsx) · [目录浏览](../frontend/src/components/FilePicker.tsx)

平台任务经 `collector/platform-run.ts` 运行，每个平台使用独立子进程加载适配器，隔离上游模块的全局 Chrome 状态。发布每批最多同时上传两个平台；采集按平台顺序执行。平台进程持有 `platforms` 资源锁，指数继续使用原有 `collection` 锁，两者可独立运行。运行中的平台任务阻止归档或删除所属运营账号。

`platform_connections` 以运营账号、平台关联独立绑定 ID、调试端口和登录身份。生成配置及 Chrome profile 位于 `runtime/platforms/<account_id>/<connection_id>/`。Chrome 调试地址只走本机，连接前校验资料目录中的浏览器标记。`collector/platform-verification.ts` 分别核对后台可用性和账号身份，ID 是否必填由平台注册表声明，未知身份保持为空。已识别时对照平台 ID；只有明确的未登录结果才标记过期，身份缺失或不一致提示待检查。更换真实账号不能覆盖已有绑定。已登记浏览器连接的平台不再安排原有 HTTP 总览任务，原始采集历史继续保留。

`platform_followers` 按绑定与北京时间日期保存实测和补齐数据，补齐不覆盖实测。`platform_works` 与 `platform_work_samples` 保存自有作品和累计指标快照，不与指数或博主参考作品混存。完整列表成功后才替换有效作品集合，失败保留上次成功结果。抖音同时支持翻页和滚动列表，终点未确认时只补充已读作品。部分数据成功的轮次显示 `partial`，失败项保留具体原因并可在每日限额内重试。`lib/monitor.ts` 按实际日期读取；已有浏览器绑定读取独立数据，其他来源仍可读原有总览。

`publish_projects` 保存工程目录、不可覆盖的文案快照和可选的开始填写时间；`publish_platform_tasks` 保存每个平台的状态和作品链接。填写完成停在 `awaiting_user`，最终提交由本人完成。失败或中断不自动重新上传，重新上传需要明确核对。排期只在成功派发后消费，跨日错过的填写转为人工处理。取回记录后关联自有作品；视频号关联创作后台记录。第 1/3/7 天指标选取真实发布时间对应时点六小时内最近的实际样本，不插值补造。

上游源码和调整清单集中在 `vendor/maitian/SOURCES.json`。浏览器驱动通过本机 CDP 为原适配器提供 `chrome.*` 接口，不加载另一套工作台服务、账号体系或数据库。平台能力与用户操作见 [README](../README.md#自有账号与发布)，采集 API 见 [collection Skill](../skills/collection/SKILL.md)。

## 账号隔离与画像版本

服务从请求头确定当前账号，按 `account_id` 核对对象归属。采集任务和请求缓存使用 `account:<编号>` 区分授权范围。采集凭证根据本次运行的参与账号、来源和授权范围选取。指数榜单和博主历史按 `collection_run_accounts` 中的账号关联读取。

抖音指数复用会话时，多个帐号的凭证绑定引用同一个私有文件，任务范围仍各自独立。会话文件放在独立目录，解除最后一条绑定后清理。共享会话的登录失效和凭证更新同步到引用它的帐号。[指数会话](../lib/index-sessions.ts)

画像正文通过 Git 引用 `refs/everyone-content/profiles/<account_id>` 版本化，SQLite 保存生效版本指针和审计记录。草稿位于 `runtime/drafts/<account_id>/`，生效快照位于 `runtime/releases/<sha>/`。[画像版本实现](../lib/strategies.ts)

`account_initialization` 缓存画像完整性，绑定生效版本和章节规则版本。`GET /api/context` 的 `initialized` 对应所请求画像版本的完整性。`GET /api/initialization` 为每个账号返回 `initialized`、`missing_sections` 和 `index_auth_configured`，并根据账号是否活动、已生效画像是否完整、抖音指数授权是否登记以及有无有效关键词推导 `setup.complete` 与 `setup.missing`。采集验证使用采集记录和登录状态。[状态实现](../lib/initialization.ts)

账号操作和备份见[账号与画像](../skills/account-profile/references/MULTI_ACCOUNT.md)。
