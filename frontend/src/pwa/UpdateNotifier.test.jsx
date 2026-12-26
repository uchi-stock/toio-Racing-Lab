import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import UpdateNotifier from "./UpdateNotifier.jsx";

function installSW(controller) {
  const target = new EventTarget();
  target.controller = controller;
  Object.defineProperty(navigator, "serviceWorker", { value: target, configurable: true });
  return target;
}

beforeEach(() => installSW({}));
afterEach(() => {
  cleanup();
  delete navigator.serviceWorker;
});

describe("UpdateNotifier", () => {
  it("既存の制御下で切り替わったら更新バナーを表示する", () => {
    const sw = installSW({});
    render(<UpdateNotifier />);
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => void sw.dispatchEvent(new Event("controllerchange")));
    expect(screen.getByRole("alert")).toBeTruthy();
    const button = screen.getByRole("button", { name: "更新" });
    expect(button.className).toContain("flex-shrink-0");
    expect(button.className).toContain("text-nowrap");
    expect(button.style.minWidth).toBe("6rem");
    // 枠の幅を広げて文言の改行を減らす（#569）。ボタン自体は変えない
    const frame = screen.getByRole("alert").parentElement;
    expect(frame.style.width).toContain("100vw");
    expect(frame.style.width).toContain("28rem");
    expect(screen.getByText("新しいバージョンがあります").className).toContain("text-nowrap");
  });

  it("初回インストール（制御なし）では表示しない", () => {
    const sw = installSW(null);
    render(<UpdateNotifier />);
    act(() => void sw.dispatchEvent(new Event("controllerchange")));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("serviceWorker未対応でも例外にならない", () => {
    delete navigator.serviceWorker;
    expect(() => render(<UpdateNotifier />)).not.toThrow();
  });

  it("アンマウントでリスナーを外す", () => {
    const sw = installSW({});
    const { unmount } = render(<UpdateNotifier />);
    unmount();
    expect(() => sw.dispatchEvent(new Event("controllerchange"))).not.toThrow();
  });
});

