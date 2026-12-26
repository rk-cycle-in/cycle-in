# 2026-12-26 (3): how the sample gets to Cloudflare

Step 1 of what [the last entry](2026-12-26-2-the-free-sample-in-the-app.md) left. The steps are in
[deploying-the-sample.md](../deploying-the-sample.md). **Nothing is deployed.**

- **`wrangler` works from a folder of its own with install scripts blocked.** 4.177.0 brings 45 packages. Three have scripts
  (`esbuild`, `fsevents`, `workerd`), and none is needed. npm's audit found nothing, and all the signatures verify.
- **The dry run accepts `server/wrangler.jsonc`:** 273 KiB compressed. Under `wrangler dev`, with made-up keys,
  `GET /v1/status` answered `{"open":true}`, and only cycle-in's own address got the header that lets a page read it.
- **The sign-in asks for four permissions,** none of which can change a domain's settings.

**From Ryan, the same day:** the Cloudflare account exists, the Console workspace is set up, and they have had whole conversations with
the real Claude in the app, on a key of their own. That leaves the full browser suite before a pull request, and one whole chat through
the deployed sample, which is also the measurement.

**The push trial's second reminder** wasn't seen on Ryan's iPhone. The sender ran at 11:30:01 am and Apple answered 201, so it was
accepted. Whether the phone got it is on the *Reminder trial* page, under *Arrived*; not checked yet.
