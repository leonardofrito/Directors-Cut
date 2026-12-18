# Director’s Cut 0.1.0-rc.10

Build a character in Assets, animate it in Video, revise a performance in Motion and give it a voice in Audio. This release brings those steps into one local studio.

## Changes since rc.9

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

## Installation

Windows x64 users can run the unsigned EXE or extract the Windows ZIP for the guides and notices. For source installs, choose the ZIP or tar.xz archive and follow START-HERE.md. Back up your project data before upgrading. ComfyUI, compatible workflow nodes and model weights are separate. Media operations require FFmpeg. No native macOS or Linux binary is included.
