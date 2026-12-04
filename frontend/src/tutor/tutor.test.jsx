import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Stars, MicButton, WordChip, Progress } from "./ui.jsx";
import Momo from "./Momo.jsx";

vi.mock("./tutorApi.js", async (orig) => {
  const real = await orig();
  return { ...real, tutorApi: { getSession: vi.fn(), children: vi.fn(), attempt: vi.fn(), audioAttempt: vi.fn(), speechStatus: vi.fn(), voiceLine: vi.fn() } };
});
import { tutorApi } from "./tutorApi.js";
import LessonPage from "./LessonPage.jsx";

beforeEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Momo Talk components", () => {
  it("shows stars as text, never as a number score", () => {
    render(<Stars count={2} />);
    expect(screen.getByRole("img", { name: "2 out of 3 stars" })).toBeTruthy();
  });
  it("labels the mic for each state", () => {
    const { rerender } = render(<MicButton state="idle" />);
    expect(screen.getByText("Tap & say")).toBeTruthy();
    rerender(<MicButton state="retry" />);
    expect(screen.getByText("Try again")).toBeTruthy();
  });
  it("tells a screen reader the word status", () => {
    render(<WordChip word="cat" status="needs practice" />);
    expect(screen.getByText(/Needs practice/)).toBeTruthy();
  });
  it("renders every Momo state", () => {
    for (const s of ["hello", "listening", "thinking", "happy", "comfort"]) render(<Momo state={s} title={s} />);
    expect(screen.getAllByRole("img").length).toBe(5);
  });
  it("progress names the current activity", () => {
    render(<Progress total={5} index={2} />);
    expect(screen.getByRole("img", { name: "Activity 3 of 5" })).toBeTruthy();
  });
});

const session = (over = {}) => ({
  id: "tsess_1", childId: "c1", topicId: "animals", topicLabel: "Animals", status: "active",
  story: { character: "Momo", intro: "Momo is a little dragon." }, currentIndex: 0, totalItems: 2,
  current: { id: "i1", activityType: "name_picture", prompt: "What is this?", picture: { emoji: "🐱" }, choices: [{ id: "cat", label: "cat", emoji: "🐱" }, { id: "dog", label: "dog", emoji: "🐶" }], hint: null },
  summary: { starsEarned: 0, starsPossible: 6, activitiesDone: 0, activitiesTotal: 2, perActivity: [] }, ...over,
});

function renderLesson() {
  return render(<MemoryRouter initialEntries={["/tutor/lesson/tsess_1"]}><Routes><Route path="/tutor/lesson/:sessionId" element={<LessonPage />} /><Route path="*" element={<div>elsewhere</div>} /></Routes></MemoryRouter>);
}

describe("lesson flow", () => {
  beforeEach(() => {
    tutorApi.speechStatus.mockResolvedValue({ stt: { enabled: false }, tts: { enabled: false } });
    tutorApi.children.mockResolvedValue({ children: [{ id: "c1", ageBand: "A" }] });
  });

  it("starts with the story, then the first activity", async () => {
    tutorApi.getSession.mockResolvedValue({ session: session() });
    renderLesson();
    expect(await screen.findByText("Momo is a little dragon.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Let's go/ }));
    expect(await screen.findByText("🖼️ What is this?")).toBeTruthy();
  });

  it("answers by picture when the mic cannot be used, and shows stars with praise", async () => {
    tutorApi.getSession.mockResolvedValue({ session: session({ currentIndex: 1, summary: { starsEarned: 3, starsPossible: 6, activitiesDone: 1, activitiesTotal: 2, perActivity: [] } }) });
    tutorApi.attempt.mockResolvedValue({ result: { stars: 3, completed: true }, feedback: "Great job!", reveal: "cat", done: false, session: session({ currentIndex: 1 }) });
    renderLesson();
    fireEvent.click(await screen.findByRole("button", { name: /Tap a picture instead/ }));
    fireEvent.click(await screen.findByRole("button", { name: /cat/ }));
    expect(await screen.findByText("Great job!")).toBeTruthy();
    expect(screen.getByRole("img", { name: "3 out of 3 stars" })).toBeTruthy();
    const body = tutorApi.attempt.mock.calls[0];
    expect(body[1].response).toMatchObject({ mode: "picture", choiceId: "cat" });
    expect(body[1].attemptId).toMatch(/^a-/);
  });

  it("keeps the same attempt id when the network drops and the child tries again", async () => {
    tutorApi.getSession.mockResolvedValue({ session: session({ currentIndex: 1 }) });
    tutorApi.attempt.mockRejectedValueOnce(Object.assign(new Error("offline"), {})).mockResolvedValue({ result: { stars: 2 }, feedback: "Nice try!", done: false, session: session() });
    renderLesson();
    fireEvent.click(await screen.findByRole("button", { name: /Tap a picture instead/ }));
    fireEvent.click(await screen.findByRole("button", { name: /dog/ }));
    await waitFor(() => expect(tutorApi.attempt).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole("button", { name: /Tap a picture instead/ }));
    fireEvent.click(await screen.findByRole("button", { name: /dog/ }));
    await screen.findByText("Nice try!");
    expect(tutorApi.attempt.mock.calls[1][1].attemptId).toBe(tutorApi.attempt.mock.calls[0][1].attemptId);
  });
});
