# 塔罗牌贴图

本目录保存「星夜三占」塔罗模块使用的本地牌面与牌背贴图。

## 文件说明

- 大阿卡纳：`00_the_fool.webp` 至 `21_the_world.webp`
- 权杖：`wands_01_ace.webp` 至 `wands_14_king.webp`
- 圣杯：`cups_01_ace.webp` 至 `cups_14_king.webp`
- 宝剑：`swords_01_ace.webp` 至 `swords_14_king.webp`
- 星币：`pentacles_01_ace.webp` 至 `pentacles_14_king.webp`
- 牌背：`back_sun_moon.webp`
- 备用牌背：`back_eye.webp`
- 额外卡：`bonus_the_stargazer.webp`

所有牌面均为方形构图。页面会保留完整方形画心，将其居中放入常规竖版卡牌，并在上下区域显示编号、元素和牌名。文件由 640 × 640 原始 PNG 压缩为 400 × 400 WebP，用于降低静态站点体积。

## 命名规则

- 小阿卡纳文件名为 `花色_两位序号_牌阶.webp`。
- 序号 `01`–`10` 对应数字牌，`11`–`14` 依次对应侍从、骑士、王后、国王。
- 页面通过 `script.js` 中的 `cardImagePath()` 将牌数据 `id` 映射到这里的文件。
