import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { Download, GripVertical, Plus, Trash2, X } from "lucide-react";

import type { PluginCanvas } from "@infinite-canvas/plugin-sdk";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { ImageThumbnail } from "@workbench/components/image-thumbnail";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { posewearImage } from "./catalog";
import { flattenSelections, POSEWEAR_SLOT_LABEL, type PosewearSelections, type PosewearSelection } from "./prompt";

export type PosewearResult = { id: string; title: string; url: string; storageKey?: string; width: number; height: number; bytes: number; mimeType: string };
type Position = { x: number; y: number };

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
    const drag = useRef<{ key: string; startX: number; startY: number; x: number; y: number } | null>(null);
    const position = (key: string, index: number) => positions[key] || { x: 32 + (index % 3) * 186, y: 32 + Math.floor(index / 3) * 236 };
    const resultTop = 32 + Math.max(1, Math.ceil(entries.length / 3)) * 236;
    const startDrag = (event: ReactPointerEvent, key: string, index: number) => {
        if ((event.target as HTMLElement).closest("button, input, select")) return;
        const current = position(key, index);
        drag.current = { key, startX: event.clientX, startY: event.clientY, x: current.x, y: current.y };
        event.currentTarget.setPointerCapture(event.pointerId);
    };
    const moveDrag = (event: ReactPointerEvent) => {
        const state = drag.current;
        if (!state) return;
        setPositions((current) => ({ ...current, [state.key]: { x: Math.max(0, state.x + event.clientX - state.startX), y: Math.max(0, state.y + event.clientY - state.startY) } }));
    };
    const endDrag = () => { drag.current = null; };

    return <div className="relative flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 items-center justify-between border-b px-3 py-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>造型画布</span>
                <span className="rounded-full border px-2 py-0.5 text-[10px]">{entries.length} 张参考</span>
                {results.length ? <span className="rounded-full border px-2 py-0.5 text-[10px]">{results.length} 张结果</span> : null}
            </div>
            <div className="flex items-center gap-1">
                <button type="button" className="rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground" onClick={onArrange}>整理</button>
                {entries.length || results.length ? <button type="button" className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground" onClick={onClear}><Trash2 className="size-3" />清空</button> : null}
            </div>
        </div>
        <div className="relative min-h-0 flex-1 overflow-auto" style={{ backgroundImage: "radial-gradient(circle, rgba(120,113,108,.22) 1px, transparent 1px)", backgroundSize: "22px 22px" }}>
            <div className="relative min-h-[680px] w-full">
                {!entries.length && !results.length ? <div className="absolute inset-0 flex items-center justify-center p-8">
                    <div className="max-w-sm text-center text-sm text-muted-foreground">
                        <Plus className="mx-auto mb-3 size-7 opacity-40" />
                        <p>从左侧选择人物、服装、姿势、发型和场景。</p>
                        <p className="mt-1 text-xs">选中的参考会以卡片出现在这里，可以拖动排列。</p>
                    </div>
                </div> : null}
                {entries.map((entry, index) => <ReferenceCard key={entry.item.key} entry={entry} number={numbers.get(entry.item.key)!} position={position(entry.item.key, index)}
                    onPointerDown={(event) => startDrag(event, entry.item.key, index)} onPointerMove={moveDrag} onPointerUp={endDrag}
                    onRemove={() => onRemove(entry.slot, entry.item.key)} onAngle={(angle) => onAngle(entry.slot, entry.item.key, angle)} />)}
                {results.map((result, index) => <ResultCard key={result.id} result={result} position={{ x: 32, y: resultTop + index * 300 }} canvas={canvas} onInsert={() => onInsert(result)} onDownload={() => onDownload(result)} />)}
            </div>
        </div>
    </div>;
}

function ReferenceCard({ entry, number, position, onPointerDown, onPointerMove, onPointerUp, onRemove, onAngle }: {
    entry: PosewearSelection & { slot: keyof PosewearSelections };
    number: number;
    position: Position;
    onPointerDown: (event: ReactPointerEvent) => void;
    onPointerMove: (event: ReactPointerEvent) => void;
    onPointerUp: () => void;
    onRemove: () => void;
    onAngle: (angle: number) => void;
}) {
    return <div className="absolute w-[168px] select-none overflow-hidden rounded-xl border bg-background shadow-[0_10px_30px_rgba(28,25,23,.10)]"
        style={{ left: position.x, top: position.y }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <div className="flex cursor-grab items-center gap-1 border-b px-2 py-1.5 active:cursor-grabbing">
            <GripVertical className="size-3 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-[10px] font-medium">{POSEWEAR_SLOT_LABEL[entry.slot]}</span>
            <span className="grid size-4 place-items-center rounded-full bg-foreground text-[9px] text-background">{number}</span>
            <button type="button" className="text-muted-foreground hover:text-foreground" onClick={onRemove} aria-label={`移除${entry.item.title}`}><X className="size-3" /></button>
        </div>
        <img src={posewearImage(entry.item, entry.angle, "thumb")} alt={entry.item.title} className="aspect-[4/5] w-full object-cover" draggable={false} />
        <div className="space-y-1 p-2">
            <div className="line-clamp-1 text-[10px] font-medium">{entry.item.title}</div>
            {entry.item.images.length > 1 ? <div className="flex flex-wrap gap-1">
                {entry.item.images.map((image, index) => <button key={`${image.label}-${index}`} type="button" title={image.label} onClick={() => onAngle(index)}
                    className={cn("rounded border px-1 py-0.5 text-[9px]", index === entry.angle ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>{image.label || index + 1}</button>)}
            </div> : null}
        </div>
    </div>;
}

function ResultCard({ result, position, canvas, onInsert, onDownload }: { result: PosewearResult; position: Position; canvas?: PluginCanvas; onInsert: () => void; onDownload: () => void }) {
    return <div className="absolute w-[250px] overflow-hidden rounded-xl border bg-background shadow-[0_12px_36px_rgba(28,25,23,.14)]" style={{ left: position.x, top: position.y }}>
        <div className="flex items-center justify-between border-b px-2.5 py-1.5">
            <span className="text-[10px] font-medium">生成结果</span>
            <span className="text-[9px] text-muted-foreground">{result.width} × {result.height}</span>
        </div>
        {result.storageKey ? <ImageThumbnail storageKey={result.storageKey} alt={result.title} className="aspect-square w-full object-cover" />
            : <img src={result.url} alt={result.title} className="aspect-square w-full object-cover" />}
        <div className="flex gap-1 p-2">
            {canvas ? <Button type="button" size="sm" className="h-7 flex-1 px-2 text-[11px]" onClick={onInsert}>插入画布</Button> : null}
            <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={onDownload}><Download className="size-3" />下载</Button>
        </div>
    </div>;
}
