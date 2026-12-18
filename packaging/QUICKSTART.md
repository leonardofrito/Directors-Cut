# Director’s Cut — Quick Start

Create images, animate references, edit motion and produce dialogue with your own ComfyUI.

## Downloads

| Platform | Download | Setup |
| --- | --- | --- |
| Windows x64 | [Windows EXE](https://github.com/leonardofrito/Directors-Cut/releases/download/v0.1.0-rc.10/DirectorsCut-0.1.0-rc.10-windows-x64.exe) | Open the file; Python is included. |
| macOS | [Source package](https://github.com/leonardofrito/Directors-Cut/releases/download/v0.1.0-rc.10/DirectorsCut-0.1.0-rc.10-source.zip) | Extract, then follow the source instructions below. |
| Linux | [Source package](https://github.com/leonardofrito/Directors-Cut/releases/download/v0.1.0-rc.10/DirectorsCut-0.1.0-rc.10-source.zip) | Extract, then follow the source instructions below. |

[All release files and notes](https://github.com/leonardofrito/Directors-Cut/releases/tag/v0.1.0-rc.10)

Native macOS and Linux packages are not published yet. Their links above download source code, not an EXE or a ready-made app. The Windows build is currently unsigned.

Windows may show an unknown-publisher or SmartScreen warning because this release is not digitally signed yet.

## Before you start

The app's code is MIT licensed; models have separate terms. MiniMax H3's restrictions also apply to local use and H3-based variants. Read [Model licenses](https://github.com/leonardofrito/Directors-Cut/blob/main/docs/model-licenses.md), especially before deploying in the EU, UK, South Korea or US.

Install and start a compatible ComfyUI. Its required workflow nodes and model files are separate from Director’s Cut. Model downloads are available in the app; missing supported custom nodes can be installed from Connection → Workflow nodes. Restart ComfyUI after installation.

## Windows EXE

1. Download the EXE above and open it.
2. Connect Director’s Cut to your ComfyUI address and select its data/models folder.
3. Choose compatible models and download any missing catalog files.

The app opens in your browser. No Python installation or source checkout is needed for this EXE.

## macOS, Linux or source development

Install Python 3.12 or [uv](https://docs.astral.sh/uv/), then extract the source package.

On macOS and Linux:

```sh
sh setup.sh
sh start.sh
```

On Windows, run `setup.bat`, then `Start Director's Cut.bat`.

Open `http://127.0.0.1:7860` and configure the ComfyUI connection. See the [connection guide](https://github.com/leonardofrito/Directors-Cut/blob/main/docs/comfy-connection.md) for custom paths, ports and remote engines.

## First session

1. In Assets, create a project and import a character or generate one with Qwen Image 2.1.
2. In Video, add the character as a reference. For Pi-H3, select Base INT8 and choose two or four steps.
3. In Motion, choose a clip and a reference. TARA is the single character replacement workflow.
4. In Audio, create a voice, clone a permitted sample or replace a voice in a clip. Install the required voice nodes in ComfyUI first.

## Your projects

The packaged app keeps its data outside the executable:

| System | Default data folder |
| --- | --- |
| Windows | `%LOCALAPPDATA%/DirectorsCut` |
| macOS | `~/Library/Application Support/DirectorsCut` |
| Linux | `~/.local/share/directors-cut`, or `$XDG_DATA_HOME/directors-cut` |

Moving or replacing the executable does not move your projects. Back up the data folder before replacing a build. Source launches use their project directory unless a data path is supplied.

Use **Quit app** to stop Director’s Cut. Closing its browser tab leaves the local server running.

## Optional features

- Uploaded motion/audio references and soundtrack replacement require FFmpeg, found through PATH, `OPENFRAME_FFMPEG` or a detected ComfyUI environment.
- [MCP setup](https://github.com/leonardofrito/Directors-Cut/blob/main/docs/mcp.md) is separate from the EXE and needs the source package plus `requirements-mcp.txt`. End-to-end host testing is still pending.
- GGUF files require compatible ComfyUI loaders. Omni REF variants are labelled unofficial.

[Model downloads](https://github.com/leonardofrito/Directors-Cut/blob/main/docs/model-downloads.md) · [License](https://github.com/leonardofrito/Directors-Cut/blob/main/LICENSE)
