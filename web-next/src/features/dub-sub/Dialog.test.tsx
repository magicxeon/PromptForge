// @vitest-environment jsdom
import {fireEvent, render, screen, cleanup} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import {Dialog} from "./Dialog";

afterEach(cleanup);

it("ignores file picker cancellation but handles dismissal of the dialog itself", () => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {configurable: true, value(this: HTMLDialogElement) { this.open = true; }},
    close: {configurable: true, value: vi.fn()},
  });
  const close = vi.fn();
  render(<Dialog label="Shot prompt" onClose={close}>
    <input type="file" aria-label="Opening frame"/>
  </Dialog>);

  fireEvent(screen.getByLabelText("Opening frame"), new Event("cancel", {bubbles: true}));
  expect(close).not.toHaveBeenCalled();

  fireEvent(screen.getByRole("dialog"), new Event("cancel", {cancelable: true}));
  expect(close).toHaveBeenCalledOnce();
});
