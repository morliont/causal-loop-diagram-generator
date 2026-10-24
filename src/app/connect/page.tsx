import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { CopyField } from "@/components/CopyField";
import { baseUrl } from "@/shared/server";

export const metadata: Metadata = {
  title: "Connect to Claude · Causal Loop Diagram Generator",
  description: "Add the connector to Claude so it can draw causal loop diagrams for you.",
};

/** The public origin, or undefined when it is not configured. */
function publicOrigin(): string | undefined {
  try {
    return baseUrl();
  } catch {
    return undefined;
  }
}

export default async function Connect() {
  // The public origin comes from the environment at request time, not at build time.
  await connection();
  const origin = publicOrigin();
  return (
    <main className="cld-page">
      <h1>Connect to Claude</h1>
      <p>
        Add this tool to Claude and it can draw causal loop diagrams while you talk. Describe a
        messy, recurring problem; Claude draws the loops in the chat, you open the same diagram here
        to edit it by hand, and Claude carries on from your version. The diagram is stored on this
        site so both of you can see it. See the <Link href="/privacy">privacy page</Link> for what
        is kept.
      </p>

      <h2>Connector URL</h2>
      {origin ? (
        <CopyField value={`${origin}/mcp`} label="Connector URL" />
      ) : (
        <p role="alert">The connector URL is not configured on this server yet.</p>
      )}

      <h2>Claude</h2>
      {/* To be checked against the real Claude UI and plans after the Task 9 spike. */}
      <ol>
        <li>Open Claude and go to Settings, then Connectors.</li>
        <li>Choose to add a custom connector.</li>
        <li>Paste the URL above and save.</li>
        <li>Start a chat and describe a situation you want to understand.</li>
      </ol>
      <p>Custom connectors are available on Claude&rsquo;s paid plans.</p>

      <h2>Other assistants</h2>
      <p>ChatGPT: coming later.</p>
    </main>
  );
}
