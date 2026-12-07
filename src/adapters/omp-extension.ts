// Direct package-level OMP/Pi extension entry (declared in package.json "omp.extensions").
import { findProjectRoot } from "../config.js";
import { buildSessionContext } from "./context.js";

interface OmpExtensionApi {
  on?: (event: string, handler: (...args: unknown[]) => unknown | Promise<unknown>) => void;
  __omniwikiActivated?: boolean;
}

export default function activateOmniWikiExtension(pi: OmpExtensionApi): void {
  if (pi.__omniwikiActivated) return;
  pi.__omniwikiActivated = true;
  const cwd = process.cwd();
  let needsContext = true;

  pi.on?.("session_start", () => {
    needsContext = true;
  });
  pi.on?.("session_compact", () => {
    needsContext = true;
  });
  pi.on?.("before_agent_start", async () => {
    if (!needsContext) return;
    needsContext = false;
    const root = await findProjectRoot(cwd);
    const ctx = await buildSessionContext(root, { format: "plain", compile: true });
    if (!ctx.available) return;
    return {
      message: {
        customType: "omniwiki-context",
        content: ctx.markdown,
        display: false,
      },
    };
  });
}
