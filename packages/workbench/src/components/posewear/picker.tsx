import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Image as ImageIcon, LoaderCircle, Search, SlidersHorizontal } from "lucide-react";

import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { CanvasDialog } from "@workbench/components/canvas/canvas-dialog";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import {
    POSEWEAR_CATEGORIES, POSEWEAR_FILTERS, POSEWEAR_LIBRARIES, loadPosewearCatalog,
    posewearImage, type PosewearCategoryId, type PosewearItem, type PosewearLibraryId,
} from "./catalog";
import { flattenSelections, type PosewearSelections } from "./prompt";

type Props = {
    open: boolean;
    category: PosewearCategoryId;
    initialLibrary?: PosewearLibraryId;
    selected: PosewearSelections;
    onPick: (item: PosewearItem, angle: number) => void;
    onClose: () => void;
};

export function PosewearPicker({ open, category, initialLibrary, selected, onPick, onClose }: Props) {
    const categoryEntry = POSEWEAR_CATEGORIES.find((entry) => entry.id === category) ?? POSEWEAR_CATEGORIES[0];
    const [library, setLibrary] = useState<PosewearLibraryId>(initialLibrary || categoryEntry.libraries[0]);
    const [keyword, setKeyword] = useState("");
    const deferredKeyword = useDeferredValue(keyword);
    const [filters, setFilters] = useState<Record<string, string>>({});
    const [limit, setLimit] = useState(36);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const catalog = useQuery({
        queryKey: ["posewear", "catalog", library],
        queryFn: () => loadPosewearCatalog(library),
        staleTime: 60 * 60 * 1000,
        retry: 1,
    });
    const selectedMap = useMemo(() => new Map(flattenSelections(selected).map((entry, index) => [entry.item.key, { ...entry, number: index + 1 }])), [selected]);
    const items = catalog.data ?? [];
    const defs = POSEWEAR_FILTERS[library];
    const filterOptions = useMemo(() => Object.fromEntries(defs.map(({ key }) => {
        const counts = new Map<string, number>();
        for (const item of items) for (const value of item.filters[key] || []) counts.set(value, (counts.get(value) || 0) + 1);
        return [key, [...counts.entries()].sort((a, b) => b[1] - a[1])];
    })), [defs, items]);
    const filtered = useMemo(() => {
        const query = deferredKeyword.trim().toLowerCase();
        return items.filter((item) => {
            for (const [key, value] of Object.entries(filters)) if (value && !(item.filters[key] || []).includes(value)) return false;
            return !query || item.search.includes(query);
        });
    }, [items, filters, deferredKeyword]);
    const visible = filtered.slice(0, limit);

    useEffect(() => {
        setLibrary(initialLibrary || categoryEntry.libraries[0]);
        setKeyword("");
        setFilters({});
        setLimit(36);
        setFiltersOpen(false);
    }, [open, category, initialLibrary]);
    useEffect(() => {
        if (!categoryEntry.libraries.includes(library)) setLibrary(categoryEntry.libraries[0]);
    }, [categoryEntry, library]);
    useEffect(() => {
        setLimit(36);
    }, [library, deferredKeyword, filters]);

    const setFilter = (key: string, value: string) => setFilters((current) => ({ ...current, [key]: current[key] === value ? "" : value }));
    const activeFilters = Object.entries(filters).filter(([, value]) => value);

    return <CanvasDialog title={`选择${categoryEntry.label}素材`} open={open} width={1240} top onClose={onClose}>
        <div className="flex h-[min(740px,80dvh)] min-h-[500px] flex-col gap-4">
            <div className="flex flex-wrap items-center gap-1 border-b pb-2">
                {categoryEntry.libraries.map((id) => <button key={id} type="button" onClick={() => setLibrary(id)}
                    className={cn("rounded-full border px-4 py-2 text-sm transition", id === library ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>{POSEWEAR_LIBRARIES[id].label}</button>)}
                <span className="ml-auto text-xs text-muted-foreground">{catalog.isPending ? "加载中" : `${filtered.length} / ${items.length} 项`}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <label className="relative flex min-w-48 flex-1 items-center">
                    <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
                    <input value={keyword} onChange={(event) => setKeyword(event.target.value)} aria-label="搜索素材" placeholder={`搜索${POSEWEAR_LIBRARIES[library].label}`}
                        className="h-10 w-full rounded-xl border bg-transparent pl-8 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                </label>
                <Button type="button" variant={filtersOpen ? "secondary" : "outline"} className="h-10 rounded-xl px-4" onClick={() => setFiltersOpen((value) => !value)}>
                    <SlidersHorizontal className="size-4" />筛选{activeFilters.length ? ` ${activeFilters.length}` : ""}
                </Button>
                {activeFilters.length ? <button type="button" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => setFilters({})}>清除</button> : null}
            </div>
            {filtersOpen ? <div className="max-h-[220px] space-y-2 overflow-y-auto rounded-2xl border bg-muted/20 p-3">
            {defs.map(({ key, label }) => {
                const options = filterOptions[key] || [];
                if (options.length < 2 && !filters[key]) return null;
                return <div key={key} className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="w-10 shrink-0 text-xs text-muted-foreground">{label}</span>
                    <button type="button" onClick={() => setFilter(key, "")} aria-pressed={!filters[key]}
                        className={cn("rounded-full border px-3 py-1.5 text-xs", !filters[key] ? "border-foreground bg-foreground text-background" : "text-muted-foreground")}>全部</button>
                    {options.map(([value, count]) => <button key={value} type="button" onClick={() => setFilter(key, value)} aria-pressed={filters[key] === value}
                        className={cn("rounded-full border px-3 py-1.5 text-xs", filters[key] === value ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
                        {value}<span className="ml-1 opacity-50">{count}</span>
                    </button>)}
                </div>;
            })}
            </div> : null}
            <div className="min-h-0 flex-1 overflow-y-auto">
                {catalog.isError ? <div className="py-20 text-center text-sm text-muted-foreground">
                    <p>素材目录暂时无法加载。</p>
                    <p className="mt-2 text-xs">请检查网络或本地代理后重试。</p>
                    <Button type="button" variant="outline" className="mt-4" onClick={() => void catalog.refetch()}>重新加载</Button>
                </div> : catalog.isPending ? <div className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />正在读取素材目录…</div>
                    : visible.length ? <>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                            {visible.map((item) => <PickerCard key={item.key} item={item} selected={selectedMap.get(item.key)} filterAngle={filters.ang}
                                onPick={(angle) => onPick(item, angle)} />)}
                        </div>
                        {visible.length < filtered.length ? <div className="flex justify-center py-4"><Button type="button" variant="outline" size="sm" onClick={() => setLimit((value) => value + 48)}>加载更多</Button></div> : null}
                    </> : <div className="py-20 text-center text-sm text-muted-foreground">没有匹配的素材。</div>}
            </div>
            <div className="flex items-center justify-between border-t pt-3">
                <span className="text-sm text-muted-foreground">已选 {selectedMap.size} 件素材；可以继续切换素材库。</span>
                <Button type="button" onClick={onClose}>完成</Button>
            </div>
        </div>
    </CanvasDialog>;
}

function PickerCard({ item, selected, filterAngle, onPick }: { item: PosewearItem; selected?: { angle: number; number: number }; filterAngle?: string; onPick: (angle: number) => void }) {
    const filterIndex = filterAngle ? item.images.findIndex((image) => image.label === filterAngle) : -1;
    const angle = selected?.angle ?? (filterIndex >= 0 ? filterIndex : 0);
    const [failed, setFailed] = useState(false);
    const image = item.images[angle] ?? item.images[0];
    return <div className={cn("group overflow-hidden rounded-2xl border bg-card/80 shadow-sm transition", selected ? "border-foreground ring-2 ring-foreground/20" : "hover:border-foreground/40 hover:shadow-md")}>
        <button type="button" onClick={() => onPick(angle)} className="relative block w-full overflow-hidden bg-muted/50 text-left">
            <div className="aspect-[4/5]">
                {failed ? <div className="grid size-full place-items-center text-muted-foreground"><ImageIcon className="size-6" /></div>
                    : <img src={image.thumb} alt={item.title} loading="lazy" onError={() => setFailed(true)} className="size-full object-cover transition duration-300 group-hover:scale-[1.03]" />}
            </div>
            {selected ? <span className="absolute left-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-foreground text-[10px] text-background shadow">{selected.number}</span> : null}
            {selected ? <span className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-background/90 text-foreground shadow"><Check className="size-3" /></span> : null}
            <div className="px-3 py-2">
                <div className="line-clamp-1 text-[13px] font-medium">{item.title}</div>
            </div>
        </button>
        {item.images.length > 1 ? <div className="flex flex-nowrap gap-0.5 px-2.5 pb-2.5 pt-0.5">
            {item.images.map((image, index) => <button key={`${image.label}-${index}`} type="button" title={image.label} onClick={() => onPick(index)}
                className={cn("whitespace-nowrap rounded-md border px-1 py-0.5 text-[9px]", index === angle ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>{image.label.length > 2 ? image.label.slice(0, 2) : image.label || index + 1}</button>)}
        </div> : null}
    </div>;
}
