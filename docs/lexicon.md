# 自定义短语

如果只是希望一位角色能看到某段背景，优先在[世界书](usage.md#独立书库与角色关联)设置接收者、关键词和进度条件。不同分支可有不同的书。这里的词表作用于同一安装的全部故事，仅供需要扩展中文识别的维护者使用。

## 用一条新情绪验证

公开版的 `lexicon.json` 默认为 `{}`，保留引擎已有的常用词和判断。可在源码副本中替换为以下内容。

```json
{
  "moods": ["怦然心动"],
  "outfit": ["围巾", "手套"]
}
```

在安装了 Node.js 24 的源码目录执行以下命令。

```sh
npm ci --ignore-scripts
npm run build
npm test
node --input-type=module -e "import {publicMood} from './script.mjs'; console.log(publicMood('怦然心动'))"
npm pack --ignore-scripts
```

看到新增情绪原样输出后，将生成的 tgz 换一个可辨认的文件名，按[安装说明](install.md)安装并重启。在新分支检查角色调用。人物提到衣物不会单独触发规则，仍需满足现场动作和关系条件。是否实际写出某种情绪取决于模型。

## 字段

每个字段可省略，值为短语数组。每组最多 128 项，每项 1 至 24 个字母、汉字或数字。只接受字面短语，不支持脚本、正则、空格和标点。

| 字段 | 影响 |
| --- | --- |
| moods | 对白旁可显示的亲近类情绪 |
| outfit、fabric | 识别衣着与配饰 |
| gesture | 可与特定动作连用的物件名，需要同时列在 outfit 或 fabric |
| direct、overture | 明确的亲近行为或邀约线索 |
| activity、proposal | 辨别邀约、混合提议及回应的范围 |
| reserved、low | 识别角色偏慢热的设定 |
| restraint、feeling | 识别克制和压抑的描述 |
| drive、restless | 识别强烈倾向的描述 |
| invite、kiss | 亲近邀约和亲吻的别称 |
| touch、flirt | 已发生的接触与主动示好的用语，按上下文区分意图和误碰 |
| details | 判断近期动作与当前互动的连续性 |

自定义词表不能代替人物设定，也不能绕过拒绝、年龄、亲属和场景判断。不要将私人资料、凭证或真实对话写进词表。它会进入安装包，浏览器也可以读取。请单独保存自己的词表，升级时在新源码副本重新构建。不要将定制后的源码、client.js 或安装包上传到公共仓库。
