# 交给 DSH 整理和导入

## 开局预关联和进度条件

故事包可在顶层增加 `books` 数组。每一项是完整的 `dsh-story/worldbook-v1` 对象，另有 `actors` 数组填写本局默认接收者的原名。导入时同时入库，同内容复用。新局初始关联取自故事包，切换新版导演条目不会覆盖已有存档的挂载选择。合并上限与手动挂载一致。

```json
{
  "format": "dsh-story/worldbook-v1",
  "title": "失物招领",
  "actors": ["值班员"],
  "world": [
    {"title":"还信","text":"设法归还信件。","performers":["值班员"],"constant":true,
     "until":"信已拆开","subject":"收件人","evidence":["拆开了信封",["撕开封条","抽出了信纸"],{"recent":["信封"],"action":"拆开了"}]},
    {"title":"回执","text":"让收件人核对回信地址。","performers":["值班员"],"constant":true,"after":"信已拆开"}
  ]
}
```

同一故事内用相同的进度名称联动多本书。请用不同名称区分独立目标。`until` 和 `after` 二选一，仅用于导演条目。前者可带 `evidence`，任一完成短语匹配当前玩家写的可见括号动作时记录进度。双短语按同一次输入中的出现顺序判断。指代省略的写法要求最近七条记录中的玩家输入、角色动作或对白包含一个 `recent` 词，且当前动作以 `action` 结束。不会把书稿、隐藏想法、单独的台词或模型自己写的结果当作完成证据。可选 `subject` 表示动作主体，使用第一人称时需要选中对应玩家。

达到进度仅切换可用条目。常驻、关键词、场景条件、角色范围与长度限制继续生效。完成后条目先给当时见到动作的角色。其他人仍须通过后续交谈或所见所闻了解事实。指定玩家为动作主体时，后来到场者若在公开场景中看见同一目标的完成状态，也能接到对应条目。旁白不能单独完成目标。进度校正只影响导演，不自动指定目击者。原开局导出保留内附书，当前设定导出平铺条目。保存实际进度和分支请备份数据库。
在普通 DSH 会话内操作项目文件。角色调用只接收剧情所需资料，不能使用命令行和文件工具。插件把可复用的开局与剧情进度分开，避免从旧对话提取的人物一登场就知道后面的事。

## 给 DSH 的任务示例

> 阅读 docs/data.md。按我给的开场时间整理资料，已有的人物、关系、称呼、世界事实和各人开局前的记忆写入 saves/story.story.json。后续剧情、待定分支和没有证据的推测不要写入开局。校验无误后把文件导入本地资料库。回复开局 ID、数量和需要人工判断的冲突，省略私有原文。

在仓库根目录运行下面的命令。单独试用时用 `--db` 指向测试库。

```powershell
node story-data.mjs check my-opening.story.json
node story-data.mjs import my-opening.story.json --db ./saves/example.sqlite
node story-data.mjs list --db ./saves/example.sqlite
```

在正式 DSH 使用时，确认命令行与应用使用相同的主机账户和数据目录，再执行下面的命令。也可只做 check，把通过检查的 JSON 在浏览器上传。

```powershell
node story-data.mjs check .\saves\story.story.json
if ($LASTEXITCODE -eq 0) {
    node story-data.mjs import .\saves\story.story.json
}
node story-data.mjs list
```

检查和转换不打开数据库。导入会校验一次，失败不新增资料。命令成功时标准输出为 JSON，失败时返回非零退出码和错误说明。导入成功后刷新故事面板，进入「开局」选择资料。已有剧情的会话保持原开局，新导入的资料可在「新建故事项目」选择。相同内容重复导入会返回 `added: false`，已有进度保留。同名内容改变后会显示新的 ID，旧开局仍可以选择。

## 从酒馆直接导入

在「开局」上传单个故事包，或者多选酒馆 V2、V3 角色卡 JSON 和独立世界书 JSON。一次选择的源文件合计最多 16 MiB，整理后的单个故事包最多 4 MiB。角色只取姓名、描述和性格。内嵌与外置世界书按规范化内容合并，保留启用状态、主关键词、选择性条目的副关键词和常驻标记，默认仅供导演使用。脚本、扩展、初次问候与聊天历史都不会运行或写入人物经历。

命令行也支持读一张卡或一本世界书。PNG、聊天日志、角色扮演模板以及复杂的酒馆触发规则需要先转换。对已有材料中的后期身份、误会、候选路线和相关人物所知，请先校对。导入器不会猜测故事起点或从人物简介里推断关系和称呼。

## 独立世界书

每本书存为一个 UTF-8 JSON 文件。独立书库和开局库分开。文件里的 world 使用下文的导演条目字段，不能包含公共事实。表演对象使用角色原名。独立书里省略 performers 的条目只给导演。设为 ["*"] 时，也只有在界面中明确关联的角色能接收。原生开局包的 ["*"] 仍表示全部出场角色。下面的书可单独保存，不需要复制任何角色卡。

```json
{
  "format": "dsh-story/worldbook-v1",
  "title": "旧车站",
  "world": [
    {"title":"换班","text":"值班员在交接前清点钥匙。","keys":["交接"],"performers":["值班员"]}
  ]
}
```

```sh
node story-data.mjs world-import station.world.json
node story-data.mjs world-list
node story-data.mjs world-export <世界书编号前八位或更长> copy.world.json
```

这些命令同样支持 `--db`。导入只入库，启用和关联角色在「世界书」页完成。书库上传按钮将外置酒馆世界书 JSON 分别保存，开局上传按钮仍把所选资料合成一个开局。只有书库 JSON 能完全保留本插件的条目字段。每个分支最多同时使用 24 本独立书，合计最多 4 MiB，与原书合并后最多 1000 条且不得超过 4 MiB。导出当前设定把有效关联展开为条目。导出原开局保留原稿。保留分支、历史和未启用图书请做数据库备份。

## 准备资料

使用 UTF-8，原始和规范化后的文件均需小于 4 MiB。顶层允许以下字段。

| 字段 | 内容 |
| --- | --- |
| format | 固定为 `dsh-story/opening-v1` |
| title | 开局名，最多 80 个字符 |
| characters | 角色列表。每人填写唯一的 name、开局前的 card，可选 memories 字符串数组 |
| relationships | 有向关系。例如 from 为甲、to 为乙、relation 为同事，表示乙是甲的同事 |
| addresses | 有向称呼。from 是说话人，to 是对象，scene 是场合。use 默认 direct，向他人提及时为 mention |
| world | 每项包含 title、text。scope 默认为 director，只有全员已知的内容才用 public |

至少存在一位角色或一条世界设定。关系和称呼要引用已定义的名字。相同方向、场合和用法下的多个称呼合并到同一个 forms 数组里，按优先顺序排列。可以直接写词，或指定条件。

```json
{
  "from": "方理",
  "to": "秦禾",
  "scene": "日常",
  "use": "direct",
  "forms": [
    {"name": "秦姐", "when": "没有外人时", "if": {"旁人": false}},
    {"name": "秦老师", "when": "接待访客时"}
  ]
}
```

只有全部条件得到明确匹配才会选用该项。条件未知时跳过受限制的称呼。当前会话会按在场者计算“旁人”条件，其他未知条件默认跳过。仅描述用法的 when 不参与程序判断。

导演条目可使用以下字段。默认只给导演，逐条匹配近期可见剧情与本轮发言。不要用人物卡正文充当触发条件。

| 字段 | 效果 |
| --- | --- |
| enabled | 默认 true，false 表示完全跳过 |
| constant | 常驻，跳过关键词判断 |
| keys | 主关键词数组。任一命中即可，不填时无主键限制。人物名也可由出场信息命中 |
| secondaryKeys | 有主关键词的非常驻条目可选。还须在实际场景或发言里命中其中一个词 |
| trigger | 可选场景条件，用于非常驻导演条目，取值见下文 |
| temperament | 可选，high、restrained、reserved 分别对应欲望强烈、长期压抑和慢热。仅用于指定单个人物的 attraction 或 intimacy 条目 |
| performers | 允许同步给指定角色的姓名数组，["*"] 表示全体出场者。每位演员独立匹配自己所见的内容，默认不共享 |

场景条件支持 `attraction` 心动试探、`intimacy` 亲密互动、`tension` 对峙、`violence` 肢体冲突、`injury` 受伤和 `aftermath` 善后。设置 trigger 后须匹配本次场景，keys 若非空也须匹配。个人定向的亲密条目可用 secondaryKeys 补充当下场景线索，关系与互动也可独立满足场景条件。未设置 trigger 的普通条目保持原有主副关键词逻辑。

例如 `{"title":"伤情记录","text":"延续前文已经出现的行动限制","trigger":"injury","performers":["*"]}` 只在有伤情依据时投放。要给特定角色设置较敏锐的亲密反应，可写 `{"title":"试探","text":"表现出犹豫和期待","trigger":"attraction","temperament":"restrained","performers":["甲"],"keys":["甲"],"secondaryKeys":["互诉衷肠"]}`。人物需在角色表中，避免在共享条目里存放个人隐私。

例如一项特殊表演提示可填 `{"title":"节奏","text":"报数时放慢语速","keys":["甲"],"secondaryKeys":["报数","点名"],"performers":["甲"]}`。甲需在人物名单中。普通对话只提名字时不会投放。实际顺序为场景触发、常驻、双关键词、定向提示和其他条目。导演每次最多 8,500 字符，每个角色另有 5,200 字符表演提示预算，过长条目按整条跳过。

启用的公共条目用标题标识，名称需唯一。它们作为全员已知的当前事实，同名更新仅影响本局。不要将角色秘密设成 public。原生故事的单人历史与固定设定预算为 24,000 字符，人物设定、公共条目和本轮必需对白太长会阻止生成。建议控制卡片长度，把仅供导演查阅的背景拆成有关键词的条目。

## 旧资料目录

下列命令接受已有资料目录，也接受单个开局 JSON。目录适配器读取 director/initial.json、library/cards.json、library/worldbooks.json。它要求初始事件与覆盖项为空。旧档案、路线候选和卡片开场对白不进入角色提示。旧世界书条目默认给导演。称呼来自 director/initial.json 的 addresses 列表，缺失时留空。

```powershell
node story-data.mjs check '..\source-folder'
node story-data.mjs convert '..\source-folder' '.\opening.story.json'
node story-data.mjs import '.\opening.story.json'
```

导出的 JSON 只保留插件使用的语义字段。原始目录、通用酒馆卡 PNG 和聊天记录无法直接由面板读取。若输入是散文、其他格式的角色卡或长对话，请先让 DSH 整理为示例格式。

## 如何选择导出

| 用途 | 入口 | 内容 |
| --- | --- | --- |
| 同一起点重开 | 面板「开局」 | 第 0 条建立的角色、关系、称呼、记忆和世界条目。空白局没有基础包 |
| 把现在作为另一局起点 | 面板「当前设定」 | 当前分支的角色卡、关系、有效称呼、世界事实和手动补充的个人设定及记忆。可能包含后期状态 |
| 阅读与分享 | 面板「对话」 | 当前版本所有页的玩家输入、场景、角色动作和对白。省略内心和导演私记 |
| 搬运一份开局 | CLI export | 按 list 中的完整 ID 或至少八位唯一前缀导出开局 JSON |
| 原样备份所有故事 | CLI backup | 插件资料库、故事绑定、各版本、私有记忆、内心与检索索引。不含 DSH 原生会话事件和 Azure 密钥 |

JSON 设定包不包含完整聊天历史。对话文本不能用来还原存档。导出不会覆盖同名文件。例子中的 `$id` 取自刚导入的示例，文件名可按需要修改。

```powershell
$result = node story-data.mjs import my-opening.story.json --db ./saves/example.sqlite | ConvertFrom-Json
$id = $result.id
node story-data.mjs export $id '.\example-copy.story.json' --db ./saves/example.sqlite
node story-data.mjs backup '.\story-backup.sqlite' --db ./saves/example.sqlite
```

## 备份和恢复

正式库使用 `node story-data.mjs backup ./story-backup.sqlite`，省略上面示例中的 `--db`。请同时备份 DSH 主机的相应会话与项目路径。

本地数据库默认在 `~/.dsh/story-studio/stories.sqlite`。若设置了 DSH_HOME，以该目录下的 `story-studio/stories.sqlite` 为准。旧参数 `--preview` 仅用于访问 0.2 版的 `preview.sqlite`，0.3 及以上版本的开发试演使用一次性的 DSH 配置目录。用 `--db <路径>` 可指定另一份独立库，不能同时使用 `--preview`。备份用 SQLite 在线备份接口，目标应为新路径。备份没有加密，包含全部分支、头像和已保存的模型调用快照。应置于代码仓库以外的受控目录。

1. 在新目录留一份原始备份。对工作副本执行 `node story-data.mjs list --db 副本路径`，确认开局列表可读。
2. 完全退出使用目标库的 DSH 和预览进程。保留当前库的独立备份。把原数据库及同名的 -wal、-shm 文件一起移至空的归档目录，确保没有旧的伴随文件留在目标位置。
3. 把备份副本复制到原数据库路径，使用原来的文件名。重启对应应用，打开原 DSH 会话，验证上次进度和版本列表。

存档按 DSH 会话 ID 关联。仅复制本插件的数据库不会创建原来的 DSH 会话，跨机器恢复还需要保留相应的 DSH 会话。显示内心与本局音色覆盖跟随会话，外观偏好存在浏览器。

### 换设备时怎样带走角色配音

| 操作 | 能带走的内容 |
| --- | --- |
| 从另一台设备登录同一台 DSH Web 主机 | 继续使用同一个存档、角色卡默认值和会话覆盖。自动朗读需要在新页面单独开启 |
| 只导入开局或当前设定 JSON | 角色卡、关系、称呼和世界资料。目标主机根据自己的资料库匹配默认声线和头像 |
| 恢复插件数据库和 DSH 会话 | 同时恢复角色卡默认值、局内覆盖、头像、归档和分支。需在新主机另行配置语音服务 |

备份包含音色标识、名称、演绎说明与照片。请只在自己的受控设备间传输。云端个人音色仍由语音账号管理，数据库无法恢复已在云端删除的声音。
