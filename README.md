# Prompt Optimizer

An OpenClaw feature plugin that adds a sparkle (✨) **Optimize prompt** button to the Control UI composer. It rewrites a rough draft into a clearer, more specific, actionable prompt before you send it — and lets you review the rewrite first.

## Features

- **Composer toolbar button** — appears beside the attachment menu as a compact sparkle icon with the tooltip "Optimize prompt". It is available in existing sessions and on the New Session page (both the chat composer and the New Session composer).
- **Review before sending** — shows a working card ("Optimizing prompt…") and then a proposal. Nothing is sent until you choose **Use (Tab)** or **Dismiss (Escape)**.
- **Try another rewrite** — after a proposal appears, a refresh button appears next to the sparkle button to request a different alternative. The original draft stays untouched until you accept.
- **Undo-friendly** — accepting a proposal replaces the draft in one editor step, so Undo (or the receipt's Undo) restores your original text, including mentions.
- **Unchanged detection** — short, unambiguous drafts such as "What is 2+2?" are returned unchanged.
- **Configurable instructions and model** — edit the optimizer's rules (up to 4,000 characters) and optionally choose a model in the plugin settings.
- **Conversation-aware** — includes the last ~10 user/assistant messages (200 chars each, 2,000 chars total) as context, so the rewrite can resolve references to files, errors, and prior scope.
- **Optimization styles** — choose balanced, concise, or detailed in settings.
- **Safety checks** — screens draft/context for common prompt-injection patterns before calling the model, checks @ mentions, URLs, and paste placeholders survive the rewrite, and runs the host's credential redaction over model output.
- **Cancellable** — Cancel sends a request id to a cancel operation that aborts the in-flight host completion, not just the UI wait.
- **No tools, no session** — optimization runs through OpenClaw's host completion API in isolated agent-runtime mode with a 30-second timeout.

## Requirements

- OpenClaw 2026.12.8 or later (feature-plugin and native Control UI APIs are experimental and may change in future releases).
- Native plugin UI enabled (the default; gateway.controlUi.experimental.customPlugins set to false is an advanced opt-out).
- An authenticated Control UI origin (HTTPS or a browser-trusted loopback address such as http://127.0.0.1:18789/).

## Build and install locally

    npm install
    npm run build
    npm run validate
    openclaw plugins install .

Reload the Control UI tab after installing. The **Optimize prompt** button appears in the composer toolbar when you type a draft.

## Usage

1. Type a prompt in the composer.
2. Click the **Optimize prompt** sparkle button.
3. Review the proposed rewrite and choose **Use (Tab)** or **Dismiss (Escape)**.
4. If you want another version, click the **Try another rewrite** refresh button that appears while a proposal is showing. The sparkle button can also be clicked again to start a fresh optimization.

## Settings

Open **Settings → Plugins → Prompt Optimizer** (or /settings/plugins/prompt-optimizer).

- **Optimizer model** — optional model reference such as provider/model. Leave empty to use the current agent's model. Selecting a different model requires operator opt-in:

      {
        plugins: {
          entries: {
            "prompt-optimizer": {
              llm: { allowModelOverride: true },
            },
          },
        },
      }

  You can also restrict which models are allowed with llm.allowedModels.
- **Optimizer effort** — off (default), low, medium, or high; passed as reasoning effort to the host completion API.
- **Optimization style** — balanced (default), concise, or detailed. Detailed may use short numbered steps when the user asked for multiple things; it does not invent requirements.
- **Optimizer instructions** — rules the optimizer follows when rewriting drafts. Leave empty to use the built-in Kiro-style minimal-rewrite rules: keep intent, add no requirements/steps/tests/edge cases the user did not name, don't solve the task, keep open requests open, return already-clear prompts unchanged, replace hedging, split compound asks, preserve existing behavior, and cap at min(3× original length, 250 words). Literal tokens (@ mentions, URLs, file paths, code blocks) are preserved, and mention tokens are checked before accepting a rewrite.

Changes to plugin settings are read from the active runtime config on each optimization when available; if they do not apply immediately, run openclaw plugins reload prompt-optimizer or restart the Gateway.

## Development

    npm install
    npm run build      # tsc + openclaw plugins build
    npm test           # node:test suite for prompt guards and backend behavior
    npm run validate   # openclaw plugins validate --json

The backend entry is dist/index.js; the Control UI entry is bundled to dist/control-ui/<hash>/index.js and declared in openclaw.plugin.json by openclaw plugins build.

### Layout

- src/contract.ts — typed feature contract for the optimize operation.
- src/index.ts — backend handler; calls api.runtime.llm.complete in isolated agent-runtime mode.
- src/control-ui.ts — composer action and proposal/try-again UI.
- assets/icon.png — catalog icon (PNG, 256×256, < 512 KiB).

## Privacy and security

- The draft text is sent to the model configured for the current agent (or the configured optimizer model) through OpenClaw's normal model transport.
- The optimizer runs without model-callable tools and does not start or modify an agent session.
- No telemetry is collected by this plugin.
- Native plugin UI runs trusted JavaScript in the Control UI origin with the signed-in operator's Gateway permissions. Install only plugins you trust.

## Known limitations

- Conversation context is best-effort: it reads the last ~10 user/assistant messages from the active session (200 characters per message, 2,000 total) and ignores it if history is unavailable.
- Plugin APIs used here (feature-plugin, control-ui) are experimental and may require updates after OpenClaw upgrades.
- The configuration schema is attached to the generated manifest via a compatibility shim because defineFeaturePlugin does not currently accept configSchema directly. This relies on non-public metadata and was tested on OpenClaw 2026.12.8.
- Cancellation uses a requestId plus a cancel action to abort the in-flight host completion; if the Gateway cannot deliver cancel before the request settles, the call completes normally and the result is ignored.
- Optimize-before-send (first Send runs optimization) is not implemented; it would require a composer replacement or a send-interception API.
- File/folder attachment chips are not exposed to composer actions, so the mention guard covers text @ tokens, URLs, and paste placeholders only.

## License

MIT
