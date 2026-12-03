import { useEffect, useMemo, useState, type ReactNode } from "react";
import { saveAs } from "file-saver";
import { Boxes, Check, LoaderCircle, Mountain, PersonStanding, Scissors, Shirt, Sparkles, UserRound } from "lucide-react";
import { nanoid } from "nanoid";
import { toast } from "sonner";

import type { PluginCanvas, PluginContext } from "@infinite-canvas/plugin-sdk";
import { canvasInsertAsset } from "@infinite-canvas/plugin-sdk/builtin";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { ModelPicker } from "@workbench/components/model-picker";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { computeMediaSize } from "@workbench/lib/media-size";
import { getPluginErrorMessage } from "@infinite-canvas/shared/plugins";
import { readImageBlob } from "@workbench/services/image-storage";
import { registerMediaAsset } from "@workbench/stores/use-asset-store";
import { useConfigStore, useEffectiveConfig } from "@workbench/stores/use-config-store";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { POSEWEAR_CATEGORIES, POSEWEAR_LIBRARIES, POSEWEAR_REPO, type PosewearCategoryId, type PosewearItem, type PosewearLibraryId, type PosewearSlot } from "./catalog";
import { buildPosewearPrompt, flattenSelections, POSEWEAR_CHARACTERS, POSEWEAR_RATIOS, POSEWEAR_SHOTS, POSEWEAR_SLOT_LIMIT, POSEWEAR_STYLES, referenceUrls, type PosewearSelections } from "./prompt";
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
    const [count, setCount] = useState("1");
    const [extra, setExtra] = useState("");
    const [negative, setNegative] = useState("");
    const [prompt, setPrompt] = useState("");
    const [promptDirty, setPromptDirty] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [results, setResults] = useState<PosewearResult[]>([]);
    const selectedEntries = useMemo(() => flattenSelections(selected), [selected]);
    const generatedPrompt = useMemo(() => buildPosewearPrompt(selected, { character, style, shot, extra, negative }), [selected, character, style, shot, extra, negative]);
    const model = config.imageModel || config.model;
    const counts = useMemo(() => Object.fromEntries(POSEWEAR_CATEGORIES.map((entry) => [entry.id, selected[entry.id].length])) as Record<PosewearCategoryId, number>, [selected]);
    const categoryEntry = POSEWEAR_CATEGORIES.find((entry) => entry.id === category) ?? POSEWEAR_CATEGORIES[0];

    useEffect(() => { if (!promptDirty) setPrompt(generatedPrompt); }, [generatedPrompt, promptDirty]);

    const place = (key: string) => setPositions((current) => {
        if (current[key]) return current;
        const index = Object.keys(current).length;
        return { ...current, [key]: { x: 32 + (index % 3) * 186, y: 32 + Math.floor(index / 3) * 236 } };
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
    const arrange = () => setPositions(Object.fromEntries(selectedEntries.map((entry, index) => [entry.item.key, { x: 32 + (index % 3) * 186, y: 32 + Math.floor(index / 3) * 236 }])));
    const openPicker = (next: PosewearCategoryId, library?: PosewearLibraryId) => {
        setCategory(next);
        setPickerLibrary(library || POSEWEAR_CATEGORIES.find((entry) => entry.id === next)!.libraries[0]);
        setPickerOpen(true);
    };

    const generate = async () => {
        if (busy || !prompt.trim()) return;
        setBusy(true);
        setError("");
        setResults([]);
        try {
            const response = await ctx.models.generateImage({ prompt: prompt.trim(), references: referenceUrls(selected), count: Math.max(1, Math.min(4, Number(count) || 1)), size: ratio === "auto" ? "auto" : computeMediaSize("1k", ratio), outputFormat: "png", model: model || undefined, signal: ctx.signal });
            const next: PosewearResult[] = [];
            for (const dataUrl of response.images) {
                ctx.signal.throwIfAborted();
                const blob = await (await fetch(dataUrl)).blob();
                const stored = await ctx.images.store(blob, ctx.signal);
                const title = `造型台 ${selectedEntries[0]?.item.title || "生成结果"}`.slice(0, 40);
                await registerMediaAsset({ kind: "image", title, source: "造型台", storageKey: stored.storageKey, url: stored.url, width: stored.width, height: stored.height, bytes: stored.bytes, mimeType: stored.mimeType, metadata: { prompt: prompt.trim(), model } }).catch((error) => console.error("[posewear] register asset", error));
                next.push({ id: nanoid(), title, ...stored });
            }
            setResults(next);
            if (next.length) toast.success("造型图已生成并加入资产", workbenchMessageOptions.success);
        } catch (cause) {
            if (!ctx.signal.aborted) {
                const message = cause instanceof Error ? cause.message : getPluginErrorMessage(cause);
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
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[190px_minmax(0,1fr)_348px] lg:overflow-hidden">
            <aside className="border-b p-2 lg:border-b-0 lg:border-r">
                <div className="flex gap-1 overflow-x-auto lg:flex-col">
                    {POSEWEAR_CATEGORIES.map((entry) => { const Icon = CATEGORY_ICONS[entry.id]; const active = entry.id === category; return <button key={entry.id} type="button" onClick={() => openPicker(entry.id)} className={cn("flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition", active ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground")}><Icon className="size-4" /><span>{entry.label}</span><span className="ml-auto text-[10px] opacity-50">{counts[entry.id] || ""}</span></button>; })}
                </div>
                <div className="mt-3 hidden border-t pt-3 lg:block">
                    <p className="mb-1.5 px-2.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{categoryEntry.label}素材库</p>
                    <div className="space-y-1">{categoryEntry.libraries.map((id) => <button key={id} type="button" onClick={() => openPicker(category, id)} className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs text-muted-foreground transition hover:bg-accent/60 hover:text-foreground"><span>{POSEWEAR_LIBRARIES[id].label}</span>{pickerLibrary === id && pickerOpen ? <Check className="size-3.5" /> : null}</button>)}</div>
                    <p className="mt-4 text-[11px] leading-5 text-muted-foreground">素材目录来自 <a href={POSEWEAR_REPO} target="_blank" rel="noreferrer" className="underline underline-offset-2">PoseWear</a>；图片版权归原作者。</p>
                </div>
            </aside>
            <section className="flex min-h-[520px] min-w-0 flex-col lg:min-h-0"><PosewearBoard selections={selected} positions={positions} setPositions={setPositions} onRemove={remove} onAngle={setAngle} onClear={clear} onArrange={arrange} results={results} canvas={canvas} onInsert={insert} onDownload={download} /></section>
            <aside className="flex flex-col border-t lg:min-h-0 lg:border-t-0 lg:border-l">
                <div className="space-y-4 p-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                    <div className="flex items-center justify-between"><h2 className="text-xs font-semibold">生成设置</h2><span className="text-[11px] text-muted-foreground">已选 {selectedEntries.length} 张参考</span></div>
                    {mode === "panel" ? <Setting label="模型"><ModelPicker config={config} value={model} capability="image" onChange={(value) => updateConfig("imageModel", value)} className="w-full" onMissingConfig={() => openConfigDialog(true)} /></Setting> : null}
                    <div className="grid grid-cols-2 gap-2">
                        <Setting label="人物预设"><select className={fieldClass} value={character} onChange={(event) => setCharacter(event.target.value as typeof character)}>{POSEWEAR_CHARACTERS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Setting>
                        <Setting label="画风"><select className={fieldClass} value={style} onChange={(event) => setStyle(event.target.value as typeof style)}>{POSEWEAR_STYLES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Setting>
                        <Setting label="景别"><select className={fieldClass} value={shot} onChange={(event) => setShot(event.target.value as typeof shot)}>{POSEWEAR_SHOTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Setting>
                        <Setting label="比例"><select className={fieldClass} value={ratio} onChange={(event) => setRatio(event.target.value as typeof ratio)}>{POSEWEAR_RATIOS.map((value) => <option key={value} value={value}>{value === "auto" ? "自动" : value}</option>)}</select></Setting>
                        <Setting label="张数"><select className={fieldClass} value={count} onChange={(event) => setCount(event.target.value)}>{[1, 2, 3, 4].map((value) => <option key={value} value={value}>{value} 张</option>)}</select></Setting>
                        <Setting label="补充要求"><input className={fieldClass} value={extra} onChange={(event) => setExtra(event.target.value)} placeholder="光影、情绪…" /></Setting>
                    </div>
                    <Setting label="避免"><input className={fieldClass} value={negative} onChange={(event) => setNegative(event.target.value)} placeholder="畸形手指、水印…" /></Setting>
                    <section className="space-y-2">
                        <div className="flex items-center justify-between"><h2 className="text-xs font-semibold">提示词</h2><button type="button" className="text-[11px] text-muted-foreground hover:text-foreground" onClick={() => { setPromptDirty(false); setPrompt(generatedPrompt); }}>重新生成</button></div>
                        <textarea value={prompt} onChange={(event) => { setPromptDirty(true); setPrompt(event.target.value); }} aria-label="造型提示词" rows={9} className="w-full resize-y rounded-lg border bg-transparent px-2.5 py-2 text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                    </section>
                </div>
                <div className="sticky bottom-0 z-10 shrink-0 border-t bg-background p-3 lg:static">
                    <Button type="button" className="w-full" disabled={busy || !prompt.trim()} onClick={() => void generate()}>{busy ? <LoaderCircle className="size-4 animate-spin" /> : <Sparkles className="size-4" />}{busy ? "正在生成…" : "生成造型图"}</Button>
                    {error ? <p className="mt-2 text-[11px] leading-5 text-destructive">{error}</p> : !canvas ? <p className="mt-2 text-[11px] leading-5 text-muted-foreground">生成结果会自动加入「我的资产」，可在画布资产面板插入画布。</p> : null}
                </div>
            </aside>
        </div>
        <PosewearPicker open={pickerOpen} category={category} initialLibrary={pickerLibrary} selected={selected} onPick={toggle} onClose={() => setPickerOpen(false)} />
    </div>;
}

const fieldClass = "h-8 w-full min-w-0 rounded-md border bg-transparent px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring";
function Setting({ label, children }: { label: string; children: ReactNode }) { return <label className="grid min-w-0 gap-1 text-[11px] text-muted-foreground"><span>{label}</span>{children}</label>; }
