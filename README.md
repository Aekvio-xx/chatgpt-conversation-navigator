# ChatGPT Navigator

一个面向 Chrome 和 Edge 的浏览器扩展，为 `chatgpt.com` 的对话添加右侧目录，方便你在长对话里快速找到之前的提问和回复。

本项目由第三方独立维护。

## 功能

- **对话目录**。按对话顺序列出页面已加载的提问和回复，每条显示消息开头的文字预览。长回复和内容相同的多次提问都各有独立条目。
- **快速跳转**。鼠标悬停在页面右侧的导航刻度上即可展开目录。点击刻度或目录条目，可以跳转到对应消息。
- **滚动高亮**。滚动对话时，扩展会高亮当前位置对应的导航刻度和目录条目。
- **自动更新**。在同一标签页切换对话，或 ChatGPT 加载更多消息时，目录会随页面更新。

## 安装

1. 下载并解压本仓库，或使用 Git 克隆仓库。
2. 在 Chrome 中打开 `chrome://extensions/`，或在 Edge 中打开 `edge://extensions/`。
3. 开启“开发者模式”。
4. 点击“加载已解压的扩展程序”，选择包含 `manifest.json` 的项目根目录。
5. 打开 [ChatGPT](https://chatgpt.com/)，进入一条已有消息的对话。对话页已经打开时，刷新页面即可。

浏览器会从所选目录加载扩展，请将该目录保留在原位置。

## 使用

进入对话后，页面右侧会出现一列导航刻度。把鼠标移到刻度上即可展开目录，再点击想回看的提问或回复。也可以直接点击刻度跳转。

目录以 ChatGPT 当前加载到页面的消息为准。浏览长对话时，向上滚动加载更早的消息，目录也会随之补充。

## 隐私

目录生成、消息预览和跳转都在浏览器本地完成。扩展通过读取当前 ChatGPT 页面中已加载的消息来生成目录。

## 项目结构

```text
.
├─ manifest.json        # 扩展清单、权限和页面匹配规则
├─ content.js          # 消息识别、目录渲染和跳转
├─ styles.css          # 导航刻度和目录样式
├─ background.js        # 标题生成的后台逻辑
├─ config.js           # 标题服务的 API 地址配置
├─ icons/               # 扩展和界面图标
└─ LICENSE              # MIT 许可证
```

## 开发检查

在项目根目录运行以下命令，检查脚本语法和扩展清单。

```powershell
node --check content.js
node --check background.js
node -e "JSON.parse(require('fs').readFileSync('manifest.json', 'utf8')); console.log('manifest ok')"
```

修改文件后，在浏览器的扩展管理页点击“重新加载”，再刷新 ChatGPT 对话页。

## 许可证

本项目采用 [MIT 许可证](LICENSE)。
