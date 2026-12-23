# Artifact Board · 仓库插件

一个安装包，供团队放进自己的业务 Git 仓库。维护者安装一次、检查差异、提交配置。团队成员拉取之后，在信任该仓库的客户端里使用。个人凭证和联系人资料留在各自的机器上。

## 安装

下载 [artifact-board-plugin-0.1.0.zip](https://github.com/DengNaichen/artifact-board/releases/download/plugin-v0.1.0/artifact-board-plugin-0.1.0.zip) 和同页的 SHA256SUMS。校验后保留 ZIP，不用解压。安装脚本只依赖 Python 3.11+ 标准库。以下命令从目标业务仓库根目录运行。

```sh
pkg="$HOME/Downloads/artifact-board-plugin-0.1.0.zip"
python3 "$pkg" --dry-run
python3 "$pkg"
git status --short
```

默认给三个客户端安装，连接本机演示服务 `http://127.0.0.1:19486/mcp`。需要在另一个目录按[服务说明](https://github.com/DengNaichen/artifact-board#本地运行完整服务)启动 Worker。**每台机器的本地演示彼此独立。** 安装包不启动服务，也不创建项目看板。

多人协作时，首次安装改用团队部署的 HTTPS 地址。下面仅为示例，请先替换域名。

```sh
python3 "$pkg" --url https://board.example.org/mcp
```

只为指定客户端生成文件时加 `--clients codex kiro` 或 `--clients gemini`。同时使用多个客户端时，一起生成后提交到仓库即可。已有 JSON 配置必须是标准 JSON，合并时可能重新排版。安装器保留其他服务及 Codex TOML 注释。相同配置可重复运行，发现同名冲突会在写入前停止。调整地址或升级时，请在 Git 中审阅并移除旧版插件专属条目和文件后再安装。回退独立安装提交即可卸载。不要删除其他插件或共享配置。

## 在团队里使用

1. 维护者核对安装器输出。确认服务地址允许出现在目标仓库中，检查现有配置是否包含私人密钥。仅提交允许共享的改动。
2. 使用共享服务时，每个人向自己的客户端进程提供环境变量 `ARTIFACT_BOARD_TOKEN`。从终端启动时可在当前会话设置。图形客户端需要从启动环境获得它。确认地址可信后再传入，切勿把值写到版本库、对话或截图中。
3. 重新打开受信任的项目。让 Agent「用 Artifact Board 列出我能看到的看板，先不要修改」。确认连接到预期的实例。
4. 可以说「初始化这个项目的沟通资料」，再说「给验收方准备一份延迟监测报告，先存草稿」。只有 owner 能新建看板和发布。跨组织评审可用单个 Board 的 reviewer 凭证，编辑现有草稿可用 editor 凭证。不要把工作区主令牌发给评审人。

| 客户端 | 项目中的入口 | 检查方法 |
| --- | --- | --- |
| Codex | `.agents/plugins/marketplace.json`、`plugins/artifact-board/`、`.codex/config.toml` | 在受信任的项目中查看插件和技能，运行 `codex mcp get artifact-board` |
| Gemini CLI | `.gemini/skills/`、`.gemini/settings.json` | `gemini skills list` 和 `gemini mcp list` |
| Kiro IDE / CLI | `.kiro/skills/`、`.kiro/settings/mcp.json` | 在 IDE 查看工作区 Skills 和 MCP，已登录的 CLI 可用 `kiro-cli mcp list workspace` |

Codex 使用仓库 marketplace 和项目级启用设置。客户端可能在用户目录缓存插件文件。首次打开时若只看到插件，请等缓存加载完，再新开一次会话检查两个 Skill。Gemini CLI 和 Kiro 直接读取工作区 Skills 和 MCP 配置，安装器不注册用户级扩展或 Power。单独做过全局安装的副本仍然独立生效。Gemini 网页聊天和普通桌面聊天不在此范围内。

## 数据边界

- 插件只写目标仓库。每个客户端使用同一份协议，插件配置不包含实际令牌。远端操作仍受 MCP 服务的角色权限约束。
- 人物资料功能另需 Git、Python 和 PyYAML。由用户选择记住时，建档脚本在 `~/.config/artifact-board/projects/<路径摘要>/` 写入个人资料。三个客户端共享同一工作目录对应的资料。另一个克隆、工作树或移动后的路径会使用不同目录。脚本从业务仓库运行。旧版个人资料不会自动迁移。
- 目录隔离用于减少误用，不是访问控制。客户端读取的材料可能进入模型上下文，公开前检查草稿。不要将私人评价、未经确认的推断或凭证放在看板中。

## 从源码打包

在 Artifact Board 源码根目录运行 `python3 scripts/plugin.py`。ZIP 根目录包含 Agent Plugins 1.0 的 plugin.json、两个 Skills、安装器、文档和许可证。直接用客户端全局导入 ZIP 会绕开项目设置。需要仓库范围时按以上方式安装。运行 `python3 scripts/test_plugin.py` 验证配置合并、隔离和建档，测试环境需要 PyYAML。

[Codex 仓库插件](https://developers.openai.com/plugins/build/plugins#enable-or-disable-a-plugin-for-a-repo) · [Gemini CLI Skills](https://geminicli.com/docs/cli/skills/) · [Gemini MCP](https://geminicli.com/docs/tools/mcp-server/) · [Kiro Skills](https://kiro.dev/docs/skills/) · [Kiro MCP](https://kiro.dev/docs/mcp/configuration/)
