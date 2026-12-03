import fs from "node:fs";
import path from "node:path";
import {inspect} from "node:util";

import winston, {format, transports, type Logger as WinstonLogger} from "winston";

/** 管理 Canvas Agent 的终端与文件日志。文件写入工作区 data/logs，按大小轮转。 */
export class Logger {
    readonly enabled = process.argv.includes("--debug");
    private filePath = "";
    private readonly output = format.combine(
        format.timestamp({format: "YYYY-MM-DD HH:mm:ss"}),
        format.printf(({level, message, timestamp, details}) => `${timestamp} ${level.toUpperCase()} ${message}${formatDetails(details)}`),
    );
    private readonly logger: WinstonLogger;

    /** 普通模式输出 Info 以上日志，Debug 模式额外输出 Debug。 */
    constructor() {
        this.logger = winston.createLogger({
            level: this.enabled ? "debug" : "info",
            transports: [new transports.Console({format: this.output, stderrLevels: ["error"]})],
        });
    }

    /** 绑定工作区后把 Info 以上日志写入 data/logs，单文件 5MB、最多保留 3 份。 */
    useDataDirectory(directory: string) {
        if (this.filePath) return;
        const logs = path.join(directory, "logs");
        fs.mkdirSync(logs, {recursive: true});
        this.filePath = path.join(logs, "canvas.log");
        this.logger.add(new transports.File({filename: this.filePath, format: this.output, maxsize: 5 * 1024 * 1024, maxFiles: 3, tailable: true}));
        this.info("文件日志已启用", {directory: logs});
    }

    /** 输出 Debug 级别日志。 */
    debug(message: string, details?: unknown) {
        if (details === undefined) this.logger.debug(redact(message));
        else this.logger.debug(redact(message), {details: sanitize(details)});
    }

    /** 输出 Info 级别日志。 */
    info(message: string, details?: unknown) {
        if (details === undefined) this.logger.info(redact(message));
        else this.logger.info(redact(message), {details: sanitize(details)});
    }

    /** 输出 Warn 级别日志。 */
    warn(message: string, details?: unknown) {
        if (details === undefined) this.logger.warn(redact(message));
        else this.logger.warn(redact(message), {details: sanitize(details)});
    }

    /** 输出 Error 级别日志。 */
    error(message: string, details?: unknown) {
        if (details === undefined) this.logger.error(redact(message));
        else this.logger.error(redact(message), {details: sanitize(details)});
    }
}

/** 将日志详情格式化为紧凑的单行文本。 */
function formatDetails(details: unknown) {
    if (details === undefined) return "";
    if (!details || typeof details !== "object" || Array.isArray(details)) return ` ${inspect(details, {depth: null, breakLength: Infinity})}`;
    const text = Object.entries(details).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}=${inspect(value, {depth: null, breakLength: Infinity})}`).join(" ");
    return text ? ` ${text}` : "";
}

/** 清理日志内容中的敏感数据和不可序列化引用。 */
function sanitize(value: unknown, key = "", seen = new WeakSet<object>()): unknown {
    if (/token|authorization|api.?key|password|totp|secret|dataurl|email/i.test(key)) return "[REDACTED]";
    if (typeof value === "string" && value.startsWith("data:")) return `[DATA URL ${value.length} chars]`;
    if (typeof value === "string") return redact(value);
    if (value instanceof Error) return {name: value.name, message: redact(value.message), stack: redact(value.stack ?? "")};
    if (!value || typeof value !== "object") return value;
    if (seen.has(value)) return "[CIRCULAR]";
    seen.add(value);
    if (Array.isArray(value)) return value.map((item) => sanitize(item, key, seen));
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([field, item]) => [field, sanitize(item, field, seen)]));
}

/** 去掉常见的令牌、邮箱和密码形式，避免日志泄漏。 */
function redact(text: string) {
    return text
        .replace(/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}(?:\.[A-Za-z0-9_-]*)?/g, "[REDACTED-JWT]")
        .replace(/\bsk-[A-Za-z0-9_-]{6,}/g, "sk-[REDACTED]")
        .replace(/\b(Bearer\s+)[^\s"'<>]+/gi, "$1[REDACTED]")
        .replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, "$1***@$2")
        .replace(/\b(password|totp|totp_secret|refresh_token|access_token|id_token)\b\s*[:=]\s*["']?[^\s,"'}]+/gi, "$1=[REDACTED]");
}

export const logger = new Logger();
