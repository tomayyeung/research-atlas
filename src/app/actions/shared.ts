import "server-only";

import { z } from "zod";
import { FigureInputError, UnknownTagTypeError } from "@/lib/data/mutations";
import { ImageValidationError } from "@/lib/images";
import { PdfValidationError } from "@/lib/pdf/extract";

/** Result of a mutation Server Action: errors are messages written for the user. */
export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export const SIGNED_OUT = { ok: false, error: "Your session has ended. Sign in again." } as const;

export const uuid = z.uuid();

/** Turn a thrown error into a user-facing failure; unexpected errors are logged, not shown. */
export function failure(err: unknown, fallback: string): { ok: false; error: string } {
  if (
    err instanceof ImageValidationError ||
    err instanceof UnknownTagTypeError ||
    err instanceof PdfValidationError ||
    err instanceof FigureInputError
  )
    return { ok: false, error: err.message };
  if (err instanceof z.ZodError) return { ok: false, error: err.issues[0]?.message ?? fallback };
  console.error(fallback, err);
  return { ok: false, error: fallback };
}
