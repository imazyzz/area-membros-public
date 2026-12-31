const YT_ID = /^[\w-]{11}$/;
const PANDA_HOST = /^player-vz-[a-z0-9-]+\.tv\.pandavideo\.com(\.br)?$/;

/**
 * Normalizes a YouTube, Vimeo or Panda Video link to its embed URL; null for any other host.
 * Only these embed URLs ever reach an iframe `src`.
 */
export function toEmbedUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com" || host === "youtu.be") {
    const id = host === "youtu.be" ? parts[0]
      : parts[0] === "watch" || parts.length === 0 ? url.searchParams.get("v")
      : ["embed", "shorts", "live"].includes(parts[0]!) ? parts[1]
      : null;
    return id && YT_ID.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const nums = host === "player.vimeo.com" ? (parts[0] === "video" ? parts.slice(1) : []) : parts;
    const id = nums[0];
    if (!id || !/^\d+$/.test(id)) return null;
    // Unlisted videos carry a privacy hash, either as ?h= or as the next path segment.
    const hash = url.searchParams.get("h") ?? (nums[1] && /^[a-f0-9]+$/i.test(nums[1]) ? nums[1] : null);
    return `https://player.vimeo.com/video/${id}${hash && /^[a-f0-9]+$/i.test(hash) ? `?h=${hash}` : ""}`;
  }
  if (PANDA_HOST.test(url.hostname) && parts[0] === "embed") {
    const v = url.searchParams.get("v");
    return v && /^[a-f0-9-]{36}$/i.test(v) ? `https://${url.hostname}/embed/?v=${v}` : null;
  }
  return null;
}
