import { useEffect, useMemo, useState, type ReactNode } from "react";
import { saveAs } from "file-saver";
import { Boxes, LoaderCircle, Mountain, PersonStanding, Plus, Scissors, Shirt, Sparkles, UserRound } from "lucide-react";
import { nanoid } from "nanoid";
import { toast } from "sonner";

import type { PluginCanvas, PluginContext } from "@infinite-canvas/plugin-sdk";
import { canvasInsertAsset } from "@infinite-canvas/plugin-sdk/builtin";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { ModelPicker } from "@workbench/components/model-picker";
import { CanvasDialog } from "@workbench/components/canvas/canvas-dialog";
import { ImageThumbnail } from "@workbench/components/image-thumbnail";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { computeMediaSize } from "@workbench/lib/media-size";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { readImageBlob } from "@workbench/services/image-storage";
import { network } from "@workbench/services/network/runtime";
import { registerMediaAsset, useAssetStore, type Asset } from "@workbench/stores/use-asset-store";
import { useConfigStore, useEffectiveConfig } from "@workbench/stores/use-config-store";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { POSEWEAR_CATEGORIES, POSEWEAR_REPO, posewearImage, type PosewearCategoryId, type PosewearItem, type PosewearLibraryId, type PosewearSlot } from "./catalog";
import { buildPosewearPrompt, flattenSelections, POSEWEAR_CHARACTERS, POSEWEAR_RATIOS, POSEWEAR_SCALES, POSEWEAR_SHOTS, POSEWEAR_SLOT_LIMIT, POSEWEAR_STYLES, referenceUrls, type PosewearSelections } from "./prompt";
import { PosewearBoard, type PosewearResult } from "./board";
import { PosewearPicker } from "./picker";

const CATEGORY_ICONS = { person: UserRound, outfit: Shirt, pose: PersonStanding, hair: Scissors, scene: Mountain, other: Boxes } as const;
const EMPTY: PosewearSelections = { person: [], outfit: [], pose: [], hair: [], scene: [], other: [] };

export function PosewearStudio({ ctx, mode, canvas }: { ctx: PluginContext; mode: "page" | "panel"; canvas?: PluginCanvas }) {
    const config = useEffectiveConfig();
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const [category, setCategory] = useState<PosewearCategoryId>("person");
    const [pickerLibrary, setPickerLibrary] = useState<PosewearLibraryId>("portrait");
    const [pickerOpen, setPickerOpen] = useState(false);
    const [selected, setSelected] = useState<PosewearSelections>(EMPTY);
    const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
    const [character, setCharacter] = useState<(typeof POSEWEAR_CHARACTERS)[number][0]>("asia");
    const [style, setStyle] = useState<(typeof POSEWEAR_STYLES)[number][0]>("photo");
    const [shot, setShot] = useState<(typeof POSEWEAR_SHOTS)[number][0]>("auto");
    const [ratio, setRatio] = useState<(typeof POSEWEAR_RATIOS)[number]>("auto");
    const [scale, setScale] = useState<(typeof POSEWEAR_SCALES)[number]>("2k");
    const [count, setCount] = useState("1");
    const [extra, setExtra] = useState("");
    const [negative, setNegative] = useState("");
    const [prompt, setPrompt] = useState("");
    const [promptDirty, setPromptDirty] = useState(false);
    const [busy, setBusy] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    const [error, setError] = useState("");
    const [results, setResults] = useState<PosewearResult[]>([]);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [historyPreview, setHistoryPreview] = useState<{ title: string; src?: string; storageKey?: string } | null>(null);
    const selectedEntries = useMemo(() => flattenSelections(selected), [selected]);
    const generatedPrompt = useMemo(() => buildPosewearPrompt(selected, { character, style, shot, extra, negative }), [selected, character, style, shot, extra, negative]);
    const model = config.imageModel || config.model;
    const progress = busy ? Math.min(94, 4 + Math.round(elapsed * 0.7)) : 0;
    const history = useAssetStore((state) => state.assets).filter((asset): asset is Extract<Asset, { kind: "image" }> => asset.kind === "image" && asset.source === "造型台").sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    useEffect(() => { if (!promptDirty) setPrompt(generatedPrompt); }, [generatedPrompt, promptDirty]);
    useEffect(() => {
        if (!busy) return;
        const started = Date.now();
        setElapsed(0);
        const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 500);
        return () => window.clearInterval(timer);
    }, [busy]);

    const place = (key: string) => setPositions((current) => {
        if (current[key]) return current;
        const index = Object.keys(current).length;
        return { ...current, [key]: { x: 32, y: 32 + index * 330 } };
    });
    const toggle = (item: PosewearItem, angle: number) => {
        place(item.key);
        setSelected((current) => {
            const list = current[item.slot];
            const existing = list.find((entry) => entry.item.key === item.key);
            if (existing) return existing.angle === angle
                ? { ...current, [item.slot]: list.filter((entry) => entry.item.key !== item.key) }
                : { ...current, [item.slot]: list.map((entry) => entry.item.key === item.key ? { ...entry, angle } : entry) };
            if (item.slot === "person") return { ...current, person: [{ item, angle }] };
            return { ...current, [item.slot]: [...list, { item, angle }].slice(-POSEWEAR_SLOT_LIMIT[item.slot]) };
        });
    };
    const setAngle = (slot: PosewearSlot, key: string, angle: number) => setSelected((current) => ({ ...current, [slot]: current[slot].map((entry) => entry.item.key === key ? { ...entry, angle } : entry) }));
    const remove = (slot: PosewearSlot, key: string) => setSelected((current) => ({ ...current, [slot]: current[slot].filter((entry) => entry.item.key !== key) }));
    const clear = () => { setSelected(EMPTY); setPositions({}); setResults([]); };
    const arrange = () => setPositions(Object.fromEntries(selectedEntries.map((entry, index) => [entry.item.key, { x: 32, y: 32 + index * 330 }])));
    const openPicker = (next: PosewearCategoryId, library?: PosewearLibraryId) => {
        setCategory(next);
        setPickerLibrary(library || POSEWEAR_CATEGORIES.find((entry) => entry.id === next)!.libraries[0]);
        setPickerOpen(true);
    };

    const generate = async () => {
        if (busy || !prompt.trim()) return;
        setBusy(true);
        setElapsed(0);
        setError("");
        setResults([]);
        try {
            const size = ratio === "auto" ? await autoSize(selected, scale, ctx.signal) : computeMediaSize(scale, ratio);
            const references = await Promise.all(referenceUrls(selected).map((url) => referenceDataUrl(url, ctx.signal)));
            const response = await ctx.models.generateImage({ prompt: prompt.trim(), references, count: Math.max(1, Math.min(4, Number(count) || 1)), size, outputFormat: "png", model: model || undefined, signal: ctx.signal });
            const next: PosewearResult[] = [];
            for (const dataUrl of response.images) {
                ctx.signal.throwIfAborted();
                const blob = await (await fetch(dataUrl)).blob();
                const stored = await ctx.images.store(blob, ctx.signal);
                const title = `造型台 ${selectedEntries[0]?.item.title || "生成结果"}`.slice(0, 40);
                await registerMediaAsset({ kind: "image", title, source: "造型台", storageKey: stored.storageKey, url: stored.url, width: stored.width, height: stored.height, bytes: stored.bytes, mimeType: stored.mimeType, metadata: { prompt: prompt.trim(), model, references: selectedEntries.map(({ item, angle }) => ({ title: item.title, thumb: posewearImage(item, angle, "thumb"), angle: item.images[angle]?.label || "" })) } }).catch((error) => console.error("[posewear] register asset", error));
                next.push({ id: nanoid(), title, ...stored });
            }
            setResults(next);
            if (next.length) toast.success("造型图已生成并加入资产", workbenchMessageOptions.success);
        } catch (cause) {
            if (!ctx.signal.aborted) {
                const message = getPluginErrorMessage(cause);
                setError(message);
                toast.error(message, workbenchMessageOptions.error);
            }
        } finally {
            if (!ctx.signal.aborted) setBusy(false);
        }
    };
    const insert = async (result: PosewearResult) => {
        if (!canvas) return;
        try {
            const nodes = canvas.getSnapshot().nodes;
            const right = nodes.reduce((max, node) => Math.max(max, node.position.x + node.width), 0);
            await ctx.commands.execute(canvasInsertAsset, { asset: { kind: "image", title: result.title, url: result.url, storageKey: result.storageKey, width: result.width, height: result.height, bytes: result.bytes, mimeType: result.mimeType }, position: { x: right + 80, y: 0 } }, { scope: ctx.scope });
            toast.success("已插入画布", workbenchMessageOptions.success);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : getPluginErrorMessage(error), workbenchMessageOptions.error);
        }
    };
    const download = async (result: PosewearResult) => {
        try {
            const blob = await readImageBlob(result.storageKey, result.url, { signal: ctx.signal });
            saveAs(blob, `posewear-${result.id.slice(0, 8)}.${result.mimeType.split("/")[1] || "png"}`);
        } catch { if (!ctx.signal.aborted) toast.error("图片暂时无法下载，请重试。", workbenchMessageOptions.error); }
    };

    return <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
        {mode === "page" ? <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
            <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><Sparkles className="size-4" /><h1 className="truncate text-base font-semibold tracking-tight">造型台</h1><span className="hidden rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground sm:inline">人物 · 服装 · 姿势 · 发型 · 场景</span></div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">从参考素材中挑人、挑衣、挑姿势，组合成一张可直接生成的造型图。</p>
            </div>
            <ModelPicker config={config} value={model} capability="image" onChange={(value) => updateConfig("imageModel", value)} className="w-[min(220px,48vw)]" onMissingConfig={() => openConfigDialog(true)} />
        </header> : null}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[210px_minmax(0,1fr)_360px] lg:overflow-hidden">
            <aside className="flex flex-col border-b p-2.5 lg:min-h-0 lg:overflow-y-auto lg:border-b-0 lg:border-r">
                <div className="grid flex-1 auto-rows-fr grid-cols-2 gap-2 lg:grid-cols-1">
                    {POSEWEAR_CATEGORIES.map((entry) => {
                        const Icon = CATEGORY_ICONS[entry.id];
                        const entries = selected[entry.id];
                        return <div key={entry.id} className={cn("rounded-2xl border bg-card/70 p-2.5 transition", category === entry.id && pickerOpen ? "border-foreground/30 shadow-sm" : "")}>
                            <div className="flex items-center gap-2 text-xs font-medium"><Icon className="size-4 text-muted-foreground" /><span>{entry.label}</span><span className="ml-auto text-[10px] text-muted-foreground">{entries.length}/{POSEWEAR_SLOT_LIMIT[entry.id]}</span></div>
                            <button type="button" onClick={() => openPicker(entry.id)} className="mt-2 flex h-8 w-full items-center justify-center gap-1 rounded-lg border border-dashed text-xs text-muted-foreground transition hover:border-foreground/40 hover:text-foreground"><Plus className="size-3.5" />{entries.length ? "更换" : "选择"}{entry.label}</button>
                            {entries.length ? <div className="mt-2 grid grid-cols-3 gap-1.5">
                                {entries.map((selection, index) => <button key={selection.item.key} type="button" onClick={() => openPicker(entry.id)} title={selection.item.title} className="relative aspect-square overflow-hidden rounded-lg border bg-muted">
                                    <img src={posewearImage(selection.item, selection.angle, "thumb")} alt={selection.item.title} className="size-full object-cover" />
                                    <span className="absolute left-0 top-0 grid size-4 place-items-center rounded-br bg-foreground text-[9px] text-background">{index + 1}</span>
                                </button>)}
                            </div> : null}
                        </div>;
                    })}
                </div>
                <p className="mt-3 text-[11px] leading-5 text-muted-foreground">素材目录来自 <a href={POSEWEAR_REPO} target="_blank" rel="noreferrer" className="underline underline-offset-2">PoseWear</a></p>
            </aside>
            <section className="flex min-h-[520px] min-w-0 flex-col lg:min-h-0"><PosewearBoard selections={selected} positions={positions} setPositions={setPositions} onRemove={remove} onAngle={setAngle} onClear={clear} onArrange={arrange} results={results} canvas={canvas} onInsert={insert} onDownload={download} /></section>
            <aside className="flex flex-col border-t lg:min-h-0 lg:border-t-0 lg:border-l">
                <div className="max-h-none shrink-0 space-y-3 overflow-y-auto border-b p-3 lg:max-h-[54%]">
                    <div className="flex items-center justify-between"><h2 className="text-xs font-semibold">生成设置</h2><div className="flex items-center gap-2"><span className="text-[11px] text-muted-foreground">已选 {selectedEntries.length} 张参考</span><button type="button" className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground transition hover:text-foreground" onClick={() => setHistoryOpen(true)}>历史 {history.length}</button></div></div>
                    {mode === "panel" ? <Setting label="模型"><ModelPicker config={config} value={model} capability="image" onChange={(value) => updateConfig("imageModel", value)} className="w-full" onMissingConfig={() => openConfigDialog(true)} /></Setting> : null}
                    <div className="grid grid-cols-2 gap-2">
                        <Setting label="人物预设"><select className={fieldClass} value={character} onChange={(event) => setCharacter(event.target.value as typeof character)}>{POSEWEAR_CHARACTERS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Setting>
                        <Setting label="画风"><select className={fieldClass} value={style} onChange={(event) => setStyle(event.target.value as typeof style)}>{POSEWEAR_STYLES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Setting>
                        <Setting label="景别"><select className={fieldClass} value={shot} onChange={(event) => setShot(event.target.value as typeof shot)}>{POSEWEAR_SHOTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Setting>
                        <Setting label="比例"><select className={fieldClass} value={ratio} onChange={(event) => setRatio(event.target.value as typeof ratio)}>{POSEWEAR_RATIOS.map((value) => <option key={value} value={value}>{value === "auto" ? "自动" : value}</option>)}</select></Setting>
                        <Setting label="画质"><select className={fieldClass} value={scale} onChange={(event) => setScale(event.target.value as typeof scale)}>{POSEWEAR_SCALES.map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}</select></Setting>
                        <Setting label="张数"><select className={fieldClass} value={count} onChange={(event) => setCount(event.target.value)}>{[1, 2, 3, 4].map((value) => <option key={value} value={value}>{value} 张</option>)}</select></Setting>
                        <Setting label="补充要求"><input className={fieldClass} value={extra} onChange={(event) => setExtra(event.target.value)} placeholder="光影、情绪…" /></Setting>
                    </div>
                    <Setting label="避免"><input className={fieldClass} value={negative} onChange={(event) => setNegative(event.target.value)} placeholder="畸形手指、水印…" /></Setting>
                </div>
                <div className="flex min-h-[210px] flex-1 flex-col gap-2 p-3">
                    <div className="flex items-center justify-between"><h2 className="text-xs font-semibold">提示词</h2><button type="button" className="text-[11px] text-muted-foreground hover:text-foreground" onClick={() => { setPromptDirty(false); setPrompt(generatedPrompt); }}>重新生成</button></div>
                    <textarea value={prompt} onChange={(event) => { setPromptDirty(true); setPrompt(event.target.value); }} aria-label="造型提示词" className="min-h-0 flex-1 resize-none rounded-xl border bg-transparent px-3 py-2.5 text-sm leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                </div>
                <div className="sticky bottom-0 z-10 shrink-0 border-t bg-background p-3 lg:static">
                    <Button type="button" className="w-full" disabled={busy || !prompt.trim()} onClick={() => void generate()}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Sparkles className="size-4" />}{busy ? `正在生成 · ${elapsed}s · ${progress}%` : "生成造型图"}</Button>
                    {busy ? <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-foreground/60 transition-[width] duration-500" style={{ width: `${progress}%` }} /></div> : null}
                    {error ? <p className="mt-2 text-[11px] leading-5 text-destructive">{error}</p> : !canvas ? <p className="mt-2 text-[11px] leading-5 text-muted-foreground">生成结果会自动加入「我的资产」，可在画布资产面板插入画布。</p> : null}
                </div>
            </aside>
        </div>
        <PosewearPicker open={pickerOpen} category={category} initialLibrary={pickerLibrary} selected={selected} onPick={toggle} onClose={() => setPickerOpen(false)} />
        <CanvasDialog title="生成历史" open={historyOpen} width={980} top onClose={() => setHistoryOpen(false)}>
            {history.length ? <div className="grid max-h-[70dvh] grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-3 lg:grid-cols-4">
                {history.map((asset) => <div key={asset.id} className="overflow-hidden rounded-xl border bg-card">
                    <button type="button" className="block w-full overflow-hidden bg-muted/30" onClick={() => setHistoryPreview({ title: asset.title, src: asset.data.storageKey ? undefined : asset.data.dataUrl, storageKey: asset.data.storageKey })}>
                        {asset.data.storageKey ? <ImageThumbnail storageKey={asset.data.storageKey} alt={asset.title} className="aspect-square w-full object-cover" /> : <img src={asset.data.dataUrl} alt={asset.title} className="aspect-square w-full object-cover" />}
                    </button>
                    <div className="space-y-1.5 p-2">
                        <div className="line-clamp-1 text-[11px] font-medium">{asset.title}</div>
                        {(() => { const meta = asset.metadata as { prompt?: string; references?: { title: string; thumb: string }[] } | undefined; return meta ? <><p className="line-clamp-2 text-[10px] leading-4 text-muted-foreground">{meta.prompt}</p>{meta.references?.length ? <div className="flex gap-1">{meta.references.slice(0, 6).map((reference) => <img key={`${reference.title}-${reference.thumb}`} src={reference.thumb} alt={reference.title} title={reference.title} className="size-7 rounded border object-cover" />)}</div> : null}</> : null; })()}
                        <div className="text-[10px] text-muted-foreground">{new Date(asset.createdAt).toLocaleString("zh-CN")}</div>
                        <div className="flex gap-1">
                            {canvas ? <Button type="button" size="xs" className="flex-1" onClick={() => void insert({ id: asset.id, title: asset.title, url: asset.data.dataUrl || "", storageKey: asset.data.storageKey, width: asset.data.width, height: asset.data.height, bytes: asset.data.bytes, mimeType: asset.data.mimeType })}>插入画布</Button> : null}
                            <Button type="button" size="xs" variant="outline" onClick={() => void download({ id: asset.id, title: asset.title, url: asset.data.dataUrl || "", storageKey: asset.data.storageKey, width: asset.data.width, height: asset.data.height, bytes: asset.data.bytes, mimeType: asset.data.mimeType })}>下载</Button>
                        </div>
                    </div>
                </div>)}
            </div> : <div className="py-16 text-center text-sm text-muted-foreground">还没有生成记录。生成结果会自动保存在这里。</div>}
        </CanvasDialog>
        <CanvasDialog title={historyPreview?.title || "预览"} open={Boolean(historyPreview)} width={900} top onClose={() => setHistoryPreview(null)}>
            {historyPreview?.storageKey ? <ImageThumbnail storageKey={historyPreview.storageKey} alt={historyPreview.title} fit="contain" className="max-h-[72dvh] w-full" /> : historyPreview?.src ? <img src={historyPreview.src} alt={historyPreview.title} className="max-h-[72dvh] w-full rounded-lg object-contain" /> : null}
        </CanvasDialog>
    </div>;
}

async function referenceDataUrl(url: string, signal: AbortSignal) {
    try {
        const response = await fetch(network.url(url), { signal });
        if (!response.ok) throw new Error("reference");
        const blob = await response.blob();
        if (!blob.type.startsWith("image/")) throw new Error("reference");
        return await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error || new Error("参考图读取失败"));
            reader.readAsDataURL(blob);
        });
    } catch {
        signal.throwIfAborted();
        return url;
    }
}

const fieldClass = "h-8 w-full min-w-0 rounded-md border bg-transparent px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring";
function Setting({ label, children }: { label: string; children: ReactNode }) { return <label className="grid min-w-0 gap-1 text-[11px] text-muted-foreground"><span>{label}</span>{children}</label>; }

async function autoSize(selections: PosewearSelections, scale: (typeof POSEWEAR_SCALES)[number], signal: AbortSignal) {
    const source = selections.pose[0] || selections.person[0] || selections.outfit[0] || selections.other[0];
    if (!source) return "auto";
    const dimensions = await imageDimensions(posewearImage(source.item, source.angle, "image"), signal);
    if (!dimensions) return selections.pose.length ? computeMediaSize(scale, "3:4") : "auto";
    const target = dimensions.width / dimensions.height;
    const ratio = POSEWEAR_RATIOS.filter((value) => value !== "auto").reduce((best, value) => {
        const [width, height] = value.split(":").map(Number);
        const [bestWidth, bestHeight] = best.split(":").map(Number);
        return Math.abs(width / height - target) < Math.abs(bestWidth / bestHeight - target) ? value : best;
    }, "1:1");
    return computeMediaSize(scale, ratio);
}

function imageDimensions(url: string, signal: AbortSignal) {
    return new Promise<{ width: number; height: number } | null>((resolve) => {
        const image = new Image();
        const finish = (value: { width: number; height: number } | null) => {
            window.clearTimeout(timer);
            signal.removeEventListener("abort", abort);
            image.onload = null;
            image.onerror = null;
            resolve(value);
        };
        const abort = () => finish(null);
        const timer = window.setTimeout(() => finish(null), 3000);
        image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0 ? { width: image.naturalWidth, height: image.naturalHeight } : null);
        image.onerror = () => finish(null);
        signal.addEventListener("abort", abort, { once: true });
        image.src = url;
    });
}
