import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll } from "vitest";

import PhoneInput from "./PhoneInput";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

function Harness({ onChange, initial = { country: "IN", national: "" } }) {
  const [phone, setPhone] = useState(initial);
  return (
    <PhoneInput
      id="t-phone"
      country={phone.country}
      value={phone.national}
      onChange={(next) => {
        setPhone(next);
        onChange(next);
      }}
    />
  );
}

describe("PhoneInput", () => {
  it("defaults to India (+91) and reports E.164", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    expect(screen.getByRole("button", { name: /India \+91/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Mobile number"), { target: { value: "9876543210" } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ country: "IN", e164: "+919876543210", valid: true })
    );
  });

  it("lets the user search and pick another country with the keyboard", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: /change country/i }));
    const search = screen.getByRole("combobox", { name: /search countries/i });
    fireEvent.change(search, { target: { value: "united kingdom" } });
    const option = screen.getByRole("option", { name: /United Kingdom/ });
    expect(option.textContent).toContain("+44");
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.getByRole("button", { name: /United Kingdom \+44/ })).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("finds countries by calling code", () => {
    render(<Harness onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /change country/i }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "+971" } });
    expect(screen.getByRole("option", { name: /United Arab Emirates/ })).toBeTruthy();
  });

  it("switches country when an international number is pasted", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("Mobile number"), { target: { value: "+61 412 345 678" } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ country: "AU", e164: "+61412345678", valid: true })
    );
    expect(screen.getByRole("button", { name: /Australia \+61/ })).toBeTruthy();
  });

  // The flag image and the calling code shown on the country button.
  const shown = () => {
    const button = screen.getByRole("button", { name: /change country/i });
    const src = button.querySelector("img.pi-flag")?.getAttribute("src") || "";
    return {
      flag: src.slice(src.lastIndexOf("/") + 1).replace(/\.svg.*$/, ""),
      dial: button.querySelector(".pi__dial").textContent,
    };
  };
  const number = () => screen.getByLabelText("Mobile number");
  const typeChars = (text) => {
    for (let i = 1; i <= text.length; i++) {
      fireEvent.change(number(), { target: { value: text.slice(0, i) } });
    }
  };
  const pick = (query, name) => {
    fireEvent.click(screen.getByRole("button", { name: /change country/i }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: query } });
    fireEvent.click(screen.getByRole("option", { name }));
  };

  it("shows the Indian flag with +91 by default", () => {
    render(<Harness onChange={vi.fn()} />);
    expect(shown()).toEqual({ flag: "IN", dial: "+91" });
  });

  it("switches flag and code to Singapore as soon as +65 is typed", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    typeChars("+65");
    expect(shown()).toEqual({ flag: "SG", dial: "+65" });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ country: "SG" }));
    typeChars("+65 9123 4567");
    expect(shown()).toEqual({ flag: "SG", dial: "+65" });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ country: "SG", e164: "+6591234567", valid: true })
    );
  });

  it.each([
    ["+65 9123 4567", "SG", "+65", "+6591234567"],
    ["0065 9123 4567", "SG", "+65", "+6591234567"],
    ["+91 98765 43210", "IN", "+91", "+919876543210"],
    ["+44 7400 123456", "GB", "+44", "+447400123456"],
    ["+971 50 123 4567", "AE", "+971", "+971501234567"],
    ["+1 604 555 0123", "CA", "+1", "+16045550123"],
    ["+1 212 555 0123", "US", "+1", "+12125550123"],
  ])("pasting %s shows the %s flag and %s", (pasted, iso, dial, e164) => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.change(number(), { target: { value: pasted } });
    expect(shown()).toEqual({ flag: iso, dial });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ country: iso, e164, valid: true })
    );
  });

  it.each([
    // India writes mobiles without the trunk "0"...
    ["+91 98765 43210", "98765 43210", "IN", "+919876543210"],
    ["0091 98765 43210", "98765 43210", "IN", "+919876543210"],
    // ...the UK (and e.g. the UAE) write it, so it stays.
    ["+44 7400 123456", "07400 123456", "GB", "+447400123456"],
    ["+44 20 7946 0958", "020 7946 0958", "GB", "+442079460958"],
    ["+971 50 123 4567", "050 123 4567", "AE", "+971501234567"],
    ["+65 9123 4567", "9123 4567", "SG", "+6591234567"],
  ])("pasting %s displays %s and submits the same E.164", (pasted, display, iso, e164) => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.change(number(), { target: { value: pasted } });
    expect(number().value).toBe(display);
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ country: iso, national: display, e164, valid: true })
    );
  });

  it("formats a hand-typed Indian number the same way as a pasted one", () => {
    render(<Harness onChange={vi.fn()} />);
    typeChars("9876543210");
    expect(number().value).toBe("98765 43210");
  });

  it("shows a shared code's main country until the digits decide", () => {
    render(<Harness onChange={vi.fn()} />);
    typeChars("+44 74");
    expect(shown()).toEqual({ flag: "GB", dial: "+44" });
  });

  it("keeps a chosen country that shares the typed calling code", () => {
    render(<Harness onChange={vi.fn()} initial={{ country: "CA", national: "" }} />);
    typeChars("+1 6");
    expect(shown()).toEqual({ flag: "CA", dial: "+1" });
  });

  it("updates flag and code together when a country is picked, keeping the digits", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.change(number(), { target: { value: "9123 4567" } });
    pick("singapore", /Singapore/);
    expect(shown()).toEqual({ flag: "SG", dial: "+65" });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ country: "SG", e164: "+6591234567", valid: true })
    );
  });

  it("drops another country's +code (not the digits) when a country is picked", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    typeChars("+65 98765 43210");
    expect(shown().flag).toBe("SG");
    pick("india", /^India/);
    expect(shown()).toEqual({ flag: "IN", dial: "+91" });
    expect(number().value.replace(/\D/g, "")).toBe("9876543210");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ country: "IN", e164: "+919876543210", valid: true })
    );
  });

  it("follows the country the number resolves to (same calling code)", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    pick("united states", /United States/);
    fireEvent.change(number(), { target: { value: "604 555 0123" } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ country: "CA", valid: true }));
    expect(shown()).toEqual({ flag: "CA", dial: "+1" });
  });

  it("shows the country the parent loads or resets to", () => {
    const { rerender } = render(<PhoneInput id="p" country="IN" value="" onChange={vi.fn()} />);
    expect(shown().flag).toBe("IN");
    rerender(<PhoneInput id="p" country="SG" value="+6591234567" onChange={vi.fn()} />);
    expect(shown()).toEqual({ flag: "SG", dial: "+65" });
  });

  it.each([
    ["india", "IN", "+91"],
    ["+65", "SG", "+65"],
    ["sg", "SG", "+65"],
    ["+1", "US", "+1"],
    ["united kingdom", "GB", "+44"],
  ])("searching %s and pressing Enter picks %s", (query, iso, dial) => {
    render(<Harness onChange={vi.fn()} initial={{ country: "AE", national: "" }} />);
    fireEvent.click(screen.getByRole("button", { name: /change country/i }));
    const search = screen.getByRole("combobox");
    fireEvent.change(search, { target: { value: query } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(shown()).toEqual({ flag: iso, dial });
  });

  it("closes the list with Escape", () => {
    render(<Harness onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /change country/i }));
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
