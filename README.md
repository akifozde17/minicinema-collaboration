# SanaApp MiniCinema – Collaboration

Public source workspace for collaboration on MiniCinema animation, video export, and voiceover.

## Structure
- `minicinema/` – browser UI, story workflow, preview and video recording code.
- `functions/api/minicinema/story.ts` – Cloudflare Pages Function for AI story generation.

## Runtime
- Frontend path on SanaApp: `/minicinema/`
- API endpoint: `/api/minicinema/story`
- Cloudflare Pages must provide `GEMINI_API_KEY` as an environment secret. No API key is included here.

## Development priorities
1. Replace abstract background-only rendering with scene-specific animation/artwork.
2. Produce a complete, verified 30-second video.
3. Embed voiceover audio in the exported video.
4. Render subtitles into the video.
5. Keep story generation separate from animation rendering.

## Collaboration rules
- Work on a feature branch and submit a Pull Request.
- Include browser/device test details, video duration, codec, resolution, and confirmation that audio/subtitles are present.
- This repository is a collaboration copy. Changes here do not automatically deploy to sanaapp.de.
- Never commit API keys, passwords, tokens, production credentials, or private user data.
- Do not modify the live SanaApp site or its production configuration from this repository.
