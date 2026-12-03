import { lazy, Suspense } from "react";
import { createBrowserRouter, Outlet } from "react-router-dom";

import { AnalyticsTracker } from "@/components/layout/analytics-tracker";
import UserLayout from "@infinite-canvas/workbench/layouts/user-layout";

const PluginPageView = lazy(() => import("@infinite-canvas/workbench/components/plugins/plugin-contributions").then((module) => ({ default: module.PluginPageView })));
const AssetsPage = lazy(() => import("@infinite-canvas/workbench/pages/assets"));
const CanvasPage = lazy(() => import("@infinite-canvas/workbench/pages/canvas"));
const CanvasProjectPage = lazy(() => import("@infinite-canvas/workbench/pages/canvas/project"));
const CreatePage = lazy(() => import("@infinite-canvas/workbench/pages/create"));
const CreateHistoryPage = lazy(() => import("@infinite-canvas/workbench/pages/create/history"));
const HomePage = lazy(() => import("@infinite-canvas/workbench/pages/home"));
const NotFound = lazy(() => import("@infinite-canvas/workbench/pages/not-found"));
const PromptsPage = lazy(() => import("@infinite-canvas/workbench/pages/prompts"));

const pageFallback = <div className="flex h-full min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground">加载中…</div>;

export const router = createBrowserRouter([
    {
        element: (
            <UserLayout>
                <AnalyticsTracker />
                <Suspense fallback={pageFallback}>
                    <Outlet />
                </Suspense>
            </UserLayout>
        ),
        children: [
            { path: "/extensions/:pageId", element: <PluginPageView /> },
            { path: "/", element: <HomePage /> },
            { path: "/create/history", element: <CreateHistoryPage /> },
            { path: "/create", element: <CreatePage /> },
            { path: "/assets", element: <AssetsPage /> },
            { path: "/prompts", element: <PromptsPage /> },
            { path: "/canvas", element: <CanvasPage /> },
            { path: "/canvas/:id", element: <CanvasProjectPage /> },
            { path: "*", element: <NotFound /> },
        ],
    },
]);
