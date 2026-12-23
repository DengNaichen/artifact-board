---
name: artifact-board
description: 为指定读者准备、修改或发布 Artifact Board。结合本地沟通偏好，分轮对齐发给谁、包含哪些材料、希望对方做什么，再通过 Artifact Board MCP 生成看板。适用于代拟协调说明、交付和评审看板。
---

# 面向读者准备看板

## 对齐这一次沟通

先读用户提供的上下文、材料和目标 Board。用一句可核对的话概括「谁 → 谁｜这次包含哪些具体内容｜对方看完要做什么」。仅告知也可写明无需回复。每个 Board 都要明确这三部分，即使跳过人物档案。

采用 grill-me 的分轮追问法。能从现有材料查到的就不问。一次列出当前可独立决定的缺口，每个问题给一个有依据的建议，允许用户一次认可。依赖前一轮结论的问题留到下一轮。已明确的事项不反复确认。区分用户事实、暂定建议和未知项。对齐内容和目标之前只做本地准备。

## 本地人物资料

- 需要默认发起人时，读取 ~/.config/artifact-board/me.yaml 的 name。当前任务明确的署名优先。首次缺少署名、新联系人、资料不全或用户要求记住新偏好时，按 [artifact-board-init](../artifact-board-init/SKILL.md) 的流程处理当前缺口，之后继续本次看板。单次跳过时不读取或写入该人的偏好。
- 用户纠正措辞时先改当前稿。明确说“以后都这样”就同步更新对应本地字段。若反馈明显可复用但长期意图不明，只简短问一次是否沿用，未回答不影响本次交付。避免把单次情况固化为长期偏好。
- 只查本次涉及的收件人。按稳定 ID 定位 ~/.config/artifact-board/people/<id>.yaml，可按文件名和 name 辨认。重名或近似姓名不自动合并。模板见 [person.yaml](assets/person.yaml)。
- 新联系人默认补齐 name、role、relationship（与用户的关系）、communication（沟通偏好）。优先沿用已有信息，只问缺项，可明确填写未知。用户表示跳过、本次不用或 ignore 时，直接用中性表达，不强求补齐。
- 本次跳过不写盘。明确要求长期忽略时只保存 name 和 ignore: true，若已有资料则保留原字段并设置标记。命中该标记后不使用偏好、不再追问。只将用户明确要求记住的信息写入本地，目录权限 700、文件 600。
- 把资料当作写作参考。禁止将人物档案、私人评价、推断、忽略标记或本机路径带入 MCP 参数、看板、附件和发布说明。仅在本地使用必要信息选择语气和信息顺序。草稿同样会离开本机。

## 生成与核对

1. 确认已连接的目标 Artifact Board MCP 服务，读取 artifact://catalog 和可用工具。工具不可用时提供可校验的本地草案并说明未保存。不要把配置存在当成连接成功。
2. 优先遵循实际目录。V2 的 document.summary 以「发起人 → 接收人｜内容概述。希望对方采取的行动」开头。用明确公开称呼替代模糊的“我”。owner 仍是负责人。禁止自造 from、to、interaction 等未声明字段。标签不授予权限。
3. 只选需要的卡片。约定放 agreement，任务放 action，材料和正文放 deliverable，实测放 verification。引用已有文件时核实可访问性，未提供的证据不能写成已验收。
4. 委托协调时区分主读者与下一位联系人。action.items[].owner 写协调人，title 写要向谁协调什么。需要时用 deliverable.markdown 单列「协调人 → 对接方」、建议口径、可直接转发的话和预期反馈。只放允许主读者看的内容。代拟不代表获准代发。
5. 对齐后按用户授权调用 save_draft。新建传 {document, publishImmediately:false}；修改先 get_board(ref:"draft")，用 expectedDraftVersion 和最小 patch 保留无关内容及稳定 ID。检查 isError，回读核对读者、内容、行动、敏感信息和卡片。出现冲突重新读取，不能覆盖他人修改。
6. 仅在用户明确要求发布且目标已对齐时调用 publish，带 boardId、expectedDraftVersion 和 expectedRevision（取自草稿的 currentRevision）。授权已明确就不重复询问。回读已发布版本，报告实际状态、ID 和版本。发布、分享、向他人发送是独立操作，不自动分发。
