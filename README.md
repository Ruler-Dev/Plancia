<p align="center">
  <img src="ui/icon.png" width="84" height="84" alt="">
</p>
<h1 align="center">Plancia</h1>
<p align="center"><strong>Run local models, route agents and compare their answers on Windows.</strong></p>
<p align="center">
  <a href="https://github.com/Ruler-Dev/Plancia/releases/latest"><img alt="Download for Windows x64" src="https://img.shields.io/badge/Download-Windows_x64-ff843f?style=for-the-badge"></a>
  <a href="https://github.com/Ruler-Dev/Plancia/releases/download/v0.2.0/Plancia-tour.mp4"><img alt="Watch the 25-second tour" src="https://img.shields.io/badge/Watch_tour-25_seconds-ae90ff?style=for-the-badge"></a>
</p>

![Plancia overview with live request metrics and two GPU memory charts](docs/media/dashboard.png)

Plancia gives Pi, OpenCode and other OpenAI-compatible clients one local endpoint. Request a model by name. Plancia can wait for active responses to finish, unload its current engine, load the next model and forward the waiting requests. A server you launched outside Plancia stays under your control.

[Installation](#installation) · [Benchmarks](#benchmarks) · [Knowledge graph](#knowledge-graph) · [User guide](docs/guide.md) · [Build from source](#build-from-source)

## Installation

1. Download **[Plancia Setup for Windows x64](https://github.com/Ruler-Dev/Plancia/releases/download/v0.3.0/Plancia-Setup-0.3.0-x64.exe)**. Compare its SHA-256 with the checksum on the [release page](https://github.com/Ruler-Dev/Plancia/releases/tag/v0.3.0). This preview is unsigned.
2. Run the installer and open **Settings**. Select your engines and clients. The desktop runtime is included. Engines, model weights, drivers and optional clients are separate downloads.
3. In **Models**, check the executable, weights, memory and context for a preset. Start it, then use **Chat** or connect a client to `http://127.0.0.1:8895/v1`.

The included presets illustrate a dual-NVIDIA setup. Adjust their paths and GPU choices to match your machine. The Windows application stores settings and user files in `%APPDATA%\Plancia\data`. Existing source installations keep their own data folder.

## Benchmarks

Choose tasks, order the models, then select the number of repetitions. Compare time to first token, prompt processing, generation speed and answer quality. The 49 built-in tasks include 24 automatically scored numerical problems in electronics, automotive engineering, manufacturing and related fields. Inspect generated OBJ, STL and Three.js work directly from a result.

| Build a suite | Inspect each answer |
| --- | --- |
| [![Task selection and run settings](docs/media/benchmark.png)](docs/media/benchmark.png) | [![Comparison of two runs](docs/media/compare.png)](docs/media/compare.png) |

![Interactive WebGL matrix with one row per model and one column per prompt](docs/media/charts.png)

## Knowledge graph

Explore **28,585 entries across 30 English and Italian glossaries**. Search by term, definition or example. Follow links from a concept to related entries and skills, or choose **New Wiki** to give a project its own documents, queue and Markdown folder. The built-in glossary stays separate. Drawing and illustration, physics engines and programming languages are preview collections with 611, 440 and 476 entries respectively.

![LLM Wiki showing connections among disciplines, skills and terms](docs/media/wiki.png)

| Follow a connection | Search by description |
| --- | --- |
| [![A focused view of prefill and its connections](docs/media/term.png)](docs/media/term.png) | [![Searching for a graphics issue in plain language](docs/media/search.png)](docs/media/search.png) |

Screenshots and the [video tour](https://github.com/Ruler-Dev/Plancia/releases/download/v0.2.0/Plancia-tour.mp4) use synthetic requests and simulated hardware activity. They illustrate the controls. For reproducible measurements, run a suite on your own hardware.

## Engines and agents

| Engine | Example preset | Execution |
| --- | --- | --- |
| [Lightning Infer](https://github.com/Ruler-Dev/Lightning-Infer) | Qwen3.8 Flash Next, Mistral 5 Flash, experimental LI-Nano | Dedicated native servers |
| [Qwengine](https://github.com/Ruler-Dev/Lightning-Infer/tree/master/engines/qwengine) | Qwen4 35B-A3B | Windows fork with optional second GPU for DFlash2 and vision |
| [Basalt](https://github.com/jesdga95/basalt) | Mistral 5 Nano, [Muse Glimmer 1.5](GLIMMER.md) | Model-specific slots and KV pool |
| Strata | DeepSeek V4.1 Flash | Local Strata setup and model pack |

The [user guide](docs/guide.md) covers automatic switching, queue limits, connecting T3 Code through Pi or OpenCode, installing skills, and keeping private documents out of a checkout.

### LI-Nano on two Blackwell GPUs

Basalt remains the standard Nano preset. Select **LI-Nano** manually for
the experimental Lightning Infer NVFP4 target. Frequent experts move into VRAM every 128 tokens and at turn boundaries.
The initial benchmark was slower than Basalt.
Selecting this preset leaves client defaults unchanged.

Build the `infernix_mistral5_run` target from the
[Nano branch](https://github.com/Ruler-Dev/Lightning-Infer/tree/mistral5-nano)
first. Use `native/build-flash.ps1 -Nano -Out C:\AI\infernix\bin-m5\flash-server-nano.exe`
with the corresponding source and build directories. The preset needs the
compact artifact and its four original shards. Weights and binaries are
not included. Existing installations retain their own preset file.

The server accepts text and tools on loopback. It defaults to greedy
decoding, using four-row MTP windows for up to 8,192 generated tokens.
Sampling, penalties or `plancia_mtp: false` use serial decoding. The
262,144-token context is shared by the input and response. The default uses SIMT for the NVFP4 experts. Adding
`--nano-fp4 2` enables approximate Blackwell MMA. It changed outputs
without improving throughput on the original test system. Use `node test/li-nano.js` offline
or `node test/flash-live.js li-nano` with the fixed-placement server running.

For a multi-turn test use `node test/nano-conversation.js requests.jsonl 8891 2048 warm`.
The last user message of each JSONL request is the next question. The
test sends the actual generated replies back to the server and prints
only timing and cache statistics. Restart the server with the same
placement and replace `warm` with `fixed` to suppress promotions. The
comparison includes the cost of swaps. CPU and GPU reductions can differ,
so changing placement may affect subsequent text and MTP acceptance.

## Build from source

Use Windows 11 x64 and Node.js 24. Run these commands from the repository root in PowerShell.

```powershell
npm ci
npm start
```

For the server alone, run `npm run server` and open [the local dashboard](http://127.0.0.1:8894). To create the installer, run `npm run dist:win`. The output is in `dist/`.

| Check | Command |
| --- | --- |
| Client and proxy smoke test | `npm test` |
| Dashboard and benchmark logic | `npm run test:dashboard` |
| Engine setup, swapping and Wiki | `npm run test:integrations` |
| Bilingual glossary checks | `npm run test:glossaries` |
| Isolated Electron UI | `npm run test:desktop` |

To check the packaged server with a clean temporary profile after building, run the following in PowerShell. It needs local ports 18994 and 18995.

```powershell
$previous = $env:ELECTRON_RUN_AS_NODE
try {
  $env:ELECTRON_RUN_AS_NODE = '1'
  & .\dist\win-unpacked\Plancia.exe "$PWD\test\packaged.cjs" | Out-Host
  if ($LASTEXITCODE) { throw 'Packaged server check failed' }
} finally {
  $env:ELECTRON_RUN_AS_NODE = $previous
}
```

These suites use fixtures and simulated engines. The optional [native Flash test](test/flash-live.js) requires a running model. Read the [setup instructions](docs/guide.md#mistral-5-flash) first.