# 麦田适配代码

本目录复用麦当 mdldm（GitHub: CzzzzzzJ）的公开实现。仓库地址、固定提交和本地调整唯一记录在 [SOURCES.json](SOURCES.json)。

- 根目录的粉丝、作品采集器及 Chrome shim 来自麦田工作台，保留 [MIT 许可证](LICENSE)。
- `publisher/` 的发布校验、CDP 操作及各平台适配器来自麦田发布助手，保留其仓库的 [Apache-2.0 许可证](publisher/LICENSE)。
- `driver.mjs`、`feishu.mjs`、`site.mjs` 是宿主连接层。采集数据和任务状态由 everyone-content 保存；作者的销售站与通知服务不加载。
- `followers.mjs` 保留采集器，持久化交由宿主。`publisher/lib/bundle.js` 保留技术校验，移除作者个人的文案与引流限制。Chrome shim 增加 Linux 路径选择和资料目录归属检查。

更新时按固定提交比对上游文件，保留宿主连接层、修改标记及许可证，更新来源清单，再运行平台回归、类型检查和前端构建。发布助手公开源码的后续可用性以原仓库为准，本项目不依赖会员仓库。
