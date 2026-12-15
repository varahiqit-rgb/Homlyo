import { fireEvent, render } from "@testing-library/react";
import { describe, it, expect } from "vitest";

import PropertyImage from "./PropertyImage";

const property = {
  title: "Garden villa",
  image: "http://api.test/media/properties/a.jpg",
  image_sources: {
    width: 1200, height: 800,
    avif: "http://api.test/media/properties/a__w400.avif 400w",
    webp: "http://api.test/media/properties/a__w400.webp 400w",
  },
};

describe("PropertyImage", () => {
  it("offers AVIF/WebP variants with the original as the <img> source", () => {
    const { container } = render(<PropertyImage property={property} />);
    expect(container.querySelectorAll("source")).toHaveLength(2);
    expect(container.querySelector("img").getAttribute("src")).toBe(property.image);
    expect(container.querySelector("img").getAttribute("alt")).toBe("Garden villa");
  });

  it("falls back to the original when a variant fails, then to a placeholder", () => {
    const { container } = render(<PropertyImage property={property} />);
    fireEvent.error(container.querySelector("img"));
    // Variants dropped: only the original upload is requested now.
    expect(container.querySelectorAll("source")).toHaveLength(0);
    expect(container.querySelector("img").getAttribute("src")).toBe(property.image);
    fireEvent.error(container.querySelector("img"));
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("Photo unavailable");
    expect(container.querySelector("[role=img]").getAttribute("aria-label")).toMatch(/garden villa/i);
  });

  it("a different photo starts again with its variants", () => {
    const { container, rerender } = render(<PropertyImage property={property} />);
    fireEvent.error(container.querySelector("img"));
    rerender(<PropertyImage property={{ ...property, image: "http://api.test/media/properties/b.jpg" }} />);
    expect(container.querySelectorAll("source")).toHaveLength(2);
  });

  it("renders nothing without an image (callers show their own placeholder)", () => {
    const { container } = render(<PropertyImage property={{ title: "x", image: null }} />);
    expect(container.innerHTML).toBe("");
  });
});
