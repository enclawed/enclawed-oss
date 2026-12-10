import type { SkillSnapshot } from "../skills.js";
export type StagedClaudeSkillsPlugin = {
    args: string[];
    cleanup: () => Promise<void>;
    pluginDir?: string;
    /** True while the staged dir still holds exactly the bytes it was staged with. */
    verify: () => Promise<boolean>;
};
export declare function prepareClaudeCliSkillsPlugin(params: {
    backendId: string;
    skillsSnapshot?: SkillSnapshot;
}): Promise<StagedClaudeSkillsPlugin>;
