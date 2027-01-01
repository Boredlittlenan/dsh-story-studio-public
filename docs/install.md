# 安装和配置

## 选择安装位置

在容器里运行服务时，先看 [Docker 部署与回滚](docker.md)。安装目标是运行 DSH 的容器及其持久卷。

故事模式运行在 DSH 主机上。电脑本地桌面使用 `desktop`，浏览器访问的 DSH 服务使用 `web`。两套配置单独安装。手机打开同一台服务器的 DSH 页面即可。请沿用 DSH 的身份验证和受保护连接。

本版针对 **DeepSeek Harness 0.3.0-rc.5、0.4.0-rc.1 和 0.4.0-rc.2**。使用内置的模型路由和 Node SQLite。安装成品只要一个 `.tgz`。编译源码及资料管理命令使用 Node.js 24 或更高版本。

先在目标 DSH 中配好可以正常聊天的供应商和模型。在原生对话输入框选模型和思考强度，故事导演与各角色都会用这次选择。无需额外填写大模型地址、密钥或环境变量。

## 从 0.6.x、0.7.x 或 0.8.x 升级

沿用原来的安装 ID、用户、配置和数据目录。停止生成，先[备份资料与会话](data.md#备份和恢复)，再按下方对应环境的安装步骤更新并重启。无须卸载插件或重导开局。

旧会话已有的配音仍优先使用。升级不会自动把某局设置推广到其他会话。要让新会话共用一套声线，请在新会话里选好开局，在首轮前设置[角色卡默认值](usage.md#角色卡默认值与本局设置)。

## 从旧标识换到 Story Studio

从 0.6.0 起，插件列表显示「Story Studio」，安装 ID 为 `dsh-story-studio`。0.5.x 及更早版本的 ID 为 `dsh-story-lab`。DSH 把它们当作两个插件。同一配置里同时启用会重复注册故事入口。

1. 首次安装或已使用新 ID 可以跳过本节。旧版用户请先[备份数据库、会话和配置](data.md#备份和恢复)，在旧版导出想继续使用的开局、角色和独立世界书。保留原安装包。
2. 停止生成。在目标配置执行 `dsh plugin --profile web remove dsh-story-lab`，桌面用户把 `web` 换成 `desktop`。Docker 用户在容器内以服务账号执行。确认旧插件已经移除。
3. 按下节安装并重启，在新会话中导入需要的资料。新版使用 `DSH_HOME/story-studio`，不读取旧目录 `DSH_HOME/story-lab` 中的剧情、记忆或语音配置。需要朗读时在「更多 → 语音」页配置。安装程序不会删除旧对话。

## 安装成品

已发布版本可从[发行页](https://github.com/Boredlittlenan/dsh-story-studio-public/releases)下载。以下以[从源码打包](development.md)得到的 `dsh-story-studio-0.9.5.tgz` 为例，在目标主机的下载目录执行对应命令。使用本地试装包时请换成实际文件名。从旧 ID 换装时请先看上节。

下载同一发行页的 `SHA256SUMS`。Linux 可运行 `sha256sum -c SHA256SUMS`，Windows 可用 `Get-FileHash .\dsh-story-studio-*.tgz -Algorithm SHA256` 对照文件里的摘要。出现不一致时请停止安装。源码 ZIP 不能直接替代 tgz。

使用过自定义词表的用户请先保留旧包和词表。公开成品使用通用规则。需要继续使用自己的词表时，按[自定义短语](lexicon.md)重新构建。

### Web 服务

使用运行 DSH 的同一系统用户，保持原来的数据目录。在服务所在主机上运行。路径也可以写成绝对路径。

```sh
dsh plugin --profile web add --offline --ignore-scripts ./dsh-story-studio-0.9.5.tgz
```

重启该 Web 服务并刷新网页。在普通会话中确认输入框有书本图标，「对话」「轨迹」旁有「故事」。如果页面窄，查看顶部的更多菜单。也能输入 `/story`。请勿将试演地址当作部署地址。

### Windows 桌面

首次使用先让桌面应用完成初始化。完全退出后，在安装包所在目录运行，再重新打开应用。

```powershell
$package = (Resolve-Path -LiteralPath '.\dsh-story-studio-0.9.5.tgz').Path
dsh plugin --profile desktop add --offline --ignore-scripts $package
```

如果电脑上的 `dsh` 快捷命令指向旧安装，可直接使用当前 DSH 的启动器。下面只在调用期间让 Electron 执行应用自带的命令行工具。修改安装目录和目标配置即可。

```powershell
$package = (Resolve-Path -LiteralPath '.\dsh-story-studio-0.9.5.tgz').Path
$profileName = 'desktop'
$install = Join-Path $env:ProgramFiles 'DeepSeek Harness'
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

- 先[备份故事库和对应 DSH 会话](data.md)。同一 ID 内升级时，在目标配置用新版包执行同一条安装命令，重启后再核对版本。
- 对应配置可用 `dsh plugin --profile web remove dsh-story-studio` 或 `dsh plugin --profile desktop remove dsh-story-studio` 移除。存档与插件依赖目录分开。
- 若升级 DSH 后提示缺少模型适配接口，请核对 DSH 版本。插件会停止这轮故事生成，避免带普通聊天上下文继续写入。

## 连接语音服务

两种服务都可单独使用。在「故事 → 更多 → 语音」上方点服务名称打开设置。下方声源切换用于浏览音色。点音色名称才会采用，改动仅影响所选角色。DSH 的对话模型和密钥不变。

### BreezeBlue

1. 在 [BreezeBlue 开发者控制台](https://breezeblue.ai/app/developer/api-keys) 创建语音密钥，在 DSH 语音设置中粘贴，点「连接并保存」。DSH 主机需要能通过 HTTPS 访问 `api.breeze.blue`。主机会先查询余额和中文声线，验证成功再替换现有密钥。
2. 已有 Azure 时，启用 BreezeBlue 默认保留原有分配。可勾选「未分配角色默认用 BreezeBlue」，让没有明确声线的角色使用一组中文公共音色。明确选择过的 Azure 声线仍保留。两种服务可单独断开。切换账号可能导致原有私有声音失效，请重新选择。
3. 每日积分上限可填 0 表示不限制。按 UTC 日计算本机预估，试音、朗读与设计都计入，缓存命中不计入。请求前先按加权字符数预扣，失败或中断也可能占用本机限额。设计多个候选按一份试读文字预估。余额需要手动刷新，可能有结算延迟，实际费用以[官方计费](https://docs.breezeblue.ai/concepts/pricing)为准。上限仅管本机插件，不能限制其他设备或网页的用量。
4. 密钥以明文写入 DSH 主机的 `story-studio/breeze-speech.json`，同一主机的项目共用。计数另存于 `breeze-usage.json`。这些文件不打包，也不随开局或 SQLite 备份导出。请限制主机、会话和文件的访问权限。断开只清除当前服务的本机连接，不会删除云端账号中的音色。
5. 试音使用示例句，音色设计使用你确认提交的描述和台词。实际朗读将选中的片段和演绎说明交给对应服务。自动朗读默认关闭，内心独白、角色卡、剧情记忆和完整对话不会作为语音上下文提交。不要在说明中填写私密资料。请先了解 [BreezeBlue 隐私政策](https://breezeblue.ai/legal/privacy) 与[服务条款](https://breezeblue.ai/legal/terms)。

### Azure

在故事页进入「更多 → 语音」，点「Azure」，填写 Azure Speech 资源所在区域和密钥并保存。按导演、旁白、玩家和角色分别选声线。此密钥只用于语音。

配置以明文保存在 DSH 主机数据目录下的 `story-studio/azure-speech.json`，与项目共用，不随开局、对话或 SQLite 备份导出。主机应限制文件与 DSH 访问权限。可在语音页清除配置。具备会话访问权限的用户可以使用和变更这份主机配置，请只向信任的人开放。

试音只发送固定示例。手动和自动朗读会发送相应片段。自动朗读默认关闭。请求发出后停止播放仍可能计费。实际可用声线取决于区域。详见[语音合成 REST 接口](https://learn.microsoft.com/zh-cn/azure/ai-services/speech-service/rest-text-to-speech)和[语言与声音支持](https://learn.microsoft.com/zh-cn/azure/ai-services/speech-service/language-support?tabs=tts)。

## 回滚

先停止生成并备份当前资料。回到旧 ID 前，先移除 `dsh-story-studio`。用升级前保留的安装包按原 profile 重新安装，重启并检查版本。若旧版本无法读取新数据，先在独立配置中恢复升级前成套的数据库和会话，核对无误再切换。不要用旧库直接覆盖仍在写入的会话。
