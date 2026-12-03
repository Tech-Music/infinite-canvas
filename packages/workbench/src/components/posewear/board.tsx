import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Download, GripVertical, Maximize2, Plus, Sparkles, Trash2, X } from "lucide-react";

import type { PluginCanvas } from "@infinite-canvas/plugin-sdk";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { CanvasDialog } from "@workbench/components/canvas/canvas-dialog";
import { ImageThumbnail } from "@workbench/components/image-thumbnail";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { posewearImage } from "./catalog";
import { flattenSelections, POSEWEAR_SLOT_LABEL, type PosewearSelections, type PosewearSelection } from "./prompt";

export type PosewearResult = { id: string; title: string; url: string; storageKey?: string; width: number; height: number; bytes: number; mimeType: string };
type Position = { x: number; y: number };
type Drag = { kind: "card" | "output"; key?: string; startX: number; startY: number; x: number; y: number };

export function PosewearBoard({ selections, positions, setPositions, onRemove, onAngle, onClear, onArrange, results, canvas, onInsert, onDownload }: {
    selections: PosewearSelections;
    positions: Record<string, Position>;
    setPositions: (updater: (current: Record<string, Position>) => Record<string, Position>) => void;
    onRemove: (slot: keyof PosewearSelections, key: string) => void;
    onAngle: (slot: keyof PosewearSelections, key: string, angle: number) => void;
    onClear: () => void;
    onArrange: () => void;
    results: PosewearResult[];
    canvas?: PluginCanvas;
    onInsert: (result: PosewearResult) => void;
    onDownload: (result: PosewearResult) => void;
}) {
    const entries = flattenSelections(selections);
    const numbers = new Map(entries.map((entry, index) => [entry.item.key, index + 1]));
    const [output, setOutput] = useState<Position>({ x: 400, y: 150 });
    const [preview, setPreview] = useState<{ src: string; title: string } | null>(null);
    const drag = useRef<Drag | null>(null);
    const position = (key: string, index: number) => positions[key] || { x: 32 + (index % 2) * 186, y: 32 + Math.floor(index / 2) * 236 };
    const result = results[0];
    const start = (event: ReactPointerEvent, next: Drag) => {
        if ((event.target as HTMLElement).closest("button, input, select")) return;
        drag.current = next;
        event.currentTarget.setPointerCapture(event.pointerId);
    };
    const move = (event: ReactPointerEvent) => {
        const state = drag.current;
        if (!state) return;
        const x = Math.max(0, state.x + event.clientX - state.startX);
        const y = Math.max(0, state.y + event.clientY - state.startY);
        if (state.kind === "output") setOutput({ x, y });
        else if (state.key) setPositions((current) => ({ ...current, [state.key!]: { x, y } }));
    };
    const end = () => { drag.current = null; };

    return <div className="relative flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 items-center justify-between border-b px-3 py-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>造型画布</span>
                <span className="rounded-full border px-2 py-0.5 text-[10px]">{entries.length} 张参考 → 输出</span>
                {results.length ? <span className="rounded-full border px-2 py-0.5 text-[10px]">{results.length} 张结果</span> : null}
            </div>
            <div className="flex items-center gap-1">
                <button type="button" className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground" onClick={onArrange}>整理</button>
                {entries.length || results.length ? <button type="button" className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground" onClick={onClear}><Trash2 className="size-3" />清空</button> : null}
            </div>
        </div>
        <div className="relative min-h-0 flex-1 overflow-auto" style={{ backgroundImage: "radial-gradient(circle, rgba(120,113,108,.22) 1px, transparent 1px)", backgroundSize: "22px 22px" }}>
            <div className="relative min-h-[680px] w-full">
                {!entries.length && !result ? <div className="absolute inset-0 flex items-center justify-center p-8">
                    <div className="max-w-sm text-center text-sm text-muted-foreground">
                        <Plus className="mx-auto mb-3 size-7 opacity-40" />
                        <p>从左侧选择人物、服装、姿势、发型和场景。</p>
                        <p className="mt-1 text-xs">参考卡片会连接到右侧输出节点，可以拖动排列。</p>
                    </div>
                </div> : null}
                <svg className="pointer-events-none absolute inset-0 z-0 size-full overflow-visible" aria-hidden="true">
                    {entries.map((entry, index) => {
                        const point = position(entry.item.key, index);
                        const x1 = point.x + 176, y1 = point.y + 120, x2 = output.x, y2 = output.y + 120;
                        return <path key={entry.item.key} d={`M ${x1} ${y1} C ${x1 + 70} ${y1}, ${x2 - 70} ${y2}, ${x2} ${y2}`} fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".22" />;
                    })}
                </svg>
                {entries.map((entry, index) => <ReferenceCard key={entry.item.key} entry={entry} number={numbers.get(entry.item.key)!} position={position(entry.item.key, index)}
                    onPointerDown={(event) => start(event, { kind: "card", key: entry.item.key, startX: event.clientX, startY: event.clientY, ...position(entry.item.key, index) })}
                    onPointerMove={move} onPointerUp={end} onPreview={() => setPreview({ src: posewearImage(entry.item, entry.angle, "image"), title: entry.item.title })}
                    onRemove={() => onRemove(entry.slot, entry.item.key)} onAngle={(angle) => onAngle(entry.slot, entry.item.key, angle)} />)}
                <OutputCard result={result} results={results.length} position={output} canvas={canvas}
                    onPointerDown={(event) => start(event, { kind: "output", startX: event.clientX, startY: event.clientY, ...output })}
                    onPointerMove={move} onPointerUp={end} onPreview={result ? () => setPreview({ src: result.url, title: result.title }) : undefined}
                    onInsert={() => result && onInsert(result)} onDownload={() => result && onDownload(result)} />
            </div>
        </div>
        <CanvasDialog title={preview?.title || "预览"} open={Boolean(preview)} width={900} top onClose={() => setPreview(null)}>
            {preview ? <img src={preview.src} alt={preview.title} className="max-h-[72dvh] w-full rounded-lg object-contain" /> : null}
        </CanvasDialog>
    </div>;
}

function ReferenceCard({ entry, number, position, onPointerDown, onPointerMove, onPointerUp, onPreview, onRemove, onAngle }: {
    entry: PosewearSelection & { slot: keyof PosewearSelections };
    number: number;
    position: Position;
    onPointerDown: (event: ReactPointerEvent) => void;
    onPointerMove: (event: ReactPointerEvent) => void;
    onPointerUp: () => void;
    onPreview: () => void;
    onRemove: () => void;
    onAngle: (angle: number) => void;
}) {
    return <div className="absolute z-10 w-[176px] select-none overflow-hidden rounded-2xl border bg-background shadow-[0_12px_34px_rgba(28,25,23,.12)]"
        style={{ left: position.x, top: position.y }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <div className="flex cursor-grab items-center gap-1 border-b px-2.5 py-2 active:cursor-grabbing">
            <GripVertical className="size-3 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-[10px] font-medium">{POSEWEAR_SLOT_LABEL[entry.slot]}</span>
            <span className="grid size-4 place-items-center rounded-full bg-foreground text-[9px] text-background">{number}</span>
            <button type="button" className="text-muted-foreground hover:text-foreground" onClick={onRemove} aria-label={`移除${entry.item.title}`}><X className="size-3" /></button>
        </div>
        <button type="button" onClick={onPreview} className="group relative block w-full overflow-hidden bg-muted/40">
            <img src={posewearImage(entry.item, entry.angle, "thumb")} alt={entry.item.title} className="aspect-[4/5] w-full object-cover" draggable={false} />
            <span className="absolute inset-0 grid place-items-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100"><Maximize2 className="size-4" /></span>
        </button>
        <div className="space-y-1.5 p-2.5">
            <div className="line-clamp-1 text-[10px] font-medium">{entry.item.title}</div>
            {entry.item.images.length > 1 ? <div className="flex flex-nowrap gap-1 overflow-hidden">
                {entry.item.images.map((image, index) => <button key={`${image.label}-${index}`} type="button" title={image.label} onClick={() => onAngle(index)}
                    className={cn("whitespace-nowrap rounded-md border px-1 py-0.5 text-[9px]", index === entry.angle ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>{image.label || index + 1}</button>)}
            </div> : null}
        </div>
    </div>;
}

function OutputCard({ result, results, position, canvas, onPointerDown, onPointerMove, onPointerUp, onPreview, onInsert, onDownload }: {
    result?: PosewearResult;
    results: number;
    position: Position;
    canvas?: PluginCanvas;
    onPointerDown: (event: ReactPointerEvent) => void;
    onPointerMove: (event: ReactPointerEvent) => void;
    onPointerUp: () => void;
    onPreview?: () => void;
    onInsert: () => void;
    onDownload: () => void;
}) {
    return <div className="absolute z-10 w-[230px] overflow-hidden rounded-2xl border bg-background shadow-[0_16px_42px_rgba(28,25,23,.16)]"
        style={{ left: position.x, top: position.y }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <div className="flex cursor-grab items-center gap-2 border-b px-3 py-2 active:cursor-grabbing">
            <Sparkles className="size-3.5 text-muted-foreground" />
            <span className="flex-1 text-[11px] font-medium">输出预览</span>
            {results ? <span className="rounded-full border px-1.5 py-0.5 text-[9px] text-muted-foreground">{results} 张</span> : null}
        </div>
        {result ? <button type="button" onClick={onPreview} className="group relative block w-full overflow-hidden bg-muted/40">
            {result.storageKey ? <ImageThumbnail storageKey={result.storageKey} alt={result.title} className="w-full object-contain" />
                : <img src={result.url} alt={result.title} className="w-full object-contain" />}
            <span className="absolute inset-0 grid place-items-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100"><Maximize2 className="size-4" /></span>
        </button> : <div className="grid aspect-square place-items-center border-b border-dashed bg-muted/20 p-4 text-center">
            <div><Sparkles className="mx-auto mb-2 size-5 text-muted-foreground/60" /><p className="text-[11px] text-muted-foreground">生成后在这里预览</p></div>
        </div>}
        <div className="flex gap-1.5 p-2.5">
            {canvas ? <Button type="button" size="sm" className="h-7 flex-1 px-2 text-[11px]" disabled={!result} onClick={onInsert}>插入画布</Button> : null}
            <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" disabled={!result} onClick={onDownload}><Download className="size-3" />下载</Button>
        </div>
    </div>;
}
