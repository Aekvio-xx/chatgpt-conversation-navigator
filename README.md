# ChatGPT Conversation Navigator

一个面向 Chrome 和 Edge 的浏览器扩展，为 ChatGPT 对话页面添加可调整大小的右侧导航面板，帮助你在长对话中快速回到先前的问题与回答。

> 本项目是独立的第三方扩展，与 OpenAI、ChatGPT 或 DeepSeek 没有隶属或授权关系。

## 功能

- 从当前 `chatgpt.com` 对话页面生成提问目录。
- 点击目录项即可跳转到相应的问答位置。
- 支持搜索、重命名目录项与调整面板宽度。
- 本地保存自定义标题、面板宽度和折叠状态。
- 可选的 AI 标题总结：为单个问答生成简短标题。

## 安装

1. 下载或克隆本仓库。
2. 在 Edge 打开 `edge://extensions/`，或在 Chrome 打开 `chrome://extensions/`。
3. 开启“开发者模式”。
4. 点击“加载已解压的扩展程序”，选择包含 `manifest.json` 的项目根目录。
5. 打开或刷新 `https://chatgpt.com`。

## 使用

- 点击右侧目录项可跳转到对应问答。
- 在搜索框中筛选目录项。
- 将鼠标悬停在目录项上，可修改其显示标题。
- 拖动面板左侧边缘可调整宽度。
- 点击面板标题栏中的按钮可隐藏面板；可通过 ChatGPT 顶部工具栏中的按钮再次显示。

## 可选的 AI 标题总结与隐私

AI 标题总结默认关闭，且不会附带任何 API Key。

启用此功能时，你需要自行输入 DeepSeek API Key。该 Key 和相关设置仅保存于浏览器本地存储。只有在你手动触发某个条目的 AI 总结时，扩展才会将该条目对应的问答文本发送至 DeepSeek 的 API；未启用或未手动触发时，不会发送对话内容。

使用前请自行确认 DeepSeek 的服务条款与隐私政策，并避免将不应交给第三方服务处理的内容发送出去。

## 项目结构

```text
.
├─ background.js       # DeepSeek 请求与扩展后台逻辑
├─ config.js           # DeepSeek API 地址常量
├─ content.js          # 对话扫描、导航与界面交互
├─ styles.css          # 面板样式
├─ manifest.json       # Manifest V3 清单
└─ icons/              # 扩展图标与操作图标
```

## 开发检查

```powershell
node --check content.js
node --check background.js
node -e "JSON.parse(require('fs').readFileSync('manifest.json', 'utf8')); console.log('manifest ok')"
```

修改文件后，请在浏览器的扩展管理页重新加载扩展，再刷新 ChatGPT 页面。

## 许可证

本项目采用 [MIT License](LICENSE)。
