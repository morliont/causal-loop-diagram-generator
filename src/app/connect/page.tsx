import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { CopyField } from "@/components/CopyField";
import { pageMetadata } from "@/app/site-metadata";
import { publicOrigin } from "@/shared/server";

export const metadata: Metadata = pageMetadata({
  title: "Connect to Claude",
  description: "Add the connector to Claude so it can draw causal loop diagrams for you.",
  path: "/connect",
});

/** Claude Desktop runs local servers only; mcp-remote bridges to this one. */
function desktopConfig(url: string): string {
  const config = {
    mcpServers: { loops: { command: "npx", args: ["-y", "mcp-remote", url] } },
  };
  return JSON.stringify(config, null, 2);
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
      <ol>
        <li>Open Claude and go to Settings, then Connectors.</li>
        <li>Choose to add a custom connector.</li>
        <li>Paste the URL above and save.</li>
        <li>Start a chat and describe a situation you want to understand.</li>
      </ol>
      <p>
        In a Claude Team or Enterprise organization, only an owner can add custom connectors. Ask
        yours to add it for the team, or use one of the setups below.
      </p>

      {origin && (
        <>
          <h2>Claude Code</h2>
          <p>Run this in a terminal, then start a new Claude Code session:</p>
          <CopyField
            value={`claude mcp add --scope user --transport http loops ${origin}/mcp`}
            label="Claude Code command"
          />

          <h2>Claude Desktop</h2>
          <p>
            Claude Desktop also reads servers from its config file. It needs{" "}
            <a href="https://nodejs.org">Node.js</a> installed.
          </p>
          <ol>
            <li>
              In Claude Desktop, go to Settings, then Developer, and choose Edit Config. This opens{" "}
              <code>claude_desktop_config.json</code>.
            </li>
            <li>
              Add the <code>loops</code> entry below under <code>mcpServers</code> and save.
            </li>
            <li>Quit and reopen Claude Desktop.</li>
          </ol>
          <pre>
            <code>{desktopConfig(`${origin}/mcp`)}</code>
          </pre>
          <p>
            Your organization&rsquo;s settings can still block these servers. The diagram view in
            the chat depends on the app; the link to open the diagram here always works.
          </p>
        </>
      )}

      <h2>Other assistants</h2>
      <p>ChatGPT: coming later.</p>
    </main>
  );
}
