import { SITE_CONFIG, isPlaceholderValue } from "@/config/site";

export interface LeadReceipt {
  leadId: string;
  filesReceived: number;
  filesNotReceived: string[];
}

export type LeadOutcome =
  | { ok: true; receipt: LeadReceipt }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

const TIMEOUT_MS = 45_000;

/** How else to reach the team. Empty until a real phone or email is set. */
function otherWays(): string {
  const ways = [SITE_CONFIG.PHONE, SITE_CONFIG.EMAIL].filter((v) => !isPlaceholderValue(v));
  return ways.length ? ` You can also reach us at ${ways.join(" or ")}.` : "";
}

const KEPT = "Your answers are still here. Please try again in a few minutes.";

/**
 * Send a form to /api/leads. Success needs an explicit receipt from the server; every other
 * outcome is an error the visitor can see, with their answers left in the form.
 */
export async function submitLead(payload: Record<string, unknown>, files: File[]): Promise<LeadOutcome> {
  const fd = new FormData();
  fd.append("payload", JSON.stringify(payload));
  files.forEach((f) => fd.append("files", f));

  let res: Response;
  try {
    res = await fetch("/api/leads", { method: "POST", body: fd, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return { ok: false, error: `We can’t confirm your request reached us. ${KEPT}${otherWays()}` };
  }

  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.ok && data?.ok === true && typeof data.leadId === "string" && data.leadId) {
    return {
      ok: true,
      receipt: {
        leadId: data.leadId,
        filesReceived: typeof data.filesReceived === "number" ? data.filesReceived : 0,
        filesNotReceived: Array.isArray(data.filesNotReceived) ? data.filesNotReceived.map(String) : [],
      },
    };
  }
  if (res.status === 413) {
    return { ok: false, error: "Those files are too large to send. Remove some and try again. Nothing was sent." };
  }
  // 4xx with a message: something the visitor can correct.
  if (res.status >= 400 && res.status < 500 && typeof data?.error === "string") {
    return { ok: false, error: data.error, fieldErrors: data.fieldErrors as Record<string, string[]> | undefined };
  }
  if (data?.code === "not-delivered") {
    return { ok: false, error: `Your request did not reach our team. ${KEPT}${otherWays()}` };
  }
  return { ok: false, error: `We can’t confirm your request reached us. ${KEPT}${otherWays()}` };
}

/** The two fields every form needs, checked before anything is sent. */
export function checkContact(name: string, email: string): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  if (name.trim().length < 2) errors.name = ["Enter your name."];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = ["Enter an email address we can reply to."];
  return errors;
}
