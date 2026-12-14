# 韩国 HF 资源

从「图库 → 韩国 HF 资源」进入。工作台可在「画风与质量词」直接点选标签旁的「对照」。原词、倍率示例和中文说明分开显示。选「负向」时复制的词应粘贴到负向栏。点「添加原词」只会添加未加权的标签到当前正向草稿。

## 数据来源

- [baqu2213 · NAIA 2026](https://huggingface.co/baqu2213/PoemForSmallFThings/tree/8f951e715eecb9c79276a2264de1e8a2bc72e863/NAIA/2026) 提供 NAIA_style_variants_261026.json 中的 430 词、2,605 张变体和 2 张基准图，以及 NAIA_character_pack_261022.json 中的 18,235 张 V5 角色预览。画风对照是作者提供的成图，未对每张图的生成模型作额外推断。角色名与作品名按作者目录展示，支持复制角色试画风。
- [okawaritsuika · nai-shared-styles](https://huggingface.co/datasets/okawaritsuika/nai-shared-styles/tree/829c06e55f06516bf581697138cca83dcd015764?not-for-all-audiences=true) 提供 3 份构图测试 ZIP，半身 343 项、全身 317 项、中景全身 317 项。每张测试图可查看对应 batch.json 中的生成请求，实际生成结果可能有差别。部分风格在不同构图中复用。dictionary-images-webp-q90-v1.zip 仅按 1,093 个原编号提供图例，原目录未提供词条映射。
- 另有工作台先前收集的词。按原词与 430 条去重后共 455 条。质量、审美、复杂度与年代参考 [NovelAI 标签说明](https://docs.novelai.net/en/image/tags/)。如已打开官网自动质量词，可手动选 [相应预设](https://docs.novelai.net/en/image/qualitytags/) 跳过会重复的词。失真、低质量等标签仅供对照。

## 更新和网络

这六份原包锁定在上述两个版本，应用不复制分发图片或社区提示词。只在查看时向 HF 请求对应的原始片段。服务器必须支持 HTTP 206，原站不可达时可重试。关闭列表不会删除用户文件。图片可能含成人内容，遵守原作者条款及适用的年龄限制。

随应用发布的 desktop/studies 仅包含精简目录、原帖编号、位置、长度和 CRC32。Windows 把索引编译到程序，Android 从 APK 的 assets/studies 读取。角色大目录按进入分区再解压。在线内容经来源版本、片段范围、长度、CRC32 和图片格式核对后展示。构图测试的生成请求按条读取。

维护者可在 Node 22 或更高版本执行 `node tools/generate-hf-studies.cjs <六份原文件所在目录>` 重新生成索引。只需保留原版 JSON 与 ZIP，不必解压。更换发布版本时同步更新 Go 与 Java 的固定来源、索引和中英文标签映射，验证数量、首尾条目和代表样例后随应用更新。切勿将原包或本机路径提交到应用仓库。
