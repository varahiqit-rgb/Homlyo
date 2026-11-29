import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeAll } from "vitest";

import PhoneInput from "./PhoneInput";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

function Harness({ onChange }) {
  const [phone, setPhone] = useState({ country: "IN", national: "" });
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

  it("closes the list with Escape", () => {
    render(<Harness onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /change country/i }));
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
