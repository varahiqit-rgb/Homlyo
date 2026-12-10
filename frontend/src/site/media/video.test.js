import { describe, expect, it } from "vitest";

import { videoEmbed } from "./video";

describe("videoEmbed", () => {
  it("builds no-cookie YouTube and do-not-track Vimeo embeds", () => {
    for (const url of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ",
      "https://m.youtube.com/shorts/dQw4w9WgXcQ"]) {
      expect(videoEmbed(url).src).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/);
    }
    expect(videoEmbed("https://vimeo.com/123456789").src).toBe("https://player.vimeo.com/video/123456789?dnt=1&autoplay=1");
  });

  it("refuses anything else", () => {
    for (const url of ["http://youtu.be/dQw4w9WgXcQ", "https://evil.example/watch?v=dQw4w9WgXcQ",
      "https://youtube.com/watch?v=<script>", "javascript:alert(1)", "not a url"]) {
      expect(videoEmbed(url)).toBeNull();
    }
  });
});
