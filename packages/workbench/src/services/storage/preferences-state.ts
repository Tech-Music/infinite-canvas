import type { StateStorage } from "zustand/middleware";
import { storage } from "./runtime";

const pending = new Map<string, Promise<void>>();

/** 同一 key 的异步写入按顺序落盘，避免快速编辑时后写先到。 */
function enqueue(name: string, action: () => Promise<void>) {
    const next = (pending.get(name) ?? Promise.resolve()).then(action).catch((error) => { console.error("[preferences] write failed", error); });
    pending.set(name, next);
    return next.finally(() => { if (pending.get(name) === next) pending.delete(name); });
}

/** 本地模式把设置写入工作区 preferences；纯 Web 仍是浏览器存储。 */
export const preferencesStateStorage: StateStorage = {
    async getItem(name) {
        await pending.get(name);
        return storage ? await storage.preferences.getItem<string>(name) : null;
    },
    async setItem(name, value) {
        if (!storage) return;
        await enqueue(name, () => storage.preferences.setItem(name, value));
    },
    async removeItem(name) {
        if (!storage) return;
        await enqueue(name, () => storage.preferences.removeItem(name));
    },
};

