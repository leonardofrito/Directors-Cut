[![Watch the Director’s Cut demo on YouTube](https://img.youtube.com/vi/Qbaz_HbrWo4/hqdefault.jpg)](https://www.youtube.com/watch?v=Qbaz_HbrWo4)

[**Watch the 2-minute demo →**](https://www.youtube.com/watch?v=Qbaz_HbrWo4)

![Director’s Cut — Create locally.](docs/images/directors-cut-banner.png)

Create characters, props and locations, then bring them together in reference-driven video. Director’s Cut connects to your own ComfyUI and uses **Qwen-Image 2.1**, **MiniMax H3 REF2VA** and the official **Comfy SDK**.

## Download

[Source archive (.tar.xz)](https://github.com/leonardofrito/Directors-Cut/releases/download/v0.1.0-rc.10/DirectorsCut-0.1.0-rc.10-source.tar.xz)

[**Download for Windows — 0.1.0-rc.10**](https://github.com/leonardofrito/Directors-Cut/releases/download/v0.1.0-rc.10/DirectorsCut-0.1.0-rc.10-windows-x64.exe) · [All release files](https://github.com/leonardofrito/Directors-Cut/releases/tag/v0.1.0-rc.10)

| Platform | Available download |
| --- | --- |
| Windows x64 | [Download the EXE](https://github.com/leonardofrito/Directors-Cut/releases/download/v0.1.0-rc.10/DirectorsCut-0.1.0-rc.10-windows-x64.exe) — Python included |
| macOS | [Download the source package](https://github.com/leonardofrito/Directors-Cut/releases/download/v0.1.0-rc.10/DirectorsCut-0.1.0-rc.10-source.zip) — native app not published yet |
| Linux | [Download the source package](https://github.com/leonardofrito/Directors-Cut/releases/download/v0.1.0-rc.10/DirectorsCut-0.1.0-rc.10-source.zip) — native executable not published yet |

[Quick Start](packaging/QUICKSTART.md) · [Release notes](https://github.com/leonardofrito/Directors-Cut/releases/tag/v0.1.0-rc.10)

A compatible ComfyUI installation and model files are required separately. The current Windows build is an unsigned release candidate.

## What's new in rc.10

### Pi-H3 video
- Choose a two-step or four-step Pi-H3 DWD pass with MiniMax H3 Base Ref2VA INT8. Select the matching adapter and use a GPU with at least 12 GB of VRAM. Turn Pi-H3 off to use the standard recipe.
- Review a draft before rendering the final resolution. Reuse cached latents when available or upscale a selected take with RTX or ReCaVSR.

### Audio studio
- **Create voice** turns a description of tone, accent and delivery into spoken dialogue.
- **Clone voice** reads new lines in a saved or uploaded voice. Start with 5–25 seconds of clean speech.
- **Voice swap** replaces the voice in an audio file or video. Save voices for reuse and preview results in the studio. Only use voices you have permission to use.

### Motion and Character Swap
- New edits use **TARA Motion Edit** exclusively. The separate Character Swap 1 and Character Swap 2 modes have been removed from the editor.
- Start from an uploaded clip or a completed take. Select a range, add character references and describe what should change. TARA works directly from the clip without an initial person detection pass.
- Review individual cuts and regenerate the ones that need work. Keep the source audio or apply a replacement soundtrack.

### Assets, controls and reliability
- Organize assets into projects and folders, import local images and insert references as @mentions. Switch models and LoRAs from the quick picker.
- Settings → Connection now includes a generation failsafe. It starts enabled at 30 minutes and adjusts from 1 to 180 minutes. Each generation gets its own limit. Queue wait time is excluded. Check ComfyUI if the studio cannot confirm cancellation.
- MCP tools support asset imports, study references and Pi-H3 settings. The model catalog includes optional acceleration and upscale files. Qwen Image 2.1 Lightning is available through a manual link.

[Motion guide](docs/second-take.md) · [Release notes](packaging/RELEASE-NOTES.md)

## What you can make

![Assets workspace: build characters with presets, prompts and image references.](docs/images/directors-cut-assets.png)

- Characters, props and locations from presets, written prompts and image references.
- Image edits, alternate views and character details.
- H3 REF2VA videos using saved assets and optional motion or audio references.
- Project libraries with generation history, approved takes and reusable settings.

Optional local prompt enhancers and an MCP bridge are available. MCP host integration is still awaiting end-to-end user testing; it is not required to run the app.

![Video workspace: bring saved characters and locations together as references.](docs/images/directors-cut-video.png)

## Getting started

Start ComfyUI, launch Director’s Cut and configure the connection to your ComfyUI installation and models folder. Missing catalog models have explicit downloads with pause/resume and file verification.

See [Quick Start](packaging/QUICKSTART.md) for installation and [ComfyUI connection](docs/comfy-connection.md) for Portable, Desktop, manual or remote setups.

## Models

Images use Qwen-Image 2.1. Video uses H3 REF2VA, with separate original, optional VSA and recommended Omni recipes. Selecting an Omni checkpoint chooses its matching recipe.

Model files are downloaded from their original publishers. Compatible Standard and optional GGUF formats are listed independently from text encoders and VAEs. Community variants are labelled; model licenses remain separate from the app license.

- [Model setup](docs/model-setup.md)
- [Downloads and supported variants](docs/model-downloads.md)
- [Image prompting and enhancers](docs/image-direction.md)
- [Assets and references](docs/asset-library.md)
- [Video workflows](docs/video-workspace.md)
- [Edit the default prompts](docs/editing-prompts.md)
- [Optional MCP setup](docs/mcp.md)

## Run from source

Use Python 3.12, or install [uv](https://docs.astral.sh/uv/). Download and extract the source package first.

**Windows:** run `setup.bat`, then `Start Director's Cut.bat`.

**macOS / Linux:**

```sh
sh setup.sh
sh start.sh
```

Open `http://127.0.0.1:7860`. Dependencies stay in the project's `.venv`; ComfyUI's environment is separate.

The Windows source launcher permits private-network access. The EXE uses localhost by default. For connection details, custom ports and remote models folders, read [ComfyUI connection](docs/comfy-connection.md).

## Development

The app uses an aiohttp backend, plain HTML/CSS/JavaScript and JSON project storage. No frontend build is needed. `tools/build_release.py` creates a native package on its target operating system.

Run checks relevant to your change. For the model downloader:

```sh
python -m unittest tests.test_model_downloads -q
```

Generation follows **Director’s Cut → Comfy SDK → Comfy API proxy → ComfyUI**. See the [official SDK guide](https://docs.comfy.org/development/api-development/sdks) and [self-hosted proxy guide](https://docs.comfy.org/development/comfyui-server/api-proxy).

## License

Director’s Cut's **application code is MIT licensed**. Model weights are not included and retain separate terms, including for local use. **MiniMax H3 has territorial and use restrictions**, also applicable to H3-based variants; the app's MIT license does not grant worldwide model or output rights. Read [Model licenses](docs/model-licenses.md) before using or distributing H3-based workflows. Dependency and reference notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
