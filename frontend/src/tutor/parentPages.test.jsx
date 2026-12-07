import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("./tutorApi.js", () => ({
  forgetSession: vi.fn(),
  tutorApi: { children: vi.fn(), progress: vi.fn(), report: vi.fn(), chats: vi.fn(), chatDetail: vi.fn(), deleteChat: vi.fn() },
}));
vi.mock("./useParentPin.jsx", () => ({ useParentPin: () => ({ requirePin: async () => "pin-token", lock: () => {} }) }));
vi.mock("../context/AuthContext.jsx", () => ({ useAuth: () => ({ user: { id: "p1", role: "user" }, logout: async () => {} }) }));

import { tutorApi } from "./tutorApi.js";
import { ParentDashboardPage } from "./ParentPages.jsx";

const progress = { starsTotal: 0, sessionsCompleted: 0, words: [], counts: { mastered: 0, learning: 0, needsPractice: 0 }, recentSessions: [] };

beforeEach(() => {
  vi.clearAllMocks();
  tutorApi.children.mockResolvedValue({ children: [{ id: "c1", nickname: "Bin", age: 7, ageBand: "A", avatar: "fox" }] });
  tutorApi.progress.mockResolvedValue({ progress });
  tutorApi.report.mockResolvedValue({ report: null });
  tutorApi.chats.mockResolvedValue({ chats: [{ id: "chat1", startedAt: "2026-12-01T08:00:00Z", turnCount: 3, metrics: null }] });
  tutorApi.deleteChat.mockResolvedValue({ deleted: true });
});
afterEach(cleanup);

describe("Free talk delete", () => {
  it("asks before deleting and keeps the chat on \"Keep it\"", async () => {
    render(<MemoryRouter><ParentDashboardPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(screen.getByText("Delete this conversation? This cannot be undone.")).toBeTruthy();
    expect(tutorApi.deleteChat).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(screen.queryByText("Delete this conversation? This cannot be undone.")).toBeNull();
    expect(tutorApi.deleteChat).not.toHaveBeenCalled();
  });

  it("deletes only after \"Yes, delete\"", async () => {
    render(<MemoryRouter><ParentDashboardPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(tutorApi.deleteChat).toHaveBeenCalledWith("chat1", "pin-token"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete" })).toBeNull());
  });
});
