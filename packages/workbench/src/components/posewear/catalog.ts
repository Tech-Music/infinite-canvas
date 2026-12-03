/** 造型台素材目录。目录和哈希由上游站点实时解析，素材图仍从上游加载。 */
export const POSEWEAR_SITE = "https://posewear.pages.dev/";
export const POSEWEAR_REPO = "https://github.com/atuizz/posewear";

export type PosewearSlot = "person" | "outfit" | "pose" | "hair" | "scene" | "other";

export type PosewearLibraryId =
    | "pose" | "depth" | "costume" | "anime" | "portrait"
    | "expr" | "hair" | "dyn" | "scene" | "light" | "prop" | "furn";

export type PosewearCategoryId = PosewearSlot;

export type PosewearImage = { image: string; thumb: string; original: string; label: string };

export type PosewearItem = {
    key: string;
    library: PosewearLibraryId;
    slot: PosewearSlot;
    id: string;
    title: string;
    description: string;
    meta: string;
    images: PosewearImage[];
};

type RawAngle = { zh?: string; en?: string; t?: string; i?: string; m?: string; o?: string };
type RawItem = {
    id: string; no?: string; ti?: string; zh?: string; en?: string; ja?: string;
    cat?: string; catEn?: string; sec?: string; len?: string; st?: string;
    line?: string; lineEn?: string; light?: string; kw?: string;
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

function toItem(raw: RawItem, library: Library, host: string): PosewearItem | null {
    const images = itemImages(raw, host).filter((image) => image.image || image.thumb);
    if (!images.length) return null;
    return {
        key: `${library.id}:${raw.id}`,
        library: library.id,
        slot: library.slot,
        id: raw.id,
        title: raw.ti || (raw.no ? `${raw.no} · ${raw.cat || library.label}` : raw.zh || raw.en || raw.id),
        description: raw.zh || raw.en || raw.ti || "",
        meta: [raw.cat || raw.sec || raw.line, raw.light].filter(Boolean).join(" · "),
        images,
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
