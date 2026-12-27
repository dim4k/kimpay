import { self as sw } from "$app/service-worker";
import { version } from "$app/env";
import { immutable, assets } from "$app/manifest";
import { keepSharedReceipt, SHARED_RECEIPT_CACHE, SHARED_RECEIPT_PATH } from "#lib/sharedReceipt.js";

const CACHE = `cache-${version}`;

// A page still not answered after this long (weak signal, hotel wifi) opens
// with the copy kept here.
const NAVIGATION_TIMEOUT = 3000;

// Manifest paths are relative to the base path (the worker's scope): resolve
// them to absolute pathnames, matched against `url.pathname` in `fetch`.
const toPathname = (path: string) => new URL(path, sw.registration.scope).pathname;
// Of `static`, what the app shows or needs to be installed. Not the pictures
// of the link previews, nor the files for search engines.
const USED_OFFLINE = /^\/(fonts\/.+|manifest[^/]*\.json|icon-[^/]+\.png|apple-touch-icon\.png|favicon\.ico|logo\.svg)$/;
const ASSETS: string[] = [
    ...immutable.map((file) => toPathname(file.path)), // the app itself
    ...assets.map((file) => toPathname(file.path)).filter((path) => USED_OFFLINE.test(path)),
];

/**
 * The page every address opens (App Shell). Throws unless it is the one of
 * this version: anything else answered in its place (an error, a login page of
 * the network, another version being deployed) would then open the app broken.
 */
async function fetchShell(): Promise<Response> {
    // A query param the server ignores: past the caches on the way
    const response = await fetch(`/?ts=${Date.now()}`, { cache: "reload" });
    const isPage = response.ok && !response.redirected && response.headers.get("content-type")?.includes("text/html");
    const html = isPage ? await response.clone().text() : "";
    if (!immutable.some((file) => html.includes(file.path))) throw new Error("App Shell not received");
    return response;
}

sw.addEventListener("install", (event) => {
    // Create a new cache and add all files to it. When one is missing the
    // install fails: the version in place stays, complete, and the browser
    // tries again later.
    async function addFilesToCache() {
        const cache = await caches.open(CACHE);
        const [shell] = await Promise.all([fetchShell(), cache.addAll(ASSETS)]);
        await cache.put("/", shell);
    }

    event.waitUntil(addFilesToCache());
    // Force the waiting service worker to become the active service worker
    sw.skipWaiting();
});

sw.addEventListener("activate", (event) => {
    // Remove previous cached data from disk
    async function deleteOldCaches() {
        for (const key of await caches.keys()) {
            if (key !== CACHE && key !== SHARED_RECEIPT_CACHE) await caches.delete(key);
        }
    }

    event.waitUntil(deleteOldCaches());
    // Take control of all clients immediately
    event.waitUntil(sw.clients.claim());
});

/** The network, or the copy kept here when it fails or takes too long. */
async function openPage(request: Request): Promise<Response> {
    const shell = await (await caches.open(CACHE)).match("/");
    const network = fetch(request);
    if (!shell) return network.catch(() => new Response("Offline", { status: 408, statusText: "Offline" }));

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), NAVIGATION_TIMEOUT);
    });
    try {
        const response = await Promise.race([network, timeout]);
        // A server down or restarting: the app opens, and says so itself.
        return response && response.status < 500 ? response : shell;
    } catch {
        return shell;
    } finally {
        clearTimeout(timer);
        // Too late to be used: its failure is nobody's.
        network.catch(() => {});
    }
}

/** A photo shared to the app: kept for the page, which is then opened (offline too). */
async function receiveShare(request: Request): Promise<Response> {
    try {
        await keepSharedReceipt(await request.formData());
    } catch (e) {
        console.error("Shared photo not received:", e);
    }
    return Response.redirect(SHARED_RECEIPT_PATH, 303);
}

sw.addEventListener("fetch", (event) => {
    // ignore extensions or other schemes
    if (!event.request.url.startsWith("http")) return;

    const url = new URL(event.request.url);
    const sameOrigin = url.origin === sw.location.origin;

    if (event.request.method === "POST" && sameOrigin && url.pathname === SHARED_RECEIPT_PATH) {
        event.respondWith(receiveShare(event.request));
        return;
    }

    // ignore POST requests etc
    if (event.request.method !== "GET") return;

    // Leave API requests (PocketBase) to the browser, without calling
    // respondWith: proxying the realtime event stream (`/api/realtime`)
    // through the worker makes it stall or drop, especially on iOS.
    if (
        url.pathname.startsWith("/api/") ||
        event.request.headers.get("accept")?.includes("text/event-stream")
    ) {
        return;
    }

    // Pages are never put in the cache here: they all are the App Shell, and
    // the one kept goes with the files of its version (see install).
    if (event.request.mode === "navigate") {
        // A file opened by itself (the manifest, a picture) is not a page.
        if (!sameOrigin || ASSETS.includes(url.pathname)) return;
        event.respondWith(openPage(event.request));
        return;
    }

    async function respond() {
        const cache = await caches.open(CACHE);

        // `build`/`files` can always be served from the cache
        if (sameOrigin && ASSETS.includes(url.pathname)) {
            // Use ignoreSearch to match requests even if they have query params (like cache busters)
            const response = await cache.match(url.pathname, { ignoreSearch: true });
            if (response) return response;
        }

        // for everything else, try the network first, but
        // fall back to the cache if we're offline
        try {
            const response = await fetch(event.request);

            // Same origin, a page in answer to a file is the App Shell
            // standing for one that does not exist: not to be kept.
            const isShell = sameOrigin && response.headers.get("content-type")?.includes("text/html");
            if (response.status === 200 && !isShell && !url.searchParams.has("code") && !url.searchParams.has("token")) {
                cache.put(event.request, response.clone());
            }

            return response;
        } catch {
            // Try to match the request in the cache, ignoring search params
            const cached = await cache.match(event.request, { ignoreSearch: true });
            if (cached) return cached;

            // For non-navigation requests (images, fonts, etc), just fail
            // Returning "Offline" text for an image/script can cause parsing errors
            return new Response(null, { status: 404, statusText: "Not Found" });
        }
    }

    event.respondWith(respond());
});
