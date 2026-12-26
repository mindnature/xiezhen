# 思然写真 · SIRAN Portrait

用一张自拍，拍一场有起承转合的戏。中文 Agent Skill，10 部原创短故事，每部 6 个连续镜头。无需脚本、密钥或浏览器调试端口。

[下载 ZIP](https://github.com/mindnature/xiezhen/archive/refs/heads/main.zip) · [技能全文](https://raw.githubusercontent.com/mindnature/xiezhen/main/SKILL.md) · [选片台源码](studio.html)

## 开始使用

**Codex 本地版** 在目标项目根目录执行下列命令，重新打开会话后输入 `$siran-portrait` 并附自拍。也可将下载包中的 SKILL.md 放到项目的 `.agents/skills/siran-portrait/` 下。

```sh
git clone https://github.com/mindnature/xiezhen.git .agents/skills/siran-portrait
```

**WorkBuddy** 在对话中用下方指令创建自定义技能。若无法读取网址，下载 ZIP，解压后附上 SKILL.md，要求按全文创建。新开会话询问“思然写真 C4 是什么动作？”验证是否加载。

**Muse** 可直接发送下方文字。若无法获取链接，将技能全文粘贴进当前会话。能否跨会话保存取决于客户端，未保存时请重新附上全文。

> 请读取 https://raw.githubusercontent.com/mindnature/xiezhen/main/SKILL.md 全文，作为中文技能 siran-portrait（思然写真）使用。若你支持创建自定义技能，请保存完整片库和工作流程。读取失败请告诉我。先不要出图，只回答 C4 的动作以及当前能否把本人原照作为图像参考输入。

正确动作是“指腹擦开玻璃水雾”。这只能验证读取，不能证明模型支持参考图。请用下列指令试拍。

> 思然写真，用我的自拍拍《末班渡轮》，9:16。先只拍 C3，不磨皮、不改脸型，像刚听到汽笛，眼睛望向舷窗外。

> 保留原照作为面部依据，沿用刚才的风衣与舷窗光，继续 C1、C2、C4、C5、C6，每张独立出图。

> 只重拍 C4，修正指尖与水雾的接触，保留旧版。

## 片库

A 竹篮里的月亮 · B 散场以后 · C 末班渡轮 · D 雨停之前 · E 一卷未冲的夏天  
F 等第一场雪 · G 无声开场 · H 潮汐来信 · I 窑开见青 · J 山口的风

## 离线选片

解压后双击 studio.html。选择故事与画幅，可临时修改提示词、复制一镜或整组，并标记已选或待修。状态保存在当前浏览器本地，可能因文件路径或隐私设置而失效。页面不收集自拍，也不生成图片。

SKILL.md 可独立使用。自定义故事时按“编号片名｜统一设定｜镜1至镜6各占一栏”编辑。选片台内嵌独立快照，修改技能后需同步更新 HTML 中的 source 字符串。

## 能力边界

逐镜生成依赖宿主提供参考图编辑能力和额度，可能产生费用。缺少工具时输出提示词。没有独立人脸模型，不保证还原度，不自动操控 Muse 网页。请只使用有权使用的肖像，勿将照片提交至公开仓库。上传前了解所选平台的隐私设置。

灵感来自 [bo-anh-dien-anh-ai](https://github.com/hungphamwp/bo-anh-dien-anh-ai)。本项目独立编写中文场景与选片工具。
