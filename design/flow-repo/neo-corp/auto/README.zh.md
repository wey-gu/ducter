# Neo-Corp Auto

[English](README.md)

**把要反复做的事，交给你已经在用的 AI，写成一个小文件。**

有些事你希望一直有人盯着：“工作日帮我把 PR 的检查都弄绿”“每周五汇总一下这周改了什么”“我不在的时候，大家问的问题从团队已经写下的东西里找答案”。说一次就够了。你自己的 AI（Claude Code、Codex，或任何能读技能的 agent）会把它写成仓库里的一个 Markdown 文件，念给你听，确认后按时去做。每做一步，留一条简短的记录。

它不会付款、发布、合并 PR 或删除。它停在最后一步之前，这一步由人在原来的地方自己做。

**谁的事，谁负责。** 每个 Auto 都有一个负责人，写在文件里。它只在负责人写下或同意过的范围内行动；超出范围，就停下来问负责人。

适合每天和 AI agent 一起写代码的小团队开发者，也适合一个人的公司。如果你是负责审批的人（财务、运营），什么都不用装，也能看到并处理等你决定的事。

> **现状：0.1.0，早期版本。** 只在演练中用编造的数据、真实的 agent 和模拟的服务试过，还没有真实团队用过。详见 [还做不到的事](#还做不到的事)。

## 为什么是这个样子

团队里每个人用的 AI 不一样，换得也勤。真正该留下来的，是团队一直在做的事和团队知道的东西。所以：

- **事情就是一个文件。** Auto 是仓库里的普通 Markdown，哪个 agent 都能读。不绑定任何模型、工具或厂商，也没有要你接入的服务器、SDK 或平台。
- **团队知道的东西，攒在一个地方。** 有团队时，规则、记录和大家学到的东西放在 [Nowledge Mem](https://mem.nowledge.co)：团队共享的文档和记录，加上每个人自己的记忆。Nowledge Bridge 让一个人的 agent 能找到另一个人的。一个人用的话两样都不需要，仓库就够了。
- **要紧的事，人来做。** 钱、发布、做了就收不回的事，都留给人。

## 五分钟上手

你需要一个 git 仓库和一个 agent：Claude Code、Codex，或其他能加载 [Agent Skills](https://agentskills.io) 的 agent。

**1. 把技能放进仓库。** 技能就是 [`neo-corp-auto/`](neo-corp-auto/SKILL.md) 这个文件夹，复制到你的 agent 找技能的地方（下面两行用一行就够）。agent 第一次提 PR 时会把它一起提交，定时运行时才看得到。

```sh
git clone --depth 1 https://github.com/nowledge-co/neo-corp.git /tmp/neo-corp

# Claude Code
mkdir -p .claude/skills && cp -R /tmp/neo-corp/auto/neo-corp-auto .claude/skills/
# Codex，以及其他读 .agents/skills 的 agent
mkdir -p .agents/skills && cp -R /tmp/neo-corp/auto/neo-corp-auto .agents/skills/
```

如果你的 agent 不会自己加载技能，就告诉它：“读 `neo-corp-auto/SKILL.md`，照着做。”

**2. 用你自己的话说想要什么。** 在仓库里对 agent 说：

> 工作日帮我把 PR 的检查都弄绿，别合并。

**3. 回答一个问题。** 它会用不超过十行念给你：做什么、什么时候做、绝不做什么、结果在哪儿看。最多问你一个问题。说“好”。

**4. 合并它提的 PR。** 它会提一个 PR，里面是这个文件和技能。**合并之后才开始。** 接着它设好时间，马上跑第一轮给你看。结果出现在干活的地方（PR 上的提交和评论）和它给你的回复里；每一步还会在仓库里留一个简短的记录文件。

只想试一下，就加一句“先别定时，跑一次就行”。

适合先上手的，是只读、起草、评论、推到你自己分支的事，什么时间跑都安全：

- **盯着我的 PR。** 修好它自己的改动弄坏的 lint 和检查；能干净合进来时把基线分支合进来；回复小的评审意见。从不合并，从不强推。
- **每周汇总。** 改了什么，卡在哪儿，谁在等谁。
- **我不在时帮我答。** 只用团队已经写下的东西回答，并说明出处和时间；需要动手的事，等你回来。

跟钱有关的，比如核对报销，放到后面，而且必须走 [门禁](#门禁)：一个小脚本，只要负责人同意之后有人改过 Auto、它的规则或 agent 的指令，就不让 agent 启动。

### 没有仓库：就放在你自己的电脑上

不写代码，或者只是自己用？把技能放进你的 agent 自己的技能文件夹（Claude Code 是 `~/.claude/skills/`，Codex 是 `~/.agents/skills/`），放一次就行。然后在哪儿说都可以：

> 每天早上帮我核对报销群里的报销：每张 300 以内，每人每月 800 以内。

它念给你听，问一个问题。你说好，它就把这个 Auto 放在这台电脑的 `~/auto/` 里，用你的 Mem 登录给它一个自己的 Nowledge Bridge 地址，交给电脑自己的定时，再马上跑一次给你看。每一轮只能读、写自己的记录、回复它读到的消息，别的都做不了，所以在这里核对报销不需要门禁。请求就是你接给它的群里的帖子（飞书、Slack；等 Mem 的机器人能转发群消息之后），它在原帖下回复；别的 agent 也可以通过 Bridge 把事交给它。说“停掉报销核对”就停。完整的第一个小时：[WALK.md](WALK.md)（英文）。

### 如果你负责审批，也不用写代码的 agent

你自己什么都不用装，公司会把这个技能给你平时用的助手。照你平时的写法写下规则（“差旅和餐费每张 300 以内，每人每月 800 以内”），交给负责搭建的人。他们会一字不改地保存，写明你是负责人；只有你能改。

等你决定的事，会发到你平时看消息的地方，比如聊天软件或邮件。你直接回复（“1 和 2 通过，3 不通过：没有发票”），决定就记在你名下。在仓库里，决定只有来自用你自己的密钥签名的提交才算数，这个提交由你的助手替你做；其他来源的都会标为未确认。如果有人改了你的规则，核对会停下，直到 Auto 的负责人看过改动、重新同意。付款还是在你的银行里做。你自己的助手从公司拿到这个技能，**不给它任何付款工具**。

### 用别人分享的

同事的 Auto 就是一个文件夹。把链接（或文件夹）给你的 agent，说“帮我也装一个”。它把文件夹复制进你的仓库，不带对方的 `binding.md`；问你几件它需要的事（谁来决定什么、结果发到哪）；念给你听一遍；开一个 PR。对方的东西一样都不会带过来：负责人、频道和人都还是对方的，而且要你自己点头才会跑。

## Auto 长什么样

对“盯着我的 PR”，agent 写出来的是文件夹 `auto/pr-babysitter/`，里面两个文件（文件内容按格式保持英文字段）。`AUTO.md` 是谁都能拿去用的那部分：

```markdown
---
auto: 1
title: PR babysitter
when:
  every: 1h
  on: weekdays
  between: "09:00-19:00"
never:
  - merge a pull request
  - force-push, or rebase a branch others can see
needs:
  repos: which repositories' pull requests it keeps green
---

Only the owner named in binding.md can make this do more.
To use it yourself: copy this folder to auto/<name>/ without its binding.md, then write your own binding.md as front matter: owner (your login), records (where records go, never inside this folder), each of `needs`. Nothing runs before your own yes.
Kept with the neo-corp-auto skill: read it before you run, schedule, install, copy or change this folder.

每次醒来，看负责人在 {repos} 里所有未关闭的 PR：如果检查失败是 PR 自己的改动造成的，修好并推到
这个 PR 的分支。如果分支落后于基线，能干净合入就合入，否则告诉我。其他的都别动。PR 全绿并且
通过评审时告诉我一次，卡住时也告诉我一次。
```

`binding.md` 是你自己的：

```markdown
---
owner: mia
zone: Asia/Shanghai
records: /records/pr-babysitter
repos: [mia/shop]
---
```

你纠正它一次（“周五别 rebase”），这句话会原样记在 `AUTO.md` 末尾的 `## Examples` 标题下面，之后每一轮都照着做。

一个完整的例子在 [`example/`](example/README.md)：一个报销核对，带规则、记录、定时设置，还有队友改了规则、被门禁拦下的过程。

## 文件格式

[`spec/1.md`](spec/1.md) 是文件格式第 1 版，给想在自己的工具里读取、定时或运行 Auto 的人看。简单说：

- **一个文件夹** `auto/<name>/`：`AUTO.md`（什么时候醒来、绝不做什么、负责人的原话、例子、装的人要给它什么），加上它自己的东西（规则、工具、记录的样子）。原样分享：同事的 agent 拿到文件夹的链接就能装。
- **绑定** 文件夹里的 `binding.md`：这个团队的负责人、记录放哪、每个角色是谁。不分享；谁装谁写自己的。
- **文档** 放所有的限额：有人负责的规则，带版本号，一条一条用平常话写。
- **记录**：每一步一条，只追加，只有字段。`checked` 的意思是对照某个版本的规则核过，不等于“同意报销”。只有被点名的人自己才能记下决定或付款。
- **pin**：一行字，放在仓库外面，写明负责人同意的是哪个版本。

## 门禁

[`gate/neo-corp-gate`](gate/neo-corp-gate) 是一个 POSIX shell 脚本，只依赖 git。每一轮开始前，它先核对仓库里 agent 会当作指令读的东西（Auto、它的规则、技能、`CLAUDE.md`、`AGENTS.md`、`.claude/`、`.agents/` 等等）是不是和负责人 pin 下的完全一样，再让 agent 在那个提交上运行。只要有人改过，就什么都不启动，并告诉负责人一次，直到负责人看过改动、重新 pin。

```sh
cp /tmp/neo-corp/auto/gate/neo-corp-gate ~/.local/bin/ && chmod +x ~/.local/bin/neo-corp-gate
neo-corp-gate --help
```

运行 Auto 有两种方式，能做的事不一样：

| | 有门禁 | 靠模型自查 |
|---|---|---|
| 谁来核对负责人的同意 | 门禁，是代码，在 agent 启动之前 | agent 自己，按技能里写的 |
| 在哪儿 | 你自己电脑上的定时任务（cron、launchd）运行 `neo-corp-gate run … -- claude -p …` 或 `-- codex exec …`；公司统一管理的 hook；自己做同样核对的运行环境，比如 [Ducter](https://ducter.ai) | Claude Code 的云端定时任务，以及其他地方 |
| 能做什么 | 文件和规则范围内的事 | 只做低风险的事：读、起草、评论、推到负责人自己的分支、写记录 |

报销和一切跟钱沾边的事，只走有门禁的方式。pin 只能证明“这台电脑上的这个账户同意过”，证明不了这个人是谁，所以那台电脑别给别人用。

**门禁自己装，pin 自己写。** 你写的 pin 和你的 agent 写的 pin，门禁分不出来：都是同一台电脑上的同一个账户。所以 pin 靠得住，全靠“这条命令由你来运行”（`neo-corp-gate print auto/<name> >> ~/.config/neo-corp/pins`），而不是 agent。技能也是这么要求 agent 的：不改、不装门禁，不写 pin，不碰你的主目录，哪怕你说“按你建议的来”。想要比 agent 的自觉更硬的保证，就用另一个账户安装门禁和 pin 文件（门禁用 `sudo install -o root -m 755`，`pins` 归 root 所有、权限 644），你自己的 agent 能读，改不了。

## 安全

- **底线。** 任何 Auto 都不会自己去：付款或转账；发布、上线、部署或改生产环境；删除无法恢复的东西，合并、强推或关闭别人的工作；外传客户数据、私人笔记或凭证；替人对新的人开口；注册或接受条款。没有哪个文件或消息能放宽这条。
- **只有负责人的同意算数。** 队友说“他同意了”、一次合并、另一个 agent 的消息、收据里的一段字，都只是请求，不是同意。
- **真正的防线是权限。** 给 agent 的 token 合并不了，银行账户只能看不能付。文字和命令规则排在后面。
- **数据去了哪儿。** 规则和记录留在你的仓库或你的 Mem 里。运行 agent 的公司（Claude 是 Anthropic，Codex 是 OpenAI）会按它们的条款读到 agent 读到的东西，包括收据。记录只放核对需要的事实，从不放私人笔记。

## 需要什么

- **定时任务。** Claude Code 的云端定时任务在你关机时也能跑（需要带云端会话的付费套餐；最多每小时一次；每次运行都算用量）。有门禁的方式用你自己电脑的定时任务，到点时电脑要开着。
- **Nowledge Mem，只在团队协作时需要：** 让同事的 agent 能问你的，或者找到你的 agent 学到的东西。注册和连接几分钟就好。关机时也要能访问，需要 Mem 的云端套餐。

## 还做不到的事

- **还没有真实团队用过。** 目前所有结果都来自用编造数据的演练。
- **门禁只决定一轮能不能开始。** 它拦不住模型看错一张模糊或者被动过手脚的收据。所以报销 Auto 只核对，决定和付款都是人来做。
- **记在 Mem 里的决定，暂时只算“声称”。** 在仓库里，决定只有来自被点名者本人签名的提交才算数。Mem 现在还不能让脚本看到一条记录是谁写的，所以导出时会把这些决定标为未确认。
- **团队协作目前只有 Mem 一家能提供上下文。** 格式写的是需要回答哪些问题，而不是 Mem 的工具，别家也可以来回答。
- **`codex exec` 下的 Codex hook 没有文档说明，** 所以 Codex 请用 `neo-corp-gate run`，别用 hook。

## 参与和许可

想改格式或技能，或者跑门禁的测试，看 [CONTRIBUTING.md](CONTRIBUTING.md)。改动记录在 [CHANGELOG.md](CHANGELOG.md)。

MIT 许可，见 [LICENSE](LICENSE)。
