import type { Express } from "express";
import type { PoolService } from "../pool/service.js";
import { logger } from "../utils/logger.js";

/** 本地号池管理接口；仅由本机同源页面调用。 */
export function mountPool(app: Express, pool: PoolService) {
    app.post("/api/pool", async (req, res) => {
        try {
            const body = (req.body ?? {}) as Record<string, unknown>;
            const action = String(body.action ?? "");
            let result: Record<string, unknown>;
            switch (action) {
                case "status": result = await pool.status(); break;
                case "start": result = await pool.start(); break;
                case "import": result = await pool.importText({ text: String(body.text ?? ""), autoAuth: body.autoAuth !== false, proxy: String(body.proxy ?? "") }); break;
                case "vault": result = { items: pool.vault().items, count: pool.vault().count }; break;
                case "vault-delete": result = pool.deleteVault(String(body.id ?? "")); break;
                case "authenticate": result = await pool.authenticatePending({ all: body.all === true, ids: Array.isArray(body.ids) ? body.ids.map(String) : [], text: String(body.text ?? ""), proxy: String(body.proxy ?? "") }); break;
                case "accounts": result = { items: await pool.accounts() }; break;
                case "account-delete": result = await pool.deleteAccount(String(body.ref ?? "")); break;
                case "account-refresh": result = await pool.refreshAccounts(body.ref ? String(body.ref) : undefined); break;
                case "proxy": result = typeof body.proxy === "string" ? await pool.setProxy(body.proxy) : await pool.getProxy(); break;
                case "channel": result = await pool.channel(); break;
                case "agent-key": result = await pool.agent(body.regenerate === true); break;
                case "models": result = await pool.models(); break;
                default: throw new Error("未知的号池操作。");
            }
            res.json({ ok: true, ...result });
        } catch (error) {
            logger.error("账号池操作失败", { action: String((req.body as Record<string, unknown> | undefined)?.action ?? ""), error });
            res.status(400).json({ ok: false, error: error instanceof Error ? error.message : "号池操作失败。" });
        }
    });
}
