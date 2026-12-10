// Turns a lister's YouTube / Vimeo link into a privacy-friendly embed URL.
// Anything else returns null and the page keeps the outbound link.

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export function videoEmbed(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\.|^m\./, "");
  let id = "";
  if (host === "youtu.be") id = u.pathname.slice(1);
  else if (host === "youtube.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v") || "";
    else {
      const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/);
      id = m ? m[1] : "";
    }
  }
  if (id && YT_ID.test(id)) {
    return { provider: "YouTube", src: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1&autoplay=1` };
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = u.pathname.match(/(\d{6,12})/);
    if (m) return { provider: "Vimeo", src: `https://player.vimeo.com/video/${m[1]}?dnt=1&autoplay=1` };
  }
  return null;
}
