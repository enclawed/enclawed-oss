import type { EgressSinkKind, EgressStage } from "./types.js";
/**
 * Register a pipeline stage. Returns an unregister function; re-registering an
 * id replaces the prior stage (last writer wins, idempotent on reload).
 */
export declare function registerEgressStage(stage: EgressStage): () => void;
/**
 * All registered stages applicable to `kind` (or every stage when omitted),
 * sorted by ascending priority.
 */
export declare function getEgressStages(kind?: EgressSinkKind): readonly EgressStage[];
/** Test-only: clear the registry. */
export declare function resetEgressRegistry(): void;
