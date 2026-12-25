<h1 align="center">点词翻译 · WordClick</h1>
<p align="center">看英文字幕，点一个词，连同它所在的那句话一起收藏。</p>
<p align="center"><b>2.0.0 RC4 · Windows x64 · Electron · 本地英文 OCR</b></p>

![点选 river bank 中的 bank，查看河岸、银行等不同释义](docs/studio.png)

## 试读一句英文

安装 Node.js 24 LTS，在解压后的项目目录打开终端。首次安装需要联网获取依赖和 Electron 运行时。

~~~sh
npm ci
npm start
~~~

1. 在学习工作台点「试读一句英文」，点选 **bank**。对照 river bank 的上下文，比较「河岸」和「银行」。
2. 确认本句词义或写下自己的解释，点「收藏并继续」。在「词库」查看原句，到「复习」回顾。
3. 换成自己的材料。打开本地视频后从「其他来源」加载 SRT/VTT 字幕，或粘贴文字。只有画面字幕时，可识别英文再校正词框。

## 使用边界

- 离线词典给出候选义。上下文不足时请手动选义，词典收录量不能代表翻译准确率。
- 默认数据目录为 %APPDATA%/WordClickStudioV2。迁移前先导出完整 JSON。CSV 和 TXT 适合整理词表。不要公开含有本地路径、原句或学习记录的备份。
- 词典、英文 OCR 和复习可本地使用。在线视频、网络查词等功能需要连接相应服务。屏幕框选仅用于有权处理的内容。
- 首次启动卡在 Electron 下载时，请检查 GitHub Releases 连接后重试。关闭窗口后可在系统托盘退出。当前主要验证 Windows，系统选区依赖 PowerShell。

## 开发与许可

运行 <code>npm test</code> 检查字幕时间轴、选词、词义、导出及旧词库迁移。主进程入口为 main.cjs，界面位于 ui/，本地词典查询见 study-lex.cjs。

原创程序代码使用 [MIT](LICENSE)。词典、词形关系和 OCR 模型遵循[各自的许可及署名](THIRD_PARTY.md)。本仓库提供桌面端，未打包旧版浏览器扩展。
