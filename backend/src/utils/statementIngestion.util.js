import { createHmac } from "node:crypto";
import { isValidPaise, isPositivePaise } from "./money.util.js";

export const MAX_BATCH_ROWS = 2000;
const UUID_V4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const INDIAN_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 86400000;

export function normalizeBatchId(value) {
    if (typeof value !== "string" || !UUID_V4.test(value)) throw new Error("Invalid batch UUID.");
    return value.toLowerCase();
}

function text(value, name, max, required = false) {
    if (value == null && !required) return null;
    if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) {
        throw new Error("Invalid " + name + ".");
    }
    return value.trim() || null;
}

export function parseUtcInstant(value) {
    if (typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
        throw new Error("Expected canonical UTC timestamp.");
    }
    const date = new Date(value);
    if (!Number.isFinite(date.getTime()) || date.toISOString() !== value) {
        throw new Error("Invalid timestamp.");
    }
    return date;
}

// Date-only bank statement entries use Indian calendar days.
export function dateOnlyStart(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new Error("Expected YYYY-MM-DD.");
    }
    parseUtcInstant(value + "T00:00:00.000Z");
    return new Date(value + "T00:00:00.000+05:30");
}

export function indianDayBounds(date) {
    const calendarDay = new Date(date.getTime() + INDIAN_OFFSET_MS).toISOString().slice(0, 10);
    const start = dateOnlyStart(calendarDay);
    return { start, end: new Date(start.getTime() + DAY_MS - 1) };
}

export function normalizeRows(rows, now = Date.now()) {
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_BATCH_ROWS) {
        throw new Error("A batch must contain 1 to 2,000 rows.");
    }

    return rows.map(row => {
        if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Invalid statement row.");
        if (!isPositivePaise(row.amountPaise)) throw new Error("Invalid row amountPaise.");
        if (!["DEBIT", "CREDIT"].includes(row.direction)) throw new Error("Invalid direction.");

        const type = row.type ?? "unclassified";
        if (!["income", "expense", "refund", "unclassified"].includes(type) ||
            (type === "expense" && row.direction !== "DEBIT") ||
            (["income", "refund"].includes(type) && row.direction !== "CREDIT")) {
            throw new Error("Invalid row classification. Paired transfers are separate.");
        }

        const datePrecision = row.datePrecision;
        if (!["DATE", "DATETIME"].includes(datePrecision)) throw new Error("Invalid date precision.");

        const date = datePrecision === "DATE" ? dateOnlyStart(row.date) : parseUtcInstant(row.date);
        if (date.getTime() > now) throw new Error("Future statement transaction.");

        if(row.reportedBalancePaise != null && !isValidPaise(row.reportedBalancePaise)) throw new Error("Invalid row balance.");
        return {
            sourceRecordId: text(row.sourceRecordId, "source record ID", 256, true),
            amountPaise: row.amountPaise,
            direction: row.direction,
            type,
            description: text(row.description, "description", 500, true),
            merchant: text(row.merchant, "merchant", 150),
            category: text(row.category, "category", 100),
            referenceId: text(row.referenceId, "reference ID", 256),
            date: date.toISOString(),
            datePrecision,
            reportedBalancePaise: row.reportedBalancePaise ?? null
        };
    });
}

export function normalizeSnapshot(snapshot, rows, now = Date.now()) {
    if (snapshot == null) return null;
    if (!isValidPaise(snapshot.amountPaise)) throw new Error("Invalid closing balance.");
    const asOf = parseUtcInstant(snapshot.asOf);
    if (asOf.getTime() > now) throw new Error("Future closing balance.");

    // Closing balance represents the statement's ledger after all rows,
    // not the available balance or credit limit.
    for (const row of rows) {
        const date = new Date(row.date);
        const lastPossibleInstant = row.datePrecision === "DATE"
            ? indianDayBounds(date).end
            : date;
        if (lastPossibleInstant > asOf) throw new Error("Closing snapshot predates a statement row.");
    }

    return { amountPaise: snapshot.amountPaise, asOf: asOf.toISOString() };
}

// Compare normalized source payload, including row order. Decisions are
// deliberately excluded so a pending import can later be confirmed.
export function batchDigest(payload, secret = process.env.ACCOUNT_IDENTITY_SECRET) {
    if (!/^[0-9a-f]{64}$/i.test(secret ?? "")) throw new Error("Invalid account identity secret.");
    return createHmac("sha256", Buffer.from(secret, "hex"))
        .update(JSON.stringify(["statement-batch-v1", payload]))
        .digest("hex");
}

export function snapshotPlan(wallet, anchor, snapshot) {
    if (!snapshot) return { status: "NOT_PROVIDED", updates: {} };
    const asOf = new Date(snapshot.asOf);
    if (wallet.reportedBalanceAsOf && asOf.getTime() === new Date(wallet.reportedBalanceAsOf).getTime()) {
        if (wallet.reportedBalancePaise !== snapshot.amountPaise) {
            throw new Error("Conflicting reported balances at the same timestamp.");
        }
        return { status: "UNCHANGED", updates: {} };
    }
    if (anchor && asOf < anchor.asOf) return { status: "OLDER_IGNORED", updates: {} };
    return {
        status: "APPLIED",
        updates: { reportedBalancePaise: snapshot.amountPaise, reportedBalanceAsOf: asOf }
    };
}

export function timestampReviewReason(row, anchor) {
    const date = new Date(row.date);
    if (row.datePrecision === "DATE") {
        // Existing ledger only applies exact-time events after its anchor.
        // A whole historical day covered by a snapshot is safe for history.
        return anchor && indianDayBounds(date).end <= anchor.asOf
            ? null : "AMBIGUOUS_TIMESTAMP";
    }
    return anchor && date.getTime() === anchor.asOf.getTime()
        ? "AMBIGUOUS_TIMESTAMP" : null;
}
