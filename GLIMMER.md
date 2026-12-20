# Muse Glimmer 1.5 on Basalt for Windows

[Plancia guide](docs/guide.md) · [Basalt model notes](https://github.com/jesdga95/basalt/blob/v0.10.0/docs/models/museglimmer.md) · [Model package](https://huggingface.co/jesdga/Muse-Glimmer-1.5-Basalt)

Use Basalt 0.10.0 for this preset. You can keep an older installation for other models in a separate directory. The preset becomes available when the required executable and weights are present.

## Install the engine

Review the [Windows requirements](https://github.com/jesdga95/basalt/blob/v0.10.0/docs/platforms.md) and install uv. Run the following in PowerShell.

```powershell
$dir = 'C:\AI\engines\basalt-0.10.0'
$zip = "$dir\basalt-v0.10.0-windows-x64.zip"
New-Item -ItemType Directory -Force $dir | Out-Null
curl.exe -fL -o $zip https://github.com/jesdga95/basalt/releases/download/v0.10.0/basalt-v0.10.0-windows-x64.zip
if ((Get-FileHash $zip).Hash -ne '4b73a23ae413702caa71bf60c27fcbc089a5cdb1756b135b4dc9d1ab848a19b6') { throw 'Unexpected archive SHA-256' }
Expand-Archive $zip $dir
Set-Location "$dir\basalt-v0.10.0-windows-x64"
uv sync --frozen --python 3.14 --no-build
.\bin\basalt.exe --version
.\bin\basalt.exe doctor
```

The last command checks the GPU environment. Run it when the GPU is available.

## Install the model

In **Downloads**, choose the Glimmer package. Check the original [Meta model card](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B) and the packager's terms. The Basalt package includes the NVFP4 weights, tokenizer, vision support and DFlash 2 drafter.

| Property | Value |
| --- | --- |
| File | `Muse-Glimmer-1.5-30B-NVFP4.basalt` |
| Size | 19,307,681,408 bytes |
| SHA-256 | `81e22de281e86879333edc91f5a0b1c9e0bbd98c58f9a6da013921260cab385e` |
| Model directory | `C:\AI\models\muse-glimmer-1.5-basalt` |

For a different location, edit the saved preset and catalog paths. The preset generator accepts absolute paths via `PLANCIA_GLIMMER_ENGINE_DIR` and `PLANCIA_GLIMMER_MODEL_DIR`. Existing profiles retain their saved paths.

## Run and connect

Select the preset under **Models**. Check the memory plan before starting. The example uses GPU 0, an INT8 KV cache, dynamic vision, a 262,144-token context and up to ten active requests. Concurrent requests share the available KV pool. Reduce the context or the number of active requests if memory is tight. For split mode, use `--gpu 0,1 --gpu-mode split` in both the memory plan and launch arguments. Peer mode is unsupported for this model.

While loading, the server reports HTTP 503. Once ready, the default engine endpoint `http://127.0.0.1:8891/v1/models` lists `muse-glimmer-1.5`. Give clients the stable Plancia endpoint `http://127.0.0.1:8895/v1`.

See the [server flags](https://github.com/jesdga95/basalt/blob/v0.10.0/data/flags.toml) and [API](https://github.com/jesdga95/basalt/blob/v0.10.0/docs/api.md). Run `node test/glimmer.js` to check the preset offline.
