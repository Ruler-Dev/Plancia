# Muse Glimmer 1.5 su Basalt

Richiede Basalt 0.10.0 o successivo per Windows x64 e il pacchetto NVFP4. Il preset è disponibile in Plancia e rimane inattivo finché motore e pesi non sono presenti.

## Modello

| Voce | Valore |
| --- | --- |
| Repository | `jesdga/Muse-Glimmer-1.5-Basalt` [3] |
| File | `Muse-Glimmer-1.5-30B-NVFP4.basalt` |
| Dimensione | 19.307.681.408 byte (17,98 GiB) |
| SHA-256 | `81e22de281e86879333edc91f5a0b1c9e0bbd98c58f9a6da013921260cab385e` |
| Contenuto | pesi NVFP4 di Meta, tokenizer, visione e drafter DFlash 2 |
| Licenza | Apache-2.0, più la Usage Policy di Meta |

Il repository è dell'autore di Basalt, non di Meta. Il modello originale è `meta-models/Muse-Glimmer-1.5-30B` [4].

## Flag scelti

| Flag | Motivo |
| --- | --- |
| `--gpu 0` | Una scheda sola. Negli altri preset la GPU 0 è la RTX PRO 4000 da 24 GB. |
| `--kv int8` | Circa metà della memoria di `fp16`. È l'impostazione delle misure di qualità pubblicate. |
| `--max-context 262144` | Scelta prudente per 24 GB. Il modello arriva a 1.048.576. |
| `--vision dynamic` | Unica modalità supportata per Glimmer. |
| `--health-loading 503` | Plancia mostra l'avanzamento e non considera pronto un modello in caricamento. |
| `--fit-max-tokens` | Riduce la risposta massima allo spazio rimasto, invece di rispondere 400. |

`--spec` non serve: con questo file il valore predefinito è 16. `--gpu-mode peer` **non è supportato**: per usare due schede servono `--gpu 0,1 --gpu-mode split`, anche nel piano memoria.

I livelli di effort sono `low`, `medium`, `high` e `xhigh`. Il ragionamento non si può disattivare: `none` equivale a `low`.

## Endpoint

Motore su `http://127.0.0.1:8891`, id del modello `muse-glimmer-1.5`. I client usano il proxy di Plancia, `http://127.0.0.1:8895/v1`.

- `/v1/chat/completions`, `/v1/completions`, `/v1/responses`: API OpenAI
- `/v1/messages`: API Anthropic
- `/v1/models`, `/health`, `/metrics`, `/docs`

## Percorsi

| Variabile d'ambiente | Predefinito |
| --- | --- |
| `PLANCIA_GLIMMER_ENGINE_DIR` | `C:\AI\engines\basalt-0.10.0\basalt-v0.10.0-windows-x64` |
| `PLANCIA_GLIMMER_MODEL_DIR` | `C:\AI\models\muse-glimmer-1.5-basalt` |

Servono percorsi assoluti: con uno relativo `preset()` restituisce `null`, e `catalog()` fa lo stesso se è relativo quello del modello. Le variabili contano quando si chiamano le due funzioni: dopo l'aggiunta a `data/*.json` i percorsi restano quelli salvati. Se scegli una cartella sotto `C:\Users`, il nome utente finisce in quei file.

## Procedura

1. Scarica il motore (98 MB), controlla l'hash ed estrailo:

   ```powershell
   $dir = 'C:\AI\engines\basalt-0.10.0'
   $zip = "$dir\basalt-v0.10.0-windows-x64.zip"
   New-Item -ItemType Directory -Force $dir | Out-Null
   curl.exe -fL -o $zip https://github.com/jesdga95/basalt/releases/download/v0.10.0/basalt-v0.10.0-windows-x64.zip
   if ((Get-FileHash $zip).Hash -ne '4b73a23ae413702caa71bf60c27fcbc089a5cdb1756b135b4dc9d1ab848a19b6') { throw 'SHA-256 diverso' }
   Expand-Archive $zip $dir
   ```

2. Prepara l'ambiente Python del server e controlla i requisiti. `doctor` interroga anche la GPU:

   ```powershell
   Set-Location C:\AI\engines\basalt-0.10.0\basalt-v0.10.0-windows-x64
   uv sync
   .\bin\basalt.exe --version   # atteso: v0.10.0
   .\bin\basalt.exe doctor
   ```

   Servono un driver NVIDIA R580 o successivo e cuBLAS 13 [5].

3. Verifica che il preset e il modello siano elencati. Per le installazioni antecedenti importa le rispettive voci da `server/defaults.json`.
4. Scarica il modello dalla scheda Download: Plancia verifica l'SHA-256.
5. Premi **Piano memoria**, poi **Avvia**. Se la memoria non basta, riduci il contesto o usa `--kv nvfp4`.
6. A modello pronto, `http://127.0.0.1:8891/v1/models` deve elencare `muse-glimmer-1.5`.

Test del modulo, senza GPU né rete esterna: `node test/glimmer.js`.

## Limiti

- **Memoria non provata** sulla PRO 4000. La guida indica 14,6 GiB di pesi sulla scheda principale. A 262.144 token la cache globale `int8` aggiunge circa 1,7 GiB (6,9 KiB per posizione), oltre a cache locali, drafter e buffer.
- **Velocità non stimabile da qui**: i 292 tok/s in conversazione pubblicati sono di una RTX 5090 [2].
- **Qualità**: rispetto al BF16 di Meta, 93,09% di accordo sul primo token con `--kv int8` [3].
- **Video**: Basalt lo supporta per Glimmer, ma il preset dichiara solo le immagini, l'unica capacità visiva prevista da Plancia. Su Windows servono anche le DLL FFmpeg [5].
- **Versione recente**: modello e supporto sono usciti da pochi giorni.

## Fonti

1. [Basalt 0.10.0, note di rilascio](https://github.com/jesdga95/basalt/releases/tag/v0.10.0) e [release.json](https://github.com/jesdga95/basalt/releases/download/v0.10.0/release.json). Il contenuto dell'archivio Windows è stato letto dall'indice dello zip.
2. [Guida Basalt a Muse Glimmer 1.5](https://github.com/jesdga95/basalt/blob/v0.10.0/docs/models/museglimmer.md)
3. [Pacchetto su Hugging Face](https://huggingface.co/jesdga/Muse-Glimmer-1.5-Basalt)
4. [Modello originale di Meta](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B)
5. [Requisiti di Basalt](https://github.com/jesdga95/basalt/blob/v0.10.0/docs/platforms.md), [flag](https://github.com/jesdga95/basalt/blob/v0.10.0/data/flags.toml) e [API](https://github.com/jesdga95/basalt/blob/v0.10.0/docs/api.md)
