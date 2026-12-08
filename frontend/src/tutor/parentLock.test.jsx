import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";

vi.mock("./tutorApi.js", () => ({ tutorApi: { verifyPin: vi.fn(), setPin: vi.fn(), privacy: vi.fn() } }));
import { tutorApi } from "./tutorApi.js";
import { IDLE_MS, PinProvider, RequirePin } from "./useParentPin.jsx";
import { PinSetupPage } from "./ParentSetup.jsx";
import { friendlyError } from "./friendlyError.js";

function Home() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate("/tutor/parent")}>Parents</button>;
}
function Dashboard() {
  const navigate = useNavigate();
  return <><h1>Secret progress</h1><button type="button" onClick={() => navigate("/tutor")}>Home</button></>;
}
const app = (start) => render(
  <MemoryRouter initialEntries={[start]}>
    <PinProvider>
      <Routes>
        <Route path="/tutor" element={<Home />} />
        <Route path="/tutor/pin" element={<PinSetupPage />} />
        <Route element={<RequirePin />}><Route path="/tutor/parent" element={<Dashboard />} /></Route>
      </Routes>
    </PinProvider>
  </MemoryRouter>,
);
const type = async (pin) => { for (const d of pin) fireEvent.click(screen.getByRole("button", { name: d })); await act(async () => {}); };

beforeEach(() => {
  vi.clearAllMocks();
  tutorApi.verifyPin.mockImplementation(async () => ({ token: "t", expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString() }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("parent lock", () => {
  it("shows nothing of a parent page until the 4th digit is accepted", async () => {
    app("/tutor/parent");
    expect(screen.queryByText("Secret progress")).toBeNull();
    await type("482");
    expect(tutorApi.verifyPin).not.toHaveBeenCalled();
    await type("1");
    expect(tutorApi.verifyPin).toHaveBeenCalledWith("4821");
    expect(screen.getByText("Secret progress")).toBeTruthy();
  });

  it("asks again after leaving the parent area", async () => {
    app("/tutor/parent");
    await type("4821");
    fireEvent.click(screen.getByRole("button", { name: "Home" }));
    fireEvent.click(screen.getByRole("button", { name: "Parents" }));
    expect(screen.queryByText("Secret progress")).toBeNull();
    expect(screen.getByText(/Parents only/)).toBeTruthy();
  });

  it("closes a parent page left untouched", async () => {
    vi.useFakeTimers();
    app("/tutor/parent");
    await type("4821");
    expect(screen.getByText("Secret progress")).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(IDLE_MS + 6000); });
    expect(screen.queryByText("Secret progress")).toBeNull();
  });

  it("Back on the PIN pad returns home", async () => {
    app("/tutor/parent");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await act(async () => {});
    expect(screen.getByRole("button", { name: "Parents" })).toBeTruthy();
  });

  it("does not offer PIN setup to an account that has a PIN", async () => {
    tutorApi.privacy.mockResolvedValue({ privacy: { pinSet: true } });
    app("/tutor/pin");
    expect(await screen.findByRole("button", { name: "Parents" })).toBeTruthy();
    expect(tutorApi.setPin).not.toHaveBeenCalled();
  });
});

describe("friendlyError", () => {
  it("keeps messages written for the user and hides technical ones", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(friendlyError(Object.assign(new Error("Age must be a whole number from 6 to 10."), { status: 400 }))).toMatch(/^Age must/);
    expect(friendlyError(new Error("Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to sign in."))).not.toMatch(/VITE/);
    expect(friendlyError(Object.assign(new Error("relation does not exist"), { status: 500 }))).not.toMatch(/relation/);
    expect(friendlyError(new TypeError("Failed to fetch"))).toMatch(/can't reach the server/);
    log.mockRestore();
  });
});

describe("friendlyError for sign-in", () => {
  it("turns Supabase Auth codes into parent-facing sentences", () => {
    const auth = (code, message) => Object.assign(new Error(message), { code, status: 400 });
    expect(friendlyError(auth("invalid_credentials", "Invalid login credentials"))).toBe("Wrong email or password. Please try again.");
    expect(friendlyError(auth("email_not_confirmed", "Email not confirmed"))).toBe("Please confirm your email first, then log in.");
    expect(friendlyError(auth("user_already_exists", "User already registered"))).toBe("An account with this email already exists. Please log in instead.");
    expect(friendlyError(auth("weak_password", "Password should be at least 6 characters."))).toBe("Password must be at least 6 characters.");
  });
});
