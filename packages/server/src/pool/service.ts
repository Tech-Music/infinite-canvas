import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PlatformBackend, DEFAULT_PORT, resolvePlatform } from "./platform-backend.js";
import { CredentialVault, parseCredentialLines } from "./vault.js";
import { logger } from "../utils/logger.js";

const MAX_AUTH_ACCOUNTS = 100;
const REQUEST_TIMEOUT_MS = 180_000;

type AccountInput = { id?: string; email: string; password: string; totp_secret: string; access_token?: string; refresh_token?: string };
type AuthResult = { ok?: boolean; email?: string; access_token?: string; refresh_token?: string; id_token?: string; error?: string; detail?: string };
type BackendAccount = { access_token?: string; email?: string; type?: string; status?: string; quota?: number; is_codex?: boolean; last_error?: string; reset_after?: string };

function ref(token: string) {
    return createHash("sha256").update(token).digest("hex").slice(0, 24);
}

/** 把认证进程的错误码翻译成可执行的提示，原始码保留在末尾便于排查。 */
function authErrorText(error?: string) {
    const code = String(error ?? "").trim();
    if (code.includes("password_verify_failed")) return "密码验证失败：邮箱或密码不正确，或账号需要邮箱验证；请核对后删除失败记录再导入。";
    if (code.includes("mfa_verify_failed")) return "2FA 验证失败：请核对 2FA 密钥，确认设备时间准确后重试。";
    if (code.includes("mfa_challenge_requires_totp_secret")) return "该账号需要 2FA，但导入时没有填写 2FA 密钥。";
    if (code.includes("no_auth_code_obtained")) return "登录未返回授权码：可能需要邮箱验证或被上游风控拦截。";
    return code || "认证失败";
}

function loadSecret(root: string) {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const file = path.join(root, "vault.key");
    try {
        const value = readFileSync(file, "utf8").trim();
        if (value.length >= 32) return value;
    } catch { /* 首次使用 */ }
    const value = randomBytes(32).toString("hex");
    try {
        writeFileSync(file, value, { mode: 0o600, flag: "wx" });
        return value;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        return readFileSync(file, "utf8").trim();
    }
}

function workerPath() {
    const here = path.dirname(fileURLToPath(import.meta.url));
    for (const candidate of [path.join(here, "auth-worker.py"), path.join(here, "pool", "auth-worker.py"), path.resolve(here, "../pool/auth-worker.py")]) {
        if (existsSync(candidate)) return candidate;
    }
    throw new Error("未找到号池认证脚本，请重新安装或更新画布。");
}

export function createPoolService({ dataDirectory, port = DEFAULT_PORT }: { dataDirectory: string; port?: number }) {
    const manager = new PlatformBackend({ dataDir: dataDirectory, port });
    const vault = new CredentialVault({ root: path.join(dataDirectory, "vault"), secret: loadSecret(dataDirectory) });
    let starting: Promise<void> | null = null;

    const status = () => ({ ...manager.status(), vaultCount: vault.list().count, channelConfigured: existsSync(path.join(dataDirectory, "channel-key.json")) });
    const authHeader = () => {
        const key = manager.key;
        if (!key) throw new Error("号池服务尚未启动。");
        return { authorization: `Bearer ${key}`, accept: "application/json" };
    };
    const call = async (route: string, init: { method?: string; body?: unknown } = {}) => {
        const response = await fetch(`${manager.baseUrl}${route}`, {
            method: init.method ?? "GET",
            headers: { ...authHeader(), ...(init.body === undefined ? {} : { "content-type": "application/json" }) },
            body: init.body === undefined ? undefined : JSON.stringify(init.body),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const data = await response.json().catch(() => null) as Record<string, unknown> | null;
        if (!response.ok) throw new Error(String(data?.detail ?? data?.error ?? data?.message ?? `号池请求失败（HTTP ${response.status}）`).slice(0, 400));
        return data ?? {};
    };
    const ensureStarted = async () => {
        if (manager.phase === "ready") return;
        if (!starting) starting = manager.start().then(() => undefined).finally(() => { starting = null; });
        await starting;
    };
    const saveProxy = async (proxy: string) => {
        if (!proxy.trim()) return;
        await call("/api/settings", { method: "POST", body: { proxy: proxy.trim() } });
    };
    const setProxy = async (proxy: string) => {
        await call("/api/settings", { method: "POST", body: { proxy: proxy.trim() } });
        logger.info("账号池代理已保存", { configured: Boolean(proxy.trim()) });
        return { proxy: proxy.trim() };
    };
    const getProxy = async () => {
        await ensureStarted();
        const result = await call("/api/settings") as { config?: { proxy?: string } };
        return { proxy: String(result.config?.proxy ?? "") };
    };
    /** 不启动后端，只读取已保存的代理；插件下载等本地服务可直接复用。 */
    const readProxy = () => {
        try {
            const config = JSON.parse(readFileSync(path.join(manager.paths.source, "config.json"), "utf8")) as { proxy?: unknown };
            return typeof config.proxy === "string" ? config.proxy : "";
        } catch {
            return "";
        }
    };

    const authenticate = async (accounts: AccountInput[], proxy = "") => {
        const spec = resolvePlatform(manager.os, manager.arch, manager.spec.libc || "gnu");
        const python = path.join(manager.paths.source, ".venv", spec.pythonRelative);
        if (!existsSync(python)) throw new Error("号池运行环境尚未就绪，请等待初始化完成。");
        const input = JSON.stringify({ accounts, proxy });
        return await new Promise<{ results: AuthResult[] }>((resolve, reject) => {
            const child = spawn(python, [workerPath()], {
                cwd: manager.paths.source,
                env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", PYTHONUNBUFFERED: "1" },
                windowsHide: true,
                stdio: ["pipe", "pipe", "pipe"],
            });
            let stdout = "";
            let stderr = "";
            child.stdout.on("data", (chunk) => { stdout += String(chunk); });
            child.stderr.on("data", (chunk) => { stderr += String(chunk); });
            const timeout = setTimeout(() => {
                try { child.kill(); } catch { /* 已退出 */ }
                reject(new Error("账号认证执行超时，请检查网络或代理。"));
            }, Math.max(60_000, accounts.length * 45_000));
            child.on("error", (error) => {
                clearTimeout(timeout);
                reject(new Error(`启动认证进程失败：${error.message}`));
            });
            child.on("close", (code) => {
                clearTimeout(timeout);
                if (code !== 0) return void reject(new Error(`认证脚本退出异常（${code}）：${(stderr || stdout).slice(-300)}`));
                try {
                    resolve(JSON.parse(stdout) as { results: AuthResult[] });
                } catch {
                    reject(new Error("认证脚本返回了无效数据。"));
                }
            });
            child.stdin.write(input);
            child.stdin.end();
        });
    };

    const enroll = async (successes: AuthResult[], targets: AccountInput[]) => {
        if (!successes.length) return { added: 0, skipped: 0, refreshed: 0, errorCount: 0 };
        const accounts = successes.map((item) => {
            const original = targets.find((target) => target.email.toLowerCase() === String(item.email).toLowerCase());
            return {
                email: item.email,
                password: original?.password ?? "",
                totp_secret: original?.totp_secret ?? "",
                access_token: item.access_token,
                refresh_token: item.refresh_token || original?.refresh_token || "",
                id_token: item.id_token ?? "",
                source_type: "oauth_password_2fa",
                type: "oauth",
            };
        });
        const tokens = successes.map((item) => item.access_token).filter(Boolean);
        const result = await call("/api/accounts", { method: "POST", body: { accounts, tokens } }) as Record<string, unknown>;
        return {
            added: Number(result.added) || 0,
            skipped: Number(result.skipped) || 0,
            refreshed: Number(result.refreshed) || 0,
            errorCount: Array.isArray(result.errors) ? result.errors.length : 0,
        };
    };

    const importText = async ({ text, autoAuth = true, proxy = "" }: { text: string; autoAuth?: boolean; proxy?: string }) => {
        if (typeof text !== "string" || !text.trim()) throw new Error("请粘贴账号，每行一条：邮箱----密码----2FA。");
        const parsed = parseCredentialLines(text) as { accounts: { email: string; password: string; auxiliary: string; accessToken?: string; refreshToken?: string }[]; errors: { line: number; reason: string }[]; duplicates: number };
        if (!parsed.accounts.length) {
            const first = parsed.errors[0];
            throw new Error(`没有识别到有效账号${first ? `（第 ${first.line} 行：${first.reason}）` : ""}。`);
        }
        if (!autoAuth) {
            const result = vault.importText(text);
            logger.info("账号池账号已加密暂存", { added: result.added, skipped: result.skipped, invalid: result.invalid });
            return { mode: "vault", ...result };
        }
        if (parsed.accounts.length > MAX_AUTH_ACCOUNTS) throw new Error(`单次最多认证 ${MAX_AUTH_ACCOUNTS} 个账号。`);
        await ensureStarted();
        await saveProxy(proxy);
        const targets: AccountInput[] = parsed.accounts.map((account) => ({
            email: account.email,
            password: account.password,
            totp_secret: account.auxiliary,
            access_token: account.accessToken,
            refresh_token: account.refreshToken,
        }));
        const auth = await authenticate(targets, proxy);
        const successes = (auth.results ?? []).filter((item) => item.ok && item.access_token);
        const failures = (auth.results ?? []).filter((item) => !item.ok);
        const enrolled = await enroll(successes, targets);
        logger.info("账号池导入完成", { autoAuth: true, total: targets.length, succeeded: successes.length, failed: failures.length, added: enrolled.added });
        if (failures.length) {
            const failLines = failures.map((failure) => {
                const original = targets.find((target) => target.email?.toLowerCase() === String(failure.email).toLowerCase());
                return original ? `${original.email}----${original.password}----${original.totp_secret}` : "";
            }).filter(Boolean).join("\n");
            if (failLines) vault.importText(failLines);
            for (const failure of failures) {
                const record = vault.getAll().find((item) => String(item.email).toLowerCase() === String(failure.email).toLowerCase());
                if (record) vault.updateStatus(record.id, { state: "auth_failed", lastError: authErrorText(failure.error) });
            }
        }
        return {
            mode: "auth",
            total: targets.length + parsed.duplicates,
            succeeded: successes.length,
            failed: failures.length,
            duplicates: parsed.duplicates,
            invalid: parsed.errors.length,
            errors: parsed.errors.slice(0, 100),
            enrolled: { ...enrolled, skipped: enrolled.skipped + parsed.duplicates },
            failures: failures.map((failure) => ({ email: failure.email ?? "", error: authErrorText(failure.error).slice(0, 140) })),
            vaultCount: vault.list().count,
        };
    };

    const authenticatePending = async ({ all = false, ids = [], text = "", proxy = "" }: { all?: boolean; ids?: string[]; text?: string; proxy?: string }) => {
        let targets: AccountInput[];
        let duplicateCount = 0;
        if (text.trim()) {
            const parsed = parseCredentialLines(text) as { accounts: { email: string; password: string; auxiliary: string; accessToken?: string; refreshToken?: string }[]; duplicates: number; errors: { line: number; reason: string }[] };
            if (!parsed.accounts.length) throw new Error(`没有识别到有效账号${parsed.errors[0] ? `（第 ${parsed.errors[0].line} 行：${parsed.errors[0].reason}）` : ""}。`);
            duplicateCount = parsed.duplicates;
            targets = parsed.accounts.map((account) => ({ email: account.email, password: account.password, totp_secret: account.auxiliary, access_token: account.accessToken, refresh_token: account.refreshToken }));
        } else {
            const records = all ? vault.getAll() : vault.getAll().filter((record) => ids.includes(record.id));
            if (!records.length) throw new Error("没有待授权的账号。");
            targets = records.map((record) => ({ id: record.id, email: record.email, password: record.password, totp_secret: record.auxiliary, access_token: record.accessToken, refresh_token: record.refreshToken }));
        }
        if (targets.length > MAX_AUTH_ACCOUNTS) throw new Error(`单次最多认证 ${MAX_AUTH_ACCOUNTS} 个账号。`);
        await ensureStarted();
        await saveProxy(proxy);
        const auth = await authenticate(targets, proxy);
        const successes = (auth.results ?? []).filter((item) => item.ok && item.access_token);
        const failures = (auth.results ?? []).filter((item) => !item.ok);
        const enrolled = await enroll(successes, targets);
        logger.info("账号池待授权认证完成", { total: targets.length, succeeded: successes.length, failed: failures.length, added: enrolled.added });
        for (const success of successes) {
            const record = targetRecord(success, targets);
            if (record) vault.delete(record.id);
        }
        for (const failure of failures) {
            const record = targetRecord(failure, targets);
            if (record) vault.updateStatus(record.id, { state: "auth_failed", lastError: authErrorText(failure.error) });
        }
        return {
            total: targets.length + duplicateCount,
            succeeded: successes.length,
            failed: failures.length,
            duplicates: duplicateCount,
            enrolled,
            failures: failures.map((failure) => ({ email: failure.email ?? "", error: authErrorText(failure.error).slice(0, 140) })),
            vaultCount: vault.list().count,
        };
    };

    const targetRecord = (result: AuthResult, targets: AccountInput[]) => {
        const target = targets.find((item) => item.email.toLowerCase() === String(result.email).toLowerCase());
        return target ? vault.getAll().find((record) => String(record.email).toLowerCase() === target.email.toLowerCase()) : undefined;
    };

    const accounts = async () => {
        await ensureStarted();
        const data = await call("/api/accounts") as { items?: BackendAccount[] };
        return (data.items ?? []).map((item) => ({
            ref: item.access_token ? ref(item.access_token) : "",
            email: item.email ?? "",
            type: item.type ?? "",
            status: item.status ?? "",
            quota: Number(item.quota) || 0,
            isCodex: Boolean(item.is_codex),
            lastError: item.last_error ?? "",
        }));
    };
    const resolveToken = async (reference: string) => {
        const data = await call("/api/accounts") as { items?: BackendAccount[] };
        const item = (data.items ?? []).find((account) => account.access_token && ref(account.access_token) === reference);
        if (!item?.access_token) throw new Error("账号不存在或已更新，请刷新后重试。");
        return item.access_token;
    };
    const deleteAccount = async (reference: string) => {
        const token = await resolveToken(reference);
        await call("/api/accounts", { method: "DELETE", body: { tokens: [token] } });
        logger.info("账号池账号已删除");
        return { ok: true };
    };
    const refreshAccounts = async (reference?: string) => {
        const access_tokens = reference ? [await resolveToken(reference)] : [];
        const result = await call("/api/accounts/refresh", { method: "POST", body: { access_tokens } }) as { progress_id?: string; refreshed?: number };
        logger.info("账号池额度刷新已发起", { scope: reference ? "one" : "all", refreshed: Number(result.refreshed) || 0 });
        return { progressId: result.progress_id ?? "", refreshed: Number(result.refreshed) || 0 };
    };

    const channelKey = async () => {
        await ensureStarted();
        const file = path.join(dataDirectory, "channel-key.json");
        try {
            const saved = JSON.parse(readFileSync(file, "utf8")) as { key?: string };
            if (typeof saved.key === "string" && saved.key) {
                logger.info("账号池渠道已准备", { baseUrl: `${manager.baseUrl}/v1` });
                return saved.key;
            }
        } catch { /* 首次创建 */ }
        let apiKey = manager.key as string;
        try {
            const result = await call("/api/auth/users", { method: "POST", body: { name: "无限画布" } }) as { key?: string };
            if (typeof result.key === "string" && result.key) apiKey = result.key;
        } catch { /* 后端不支持用户 Key 时使用内部 Key */ }
        writeFileSync(file, JSON.stringify({ key: apiKey }), { mode: 0o600 });
        logger.info("账号池渠道已创建", { baseUrl: `${manager.baseUrl}/v1` });
        return apiKey;
    };
    const channel = async () => ({ name: "内置号池", baseUrl: `${manager.baseUrl}/v1`, apiKey: await channelKey() });
    const agentKeyFile = path.join(dataDirectory, "agent-key.json");
    const agent = async (regenerate = false) => {
        await ensureStarted();
        let saved: { key?: string; id?: string } = {};
        try { saved = JSON.parse(readFileSync(agentKeyFile, "utf8")) as { key?: string; id?: string }; } catch { /* 首次生成 */ }
        if (!regenerate && typeof saved.key === "string" && saved.key) return { baseUrl: `${manager.baseUrl}/v1`, apiKey: saved.key };
        let revoked = 0;
        if (regenerate) {
            const ids = saved.id ? [saved.id] : await call("/api/auth/users").then((result) => {
                const items = (result as { items?: { id?: string; name?: string }[] }).items ?? [];
                return items.filter((item) => item.id && item.name === "外部 Agent").map((item) => item.id!);
            }).catch(() => []);
            for (const id of ids) {
                await call(`/api/auth/users/${encodeURIComponent(id)}`, { method: "DELETE" }).then(() => { revoked += 1; }).catch((error) => {
                    logger.warn("旧 Agent Key 取消失败", { error });
                });
            }
        }
        const result = await call("/api/auth/users", { method: "POST", body: { name: "外部 Agent" } }) as { key?: string; item?: { id?: string } };
        if (typeof result.key !== "string" || !result.key) throw new Error("号池未返回可用的 Agent Key。");
        writeFileSync(agentKeyFile, JSON.stringify({ key: result.key, id: result.item?.id }), { mode: 0o600 });
        logger.info("号池 Agent Key 已生成", { baseUrl: `${manager.baseUrl}/v1` });
        return { baseUrl: `${manager.baseUrl}/v1`, apiKey: result.key, revoked: revoked > 0 };
    };
    const models = async () => {
        const apiKey = await channelKey();
        const response = await fetch(`${manager.baseUrl}/v1/models`, {
            headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
            signal: AbortSignal.timeout(30_000),
        });
        const data = await response.json().catch(() => null) as { data?: { id?: string }[] } | null;
        if (!response.ok) throw new Error(`读取号池模型失败（HTTP ${response.status}）`);
        return { models: [...new Set((data?.data ?? []).map((item) => item?.id).filter((id): id is string => Boolean(id)))] };
    };

    return {
        status,
        start: async () => { await ensureStarted(); logger.info("账号池服务已启动", { phase: manager.phase, runtime: status().runtime, vaultCount: vault.list().count }); return status(); },
        importText,
        authenticatePending,
        vault: () => {
            const result = vault.list();
            return { ...result, items: result.items.map((item) => ({ ...item, lastError: item.lastError ? authErrorText(item.lastError).slice(0, 140) : item.lastError })) };
        },
        deleteVault: (id: string) => {
            const result = vault.delete(id);
            logger.info("账号池暂存已删除", { removed: result.removed });
            return result;
        },
        accounts,
        deleteAccount,
        refreshAccounts,
        channel,
        agent,
        models,
        setProxy,
        getProxy,
        readProxy,
        close: async () => { logger.info("账号池停止中"); await manager.stop().catch(() => undefined); },
    };
}

export type PoolService = ReturnType<typeof createPoolService>;
