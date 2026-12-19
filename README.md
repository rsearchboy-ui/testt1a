# Universal Bulk Video Downloader — Vercel Edition v9

This is a separate Vercel deployment edition. The original Windows v8 application is preserved in `local-windows-v8/`.

## Features
- Three tabs: sequential downloader, TikTok link collector, Vercel diagnostics.
- Paste multiple URLs; de-duplicates them and processes one at a time.
- Each URL creates a separate HTTP request to the Vercel Function; the browser waits for that request to finish before starting the next.
- A client-side 285-second timeout marks the current URL as timed out and continues with the next URL. A Vercel-side timeout (for example HTTP 504) is also recorded as a per-URL failure, then the queue continues.
- Uses yt-dlp for supported public sources, with a 4 MB per-file application limit. This is intentionally below Vercel's 4.5 MB function response payload ceiling.
- Browser receives the file; temporary server output is deleted after the response completes.
- Chrome companion extension collects visible TikTok video links and the dashboard imports, sorts and exports them.
- No permanent video storage or database.

## TikTok limitation
TikTok downloads are intentionally disabled in this Vercel edition. Deploying on Vercel does not make it a remote browser and must not be treated as a way to circumvent regional restrictions. The Link collector uses a Chrome extension to read visible video cards on pages you open normally; it does not proxy or embed TikTok. Use the original local v8 app for its existing diagnostics and workflows, subject to lawful and authorized access.

## Vercel Hobby constraints
- Python Function maximum duration: configured to 300 seconds; Hobby availability depends on Fluid Compute being enabled for the project.
- Browser queue timeout: 285 seconds per URL, leaving a small margin before the configured function maximum.
- Function request/response payload ceiling: 4.5 MB. This build caps completed files at 4 MB; this is too small for most full-length videos.
- Python function package size: 500 MB uncompressed.
- The app limits a downloaded file to 4 MB to stay below the function response ceiling. Larger videos cannot be delivered directly by this Vercel-only/no-persistent-storage design.
- The API uses a temporary directory and removes it after the response finishes; no permanent server storage is configured.
- The browser fetches each response as a Blob before triggering a local download. The browser may ask permission for multiple downloads. Files consume browser memory until saved.
- Vercel may change platform limits; verify the current project settings before deployment.

## Deploy
1. Extract this ZIP.
2. Import the `UniversalBulkVideoDownloader_Vercel_v9` folder into a Git repository.
3. In Vercel, create a new project from that repository and use the project root as this folder.
4. Deploy. No build command is required; static frontend is in `public/` and Python API is in `api/`.
5. Open the deployment URL and check the API status pill.

## Local smoke test
Install dependencies with `pip install -r requirements.txt`, then run:

```bash
uvicorn api.index:app --host 127.0.0.1 --port 8000
```

Open `http://127.0.0.1:8000/` only if serving the `public/` folder separately, or use Vercel CLI (`vercel dev`) to test the full routing locally.

## Security / usage
- The API rejects non-public destination IPs to reduce SSRF risk.
- Do not add private cookies, account credentials or session tokens to deployment environment variables.
- Only download content you own or are authorized to download. DRM, private content and access-control circumvention are not supported.


## v9.1 queue and payload update
- Queue processing is explicitly one URL per `/api/download` invocation. It never submits the entire batch to one long-running function.
- The next URL starts only after the previous request has returned or failed.
- A 285-second browser-side timeout aborts a stuck request, marks that URL timed out, and proceeds to the next URL.
- HTTP 504/408 responses are treated as per-URL timeouts; other failures are also recorded per URL without stopping the remaining queue.
- The backend and UI now use a 4 MB file cap to remain below Vercel's 4.5 MB function response payload ceiling. This means this Vercel-only approach is suitable only for small media. It is not a practical delivery path for typical TikTok videos.
- TikTok server-side downloads remain disabled. The Chrome extension collects only visible links from TikTok pages you can access normally.

## V10 — TikTok visible channel link collector

This edition adds a Chrome companion extension and a Vercel dashboard for organizing video links discovered on TikTok channel pages you can open normally.

### Install the Chrome extension
1. Extract the ZIP on your computer.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode**.
4. Select **Load unpacked** and choose the `chrome-extension` folder inside this project.
5. Open the extension popup, paste TikTok profile URLs (one per line), and choose **Open next channel**.
6. Browse the profile normally and scroll. The extension collects only video-card links that are currently visible in the page; it watches for additional cards as you scroll.
7. In the extension popup, choose **Sort by views** to rank records where a readable view count is visible. Choose **Export JSON** when finished.

### Import and sort in the Vercel dashboard
1. Open the deployed Vercel site and select **Link collector**.
2. Choose **Import extension JSON** and select the JSON exported by the extension.
3. Sort by visible views, copy links, remove duplicates, or export CSV.
4. Links without a readable visible view count are retained and appear after links with known counts when sorted by views.

### Collection boundaries
- The extension does not log in, circumvent regional restrictions, access private content, or request hidden video records.
- It collects video links present in visible page cards. It does not guarantee that TikTok exposes view counts in the page's text; missing counts remain unknown.
- TikTok may change its page markup, which can affect automatic link/count detection.
- The Vercel dashboard does not remotely browse TikTok. The actual page is opened in Chrome by the user, and the extension reads that page locally.
- The extension's collected data stays in Chrome local extension storage until cleared; JSON export is user initiated.
