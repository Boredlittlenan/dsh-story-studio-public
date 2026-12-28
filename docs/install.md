# 安装和配置

## 选择安装位置

在容器里运行服务时，先看 [Docker 部署与回滚](docker.md)。安装目标是运行 DSH 的容器及其持久卷。

故事模式运行在 DSH 主机上。电脑本地桌面使用 `desktop`，浏览器访问的 DSH 服务使用 `web`。两套配置单独安装。手机打开同一台服务器的 DSH 页面即可。请沿用 DSH 的身份验证和受保护连接。

本版针对 **DeepSeek Harness 0.3.0-rc.5 和 0.4.0-rc.1**。使用内置的模型路由和 Node SQLite。安装成品只要一个 `.tgz`。编译源码及资料管理命令使用 Node.js 24 或更高版本。

先在目标 DSH 中配好可以正常聊天的供应商和模型。在原生对话输入框选模型和思考强度，故事导演与各角色都会用这次选择。无需额外填写大模型地址、密钥或环境变量。

## 安装成品

从[发行页](https://github.com/Boredlittlenan/dsh-story-studio-public/releases)取得 `dsh-story-lab-0.5.3.tgz`，在目标主机的下载目录执行对应命令。也可自行[从源码打包](development.md)。旧版用户请先看本页末尾。

下载同一发行页的 `SHA256SUMS`。Linux 可运行 `sha256sum -c SHA256SUMS`，Windows 可用 `Get-FileHash .\dsh-story-lab-*.tgz -Algorithm SHA256` 对照文件里的摘要。出现不一致时请停止安装。源码 ZIP 不能直接替代 tgz。

使用过自定义词表的用户请先保留旧包和词表。公开成品使用通用规则。需要继续使用自己的词表时，按[自定义短语](lexicon.md)重新构建。

### Web 服务

使用运行 DSH 的同一系统用户，保持原来的数据目录。在服务所在主机上运行。路径也可以写成绝对路径。

```sh
dsh plugin --profile web add --offline --ignore-scripts ./dsh-story-lab-0.5.3.tgz
```

重启该 Web 服务并刷新网页。在普通会话中确认输入框有书本图标，「对话」「轨迹」旁有「故事」。如果页面窄，查看顶部的更多菜单。也能输入 `/story`。请勿将试演地址当作部署地址。

### Windows 桌面

首次使用先让桌面应用完成初始化。完全退出后，在安装包所在目录运行，再重新打开应用。

```powershell
$package = (Resolve-Path -LiteralPath '.\dsh-story-lab-0.5.3.tgz').Path
dsh plugin --profile desktop add --offline --ignore-scripts $package
```

如果电脑上的 `dsh` 快捷命令指向旧安装，可直接使用当前 DSH 的启动器。下面只在调用期间让 Electron 执行应用自带的命令行工具。修改安装目录和目标配置即可。

```powershell
$package = (Resolve-Path -LiteralPath '.\dsh-story-lab-0.5.3.tgz').Path
$profileName = 'desktop'
$install = 'C:\Program Files\DeepSeek Harness'
$exe = Join-Path $install 'DeepSeek Harness.exe'
$cli = Join-Path $install 'resources\app\dsh\node_modules\@deepseek-ai\dsh-desktop-host\lib\cli.js'
if (!(Test-Path -LiteralPath $cli)) {
    $cli = Join-Path $install 'resources\app.asar\dsh\node_modules\@deepseek-ai\dsh-desktop-host\lib\cli.js'
}
$prior = $env:ELECTRON_RUN_AS_NODE
try {
    $env:ELECTRON_RUN_AS_NODE = '1'
    & $exe --expose-internals $cli plugin --profile $profileName add --offline --ignore-scripts $package
} finally {
    $env:ELECTRON_RUN_AS_NODE = $prior
}
```

## 升级、卸载和恢复

- 先[备份故事库和对应 DSH 会话](data.md)。在目标配置用新版包执行同一条安装命令，重启后再核对版本。
- 0.4 保留安装标识 dsh-story-lab，原生会话在首次读取时建立版本索引。历史调用无法补录，已有独立会话不会被合并或删除。
- 0.2 的开局库和旧日志会保留。旧弹窗中的自建消息没有 DSH 原生消息 ID，不能自动接到对话时间线上。要接着旧剧情玩，先在旧版导出「当前设定」，在新版作为新起点导入。原始备份保留完整历史。
- 对应配置可用 `dsh plugin --profile web remove dsh-story-lab` 或 `dsh plugin --profile desktop remove dsh-story-lab` 移除。存档与插件依赖目录分开。
- 若升级 DSH 后提示缺少模型适配接口，请核对 DSH 版本。插件会停止这轮故事生成，避免带普通聊天上下文继续写入。

## 可选的 Azure 朗读

在故事页进入「语音」，填写 Azure Speech 资源所在区域和密钥并保存。按导演、旁白、玩家和角色分别选声线。此密钥只用于语音。

配置以明文保存在 DSH 主机数据目录下的 `story-lab/azure-speech.json`，与项目共用，不随开局、对话或 SQLite 备份导出。主机应限制文件与 DSH 访问权限。可在语音页清除配置。具备会话访问权限的用户可以使用和变更这份主机配置，请只向信任的人开放。

试音只发送固定示例。手动和自动朗读会发送相应片段。自动朗读默认关闭。请求发出后停止播放仍可能计费。实际可用声线取决于区域。详见[语音合成 REST 接口](https://learn.microsoft.com/zh-cn/azure/ai-services/speech-service/rest-text-to-speech)和[语言与声音支持](https://learn.microsoft.com/zh-cn/azure/ai-services/speech-service/language-support?tabs=tts)。

## 回滚

先停止生成并备份当前资料。用升级前保留的安装包按原 profile 重新安装，重启并检查版本。若旧版本无法读取新数据，先在独立配置中恢复升级前成套的数据库和会话，核对无误再切换。不要用旧库直接覆盖仍在写入的会话。
