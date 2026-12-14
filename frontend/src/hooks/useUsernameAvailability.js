import { useEffect, useState } from "react";
import {
  checkUsernameAvailability,
  normalizeUsernameInput,
  validateUsernameFormat
} from "../utils/accountSecurity";

/**
 * Tracks debounced username format and server availability state.
 * Status values: "unchanged" | "checking" | "available" | "taken" | "invalid"
 */
export default function useUsernameAvailability(rawUsername, currentUsername = "", enabled = true, excludeUserId = null) {
  const [state, setState] = useState({ status: "unchanged", error: null });

  useEffect(() => {
    if (!enabled) return undefined;

    const clean = normalizeUsernameInput(rawUsername);
    const original = normalizeUsernameInput(currentUsername);

    if (clean && clean === original) {
      setState({ status: "unchanged", error: null });
      return undefined;
    }

    if (!clean && !original) {
      setState({ status: "idle", error: null });
      return undefined;
    }

    const format = validateUsernameFormat(clean);
    if (!format.valid) {
      setState({ status: "invalid", error: format.error });
      return undefined;
    }

    const controller = new AbortController();
    setState({ status: "checking", error: null });

    const timer = setTimeout(async () => {
      try {
        const data = await checkUsernameAvailability(clean, controller.signal, excludeUserId);
        if (controller.signal.aborted) return;
        if (data.available) {
          setState({ status: "available", error: null });
        } else {
          setState({
            status: "taken",
            error: data.error || "This username is already taken."
          });
        }
      } catch (err) {
        if (err?.name === "AbortError" || controller.signal.aborted) return;
        setState({
          status: "invalid",
          error: err?.message || "Could not verify username."
        });
      }
    }, 320);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [rawUsername, currentUsername, enabled, excludeUserId]);

  return state;
}
