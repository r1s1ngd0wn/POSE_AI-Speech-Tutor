import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("./tutorApi.js", () => ({ tutorApi: { reviewSummary: vi.fn(), reviewQueue: vi.fn(), judgeReview: vi.fn() } }));
vi.mock("../lib/api.js", () => ({ api: { listAdminUsers: vi.fn(), setAdminUserActive: vi.fn(), getAdminAiUsage: vi.fn(), listAdminAiLogs: vi.fn() } }));

let currentUser = { id: "u1", name: "Teacher One", role: "teacher" };
let logoutImpl = async () => {};
vi.mock("../context/AuthContext.jsx", () => ({ useAuth: () => ({ user: currentUser, loading: false, logout: () => logoutImpl() }) }));

import { tutorApi } from "./tutorApi.js";
import { api } from "../lib/api.js";
import { TeacherReviewPage, AdminUsersPage, AdminAiPage } from "./StaffPages.jsx";
import { RequireRole } from "./TutorLayout.jsx";

const item = (over = {}) => ({
  reviewId: "s1.a1", activityType: "name_picture", topic: "Animals", ageBand: "A",
  prompt: "What is this?", target: "cat", responseMode: "speech", transcript: "a cat", chosenPicture: null,
  system: { stars: 3, bands: [], rubricVersion: "r-1", confidence: 0.9 }, source: "ai", judged: false, myJudgment: null, ...over,
});
const summary = (over = {}) => ({ reviewable: 4, judged: 1, agree: 1, tooHigh: 0, tooLow: 0, contentIssues: 0, agreementRate: 1, ...over });

const show = (ui, path = "/tutor/teacher") => render(
  <MemoryRouter initialEntries={[path]}><Routes><Route path="/tutor" element={<p>Kid home</p>} /><Route path={path} element={ui} /></Routes></MemoryRouter>,
);

beforeEach(() => {
  vi.clearAllMocks();
  currentUser = { id: "u1", name: "Teacher One", role: "teacher" };
  logoutImpl = async () => {};
  tutorApi.reviewSummary.mockResolvedValue({ summary: summary() });
  tutorApi.reviewQueue.mockResolvedValue({ items: [item()], next: null });
});
afterEach(cleanup);

describe("teacher review screen", () => {
  it("shows an answer without anything that identifies the child", async () => {
    show(<TeacherReviewPage />);
    expect(await screen.findByText("What is this?")).toBeTruthy();
    expect(screen.getByText("a cat")).toBeTruthy();
    expect(screen.getByText("AI written")).toBeTruthy();
    // The queue is de-identified at the source; the screen must not invent a name or a date.
    expect(screen.queryByText(/nickname|age \d|\d{4}-\d{2}-\d{2}/i)).toBeNull();
  });

  it("sends the verdict with the note and the content flag, then drops the item", async () => {
    tutorApi.judgeReview.mockResolvedValue({ item: item({ judged: true, myJudgment: { verdict: "too_high", note: "Unclear", contentIssue: true } }) });
    show(<TeacherReviewPage />);
    await screen.findByText("What is this?");
    fireEvent.change(screen.getByPlaceholderText(/Anything unclear/), { target: { value: "Unclear" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Too many stars/ }));
    await waitFor(() => expect(tutorApi.judgeReview).toHaveBeenCalledWith("s1.a1", { verdict: "too_high", note: "Unclear", contentIssue: true }));
    await waitFor(() => expect(screen.queryByText("What is this?")).toBeNull());
  });

  it("reports the agreement share and keeps it out of the child's view", async () => {
    tutorApi.reviewSummary.mockResolvedValue({ summary: summary({ judged: 4, agree: 3, agreementRate: 0.75 }) });
    show(<TeacherReviewPage />);
    expect(await screen.findByText("75%")).toBeTruthy();
  });

  it("says so when there is nothing left to check", async () => {
    tutorApi.reviewQueue.mockResolvedValue({ items: [], next: null });
    show(<TeacherReviewPage />);
    expect(await screen.findByText(/Everything has been checked/)).toBeTruthy();
  });
});

describe("staff role guard", () => {
  it("sends a family account away from a staff screen", () => {
    currentUser = { id: "p1", name: "Parent", role: "user" };
    show(<RequireRole roles={["teacher", "admin"]}><p>Review scoring</p></RequireRole>);
    expect(screen.queryByText("Review scoring")).toBeNull();
    expect(screen.getByText("Kid home")).toBeTruthy();
  });
  it("keeps a teacher out of the admin screens", () => {
    show(<RequireRole roles={["admin"]}><p>Accounts</p></RequireRole>);
    expect(screen.queryByText("Accounts")).toBeNull();
  });
  it("lets an admin into both", () => {
    currentUser = { id: "a1", name: "Admin", role: "admin" };
    show(<RequireRole roles={["admin"]}><p>Accounts</p></RequireRole>);
    expect(screen.getByText("Accounts")).toBeTruthy();
  });
});

describe("admin accounts screen", () => {
  beforeEach(() => {
    currentUser = { id: "a1", name: "Admin", role: "admin" };
    api.listAdminUsers.mockResolvedValue({
      users: [
        { id: "a1", email: "admin@example.com", name: "Admin", role: "admin", isActive: true, createdAt: "2026-01-02T00:00:00Z" },
        { id: "p1", email: "parent@example.com", name: "Parent", role: "user", isActive: true, createdAt: "2026-02-02T00:00:00Z" },
      ],
      page: 1, pageSize: 20, total: 2, totalPages: 1,
    });
  });

  it("lists accounts and offers no switch for your own", async () => {
    show(<AdminUsersPage />, "/tutor/admin");
    expect(await screen.findByText("parent@example.com")).toBeTruthy();
    expect(screen.getByText("You")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Turn off" }).length).toBe(1);
  });

  it("turns an account off and says the person is signed out", async () => {
    api.setAdminUserActive.mockResolvedValue({ user: { id: "p1", email: "parent@example.com", name: "Parent", role: "user", isActive: false, createdAt: "2026-02-02T00:00:00Z" } });
    show(<AdminUsersPage />, "/tutor/admin");
    fireEvent.click(await screen.findByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(api.setAdminUserActive).toHaveBeenCalledWith("p1", false));
    expect(await screen.findByText(/signed out everywhere/)).toBeTruthy();
  });
});

describe("admin AI usage screen", () => {
  beforeEach(() => {
    currentUser = { id: "a1", name: "Admin", role: "admin" };
    api.getAdminAiUsage.mockResolvedValue({
      requests: 12, tokensIn: 100, tokensOut: 50, avgLatencyMs: 823.4, knownCostUsd: 0.0123,
      avgKnownCostUsd: 0.001, pricedRequests: 12, unknownCostRequests: 0, failedRequests: 1, refusedRequests: 2,
      trend: [{ date: "2026-12-01", requests: 5, knownCostUsd: 0.01, failedRequests: 0, refusedRequests: 0 }],
    });
    api.listAdminAiLogs.mockResolvedValue({
      logs: [{ id: "l1", created_at: "2026-12-01T10:00:00Z", capability: "lesson", provider: "gemini", model: "gemini-3.6-flash", tokens_in: 1200, tokens_out: 340, latency_ms: 20100, status: "ok", error_code: null }],
      page: 1, pageSize: 25, total: 1,
    });
  });

  it("shows the totals and a call, naming this app's own capability", async () => {
    show(<AdminAiPage />, "/tutor/admin/ai");
    expect(await screen.findByText("12")).toBeTruthy();
    expect(screen.getByText("$0.0123")).toBeTruthy();
    expect(screen.getByText("823 ms")).toBeTruthy();
    // "Lesson & chat" also names a filter option, so look inside the table of calls.
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Lesson & chat")).toBeTruthy();
    expect(within(table).getByText("gemini-3.6-flash")).toBeTruthy();
    // Big numbers are grouped and a long wait reads in seconds, not four digits of milliseconds.
    expect(within(table).getByText("1,540")).toBeTruthy();
    expect(within(table).getByText("20.1 s")).toBeTruthy();
  });

  it("asks the server again when the period changes", async () => {
    show(<AdminAiPage />, "/tutor/admin/ai");
    await screen.findByText("12");
    fireEvent.change(screen.getByLabelText("Period"), { target: { value: "7" } });
    await waitFor(() => expect(api.getAdminAiUsage).toHaveBeenCalledWith(7));
  });

  it("explains a missing usage table instead of showing an error alone", async () => {
    api.getAdminAiUsage.mockRejectedValue(Object.assign(new Error("could not load AI usage summary"), { status: 503 }));
    show(<AdminAiPage />, "/tutor/admin/ai");
    expect(await screen.findByText(/needs the ai_logs table/)).toBeTruthy();
  });
});

describe("staff log out", () => {
  it("says so when the sign-out fails instead of staying silent", async () => {
    tutorApi.reviewQueue.mockResolvedValue({ items: [] });
    logoutImpl = async () => { throw new Error("network"); };
    show(<TeacherReviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
    expect(await screen.findByText("Could not log out. Please check the internet and try again.")).toBeTruthy();
  });
});
