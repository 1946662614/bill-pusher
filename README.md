# 账单自动推送系统

一款 Windows 桌面客户端，从账单 Excel 中按合同号自动提取对应 sheet 作为附件，通过 SMTP 批量邮件推送给客户。

## 功能

- 📊 **账单解析** — 导入 Excel 账单，自动识别每个 sheet 的合同号（A4 单元格）和客户名
- 📋 **合同号管理** — 合同号、客户名、账期、邮箱的增删改查，支持 Excel 批量导入/导出
- 📝 **模板定制** — 邮件标题、正文、附件文件名支持 `{合同号}` `{客户名}` `{账期}` 等占位符
- ⚙️ **SMTP 配置** — 支持 SSL/TLS，内置连接测试
- 🚀 **一键推送** — 预览确认后批量发送，支持单独/合并两种发送策略
- ⚠️ **未匹配清单** — 自动检测缺信息（账单有库无）和缺账单（库有账单无）两种情况，支持筛选导出
- 🔄 **单独重发** — 发送日志中可对任意记录一键重发
- 📜 **发送日志** — 完整记录每次发送状态，支持查询和导出

## 技术栈

| 层 | 技术 |
|---|------|
| 桌面框架 | Electron 28 |
| 前端 | Vue 3 + Element Plus + Pinia |
| 构建 | Vite 5 |
| Excel 处理 | SheetJS (xlsx) |
| 邮件发送 | nodemailer |
| 数据存储 | better-sqlite3 |

## 快速开始

```bash
# 安装依赖
npm install

# 开发模式（Vite 热更新 + Electron）
npm run dev

# 生产构建
npm run build
```

> 注意：`better-sqlite3` 是原生模块，首次安装后需要 `@electron/rebuild` 重新编译以匹配 Electron 内置的 Node.js 版本。
>
> 如遇网络问题，可设置国内镜像：
> ```bash
> npm config set registry https://registry.npmmirror.com
> ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
> ```

## 项目结构

```
bill-pusher/
├── package.json
├── vite.config.js
├── electron-builder.yml
├── dev.js                     # 开发启动脚本
└── src/
    ├── main/                  # Electron 主进程
    │   ├── index.js           # 窗口创建、菜单
    │   ├── preload.js         # IPC 桥接
    │   ├── database.js        # SQLite 数据层
    │   ├── excel-parser.js    # 账单 Excel 解析
    │   ├── excel-extractor.js # Sheet 附件提取
    │   ├── template-engine.js # 模板变量替换
    │   ├── smtp-sender.js     # SMTP 邮件发送
    │   ├── ipc-handlers.js    # IPC 通信处理
    │   └── logger.js          # 日志模块
    └── renderer/              # Vue 3 前端
        ├── App.vue            # 侧边栏布局
        ├── router/index.js    # 路由
        ├── stores/app.js      # Pinia 状态
        ├── views/
        │   ├── Dashboard.vue      # 推送面板
        │   ├── ContractManage.vue # 合同号管理
        │   ├── TemplateConfig.vue # 模板配置
        │   ├── SmtpConfig.vue     # SMTP 配置
        │   └── SendLogs.vue       # 发送日志
        └── components/
            ├── PreviewDialog.vue  # 发送预览
            └── ImportDialog.vue   # 导入弹窗
```

## 使用流程

1. **配置 SMTP** — 填入发件邮箱和授权码，测试连接
2. **录入合同** — 手动添加或 Excel 批量导入合同号、客户名、账期、邮箱
3. **配置模板** — 定制邮件标题（如 `{客户名} - {账期} 账单通知`）
4. **选择账单** — 在推送面板选择当月账单 Excel 文件
5. **校验匹配** — 系统自动匹配合同号，未匹配项可导出核查
6. **预览发送** — 确认邮件列表后一键推送
7. **查看日志** — 在发送日志中查看结果，失败可单独重发

## License

MIT

## Developer

Henry
