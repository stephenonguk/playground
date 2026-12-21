# Tech deck: clip of the day Worker

1. `cd tools/techdeck-clip-worker`
2. `npx wrangler login`
3. `npx wrangler kv namespace create CLIPS` and paste the id into `wrangler.toml`
4. `npx wrangler deploy`
5. Put the printed `https://techdeck-clips.<you>.workers.dev` into `CLIP_API` at the top of `techdeck/clip.js`, then `tools/sync-techdeck.sh` and push.

Until then, clips and names are kept in the visitor's own browser.
