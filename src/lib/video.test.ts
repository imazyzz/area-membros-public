import { describe, expect, it } from "vitest";
import { toEmbedUrl } from "./video";

describe("toEmbedUrl", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://vimeo.com/123456", "https://player.vimeo.com/video/123456"],
    ["https://vimeo.com/123456/abcdef12", "https://player.vimeo.com/video/123456?h=abcdef12"],
    ["https://player.vimeo.com/video/123456?h=abc123", "https://player.vimeo.com/video/123456?h=abc123"],
    [
      "https://player-vz-1a2b3c4d-5e6.tv.pandavideo.com.br/embed/?v=0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b",
      "https://player-vz-1a2b3c4d-5e6.tv.pandavideo.com.br/embed/?v=0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b",
    ],
  ])("accepts %s", (raw, embed) => expect(toEmbedUrl(raw)).toBe(embed));

  it.each([
    "http://youtu.be/dQw4w9WgXcQ",
    "https://evil.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
    "https://youtu.be/short",
    "javascript:alert(1)",
    "https://vimeo.com/abc",
    "https://player-vz-x.tv.pandavideo.com.br/embed/?v=<script>",
    "not a url",
  ])("rejects %s", (raw) => expect(toEmbedUrl(raw)).toBeNull());
});
