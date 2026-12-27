export type ClaimErrorKind =
  | "unsupported"
  | "cancelled"
  | "relayer"
  | "expired"
  | "already_claimed"
  | "invalid_link"
  | "unknown";

export interface ClaimErrorCopy {
  kind: ClaimErrorKind;
  title: string;
  message: string;
  canRetry: boolean;
}

export const CLAIM_ERROR_COPY = {
  unsupported:
    "This browser can't create a passkey. Open this link in Chrome, Safari, or Edge on a device with Face ID, fingerprint, or screen lock.",
  cancelled: "The passkey step was cancelled, so nothing was claimed. Try again when you're ready.",
  relayer:
    "The network hasn't confirmed the claim. If it went through, this page will show it in a moment. If not, try again: a prize can't be claimed twice, and trying costs you nothing.",
  expiredSuffix: "The organizer can reclaim it.",
  alreadyClaimed: "This prize has already been claimed.",
  invalidLink: "This claim link doesn't match this prize.",
  unknown: "Something went wrong before the claim was confirmed. If it went through, this page will show it in a moment. If not, try again.",
} as const;

const WEB_AUTHN_NOT_SUPPORTED = 4003;
const WEB_AUTHN_CANCELLED = 4004;

function errorText(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (error instanceof Error) {
    const context = (error as { context?: Record<string, unknown> }).context;
    return context ? `${error.message} ${JSON.stringify(context)}` : error.message;
  }
  if (typeof error === "object") {
    const e = error as { message?: unknown; context?: unknown; name?: unknown };
    return `${String(e.name ?? "")} ${String(e.message ?? "")} ${JSON.stringify(e.context ?? "")}`;
  }
  return String(error);
}

function errorCode(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "number" ? code : null;
}

function errorName(error: unknown): string {
  if (!error || typeof error !== "object") return "";
  const name = (error as { name?: unknown }).name;
  return typeof name === "string" ? name : "";
}

/**
 * Is this browser/context able to run a WebAuthn passkey ceremony? Both
 * conditions are required: PublicKeyCredential and a secure context.
 */
export function browserSupportsPasskeys(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  if (!window.isSecureContext) return false;
  return typeof window.PublicKeyCredential !== "undefined" && !!navigator.credentials;
}

/**
 * Translate a Smart Account Kit / WebAuthn / relayer / contract failure into
 * plain-word UI copy. Never echoes raw SDK diagnostics (which may include
 * transaction internals) and never includes the claim secret.
 */
export function classifyClaimError(error: unknown, expiredDateText?: string): ClaimErrorCopy {
  const code = errorCode(error);
  const message = errorText(error);
  const lower = message.toLowerCase();
  const name = errorName(error);

  if (
    code === WEB_AUTHN_NOT_SUPPORTED ||
    name === "NotSupportedError" ||
    /webauthn.*not supported|passkey.*not supported|not supported.*webauthn|publickeycredential/.test(lower)
  ) {
    return {
      kind: "unsupported",
      title: "Passkeys aren't available here",
      message: CLAIM_ERROR_COPY.unsupported,
      canRetry: false,
    };
  }

  if (
    code === WEB_AUTHN_CANCELLED ||
    name === "NotAllowedError" ||
    name === "AbortError" ||
    /cancel|timed out or was not allowed|user denied|denied by user/.test(lower)
  ) {
    return {
      kind: "cancelled",
      title: "Passkey step cancelled",
      message: CLAIM_ERROR_COPY.cancelled,
      canRetry: true,
    };
  }

  if (/claim expired|expired/.test(lower) && /claim/.test(lower)) {
    const suffix = expiredDateText ? ` This claim expired on ${expiredDateText}.` : " This claim has expired.";
    return {
      kind: "expired",
      title: "This claim expired",
      message: `${suffix} ${CLAIM_ERROR_COPY.expiredSuffix}`,
      canRetry: false,
    };
  }

  if (/entry not held|already claimed|not held|entry is not a claim/.test(lower)) {
    return {
      kind: "already_claimed",
      title: "This prize can't be claimed again",
      message: CLAIM_ERROR_COPY.alreadyClaimed,
      canRetry: false,
    };
  }

  if (/signature|ed25519|verify|invalid.*proof/.test(lower)) {
    return {
      kind: "invalid_link",
      title: "This claim link isn't valid",
      message: CLAIM_ERROR_COPY.invalidLink,
      canRetry: false,
    };
  }

  if (
    code === 5003 ||
    code === 5004 ||
    name === "SubmissionError" ||
    name === "TypeError" ||
    /failed to fetch|fetch failed|networkerror|network request failed|relayer|timeout|timed out|503|502|429|econn|socket|load failed/.test(lower)
  ) {
    return {
      kind: "relayer",
      title: "Not confirmed",
      message: CLAIM_ERROR_COPY.relayer,
      canRetry: true,
    };
  }

  return {
    kind: "unknown",
    title: "Not confirmed",
    message: CLAIM_ERROR_COPY.unknown,
    canRetry: true,
  };
}
