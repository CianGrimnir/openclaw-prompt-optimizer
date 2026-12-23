import { Type } from "typebox";
import { defineFeatureContract } from "openclaw/plugin-sdk/feature-contract";
export const contract = defineFeatureContract({
    pluginId: "prompt-optimizer",
    operations: {
        optimize: {
            kind: "query",
            description: "Rewrite a draft prompt into a clearer, more specific, actionable prompt.",
            input: Type.Object({
                draft: Type.String({ maxLength: 32000 }),
                context: Type.Optional(Type.String({ maxLength: 16000 })),
                previousSuggestion: Type.Optional(Type.String({ maxLength: 32000 })),
                previousSuggestions: Type.Optional(Type.Array(Type.String({ maxLength: 32000 }), { maxItems: 10 })),
                requestId: Type.Optional(Type.String({ maxLength: 128 })),
            }, { additionalProperties: false }),
            output: Type.Object({
                optimized: Type.String(),
                changed: Type.Boolean(),
            }, { additionalProperties: false }),
        },
        cancel: {
            kind: "action",
            description: "Cancel an in-flight prompt optimization by request id.",
            input: Type.Object({
                requestId: Type.String({ maxLength: 128 }),
            }, { additionalProperties: false }),
            output: Type.Object({
                cancelled: Type.Boolean(),
            }, { additionalProperties: false }),
        },
        settings: {
            kind: "query",
            description: "Read prompt optimizer UI settings.",
            input: Type.Object({}, { additionalProperties: false }),
            output: Type.Object({
                showButton: Type.Boolean(),
            }, { additionalProperties: false }),
        },
    },
    events: {},
});
