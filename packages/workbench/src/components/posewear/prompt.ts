import { POSEWEAR_LIBRARIES, posewearImage, type PosewearItem, type PosewearSlot } from "./catalog";

export type PosewearSelection = { item: PosewearItem; angle: number };
export type PosewearSelections = Record<PosewearSlot, PosewearSelection[]>;

export const POSEWEAR_SLOT_ORDER: PosewearSlot[] = ["person", "outfit", "pose", "hair", "scene", "other"];

export const POSEWEAR_SLOT_LABEL: Record<PosewearSlot, string> = {
    person: "人物", outfit: "服装", pose: "姿势", hair: "发型", scene: "场景", other: "其他",
};

export const POSEWEAR_SLOT_LIMIT: Record<PosewearSlot, number> = {
    person: 1, outfit: 3, pose: 2, hair: 1, scene: 1, other: 4,
};

export const POSEWEAR_CHARACTERS = [
    ["asia", "东亚女性", "一位二十多岁的成年东亚女性，黑色长发，自然淡妆，身材纤细"],
    ["west", "欧美女性", "一位二十多岁的成年欧美女性，浅棕色波浪长发，自然妆容，匀称身材"],
    ["man", "男性模特", "一位二十多岁的成年东亚男性，黑色短发，干净面容，高瘦身材"],
    ["anime", "动漫角色", "一位成年动漫风格女性角色，银色长发，大眼睛，成人比例，干净的赛璐璐上色插画"],
] as const;

export const POSEWEAR_STYLES = [
    ["photo", "照片质感", "写实摄影质感，与原图一致的清晰度和自然光影"],
    ["studio", "影棚大片", "高端时尚影棚，柔和主光，浅灰无缝背景，杂志画册质感"],
    ["street", "城市街拍", "城市街拍，自然日光，浅景深，轻微胶片颗粒"],
    ["ecom", "电商白底", "电商模特图，纯白背景，均匀布光，全身构图"],
    ["film", "胶片氛围", "35mm 胶片摄影，暖色调，轻微颗粒，黄金时刻光线"],
    ["anime", "动漫插画", "高质量动漫插画，干净线稿，柔和赛璐璐上色"],
    ["magazine", "杂志画报", "时尚杂志画报摄影，精致布光，高级调色质感"],
    ["concept", "游戏原画", "2.5D 风格化游戏原画，厚涂笔触，戏剧性轮廓光，丰富细节"],
    ["sheet", "角色三视图", "角色设定集三视图，纯色干净背景，同一角色的正面、侧面与背面展示，比例与服饰细节一致"],
    ["manga", "黑白漫画", "日式黑白漫画插画，利落墨线，网点纸质感，高反差光影"],
    ["figurine", "3D 手办", "3D 潮玩手办渲染，柔和全局光照，细腻哑光材质"],
    ["cyber", "霓虹夜色", "电影感霓虹夜景，湿润街道的冷暖倒影，氛围纵深"],
] as const;

export const POSEWEAR_SHOTS = [
    ["auto", "自动构图", ""],
    ["closeup", "面部特写", "面部特写构图，聚焦五官与神态"],
    ["half", "半身", "半身肖像构图，腰部以上取景"],
    ["cowboy", "七分身", "七分身构图，大腿中部以上取景"],
    ["full", "全身", "全身构图，完整呈现头顶至鞋履"],
    ["lens85", "85mm 人像", "85mm 人像镜头透视，柔和浅景深"],
    ["lens35", "35mm 环境", "35mm 纪实广角镜头，兼顾人物与环境"],
    ["low", "低机位", "低机位仰拍视角，增强人物气场"],
    ["high", "高机位", "高机位俯拍视角，强化空间纵深"],
] as const;

export const POSEWEAR_RATIOS = ["auto", "1:1", "3:4", "2:3", "4:3", "16:9", "9:16"] as const;
export const POSEWEAR_SCALES = ["1k", "2k"] as const;

export function flattenSelections(selections: PosewearSelections) {
    return POSEWEAR_SLOT_ORDER.flatMap((slot) => selections[slot].map((selection) => ({ ...selection, slot })));
}

export function referenceUrls(selections: PosewearSelections) {
    return flattenSelections(selections).map(({ item, angle }) => posewearImage(item, angle, "original")).filter(Boolean);
}

function angleLabel(selection: PosewearSelection) {
    return selection.item.images[selection.angle]?.label || "";
}

function ref(selection: PosewearSelection, number: number) {
    const label = angleLabel(selection);
    return `图 ${number}${label ? `（${label}）` : ""}`;
}

function range(numbers: number[]) {
    if (!numbers.length) return "";
    if (numbers.length === 1) return `图 ${numbers[0]}`;
    return `图 ${numbers[0]}–${numbers[numbers.length - 1]}`;
}

export function buildPosewearPrompt(selections: PosewearSelections, options: {
    character: string;
    style: string;
    shot: string;
    extra?: string;
    negative?: string;
}) {
    const entries = flattenSelections(selections);
    const numbers = new Map<string, number>();
    entries.forEach((entry, index) => numbers.set(entry.item.key, index + 1));
    const pick = (slot: PosewearSlot) => entries.filter((entry) => entry.slot === slot);
    const refs = (list: { item: PosewearItem }[]) => range(list.map((entry) => numbers.get(entry.item.key)!).filter(Boolean));
    const char = POSEWEAR_CHARACTERS.find(([id]) => id === options.character) ?? POSEWEAR_CHARACTERS[0];
    const style = POSEWEAR_STYLES.find(([id]) => id === options.style) ?? POSEWEAR_STYLES[0];
    const shot = POSEWEAR_SHOTS.find(([id]) => id === options.shot) ?? POSEWEAR_SHOTS[0];
    const person = pick("person");
    const outfits = pick("outfit");
    const poses = pick("pose");
    const hair = pick("hair");
    const scenes = pick("scene");
    const others = pick("other");
    const lines = [entries.length ? "请根据参考图生成一张新的时尚造型图。" : "请生成一张时尚造型图。"];
    lines.push(person.length
        ? `人物：以${refs(person)} 中的人物为主体，保留面部、身份、肤色和身材比例，必须一眼认出是同一位成年人。${poses.length ? "面部只以人物参考为准，不要复制姿势参考图中的人物脸。" : ""}`
        : `人物：${char[2]}。${poses.length ? "面部使用上述人物设定，姿势参考只提供身体姿态和机位，不要照搬参考图中的脸。" : ""}`);
    if (outfits.length) {
        const details = outfits.map(({ item }) => item.description).filter(Boolean);
        lines.push(`服装：为人物换上${refs(outfits)} 中的整套服装，准确还原版型、颜色、面料、图案、叠穿与配饰，完全替换原有衣物${details.length ? `（${details.join("；")}）` : ""}。`);
    }
    if (poses.length) {
        const details = poses.map(({ item }) => item.description).filter(Boolean);
        const directions = poses.map((selection) => `图 ${numbers.get(selection.item.key)} 使用${angleLabel(selection) || "参考"}角度`).join("、");
        const fullPose = shot[0] === "auto" ? "完整展示参考姿势，不要裁切头部、手脚或身体；" : "";
        lines.push(`姿势与机位：严格使用${refs(poses)} 中的姿势和拍摄角度（${directions}），保持参考图的镜头方向、身体朝向和构图，${fullPose}不要改成正面肖像，即使画幅是方形也不要自动切成正面头像${details.length ? `。参考姿势：${details.join("；")}` : ""}。`);
    }
    if (hair.length) {
        const labels = hair.map((selection) => angleLabel(selection)).filter(Boolean).join("、");
        lines.push(`发型（必须替换）：最终发型必须严格采用${refs(hair)}${labels ? `（${labels}）` : ""}的长度、轮廓、卷度、刘海、分缝、质感和颜色；不要保留人物原图中的发型，也不要把原发型作为默认。发型参考的权重高于人物原图发型，只保留人物面部、身份和肤色。`);
    }
    if (scenes.length) {
        const details = scenes.map(({ item }) => item.description).filter(Boolean);
        const labels = scenes.map((selection) => angleLabel(selection)).filter(Boolean).join("、");
        lines.push(`场景：将人物放入${refs(scenes)} 的环境${labels ? `（${labels}机位）` : ""}，保留空间布局、背景、色调和光线${details.length ? `（${details.join("；")}）` : ""}。`);
    }
    for (const selection of others) {
        const { item } = selection;
        const role = POSEWEAR_LIBRARIES[item.library].label;
        lines.push(`${role}：参考 ${ref(selection, numbers.get(item.key)!)}${item.description ? `（${item.description}）` : ""}，自然融入画面。`);
    }
    lines.push(`画面：${style[2]}。${shot[2] ? `${shot[2]}。` : ""}成人比例，细节清晰，自然光影，不要文字、水印、边框或拼图。`);
    const extra = options.extra?.trim();
    if (extra) lines.push(`补充：${extra}`);
    const negative = options.negative?.trim();
    if (negative) lines.push(`避免：${negative}`);
    return lines.join("\n");
}
