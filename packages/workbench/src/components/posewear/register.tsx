import { lazy, Suspense } from "react";
import { Shirt } from "lucide-react";

import type { PluginCanvas, PluginContext, PluginPageProps } from "@infinite-canvas/plugin-sdk";
import { pages, panels } from "@infinite-canvas/plugin-sdk/builtin";
import { builtinPlugin } from "@workbench/lib/plugins/registry";

const LazyStudio = lazy(() => import("./studio").then((module) => ({ default: module.PosewearStudio })));
const fallback = <div className="flex h-full min-h-48 items-center justify-center text-sm text-muted-foreground">正在打开造型台…</div>;

function PosewearPage({ ctx }: PluginPageProps) {
    return <Suspense fallback={fallback}><LazyStudio ctx={ctx} mode="page" /></Suspense>;
}

function PosewearPanel({ ctx, canvas }: { ctx: PluginContext; canvas: PluginCanvas }) {
    return <Suspense fallback={fallback}><LazyStudio ctx={ctx} mode="panel" canvas={canvas} /></Suspense>;
}

let registered = false;

/** 同时注册独立页面与画布全屏面板；两者共用同一套素材选择和生成逻辑。 */
export function registerBuiltinPosewear() {
    if (registered) return;
    registered = true;
    builtinPlugin.extensions.contribute(pages, {
        id: "builtin:posewear",
        value: {
            id: "builtin:posewear",
            title: "造型",
            icon: <Shirt className="size-4" />,
            navigation: true,
            Content: PosewearPage,
        },
    });
    builtinPlugin.extensions.contribute(panels, {
        id: "builtin:posewear",
        value: {
            id: "builtin:posewear",
            title: "造型台",
            presentation: "workspace",
            Content: PosewearPanel,
        },
    });
}
