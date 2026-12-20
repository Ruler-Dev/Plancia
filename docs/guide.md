# Plancia user guide

[Home](../README.md) · [Windows releases](https://github.com/Ruler-Dev/Plancia/releases) · [Glimmer setup](../GLIMMER.md)

## First launch

Start Plancia from the Start menu. **Overview** shows the active model, recent request latency and throughput, and hardware use. The proxy address is clickable. Copy it to configure any OpenAI-compatible client. Open **Settings** to install or detect tools. The first-run banner links to the same controls.

Local addresses use loopback by default.

| Service | Default | Purpose |
| --- | --- | --- |
| Desktop UI | `http://127.0.0.1:8894` | Local app and control API |
| Agent endpoint | `http://127.0.0.1:8895/v1` | Stable endpoint for all clients |
| Model server | `http://127.0.0.1:8891/v1` | Current engine, configurable per preset |

If an older instance is already running, exit it from the tray first. Closing the window during a benchmark minimizes it. Exiting the application normally stops its own engine unless you have enabled the option to keep it running. Plancia never shuts down an independently launched server.

### Files and backups

Installed copies store their data under `%APPDATA%\Plancia\data`. Source checkouts use `data/`. These profiles are separate. To use an existing profile, set `PLANCIA_DATA` to its absolute path before launching Plancia. Do not have two instances write the same profile. Back up the entire folder before moving it. Engine and model files remain in their own locations.

| File or directory | Contents |
| --- | --- |
| `settings.json` | Ports, routing, download limits and client preferences |
| `presets.json` | Launch commands, GPU selection and required files |
| `catalog.json` | Download destinations, pinned revisions and checksums |
| `library.json` | Local prompts and skills |
| `benchmark.json` | Results, including prompts and answers |
| `wiki/` | Your original Personal Wiki |
| `wikis/<id>/wiki/` | Markdown pages belonging to one project |
| `wiki-spaces.json` | Project names and local identifiers |
| `logs/` | Engine diagnostics, potentially including local paths |

Treat the entire profile as private. Screenshots in this repository come from a separate demo profile. The release installer bundles only the application and its runtime dependencies.

## GPU monitoring

Overview shows temperature, GPU load and board power for each NVIDIA GPU. Use System monitor to compare the last 5, 15 or 30 minutes. Temperature and power graphs include observed minimum, average and maximum values. The driver also reports fan percentage, graphics clock, power limit and free VRAM where available. Memory busy is the percentage of time spent reading or writing device memory. VRAM occupancy is shown separately. A dash means the driver did not provide that sensor.

## Engines and models

In **Settings**, inspect available model formats and installation status. Review the Hugging Face repository, revision, file size, license and destination before downloading. Large downloads use a queue and support resuming. Plancia verifies SHA-256 when the catalog provides a checksum. Model conversion requires the matching engine toolchain and free disk space. Converted outputs occupy additional space.

The example root is `C:\AI`. `PLANCIA_AI_ROOT` selects the engine discovery root. Adjust executable paths and required files in `presets.json` for installations elsewhere. Plancia can check for updates to custom source builds. Updating a stock engine does not incorporate private changes in a local fork.

In **Models**, choose a preset and check its required files. An active model must be stopped before changing its preset. Save a copy to experiment. Context and output limits are synchronized with known launch flags. The advanced editor accepts one argument per line. Use a memory plan when available and leave room for desktop applications.

### Qwen4 35B-A3B

The [Windows fork of Qwengine](https://github.com/Ruler-Dev/Lightning-Infer/blob/master/engines/QWENGINE-WINDOWS.md) supports a target GPU and a separate device for the DFlash2 drafter and vision. The example uses devices 0 and 1 in PCI bus order. The server runs one generation at a time. `--max-pending 16` allows 16 additional requests in the queue. Client timeouts can still expire on long jobs.

### Mistral 5 Nano on two GPUs

If Basalt reports insufficient expert cache memory during startup in peer mode, Plancia tries the opposite GPU order. For the 1,048,576-token preset it can make a third attempt with 524,288 tokens and the original GPU order. The saved preset and slot count stay unchanged. Overview shows the active window and Activity records each retry. Explicit GPU shares disable this automatic reordering.

When Nano runs at 524,288 tokens, the Plancia proxy checks OpenAI chat completions from local and Tailscale clients using Basalt's chat template and tokenizer. At 400,000 input tokens, Nano summarizes older conversation turns locally. Plancia keeps system instructions and the latest user task, checks the new prompt size and reserves room for output. Client history stays intact. A summary can omit details and the first pass can take several minutes. Recent summaries are cached in memory for reuse for up to an hour. If the latest task alone is too large, or the summary cannot be produced safely, the proxy returns HTTP 422 instead of silently cutting the task. This feature does not apply to direct engine calls.

### Mistral 5 Flash

The 422B preset uses the dedicated Lightning Infer server, a converted artifact and its matching original GGUF. The optional `--placement` file prioritizes frequently routed experts. The example requests a 262,144-token context and two NVIDIA GPUs. Expect roughly 96–100 GiB of host memory for experts, plus application overhead. Capacity depends on free RAM and VRAM.

Build the Lightning Infer target `infernix_mistral5_run` with CMake and Ninja first. Then run [build-flash.ps1](../native/build-flash.ps1) with `-Source`, `-BuildDir`, `-Work` and `-Out` for your setup. The script reuses the built libraries and compiles the HTTP frontend. On workstations using `C:\AI\infernix` or `PLANCIA_INFERNIX_ROOT`, Plancia coordinates GPU access with `gpu.lock`. The Flash preset requires this workspace and checks both GPUs before loading.

The server accepts JSON and SSE chat completions. A single generator serves queued requests. The server reuses a prefix when the next prompt extends the exact token history. The Mistral 5 Flash preset enables experimental `--mtp` by default. It loads a predictor that proposes tokens for the target to verify. Chat starts at temperature zero for this preset and keeps a separate temperature preference. The Plancia proxy defaults to zero for Flash chat requests that omit temperature and use no penalties. Explicit client temperatures are preserved. Turn off MTP in the model editor and reload Flash to free the extra memory. This adds about 3.1 GiB of pinned memory. Sampling and penalties select ordinary decoding. A request can disable proposals with `"plancia_mtp": false`. Use `--fixed-placement` to keep expert placement constant for A/B tests. Run `node test/flash-live.js` only against a running server with both flags. The test compares complete greedy messages and checks that proposals were actually accepted. Keep MTP disabled when exact reproducibility matters.

## Connecting agents

1. In **Settings** choose installed clients and a model. Pi uses npm. OpenCode, T3 Code and Orca use WinGet. DeepSeek Harness requires an existing desktop profile.
2. Apply the configuration. Backups are created before rewriting supported profiles. Restart existing client sessions so they reload the provider list.
3. In T3 Code, select Pi or OpenCode as the provider. In Orca, choose the configured CLI. Select a model under the Plancia provider.
4. Enable automatic model switching for requests that should load a different engine. Without this option, requests go to the current model. If several presets share a model ID, start the desired preset first.

The proxy groups waiting requests by model and waits for active requests to finish before switching. Each engine controls how many requests generate simultaneously. A 10-agent launch can therefore queue requests even when every client connects immediately. Benchmarks, model conversions, document imports and manual starts can temporarily prevent a switch.

### Pin an automatic preset

When several configurations share a model ID, add an `autoPresets` entry to your local `settings.json` and restart Plancia. For example, with the Looped adapter installed and a matching preset in Models, use `"autoPresets": {"qwen3.8-flash-next": "infernix-looped"}`. Use the exact IDs from your local presets. This setting applies to automatic starts from API clients.

A missing or disabled pinned preset makes the automatic start fail. You can still start another configuration manually in Models. Requests use that configuration while it is loaded. After you unload it, the next automatic start uses the pinned preset again. Remove the entry and restart to restore normal selection.

### Conversation handoff

The safest way to continue work is to send the same message history to the next model. Optional handoff appends a short extract of prior turns to the next user message. This is an extractive summary. It can omit details and does not restore a tool session or model state.

Clients without a replayable history can share a private random `X-Plancia-Session` header of 24–128 alphanumeric characters per conversation. Use a different value for every unrelated task. With handoff enabled, bounded excerpts of user messages and completed chat responses are retained in memory for up to six hours. Separate reasoning and tool fields are excluded. Closing Plancia clears these excerpts.

### Remote access

Tailscale is optional. The control UI stays local by default. On Windows with Node.js installed, set `"tailDashboard": true` in the local settings file, enable Tailscale in Plancia and restart. This grants full dashboard control to untagged devices owned by the same Tailscale user, subject to tailnet permissions. Use `http://<Tailscale IPv4>:8894/` or port 80. For `http://plancia.local/`, map that name to the private IPv4 address in the client hosts file. Turn off Tailscale in Plancia to stop both remote listeners. The proxy can listen on your Tailscale IP. Set `PLANCIA_SWAP_KEY` in the server environment and send its value as a Bearer token to switch engines from another computer. This key protects remote switching. Access to the currently running model depends on your tailnet access rules. Keep the proxy off the public Internet.

## Benchmarking

1. Select the tasks or a saved suite. The industrial collection has 24 exercises with numerical scoring. Review the criteria on tasks that require manual assessment.
2. Choose the active model or put several presets in order. Verify that every required file is available. If a selected model is already active, it runs first.
3. Pick one, three or five repetitions. Set an adequate output limit for code or geometry. Short limits can truncate an otherwise correct answer.
4. Compare generation throughput, prefill, time to first token, answer quality and load time separately. Engine-reported timings and proxy estimates have separate labels. A streaming fragment can contain more than one token.
5. Open an answer to inspect its prompt and output. OBJ, STL and supported geometry data can be viewed directly. Review generated JavaScript or HTML before choosing to run its sandboxed preview. Previews pause during benchmark runs.

## Library and Wiki

Use **Library** to import Markdown skills and save reusable prompts. The workflow inspired by [AI Hero](https://www.aihero.dev/skills-grill-with-docs) links each step to its prerequisites. Review dependencies before installing a skill in [Pi](https://pi.dev/docs/latest/skills) or [OpenCode](https://opencode.ai/docs/skills/). Local edits are protected from silent replacement.

**Glossaries** supports English and Italian. Search names, descriptions and examples, change the ordering or ask an agent to help identify a term. English translations were produced with Argos Translate and reviewed in part. The 135 themed guides add context to groups of terms. Check specialist definitions before relying on them.

The **LLM Wiki** maps terms, disciplines and skills. Drag to rotate, use Shift and drag to pan, scroll to zoom, or pause animation with Space. A focused entry shows its immediate links. The overview samples a subset of nodes to keep the graph legible. Links derived from text can include homonyms.

Under **Documents**, add UTF-8 text, Markdown or text-based PDF files up to 25 MiB. PDF reading requires Python 3.11 and `py -3.11 -m pip install pypdf`. Start a local model for extraction. Review generated entries and sources before sharing the Wiki folder with an agent. The open-folder and copy-path controls point to your personal Markdown files.
## Project Wikis

Open **LLM Wiki** and choose **New Wiki**. Name the project and upload a PDF,
Markdown or text file. The active local model extracts entries when available.
Use **My documents** to check progress and open that project's folder. Select
**Personal** for documents saved before project Wikis were added. The
**Glossary** map stays separate from all uploaded files.

## Parallel local agents

Select a preset with a separate model ID for parallel work. For a compatible
Windows Qwengine fork use `--max-running 10 --ctx 32768 --prefill-chunk 64
--spec none --snapshots 1 --no-vision --max-pending 16` without draft, vision
device or disk-cache flags. For Basalt 0.10.0 use `--max-running 10` on a
supported model. Capacity depends on the loaded weights and available KV memory.
A long single-session context setting does not allocate ten independent windows.
