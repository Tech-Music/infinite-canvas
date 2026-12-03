import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { saveAs } from "file-saver";
import {
    Boxes, Check, ExternalLink, Image as ImageIcon, Layers3, LoaderCircle,
    Mountain, PersonStanding, RefreshCw, Scissors, Search, Shirt, Sparkles,
    Trash2, UserRound, X,
} from "lucide-react";
import { nanoid } from "nanoid";
import { toast } from "sonner";

import type { PluginCanvas, PluginContext } from "@infinite-canvas/plugin-sdk";
import { canvasInsertAsset } from "@infinite-canvas/plugin-sdk/builtin";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { ImageThumbnail } from "@workbench/components/image-thumbnail";
import { ModelPicker } from "@workbench/components/model-picker";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { computeMediaSize } from "@workbench/lib/media-size";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { readImageBlob } from "@workbench/services/image-storage";
import { registerMediaAsset } from "@workbench/stores/use-asset-store";
import { useConfigStore, useEffectiveConfig } from "@workbench/stores/use-config-store";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import {
    POSEWEAR_CATEGORIES, POSEWEAR_LIBRARIES, POSEWEAR_REPO, loadPosewearCatalog,
    posewearImage, type PosewearCategoryId, type PosewearItem, type PosewearLibraryId, type PosewearSlot,
} from "./catalog";
import {
    buildPosewearPrompt, flattenSelections, POSEWEAR_CHARACTERS, POSEWEAR_RATIOS,
    POSEWEAR_SHOTS, POSEWEAR_SLOT_LABEL, POSEWEAR_SLOT_LIMIT, POSEWEAR_STYLES,
    referenceUrls, type PosewearSelections,
} from "./prompt";

const CATEGORY_ICONS = {
    person: UserRound, outfit: Shirt, pose: PersonStanding, hair: Scissors, scene: Mountain, other: Boxes,
} as const;

const EMPTY: PosewearSelections = { person: [], outfit: [], pose: [], hair: [], scene: [], other: [] };

type Result = { id: string; title: string; url: string; storageKey?: string; width: number; height: number; bytes: number; mimeType: string };

export function PosewearStudio({ ctx, mode, canvas }: { ctx: PluginContext; mode: "page" | "panel"; canvas?: PluginCanvas }) {
    const config = useEffectiveConfig();
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const [category, setCategory] = useState<PosewearCategoryId>("person");
    const [library, setLibrary] = useState<PosewearLibraryId>("portrait");
    const categoryEntry = POSEWEAR_CATEGORIES.find((entry) => entry.id === category) ?? POSEWEAR_CATEGORIES[0];
    const [keyword, setKeyword] = useState("");
    const deferredKeyword = useDeferredValue(keyword);
    const [limit, setLimit] = useState(36);
    const [selected, setSelected] = useState<PosewearSelections>(EMPTY);
    const [character, setCharacter] = useState<(typeof POSEWEAR_CHARACTERS)[number][0]>("asia");
    const [style, setStyle] = useState<(typeof POSEWEAR_STYLES)[number][0]>("photo");
    const [shot, setShot] = useState<(typeof POSEWEAR_SHOTS)[number][0]>("auto");
    const [ratio, setRatio] = useState<(typeof POSEWEAR_RATIOS)[number]>("1:1");
    const [count, setCount] = useState("1");
    const [extra, setExtra] = useState("");
    const [negative, setNegative] = useState("");
    const [prompt, setPrompt] = useState("");
    const [promptDirty, setPromptDirty] = useState(false);
    const [busy, setBusy] = useState(false);
    const [results, setResults] = useState<Result[]>([]);
    const catalog = useQuery({
        queryKey: ["posewear", "catalog", library],
        queryFn: () => loadPosewearCatalog(library),
        staleTime: 60 * 60 * 1000,
        retry: 1,
    });
    const selectedEntries = useMemo(() => flattenSelections(selected), [selected]);
    const numbers = useMemo(() => new Map(selectedEntries.map((entry, index) => [entry.item.key, index + 1])), [selectedEntries]);
    const generatedPrompt = useMemo(() => buildPosewearPrompt(selected, { character, style, shot, extra, negative }), [selected, character, style, shot, extra, negative]);
    const filtered = useMemo(() => {
        const query = deferredKeyword.trim().toLowerCase();
        const items = catalog.data ?? [];
        if (!query) return items;
        return items.filter((item) => [item.title, item.description, item.meta, item.id].some((value) => value.toLowerCase().includes(query)));
    }, [catalog.data, deferredKeyword]);
    const visible = filtered.slice(0, limit);
    const model = config.imageModel || config.model;

    useEffect(() => {
        if (!categoryEntry.libraries.includes(library)) setLibrary(categoryEntry.libraries[0]);
    }, [categoryEntry, library]);
    useEffect(() => {
        setLimit(36);
    }, [library, deferredKeyword]);
    useEffect(() => {
        if (!promptDirty) setPrompt(generatedPrompt);
    }, [generatedPrompt, promptDirty]);

    const toggle = (item: PosewearItem) => {
        setSelected((current) => {
            const list = current[item.slot];
            if (list.some((entry) => entry.item.key === item.key)) {
                return { ...current, [item.slot]: list.filter((entry) => entry.item.key !== item.key) };
            }
            if (item.slot === "person") return { ...current, person: [{ item, angle: 0 }] };
            const next = [...list, { item, angle: 0 }];
            return { ...current, [item.slot]: next.slice(-POSEWEAR_SLOT_LIMIT[item.slot]) };
        });
    };
    const setAngle = (slot: PosewearSlot, key: string, angle: number) => {
        setSelected((current) => ({ ...current, [slot]: current[slot].map((entry) => entry.item.key === key ? { ...entry, angle } : entry) }));
    };
    const remove = (slot: PosewearSlot, key: string) => {
        setSelected((current) => ({ ...current, [slot]: current[slot].filter((entry) => entry.item.key !== key) }));
    };
    const clear = () => setSelected(EMPTY);
    const selectCategory = (id: PosewearCategoryId) => { setCategory(id); setKeyword(""); };

    const generate = async () => {
        if (busy || !prompt.trim()) return;
        setBusy(true);
        setResults([]);
        try {
            const response = await ctx.models.generateImage({
                prompt: prompt.trim(),
                references: referenceUrls(selected),
                count: Math.max(1, Math.min(4, Number(count) || 1)),
                size: computeMediaSize("1k", ratio),
                outputFormat: "png",
                model: model || undefined,
                signal: ctx.signal,
            });
            const next: Result[] = [];
            for (const dataUrl of response.images) {
                ctx.signal.throwIfAborted();
                const blob = await (await fetch(dataUrl)).blob();
                const stored = await ctx.images.store(blob, ctx.signal);
                const title = `造型台 ${selectedEntries[0]?.item.title || "生成结果"}`.slice(0, 40);
                await registerMediaAsset({
                    kind: "image", title, source: "造型台",
                    storageKey: stored.storageKey, url: stored.url, width: stored.width, height: stored.height, bytes: stored.bytes, mimeType: stored.mimeType,
                    metadata: { prompt: prompt.trim(), model },
                }).catch((error) => console.error("[posewear] register asset", error));
                next.push({ id: nanoid(), title, ...stored });
            }
            setResults(next);
            if (next.length) toast.success("造型图已生成并加入资产", workbenchMessageOptions.success);
        } catch (error) {
            if (!ctx.signal.aborted) toast.error(error instanceof Error ? error.message : getPluginErrorMessage(error), workbenchMessageOptions.error);
        } finally {
            if (!ctx.signal.aborted) setBusy(false);
        }
    };

    const insert = async (result: Result) => {
        if (!canvas) return;
        try {
            const nodes = canvas.getSnapshot().nodes;
            const right = nodes.reduce((max, node) => Math.max(max, node.position.x + node.width), 0);
            await ctx.commands.execute(canvasInsertAsset, {
                asset: { kind: "image", title: result.title, url: result.url, storageKey: result.storageKey, width: result.width, height: result.height, bytes: result.bytes, mimeType: result.mimeType },
                position: { x: right + 80, y: 0 },
            }, { scope: ctx.scope });
            toast.success("已插入画布", workbenchMessageOptions.success);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : getPluginErrorMessage(error), workbenchMessageOptions.error);
        }
    };

    const download = async (result: Result) => {
        try {
            const blob = await readImageBlob(result.storageKey, result.url, { signal: ctx.signal });
            saveAs(blob, `posewear-${result.id.slice(0, 8)}.${result.mimeType.split("/")[1] || "png"}`);
        } catch {
            if (!ctx.signal.aborted) toast.error("图片暂时无法下载，请重试。", workbenchMessageOptions.error);
        }
    };

    return <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
        {mode === "page" ? <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
            <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                    <Sparkles className="size-4" />
                    <h1 className="truncate text-base font-semibold tracking-tight">造型台</h1>
                    <span className="hidden rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground sm:inline">人物 · 服装 · 姿势 · 发型 · 场景</span>
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">从参考素材中挑人、挑衣、挑姿势，组合成一张可直接生成的造型图。</p>
            </div>
            <div className="flex min-w-0 items-center gap-2">
                <ModelPicker config={config} value={model} capability="image" onChange={(value) => updateConfig("imageModel", value)} className="w-[min(220px,48vw)]" onMissingConfig={() => openConfigDialog(true)} />
            </div>
        </header> : null}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[176px_minmax(0,1fr)_348px] lg:overflow-hidden">
            <aside className="border-b p-2 lg:border-b-0 lg:border-r">
                <div className="flex gap-1 overflow-x-auto lg:flex-col">
                    {POSEWEAR_CATEGORIES.map((entry) => {
                        const Icon = CATEGORY_ICONS[entry.id];
                        const active = entry.id === category;
                        return <button key={entry.id} type="button" onClick={() => selectCategory(entry.id)}
                            className={cn("flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition", active ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground")}>
                            <Icon className="size-4" /><span>{entry.label}</span>
                        </button>;
                    })}
                </div>
                <div className="mt-3 hidden border-t pt-3 lg:block">
                    <p className="mb-1.5 px-2.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">素材库</p>
                    <div className="space-y-1">
                        {categoryEntry.libraries.map((id) => <button key={id} type="button" onClick={() => setLibrary(id)}
                            className={cn("flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition", id === library ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent/60")}>
                            <span>{POSEWEAR_LIBRARIES[id].label}</span>
                            {id === library ? <Check className="size-3.5" /> : null}
                        </button>)}
                    </div>
                    <p className="mt-4 text-[11px] leading-5 text-muted-foreground">素材目录来自 <a href={POSEWEAR_REPO} target="_blank" rel="noreferrer" className="underline underline-offset-2">PoseWear</a>；图片版权归原作者。</p>
                </div>
            </aside>
            <section className="flex min-h-[420px] min-w-0 flex-col lg:min-h-0">
                <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5">
                    <label className="relative flex min-w-40 flex-1 items-center">
                        <Search className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
                        <input value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder={`搜索${POSEWEAR_LIBRARIES[library].label}`} aria-label="搜索素材"
                            className="h-8 w-full rounded-lg border bg-transparent pl-7 pr-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    </label>
                    <div className="flex gap-1 overflow-x-auto lg:hidden">
                        {categoryEntry.libraries.map((id) => <button key={id} type="button" onClick={() => setLibrary(id)}
                            className={cn("shrink-0 rounded-full border px-2.5 py-1 text-[11px]", id === library ? "bg-foreground text-background" : "text-muted-foreground")}>{POSEWEAR_LIBRARIES[id].label}</button>)}
                    </div>
                    <span className="text-[11px] text-muted-foreground">{catalog.isPending ? "加载中" : `${filtered.length} 项`}</span>
                    <Button type="button" variant="ghost" size="icon-sm" onClick={() => void catalog.refetch()} aria-label="刷新素材目录" disabled={catalog.isFetching}><RefreshCw className={cn("size-3.5", catalog.isFetching && "animate-spin")} /></Button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-3">
                    {catalog.isError ? <div className="mx-auto max-w-md py-16 text-center text-sm text-muted-foreground">
                        <p>素材目录暂时无法加载。</p>
                        <p className="mt-2 text-xs">请检查网络或本地代理后重试；素材图仍从上游站点加载。</p>
                        <Button type="button" variant="outline" className="mt-4" onClick={() => void catalog.refetch()}>重新加载</Button>
                    </div> : catalog.isPending ? <div className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />正在读取素材目录…</div>
                        : visible.length ? <>
                            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 xl:grid-cols-5">
                                {visible.map((item) => <AssetCard key={item.key} item={item} index={numbers.get(item.key)} onToggle={() => toggle(item)} />)}
                            </div>
                            {visible.length < filtered.length ? <div className="flex justify-center py-4"><Button type="button" variant="outline" size="sm" onClick={() => setLimit((value) => value + 48)}>加载更多</Button></div> : null}
                        </> : <div className="py-20 text-center text-sm text-muted-foreground">没有匹配的素材。</div>}
                </div>
            </section>
            <aside className="flex flex-col border-t lg:min-h-0 lg:border-t-0 lg:border-l">
                <div className="space-y-4 p-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                    <section>
                        <div className="mb-2 flex items-center justify-between">
                            <h2 className="text-xs font-semibold">已选参考 <span className="font-normal text-muted-foreground">{selectedEntries.length}</span></h2>
                            {selectedEntries.length ? <button type="button" className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground" onClick={clear}><Trash2 className="size-3" />清空</button> : null}
                        </div>
                        {selectedEntries.length ? <div className="space-y-1.5">
                            {selectedEntries.map(({ item, angle, slot }) => <div key={item.key} className="flex items-start gap-2 rounded-lg border p-1.5">
                                <div className="relative size-12 shrink-0 overflow-hidden rounded-md bg-muted">
                                    <img src={posewearImage(item, angle, "thumb")} alt="" className="size-full object-cover" loading="lazy" />
                                    <span className="absolute left-0 top-0 grid size-4 place-items-center rounded-br bg-foreground text-[10px] text-background">{numbers.get(item.key)}</span>
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-start gap-1">
                                        <span className="min-w-0 flex-1 truncate text-[11px] font-medium">{POSEWEAR_SLOT_LABEL[slot]} · {item.title}</span>
                                        <button type="button" className="shrink-0 text-muted-foreground hover:text-foreground" onClick={() => remove(slot, item.key)} aria-label={`移除${item.title}`}><X className="size-3.5" /></button>
                                    </div>
                                    {item.images.length > 1 ? <div className="mt-1 flex flex-wrap gap-1">
                                        {item.images.map((image, index) => <button key={`${image.label}-${index}`} type="button" title={image.label} onClick={() => setAngle(slot, item.key, index)}
                                            className={cn("rounded border px-1.5 py-0.5 text-[10px]", index === angle ? "border-foreground bg-foreground text-background" : "text-muted-foreground")}>{image.label || index + 1}</button>)}
                                    </div> : null}
                                </div>
                            </div>)}
                        </div> : <p className="rounded-lg border border-dashed px-3 py-5 text-center text-[11px] leading-5 text-muted-foreground">从左侧素材库点选人物、服装、姿势、发型和场景。<br />人物最多 1 张，服装最多 3 张，姿势最多 2 张。</p>}
                    </section>
                    {results.length ? <section>
                        <h2 className="mb-2 text-xs font-semibold">生成结果</h2>
                        <div className="grid grid-cols-2 gap-2">
                            {results.map((result) => <div key={result.id} className="overflow-hidden rounded-lg border">
                                {result.storageKey ? <ImageThumbnail storageKey={result.storageKey} alt={result.title} className="aspect-square w-full object-cover" /> : <img src={result.url} alt={result.title} className="aspect-square w-full object-cover" />}
                                <div className="flex items-center gap-1 p-1">
                                    {canvas ? <Button type="button" size="sm" variant="outline" className="h-6 flex-1 px-1 text-[10px]" onClick={() => void insert(result)}>插入画布</Button> : null}
                                    <Button type="button" size="icon-sm" variant="ghost" className="size-6" onClick={() => void download(result)} aria-label="下载"><ExternalLink className="size-3" /></Button>
                                </div>
                            </div>)}
                        </div>
                    </section> : null}
                    <section className="space-y-2">
                        <h2 className="text-xs font-semibold">生成设置</h2>
                        {mode === "panel" ? <Setting label="模型"><ModelPicker config={config} value={model} capability="image" onChange={(value) => updateConfig("imageModel", value)} className="w-full" onMissingConfig={() => openConfigDialog(true)} /></Setting> : null}
                        <div className="grid grid-cols-2 gap-2">
                            <Setting label="人物预设"><select className={fieldClass} value={character} onChange={(event) => setCharacter(event.target.value as typeof character)}>{POSEWEAR_CHARACTERS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Setting>
                            <Setting label="画风"><select className={fieldClass} value={style} onChange={(event) => setStyle(event.target.value as typeof style)}>{POSEWEAR_STYLES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Setting>
                            <Setting label="景别"><select className={fieldClass} value={shot} onChange={(event) => setShot(event.target.value as typeof shot)}>{POSEWEAR_SHOTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Setting>
                            <Setting label="比例"><select className={fieldClass} value={ratio} onChange={(event) => setRatio(event.target.value as typeof ratio)}>{POSEWEAR_RATIOS.map((value) => <option key={value} value={value}>{value}</option>)}</select></Setting>
                            <Setting label="张数"><select className={fieldClass} value={count} onChange={(event) => setCount(event.target.value)}>{[1, 2, 3, 4].map((value) => <option key={value} value={value}>{value} 张</option>)}</select></Setting>
                            <Setting label="补充要求"><input className={fieldClass} value={extra} onChange={(event) => setExtra(event.target.value)} placeholder="光影、情绪…" /></Setting>
                        </div>
                        <Setting label="避免"><input className={fieldClass} value={negative} onChange={(event) => setNegative(event.target.value)} placeholder="畸形手指、水印…" /></Setting>
                    </section>
                    <section className="space-y-2">
                        <div className="flex items-center justify-between">
                            <h2 className="text-xs font-semibold">提示词</h2>
                            <button type="button" className="text-[11px] text-muted-foreground hover:text-foreground" onClick={() => { setPromptDirty(false); setPrompt(generatedPrompt); }}>重新生成</button>
                        </div>
                        <textarea value={prompt} onChange={(event) => { setPromptDirty(true); setPrompt(event.target.value); }} aria-label="造型提示词" rows={9}
                            className="w-full resize-y rounded-lg border bg-transparent px-2.5 py-2 text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    </section>
                </div>
                <div className="sticky bottom-0 z-10 shrink-0 border-t bg-background p-3 lg:static">
                    <Button type="button" className="w-full" disabled={busy || !prompt.trim()} onClick={() => void generate()}>
                        {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                        {busy ? "正在生成…" : "生成造型图"}
                    </Button>
                    {!canvas ? <p className="mt-2 text-[11px] leading-5 text-muted-foreground">生成结果会自动加入「我的资产」，可在画布资产面板插入画布。</p> : null}
                </div>
            </aside>
        </div>
    </div>;
}

const fieldClass = "h-8 w-full min-w-0 rounded-md border bg-transparent px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Setting({ label, children }: { label: string; children: ReactNode }) {
    return <label className="grid min-w-0 gap-1 text-[11px] text-muted-foreground"><span>{label}</span>{children}</label>;
}

function AssetCard({ item, index, onToggle }: { item: PosewearItem; index?: number; onToggle: () => void }) {
    const [failed, setFailed] = useState(false);
    return <button type="button" onClick={onToggle} aria-pressed={Boolean(index)}
        className={cn("group relative overflow-hidden rounded-xl border bg-muted/20 text-left transition hover:border-foreground/40 hover:shadow-sm", index && "border-foreground ring-2 ring-foreground/20")}>
        <div className="aspect-[4/5] overflow-hidden bg-muted/50">
            {failed ? <div className="grid size-full place-items-center text-muted-foreground"><ImageIcon className="size-6" /></div>
                : <img src={item.images[0].thumb} alt={item.title} loading="lazy" onError={() => setFailed(true)} className="size-full object-cover transition duration-300 group-hover:scale-[1.03]" />}
        </div>
        <div className="space-y-0.5 p-2">
            <div className="line-clamp-1 text-[11px] font-medium">{item.title}</div>
            <div className="line-clamp-1 text-[10px] text-muted-foreground">{item.meta || item.description}</div>
        </div>
        {index ? <span className="absolute left-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-foreground text-[10px] text-background shadow">{index}</span> : null}
        {index ? <span className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-background/90 text-foreground shadow"><Check className="size-3" /></span> : null}
    </button>;
}
