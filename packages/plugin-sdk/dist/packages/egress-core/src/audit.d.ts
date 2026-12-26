import type { Finding } from "./types.js";
export type AuditRecord = {
    ts: number;
    sink: string;
    finding: Finding;
};
export type AuditBuffer = {
    /** Record a finding against a sink id. */
    sink(sinkId: string, finding: Finding): void;
    /** Snapshot of retained records (oldest first). */
    records(): readonly AuditRecord[];
    /** Findings retained for a given sink. */
    forSink(sinkId: string): readonly AuditRecord[];
    clear(): void;
};
export declare function createAuditBuffer(opts?: {
    maxRecords?: number;
}): AuditBuffer;
