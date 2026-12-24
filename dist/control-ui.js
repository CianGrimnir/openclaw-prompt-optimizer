import { defineControlUiPlugin } from "openclaw/plugin-sdk/control-ui";
import { createFeatureClient } from "openclaw/plugin-sdk/feature-contract";
import { installNewSessionOptimizer } from "./new-session.js";
const browserContract = {
    pluginId: "prompt-optimizer",
    operations: { optimize: { kind: "query" }, cancel: { kind: "action" }, settings: { kind: "query" } },
};
async function loadRecentContext(host, sessionKey, agentId) {
    try {
        const result = await host.request("chat.history", {
            sessionKey,
            ...(agentId ? { agentId } : {}),
            limit: 30,
        });
        const messages = Array.isArray(result?.messages) ? result.messages : [];
        const lines = [];
        for (const raw of messages) {
            if (!raw || typeof raw !== "object")
                continue;
            const message = raw;
            if (message.role !== "user" && message.role !== "assistant")
                continue;
            let text = "";
            if (typeof message.content === "string") {
                text = message.content;
            }
            else if (Array.isArray(message.content)) {
                text = message.content
                    .map((part) => {
                    if (!part || typeof part !== "object")
                        return "";
                    const p = part;
                    return p.type === "text" && typeof p.text === "string" ? p.text : "";
                })
                    .filter(Boolean)
                    .join("\n");
            }
            text = text.trim();
            if (!text)
                continue;
            lines.push((message.role === "user" ? "User: " : "Assistant: ") + text.slice(0, 200));
        }
        const joined = lines.slice(-10).join("\n\n").slice(-2000);
        return joined.trim() || undefined;
    }
    catch {
        return undefined;
    }
}
export default defineControlUiPlugin({
    id: "prompt-optimizer",
    activate(host) {
        const proposals = new Map();
        const attempts = new Map();
        let showButton = true;
        const feature = createFeatureClient(browserContract, host);
        let refreshNewSession = () => { };
        void feature
            .invoke("settings", {})
            .then((settings) => {
            showButton = settings.showButton !== false;
            host.ui.invalidate();
            refreshNewSession();
        })
            .catch(() => {
            // Keep the default visible state when settings cannot be read.
        });
        // The New Session page uses its own composer, which does not render
        // registered composer actions. Mirror the Optimize prompt controls there.
        const newSession = installNewSessionOptimizer({
            invokeOptimize: (input) => feature.invoke("optimize", input),
            cancelRequest: (requestId) => {
                void host
                    .request("plugins.sessionAction", {
                    pluginId: "prompt-optimizer",
                    actionId: "cancel",
                    payload: { requestId },
                })
                    .catch(() => { });
            },
            isEnabled: () => showButton,
        });
        refreshNewSession = newSession.refresh;
        const beginAttempt = (sessionKey) => {
            const next = (attempts.get(sessionKey) ?? 0) + 1;
            attempts.set(sessionKey, next);
            return next;
        };
        const isCurrent = (sessionKey, attemptId) => attempts.get(sessionKey) === attemptId;
        const clearProposal = (sessionKey, attemptId) => {
            if (!isCurrent(sessionKey, attemptId))
                return;
            proposals.delete(sessionKey);
            host.ui.invalidate();
        };
        const runOptimization = async (context, previousSuggestions = []) => {
            const composer = context.composer;
            if (!composer)
                return;
            const original = composer.draft;
            if (!original.trim())
                return;
            const sessionKey = context.sessionKey;
            const attemptId = beginAttempt(sessionKey);
            const tryingAnother = previousSuggestions.length > 0;
            const task = composer.startTask({
                title: tryingAnother ? "Trying another rewrite…" : "Optimizing prompt…",
            });
            task.update({
                steps: [
                    {
                        label: tryingAnother ? "Writing an alternative" : "Rewriting draft",
                        state: "running",
                    },
                ],
            });
            let removeAbortListener;
            try {
                const recentContext = await loadRecentContext(context.host, sessionKey, context.agentId);
                if (task.signal.aborted || !isCurrent(sessionKey, attemptId)) {
                    clearProposal(sessionKey, attemptId);
                    return;
                }
                const requestId = typeof globalThis.crypto?.randomUUID === "function"
                    ? globalThis.crypto.randomUUID()
                    : "po-" + Date.now() + "-" + Math.random().toString(36).slice(2);
                let cancelSent = false;
                const cancelRemote = () => {
                    if (cancelSent)
                        return;
                    cancelSent = true;
                    void context.host
                        .request("plugins.sessionAction", {
                        pluginId: "prompt-optimizer",
                        actionId: "cancel",
                        payload: { requestId },
                    })
                        .catch(() => {
                        // The connection may already be gone when the action retires.
                    });
                };
                task.signal.addEventListener("abort", cancelRemote, { once: true });
                removeAbortListener = () => task.signal.removeEventListener("abort", cancelRemote);
                const result = await feature.invoke("optimize", {
                    draft: original,
                    requestId,
                    ...(recentContext ? { context: recentContext } : {}),
                    ...(previousSuggestions.length > 0 ? { previousSuggestions } : {}),
                }, { sessionKey, agentId: context.agentId });
                if (task.signal.aborted || !isCurrent(sessionKey, attemptId)) {
                    clearProposal(sessionKey, attemptId);
                    return;
                }
                if (composer.draft !== original) {
                    clearProposal(sessionKey, attemptId);
                    await task.propose(composer.draft, { title: "Draft changed while optimizing — keep your edits" });
                    clearProposal(sessionKey, attemptId);
                    return;
                }
                if (!result.changed) {
                    clearProposal(sessionKey, attemptId);
                    await task.propose(original, {
                        title: tryingAnother
                            ? "No different alternative — keep your draft"
                            : "No changes needed — draft is already clear",
                    });
                    clearProposal(sessionKey, attemptId);
                    return;
                }
                const history = proposals.get(sessionKey) ?? [];
                proposals.set(sessionKey, [...history, result.optimized].slice(-10));
                host.ui.invalidate();
                await task.propose(result.optimized, { title: "Optimized prompt — click ↻ for another" });
                clearProposal(sessionKey, attemptId);
            }
            catch (error) {
                if (!task.signal.aborted && isCurrent(sessionKey, attemptId)) {
                    task.fail(error instanceof Error ? error.message : String(error));
                }
            }
            finally {
                removeAbortListener?.();
            }
        };
        host.ui.registerAction({
            id: "optimize-prompt",
            label: "Optimize prompt",
            icon: "pencilSparkles",
            placement: "composer",
            resolve: ({ draft }) => ({
                hidden: !showButton,
                disabled: !draft?.trim(),
            }),
            run: (context) => runOptimization(context),
        });
        host.ui.registerAction({
            id: "optimize-prompt-again",
            label: "Try another rewrite",
            icon: "refresh",
            placement: "composer",
            resolve: (context) => ({
                hidden: !showButton || !(proposals.get(context.sessionKey)?.length),
                disabled: !context.draft?.trim(),
            }),
            run: (context) => {
                const previousSuggestions = proposals.get(context.sessionKey) ?? [];
                if (previousSuggestions.length === 0)
                    return;
                return runOptimization(context, previousSuggestions);
            },
        });
    },
});
