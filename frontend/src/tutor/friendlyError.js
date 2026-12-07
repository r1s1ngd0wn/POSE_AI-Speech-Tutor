// What a parent or child may read when something fails. A 4xx answer carries a message written for the
// user ("Age must be a whole number from 6 to 10."). Anything else (server crash, missing setup, lost
// network, a bug) is technical: it goes to the console and the screen gets a plain sentence.
// Supabase Auth answers in its own words ("Invalid login credentials"); these are the parent-facing versions.
export const AUTH_MESSAGES = {
  invalid_credentials: "Wrong email or password. Please try again.",
  email_not_confirmed: "Please confirm your email first, then log in.",
  user_already_exists: "An account with this email already exists. Please log in instead.",
  weak_password: "Password must be at least 6 characters.",
};

export const LOGOUT_FAILED = "Could not log out. Please check the internet and try again.";

export function friendlyError(err) {
  const message = err?.message;
  if (AUTH_MESSAGES[err?.code]) return AUTH_MESSAGES[err.code];
  if (err?.status >= 400 && err.status < 500 && message && !message.startsWith("request failed")) return message;
  console.error(err);
  if (err?.name === "TypeError") return "Momo can't reach the server. Check the internet and try again.";
  return "Something went wrong. Please try again in a moment.";
}
