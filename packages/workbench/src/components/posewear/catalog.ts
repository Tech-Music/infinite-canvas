/** 造型台素材目录。目录和哈希由上游站点实时解析，素材图仍从上游加载。 */
export const POSEWEAR_SITE = "https://posewear.pages.dev/";
export const POSEWEAR_REPO = "https://github.com/atuizz/posewear";

export type PosewearSlot = "person" | "outfit" | "pose" | "hair" | "scene" | "other";

export type PosewearLibraryId =
    | "pose" | "depth" | "costume" | "anime" | "portrait"
    | "expr" | "hair" | "dyn" | "scene" | "light" | "prop" | "furn";

export type PosewearCategoryId = PosewearSlot;

export type PosewearImage = { image: string; thumb: string; original: string; label: string };

export type PosewearFilterKey = "line" | "cat" | "ang" | "col" | "item" | "sec" | "len" | "st" | "emo" | "int" | "era";
export type PosewearFilter = { key: PosewearFilterKey; label: string };

export type PosewearItem = {
    key: string;
    library: PosewearLibraryId;
    slot: PosewearSlot;
    id: string;
    title: string;
    description: string;
    meta: string;
    images: PosewearImage[];
    filters: Record<string, string[]>;
    search: string;
};

type RawAngle = { zh?: string; en?: string; t?: string; i?: string; m?: string; o?: string };
type RawItem = {
    id: string; no?: string; ti?: string; zh?: string; en?: string; ja?: string;
    cat?: string; catEn?: string; sec?: string; len?: string; st?: string;
    line?: string; lineEn?: string; light?: string; kw?: string;
    era?: string; emo?: string; int?: string; setting?: string; dims?: string; gender?: string;
    angles?: RawAngle[]; t?: string; i?: string; m?: string; o?: string;
};

type Library = { id: PosewearLibraryId; file: string; label: string; slot: PosewearSlot };

const LIBRARY_LIST: Library[] = [
    { id: "portrait", file: "portraits", label: "人像", slot: "person" },
    { id: "costume", file: "costumes", label: "服装", slot: "outfit" },
    { id: "anime", file: "anime", label: "动画服装", slot: "outfit" },
    { id: "dyn", file: "dynasties", label: "历代服饰", slot: "outfit" },
    { id: "pose", file: "poses", label: "姿势", slot: "pose" },
    { id: "depth", file: "depths", label: "深度姿势", slot: "pose" },
    { id: "hair", file: "hair", label: "发型", slot: "hair" },
    { id: "scene", file: "scenes", label: "场景", slot: "scene" },
    { id: "expr", file: "expressions", label: "表情", slot: "other" },
    { id: "light", file: "lights", label: "光影", slot: "other" },
    { id: "prop", file: "props", label: "道具", slot: "other" },
    { id: "furn", file: "furniture", label: "家具", slot: "other" },
];

export const POSEWEAR_LIBRARIES = Object.fromEntries(LIBRARY_LIST.map((item) => [item.id, item])) as Record<PosewearLibraryId, Library>;

export const POSEWEAR_FILTERS: Record<PosewearLibraryId, PosewearFilter[]> = {
    pose: [{ key: "line", label: "系列" }, { key: "cat", label: "分类" }, { key: "ang", label: "角度" }],
    depth: [{ key: "line", label: "系列" }, { key: "cat", label: "分类" }, { key: "ang", label: "角度" }],
    costume: [{ key: "cat", label: "分类" }, { key: "col", label: "颜色" }, { key: "item", label: "单品" }],
    anime: [{ key: "cat", label: "分类" }, { key: "col", label: "颜色" }, { key: "item", label: "单品" }],
    portrait: [{ key: "sec", label: "类型" }, { key: "len", label: "发长" }, { key: "st", label: "发型" }],
    expr: [{ key: "emo", label: "情绪" }, { key: "int", label: "强度" }],
    hair: [{ key: "cat", label: "分类" }],
    dyn: [{ key: "era", label: "朝代" }, { key: "ang", label: "角度" }],
    scene: [{ key: "cat", label: "分类" }, { key: "ang", label: "机位" }],
    light: [{ key: "cat", label: "分类" }, { key: "ang", label: "机位" }],
    prop: [{ key: "cat", label: "分类" }, { key: "ang", label: "视角" }],
    furn: [{ key: "cat", label: "分类" }, { key: "ang", label: "视角" }],
};

const COLOR_LABELS: Record<string, string> = {
    black: "黑", white: "白", red: "红", pink: "粉", blue: "蓝", navy: "藏青",
    brown: "棕", beige: "米", ivory: "象牙白", grey: "灰", gray: "灰", green: "绿",
    yellow: "黄", purple: "紫", gold: "金", silver: "银", khaki: "卡其",
    burgundy: "酒红", orange: "橙", cream: "奶油", mint: "薄荷", lavender: "薰衣草", olive: "橄榄",
};
const ITEM_LABELS: Record<string, string> = {
    dress: "连衣裙", skirt: "半身裙", shorts: "短裤", trousers: "长裤", jeans: "牛仔裤",
    coat: "大衣", jacket: "夹克", cardigan: "开衫", blouse: "衬衫", sweater: "毛衣",
    camisole: "吊带", bra: "文胸", swimsuit: "泳衣", boots: "靴子", "high heels": "高跟鞋",
    sneakers: "运动鞋", sandals: "凉鞋", tights: "连裤袜", stockings: "长筒袜",
};

export const POSEWEAR_CATEGORIES: { id: PosewearCategoryId; label: string; libraries: PosewearLibraryId[] }[] = [
    { id: "person", label: "人物", libraries: ["portrait"] },
    { id: "outfit", label: "服装", libraries: ["costume", "anime", "dyn"] },
    { id: "pose", label: "姿势", libraries: ["pose", "depth"] },
    { id: "hair", label: "发型", libraries: ["hair"] },
    { id: "scene", label: "场景", libraries: ["scene"] },
    { id: "other", label: "其他", libraries: ["expr", "light", "prop", "furn"] },
];

type Manifest = { site: string; assetHost: string; files: Record<string, string> };
let manifestPromise: Promise<Manifest> | undefined;

async function fetchText(url: string) {
    try {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.text();
    } catch (error) {
        // 本地服务可通过同源代理读取目录；纯 Web 没有该接口时仍以直连结果为准。
        try {
            const response = await fetch(`/api/network?url=${encodeURIComponent(url)}`);
            if (response.ok) return await response.text();
        } catch {
            // 保留原始错误。
        }
        throw error;
    }
}

function fileNameMap(script: string) {
    const files: Record<string, string> = {};
    for (const match of script.matchAll(/([a-z]+)\.([a-f0-9]{8,})\.json/g)) files[match[1]] = `assets/${match[0]}`;
    return files;
}

export function loadPosewearManifest() {
    manifestPromise ??= (async () => {
        const html = await fetchText(POSEWEAR_SITE);
        const scriptPath = html.match(/<script\b[^>]*\bsrc="([^"]*app\.[a-f0-9]+\.js)"/i)?.[1]
            ?? html.match(/<script\b[^>]*\bsrc="([^"]*app\.js)"/i)?.[1];
        if (!scriptPath) throw new Error("没有找到 PoseWear 素材目录入口");
        const script = await fetchText(new URL(scriptPath, POSEWEAR_SITE).href);
        const assetHost = script.match(/\bconst AH=['"]([^'"]*)['"]/)?.[1] || POSEWEAR_SITE;
        return { site: POSEWEAR_SITE, assetHost: new URL(assetHost, POSEWEAR_SITE).href, files: fileNameMap(script) };
    })().catch((error) => {
        manifestPromise = undefined;
        throw error;
    });
    return manifestPromise;
}

function assetUrl(path: string | undefined, host: string) {
    if (!path) return "";
    try {
        const url = new URL(path, host);
        return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
    } catch {
        return "";
    }
}

function itemImages(raw: RawItem, host: string): PosewearImage[] {
    const angles = raw.angles?.length ? raw.angles : [raw];
    return angles.map((angle) => ({
        image: assetUrl(angle.i || angle.m || angle.t, host),
        thumb: assetUrl(angle.t || angle.m || angle.i, host),
        original: assetUrl(angle.o || angle.i || angle.m || angle.t, host),
        label: angle.zh || angle.en || "",
    }));
}

function filterValues(raw: RawItem, images: PosewearImage[]) {
    const values: Record<string, string[]> = {};
    const add = (key: string, value: string | undefined) => {
        if (!value) return;
        (values[key] ||= []).push(value);
    };
    add("line", raw.line);
    add("cat", raw.cat);
    add("sec", raw.sec);
    add("len", raw.len);
    add("st", raw.st);
    add("emo", raw.emo);
    add("int", raw.int);
    add("era", raw.era);
    values.ang = [...new Set(images.map((image) => image.label).filter(Boolean))];
    const keywords = ` ${String(raw.kw || "").toLowerCase()} `;
    values.col = Object.entries(COLOR_LABELS).filter(([word]) => keywords.includes(` ${word} `)).map(([, label]) => label);
    const description = ` ${String(raw.en || "").toLowerCase().replace(/,/g, " ")} `;
    values.item = Object.entries(ITEM_LABELS).filter(([word]) => description.includes(` ${word} `)).map(([, label]) => label);
    return values;
}

function toItem(raw: RawItem, library: Library, host: string): PosewearItem | null {
    const images = itemImages(raw, host).filter((image) => image.image || image.thumb);
    if (!images.length) return null;
    const filters = filterValues(raw, images);
    const title = raw.ti || (raw.no ? `${raw.no} · ${raw.cat || library.label}` : raw.zh || raw.en || raw.id);
    const description = raw.zh || raw.en || raw.ti || "";
    const search = [raw.id, raw.no, title, description, raw.en, raw.ja, raw.kw, raw.cat, raw.line, raw.sec, raw.len, raw.st, raw.emo, raw.era, ...Object.values(filters).flat()].filter(Boolean).join(" ").toLowerCase();
    return {
        key: `${library.id}:${raw.id}`,
        library: library.id,
        slot: library.slot,
        id: raw.id,
        title,
        description,
        meta: [raw.cat || raw.sec || raw.line, raw.light].filter(Boolean).join(" · "),
        images,
        filters,
        search,
    };
}

export async function loadPosewearCatalog(libraryId: PosewearLibraryId): Promise<PosewearItem[]> {
    const manifest = await loadPosewearManifest();
    const library = POSEWEAR_LIBRARIES[libraryId];
    const file = manifest.files[library.file];
    if (!file) throw new Error(`上游缺少 ${library.label} 目录`);
    const payload = JSON.parse(await fetchText(new URL(file, manifest.site).href)) as RawItem[] | { items?: RawItem[] };
    const items = Array.isArray(payload) ? payload : payload.items || [];
    return items.map((raw) => toItem(raw, library, manifest.assetHost)).filter((item): item is PosewearItem => item !== null);
}

export function posewearImage(item: PosewearItem, angle: number, kind: "image" | "thumb" | "original") {
    const selected = item.images[Math.max(0, Math.min(item.images.length - 1, angle))] ?? item.images[0];
    return selected?.[kind] || selected?.image || "";
}
