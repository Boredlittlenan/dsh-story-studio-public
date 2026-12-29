# 在 Docker 中安装和更新

先确认运行的是 Web 服务。以下命令在 Docker 宿主机的 POSIX shell 执行。将容器名、用户和文件路径换成本机值。不要把整份 docker inspect 输出发到公开讨论区，里面可能带有口令。

## 1. 确认目录和账号

```sh
docker ps --format '{{.Names}}  {{.Image}}  {{.Status}}'
ct='你的容器名'
docker top "$ct" -eo uid,pid,comm
docker inspect -f '{{range .Mounts}}{{.Destination}} rw={{.RW}}{{println}}{{end}}' "$ct"
docker exec "$ct" sh -c 'printf "%s\n" "$DSH_HOME"; node -v; dsh --version'
```

选择 DSH 服务进程的用户而非容器入口脚本的用户。确认 DSH_HOME 指向可写的持久卷，已经初始化 profiles/web。若服务使用自定义配置，应将下文的 web 和路径一起换掉。临时目录可能是容量很小的内存盘，不能用它存放依赖备份。

## 2. 备份和安装

原来安装了 `dsh-story-lab` 的用户，先按[旧版换装说明](install.md#从旧标识换到-story-studio)备份并卸载旧包。下方命令只备份新 ID 对应的目录。首次安装可直接执行。

下面用 node 用户举例。先等当前生成结束。升级前请备份平台配置、原生会话和已有故事数据库。数据库备份命令使用 SQLite 在线备份。保留原始安装包，重建容器时相对文件依赖还会用到。

```sh
set -eu
runas=node
pkg=dsh-story-studio-0.7.0.tgz
docker exec -u "$runas" "$ct" sh -ec '
  cd "${DSH_HOME:?请先确认数据目录}"
  test -f profiles/web/package.json
  test -w profiles/web
  umask 077
  mkdir -p story-studio/packages
  dir="story-backup-$(date +%Y%m%d-%H%M%S)"
  mkdir "$dir"
  cp -a profiles/web/cordis*.yml profiles/web/package.json profiles/web/pnpm-lock.yaml "$dir/"
  if test -f profiles/web/pnpm-workspace.yaml; then
    cp -a profiles/web/pnpm-workspace.yaml "$dir/"
  fi
  if test -f story-studio/stories.sqlite; then
    node profiles/web/node_modules/dsh-story-studio/story-data.mjs backup "$dir/stories.sqlite"
  fi
  echo "$dir"
'
docker exec -i -u "$runas" "$ct" sh -ec '
  cd "${DSH_HOME:?}/story-studio/packages"
  umask 077
  cat > "$1.new"
  mv "$1.new" "$1"
  dsh plugin --profile web add --offline --ignore-scripts "$PWD/$1"
' sh "$pkg" < "$pkg"
```

检查安装前后的依赖名、版本及锁文件。管理面板若自动覆盖配置，按面板的持久化方式保存。

### 离线安装失败时

- 报错中缺少的压缩包可能属于已安装的其他插件。先确认缺包的来源可信、版本与锁文件一致。允许联网时可以把上述安装命令中的 `--offline` 换成 `--prefer-offline`，保留 `--ignore-scripts`。先在隔离副本跑通，再动正式服务。不要删除整个依赖目录。
- 部分容器会在 `dsh` 启动脚本内重设 HOME 和 DSH_HOME。仅传环境变量可能仍写入正式目录。预演优先用独立容器和数据副本，核对日志里的实际安装路径。复制配置时还要检查本地 file 和 link 依赖能否正确解析。
- 如果服务由多人共用，先确认资料可见范围。开局库按 DSH_HOME 共享，需要彼此隔离的用户应使用不同的数据目录和实例。

## 3. 重启、验证和导入

```sh
docker restart -t 40 "$ct"
docker exec -u "$runas" "$ct" sh -ec '
  cd "${DSH_HOME:?}/profiles/web/node_modules/dsh-story-studio"
  node -p "require(\"./package.json\").version"
  node story-data.mjs list
'
```

等服务健康后刷新 DSH。打开普通会话核对书本入口和「故事」页，试用[合成样例](authoring.md)。需要远程导入私有开局时，最简单的是直接在已登录的故事页上传。也可以从宿主机用标准输入传递，命令中的文件名由你指定。

```sh
docker exec -i -u "$runas" "$ct" sh -ec '
  cd "${DSH_HOME:?}"
  umask 077
  f=$(mktemp "$PWD/story-studio/import.XXXXXXXX")
  trap "rm -f -- \"$f\"" EXIT
  cat > "$f"
  tool=profiles/web/node_modules/dsh-story-studio/story-data.mjs
  node "$tool" check "$f"
  node "$tool" import "$f"
' < /path/to/opening.story.json
```

只导入资料不会开局或迁移聊天记录。回滚到旧 ID 时先移除新版，再使用同一账号和目标配置添加前一版包，重启后核对原对话。新装后要卸载可运行 `dsh plugin --profile web remove dsh-story-studio`。卸载前保留数据及备份，不要用旧库直接覆盖新进度。
