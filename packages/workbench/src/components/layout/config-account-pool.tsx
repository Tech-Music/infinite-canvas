import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Textarea } from "@infinite-canvas/plugin-sdk/ui/textarea";
import { Copy, LoaderCircle, Mail, Plus, RefreshCw, ShieldCheck, Trash2, TriangleAlert, UserRound, UsersRound } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { detectChannelModel } from "@workbench/lib/model-utils";
import { createModelChannel, createModelGroup, updateChannels, useConfigStore } from "@workbench/stores/use-config-store";
import { ChannelRemoveConfirmation } from "./channel-remove-confirmation";
import styles from "./app-config-modal.module.css";
import "./config-network.css";

type PoolStatus = { phase: string; message: string; error?: string; baseUrl: string; runtime: string; dataDir: string; vaultCount: number; channelConfigured: boolean };
type PoolAccount = { ref: string; email: string; type: string; status: string; quota: number; isCodex: boolean; lastError?: string };
type VaultItem = { id: string; email: string; state: string; lastError?: string };
type PoolResponse = { ok: boolean; error?: string; [key: string]: unknown };
type Tone = "success" | "pending" | "error" | "muted";

async function callPool(body: Record<string, unknown>) {
    const response = await fetch("/api/pool", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => null) as PoolResponse | null;
    if (!response.ok || !data?.ok) throw new Error(data?.error ?? "号池操作失败。");
    return data;
}

const running = new Set(["downloading", "installing", "starting", "restarting"]);
const toneDot: Record<Tone, string> = {
    success: "bg-(--workbench-message-success)",
    pending: "bg-(--channel-warning)",
    error: "bg-(--workbench-message-error)",
    muted: "bg-(--channel-tertiary)",
};
const toneText: Record<Tone, string> = {
    success: "text-(--workbench-message-success)",
    pending: "text-(--channel-warning)",
    error: "text-(--workbench-message-error)",
    muted: "text-(--channel-secondary)",
};

export function ConfigAccountPool() {
    const [status, setStatus] = useState<PoolStatus | null>(null);
    const [accounts, setAccounts] = useState<PoolAccount[]>([]);
    const [vault, setVault] = useState<VaultItem[]>([]);
    const [text, setText] = useState("");
    const [proxy, setProxy] = useState("");
    const [agentKey, setAgentKey] = useState("");
    const [agentBaseUrl, setAgentBaseUrl] = useState("");
    const [busy, setBusy] = useState("");
    const [error, setError] = useState("");
    const channels = useConfigStore((state) => state.config.channels);

    const refreshStatus = async () => {
        const data = await callPool({ action: "status" }) as unknown as PoolStatus;
        setStatus(data);
        return data;
    };
    const refreshVault = async () => {
        const data = await callPool({ action: "vault" }) as unknown as { items: VaultItem[] };
        setVault(data.items ?? []);
    };
    const refreshAccounts = async () => {
        const data = await callPool({ action: "accounts" }) as unknown as { items: PoolAccount[] };
        setAccounts(data.items ?? []);
    };
    const run = async (key: string, task: () => Promise<void>) => {
        if (busy) return;
        setBusy(key);
        setError("");
        try {
            await task();
        } catch (reason) {
            const message = reason instanceof Error ? reason.message : "号池操作失败。";
            setError(message);
            toast.error(message, workbenchMessageOptions.error);
        } finally {
            setBusy("");
        }
    };

    useEffect(() => {
        void refreshStatus().then((data) => {
            if (data.phase === "ready") {
                void refreshVault().catch(() => undefined);
                void refreshAccounts().catch(() => undefined);
            }
        }).catch((reason) => setError(reason instanceof Error ? reason.message : "无法读取号池状态。"));
    }, []);
    useEffect(() => {
        if (!status || !running.has(status.phase)) return;
        const timer = setInterval(() => {
            void refreshStatus().then((data) => {
                if (data.phase === "ready") {
                    void refreshVault().catch(() => undefined);
                    void refreshAccounts().catch(() => undefined);
                }
            }).catch(() => undefined);
        }, 2500);
        return () => clearInterval(timer);
    }, [status?.phase]);
    useEffect(() => {
        if (status?.phase !== "ready") return;
        let active = true;
        void callPool({ action: "proxy" }).then((data) => {
            if (active) setProxy(String((data as unknown as { proxy?: string }).proxy ?? ""));
        }).catch(() => undefined);
        void callPool({ action: "agent-key" }).then((data) => {
            if (!active) return;
            setAgentKey(String((data as unknown as { apiKey?: string }).apiKey ?? ""));
            setAgentBaseUrl(String((data as unknown as { baseUrl?: string }).baseUrl ?? ""));
        }).catch(() => undefined);
        return () => { active = false; };
    }, [status?.phase]);

    const start = () => run("start", async () => {
        await callPool({ action: "start" });
        await refreshStatus();
        toast.success("号池服务已启动", workbenchMessageOptions.success);
    });
    const ensurePoolChannel = async (focus = false) => {
        const data = await callPool({ action: "channel" }) as unknown as { name: string; baseUrl: string; apiKey: string };
        const current = useConfigStore.getState().config.channels;
        const existing = current.find((channel) => channel.baseUrl === data.baseUrl);
        const base = existing ?? createModelChannel({ name: data.name, baseUrl: data.baseUrl, groups: [createModelGroup({ name: "默认账号", apiKey: data.apiKey })] });
        let groups = base.groups.length ? base.groups : [createModelGroup({ name: "默认账号" })];
        const needsKey = !groups[0].apiKey && !groups[0].hasApiKey;
        if (needsKey) groups = groups.map((group, index) => index === 0 ? { ...group, apiKey: data.apiKey, hasApiKey: true } : group);
        let models: string[] = [];
        try {
            models = (await callPool({ action: "models" }) as unknown as { models: string[] }).models ?? [];
        } catch { /* 没有可用账号时模型列表可能为空，稍后可手动拉取 */ }
        const existingNames = new Set(groups[0].models.map((model) => model.name));
        const additions = models.filter((name) => !name.startsWith("chatgpt_alpha_model_external_access_reserved") && !existingNames.has(name));
        if (additions.length) groups = groups.map((group, index) => index === 0 ? { ...group, models: [...group.models, ...additions.map(detectChannelModel)] } : group);
        const channel = { ...base, groups };
        await updateChannels(existing ? current.map((item) => item.id === channel.id ? channel : item) : [...current, channel]);
        const firstGroup = channel.groups[0];
        const currentImageModel = useConfigStore.getState().config.imageModel;
        if (firstGroup?.models.some((model) => model.name === "gpt-image-2.6") && (!currentImageModel || currentImageModel === `${firstGroup.id}::gpt-image-2`)) {
            useConfigStore.getState().updateConfig("imageModel", `${firstGroup.id}::gpt-image-2.6`);
        }
        if (focus) useConfigStore.setState({ configSelection: { tab: "builtin:channels", channelId: channel.id, groupId: channel.groups[0]?.id } });
        if (!existing) toast.success("已自动连接内置号池渠道", workbenchMessageOptions.success);
        else if (additions.length) toast.success(`内置号池渠道已补充 ${additions.length} 个模型`, workbenchMessageOptions.success);
        else toast.success("内置号池渠道已连接", workbenchMessageOptions.success);
    };
    const autoConnect = async () => {
        try { await ensurePoolChannel(); }
        catch { toast.warning("账号已入池，但内置号池渠道未能自动连接，可点「连接内置号池」重试。", workbenchMessageOptions.warning); }
    };
    const importAccounts = (autoAuth: boolean) => run(autoAuth ? "import" : "stage", async () => {
        const data = await callPool({ action: "import", text, autoAuth, proxy });
        if (!autoAuth) {
            toast.success(`已加密暂存 ${String(data.added ?? 0)} 个账号`, workbenchMessageOptions.success);
            setText("");
            await refreshVault();
            await refreshStatus();
            return;
        }
        const failed = Number(data.failed ?? 0);
        const succeeded = Number(data.succeeded ?? 0);
        const enrolled = data.enrolled as { added?: number } | undefined;
        const message = `认证成功 ${succeeded} 个，失败 ${failed} 个，入池新增 ${enrolled?.added ?? 0} 个`;
        if (failed) toast.warning(message, workbenchMessageOptions.warning);
        else toast.success(message, workbenchMessageOptions.success);
        if (succeeded) setText("");
        await refreshStatus();
        await refreshVault();
        await refreshAccounts();
        if (succeeded) await autoConnect();
    });
    const authenticateAll = () => run("auth-all", async () => {
        const data = await callPool({ action: "authenticate", all: true, proxy });
        toast.success(`认证成功 ${String(data.succeeded ?? 0)} 个，失败 ${String(data.failed ?? 0)} 个`, workbenchMessageOptions.success);
        await refreshStatus();
        await refreshVault();
        await refreshAccounts();
        if (Number(data.succeeded ?? 0) > 0) await autoConnect();
    });
    const authenticateOne = (id: string) => run(`auth-${id}`, async () => {
        const data = await callPool({ action: "authenticate", ids: [id], proxy });
        await refreshStatus();
        await refreshVault();
        await refreshAccounts();
        if (Number(data.succeeded ?? 0) > 0) await autoConnect();
    });
    const removeVault = (id: string) => run(`vault-${id}`, async () => {
        await callPool({ action: "vault-delete", id });
        await refreshVault();
        await refreshStatus();
    });
    const removeAccount = (ref: string) => run(`delete-${ref}`, async () => {
        await callPool({ action: "account-delete", ref });
        await refreshAccounts();
        await refreshStatus();
    });
    const refresh = (ref?: string) => run(`refresh-${ref ?? "all"}`, async () => {
        const data = await callPool({ action: "account-refresh", ref });
        toast.success(data.progressId ? "已开始刷新账号额度" : `已刷新 ${String(data.refreshed ?? 0)} 个账号`, workbenchMessageOptions.success);
        await refreshAccounts();
    });
    const connectPool = () => run("channel", async () => { await ensurePoolChannel(true); });
    const saveProxy = () => run("proxy", async () => {
        await callPool({ action: "proxy", proxy });
        toast.success(proxy.trim() ? "号池代理已保存" : "已清除号池代理", workbenchMessageOptions.success);
    });
    const regenerateAgentKey = () => run("agent-key", async () => {
        const data = await callPool({ action: "agent-key", regenerate: true }) as unknown as { apiKey: string; baseUrl: string; revoked?: boolean };
        setAgentKey(data.apiKey);
        setAgentBaseUrl(data.baseUrl);
        toast.success(data.revoked ? "已生成新的 Agent Key，旧 Key 已删除" : "已生成新的 Agent Key；旧 Key 未记录，无法自动删除", workbenchMessageOptions.success);
    });
    const copyAgentKey = async () => {
        try { await navigator.clipboard.writeText(agentKey); toast.success("Agent Key 已复制", workbenchMessageOptions.success); }
        catch { toast.error("复制失败，请手动选择 Key。", workbenchMessageOptions.error); }
    };
    const copyAgentBase = async () => {
        try { await navigator.clipboard.writeText(agentBaseUrl); toast.success("Base URL 已复制", workbenchMessageOptions.success); }
        catch { toast.error("复制失败，请手动选择地址。", workbenchMessageOptions.error); }
    };

    const ready = status?.phase === "ready";
    const phaseTone: Tone = ready ? "success" : status?.phase === "error" ? "error" : running.has(status?.phase ?? "") ? "pending" : "muted";
    const phaseLabel = status ? ({ ready: "运行中", idle: "未启动", downloading: "下载运行环境", installing: "安装依赖", starting: "启动中", restarting: "重启中", error: "启动失败", disabled: "已停用" }[status.phase] ?? status.phase) : "读取中";
    const totalQuota = accounts.reduce((sum, account) => sum + account.quota, 0);
    const poolChannel = status ? channels.find((channel) => channel.baseUrl === `${status.baseUrl}/v1`) : undefined;
    const poolModelCount = poolChannel?.groups.reduce((sum, group) => sum + group.models.length, 0) ?? 0;

    return <div className={`${styles.channels} settings-network generation-workspace-controls mx-auto flex w-full max-w-[1080px] flex-col gap-6 px-4 py-4 sm:px-7 sm:py-6`}>
        <p className="m-0 max-w-[72ch] text-sm leading-[22px] text-(--channel-secondary)">把本机 ChatGPT 账号组织成号池，供画布渠道调用。密码和 2FA 只保存在本机，不会回显。</p>

        <section aria-label="号池状态" className="rounded-lg border border-(--channel-line)">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
                <span className={`inline-flex items-center gap-2 text-sm font-semibold ${toneText[phaseTone]}`}>
                    <span className={`size-2 rounded-full ${toneDot[phaseTone]} ${running.has(status?.phase ?? "") ? "animate-pulse" : ""}`} />
                    {phaseLabel}
                </span>
                {status ? <span className="min-w-0 truncate text-xs text-(--channel-secondary)">{status.runtime || "未知运行环境"}</span> : null}
                <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-(--channel-secondary)">
                    <span><b className="font-semibold text-(--workbench-elevated-text)">{vault.length}</b> 待授权</span>
                    <span><b className="font-semibold text-(--workbench-elevated-text)">{accounts.length}</b> 已入池</span>
                    <span><b className="font-semibold text-(--workbench-elevated-text)">{totalQuota}</b> 剩余额度</span>
                    <span>{poolChannel ? <><b className="font-semibold text-(--workbench-elevated-text)">{poolModelCount}</b> 内置模型</> : "内置号池未连接"}</span>
                </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-(--channel-line) px-4 py-2.5">
                <p aria-live="polite" className="m-0 min-w-0 flex-1 text-xs leading-5 text-(--channel-secondary)">{status ? status.message : "正在读取运行状态…"}</p>
                <div className="flex shrink-0 items-center gap-1">
                    {!ready && !running.has(status?.phase ?? "") ? <Button type="button" size="sm" disabled={Boolean(busy)} onClick={start}>{busy === "start" ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : <Plus aria-hidden className="size-3.5" />}启动号池</Button> : null}
                    <Button type="button" variant="ghost" size="sm" disabled={Boolean(busy)} onClick={() => void run("status", async () => { await refreshStatus(); })}><RefreshCw aria-hidden className="size-3.5" />刷新</Button>
                </div>
            </div>
            {status?.error || error ? <p role="alert" className="m-0 flex gap-2 border-t border-(--channel-line) px-4 py-2.5 text-xs leading-5 text-(--workbench-message-error)"><TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />{status?.error || error}</p> : null}
        </section>

        <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_286px]">
            <div className="flex min-w-0 flex-col gap-5">
                <section aria-labelledby="pool-import-title">
                    <div className="mb-2 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                        <h3 id="pool-import-title" className="m-0 text-sm font-semibold">导入账号</h3>
                        <p className="m-0 min-w-0 text-xs leading-5 text-(--channel-secondary)">每行一条 <span className="font-mono">邮箱----密码----2FA</span></p>
                    </div>
                    <Textarea className="min-h-36 w-full font-mono text-xs leading-5" rows={6} value={text} onChange={(event) => setText(event.target.value)} placeholder={"name@example.com----password----BASE32SECRET"} spellCheck={false} aria-label="账号导入内容" />
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Button type="button" size="sm" disabled={Boolean(busy) || !text.trim()} onClick={() => importAccounts(true)}>{busy === "import" ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : <ShieldCheck aria-hidden className="size-3.5" />}导入并授权入池</Button>
                        <Button type="button" variant="outline" size="sm" disabled={Boolean(busy) || !text.trim()} onClick={() => importAccounts(false)}>{busy === "stage" ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : null}仅加密暂存</Button>
                        <span className="inline-flex items-center gap-1 text-xs text-(--channel-secondary)"><TriangleAlert aria-hidden className="size-3.5 shrink-0 text-(--channel-warning)" />建议使用不常用的测试账号。</span>
                    </div>
                </section>

                {vault.length ? <section aria-labelledby="pool-pending-title">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <h3 id="pool-pending-title" className="m-0 text-sm font-semibold">待授权 <span className="ml-1 text-xs font-normal tabular-nums text-(--channel-secondary)">{vault.length}</span></h3>
                        <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={authenticateAll}>{busy === "auth-all" ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : null}全部授权</Button>
                    </div>
                    <div className="divide-y divide-(--channel-line) rounded-lg border border-(--channel-line)">
                        {vault.some((item) => item.state === "auth_failed") ? <p className="m-0 px-3 py-2 text-xs leading-5 text-(--channel-secondary)">授权失败多为密码 / 2FA 不正确，或账号需要邮箱验证；删除失败记录后核对账号再导入。</p> : null}
                        {vault.map((item) => <div key={item.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
                            <Mail aria-hidden className="size-3.5 shrink-0 text-(--channel-tertiary)" />
                            <span className="min-w-0 flex-1 truncate text-sm" title={item.email}>{item.email}</span>
                            <span className={`shrink-0 text-xs ${item.state === "auth_failed" ? "text-(--workbench-message-error)" : "text-(--channel-secondary)"}`}>{item.state === "auth_failed" ? "授权失败" : "待授权"}</span>
                            <Button type="button" variant="ghost" size="xs" disabled={Boolean(busy)} onClick={() => authenticateOne(item.id)}>授权</Button>
                            <ChannelRemoveConfirmation question={`删除暂存账号「${item.email}」？`} action="移除" onConfirm={() => removeVault(item.id)}>
                                <Button type="button" variant="ghost" size="xs" disabled={Boolean(busy)} aria-label={`删除 ${item.email}`}><Trash2 aria-hidden className="size-3.5" /></Button>
                            </ChannelRemoveConfirmation>
                            {item.state === "auth_failed" && item.lastError ? <p className="m-0 w-full pl-6 text-xs leading-5 text-(--workbench-message-error)">{item.lastError}</p> : null}
                        </div>)}
                    </div>
                </section> : null}

                <section aria-labelledby="pool-accounts-title">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <h3 id="pool-accounts-title" className="m-0 text-sm font-semibold">已入池 <span className="ml-1 text-xs font-normal tabular-nums text-(--channel-secondary)">{accounts.length}</span></h3>
                        <div className="flex shrink-0 items-center gap-1">
                            <Button type="button" size="sm" variant="ghost" disabled={Boolean(busy) || !ready} onClick={() => refresh()}>{busy === "refresh-all" ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : <RefreshCw aria-hidden className="size-3.5" />}刷新额度</Button>
                            <Button type="button" size="sm" disabled={Boolean(busy) || !ready} onClick={connectPool}>{busy === "channel" ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : <Plus aria-hidden className="size-3.5" />}连接内置号池</Button>
                        </div>
                    </div>
                    {accounts.length ? <div className="overflow-hidden rounded-lg border border-(--channel-line)">
                        <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,.9fr)_minmax(0,.9fr)_80px_96px] gap-3 border-b border-(--channel-line) bg-(--channel-segment) px-3 py-2 text-[11px] text-(--channel-secondary) sm:grid">
                            <span>账号</span><span>类型</span><span>状态</span><span className="text-right">剩余额度</span><span className="text-right">操作</span>
                        </div>
                        <div className="divide-y divide-(--channel-line)">
                            {accounts.map((account) => <div key={account.ref} className="grid min-w-0 gap-x-3 gap-y-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,.9fr)_minmax(0,.9fr)_80px_96px] sm:items-center">
                                <span className="flex min-w-0 items-center gap-2 text-sm"><UserRound aria-hidden className="size-3.5 shrink-0 text-(--channel-tertiary)" /><span className="min-w-0 truncate" title={account.email}>{account.email}</span></span>
                                <span className="text-xs text-(--channel-secondary)">{account.type || "未知类型"}{account.isCodex ? " · Codex" : ""}</span>
                                <span className="flex items-center gap-1.5 text-xs"><span className={`size-1.5 rounded-full ${account.status === "正常" ? toneDot.success : account.status ? toneDot.pending : toneDot.muted}`} />{account.status || "未知状态"}</span>
                                <span className="text-xs tabular-nums text-(--channel-secondary) sm:text-right">{account.quota}</span>
                                <span className="flex items-center justify-end gap-1">
                                    <Button type="button" variant="ghost" size="xs" disabled={Boolean(busy)} aria-label={`刷新 ${account.email}`} title="刷新额度" onClick={() => refresh(account.ref)}><RefreshCw aria-hidden className="size-3.5" /></Button>
                                    <ChannelRemoveConfirmation question={`从号池删除「${account.email}」？`} action="移除" onConfirm={() => removeAccount(account.ref)}>
                                        <Button type="button" variant="ghost" size="xs" disabled={Boolean(busy)} aria-label={`删除 ${account.email}`} title="从号池删除"><Trash2 aria-hidden className="size-3.5" /></Button>
                                    </ChannelRemoveConfirmation>
                                </span>
                            </div>)}
                        </div>
                    </div> : <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-(--channel-line) px-6 py-8 text-center">
                        <UsersRound aria-hidden className="size-5 text-(--channel-tertiary)" />
                        <p className="m-0 text-sm font-medium">{ready ? "还没有可用账号" : "启动号池后管理账号"}</p>
                        <p className="m-0 max-w-[46ch] text-xs leading-5 text-(--channel-secondary)">{ready ? "在上方导入邮箱、密码和 2FA，认证成功后会出现在这里。" : "首次启动会下载固定版本的运行环境，完成后即可导入账号。"}</p>
                    </div>}
                </section>
            </div>

            <aside className="flex min-w-0 flex-col gap-5">
                <section aria-labelledby="pool-agent-title" className="rounded-lg border border-(--channel-line) p-4">
                    <h3 id="pool-agent-title" className="m-0 text-sm font-semibold">Agent API</h3>
                    <p className="m-0 mt-1 text-xs leading-5 text-(--channel-secondary)">给 Codex、ZCode 或其他 OpenAI 兼容客户端使用；Key 只在本机保存。</p>
                    <div className="mt-3 grid gap-2 text-xs">
                        <div><div className="flex items-center justify-between"><span className="text-(--channel-secondary)">Base URL</span><button type="button" className="inline-flex items-center gap-1 text-[11px] text-(--channel-secondary) hover:text-(--channel-primary)" disabled={!agentBaseUrl} onClick={() => void copyAgentBase()}><Copy className="size-3" />复制</button></div><code className="mt-1 block truncate rounded bg-muted px-2 py-1.5 font-mono">{agentBaseUrl || "号池就绪后生成"}</code></div>
                        <div><span className="text-(--channel-secondary)">API Key</span><Input className="mt-1 font-mono" value={agentKey} readOnly placeholder="号池就绪后生成" aria-label="Agent API Key" /></div>
                    </div>
                    <div className="mt-2 flex gap-1.5">
                        <Button type="button" size="sm" className="flex-1" disabled={!agentKey} onClick={() => void copyAgentKey()}>复制 Key</Button>
                        <Button type="button" size="sm" variant="outline" disabled={Boolean(busy)} onClick={regenerateAgentKey}>重新生成</Button>
                    </div>
                    <p className="m-0 mt-2 text-[11px] leading-5 text-(--channel-secondary)">示例：Base URL 填 <code>{agentBaseUrl || "http://127.0.0.1:38651/v1"}</code>，模型选 <code>gpt-image-2.6</code>。重新生成会让旧 Key 失效。</p>
                </section>
                <section aria-labelledby="pool-proxy-title" className="rounded-lg border border-(--channel-line) p-4">
                    <h3 id="pool-proxy-title" className="m-0 text-sm font-semibold">网络代理</h3>
                    <p className="m-0 mt-1 text-xs leading-5 text-(--channel-secondary)">登录和图片请求共用；留空直连。修改后保存。</p>
                    <Input className="mt-2.5" value={proxy} onChange={(event) => setProxy(event.target.value)} placeholder="http://127.0.0.1:7890" aria-label="号池代理地址" />
                    <Button type="button" variant="outline" size="sm" className="mt-2 w-full" disabled={Boolean(busy)} onClick={saveProxy}>{busy === "proxy" ? <LoaderCircle aria-hidden className="size-3.5 animate-spin" /> : null}保存代理</Button>
                </section>
                <section aria-labelledby="pool-safety-title" className="rounded-lg border border-(--channel-line) p-4">
                    <h3 id="pool-safety-title" className="m-0 text-sm font-semibold">数据与安全</h3>
                    <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0 text-xs leading-5 text-(--channel-secondary)">
                        <li>密码、2FA 和 Token 只保存在本机私有目录，不返回页面。</li>
                        <li>号池账号、日志和运行环境都在工作区 data 内。</li>
                        <li>删除账号只影响号池记录，不会删除已生成图片。</li>
                    </ul>
                    {status?.dataDir ? <p className="m-0 mt-2.5 truncate border-t border-(--channel-line) pt-2.5 font-mono text-[11px] text-(--channel-secondary)" title={status.dataDir}>{status.dataDir}</p> : null}
                </section>
            </aside>
        </div>
    </div>;
}
