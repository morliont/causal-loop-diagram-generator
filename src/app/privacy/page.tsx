import type { Metadata } from "next";
import Link from "next/link";

// Dynamically rendered, so the nonce-CSP (src/proxy.ts) can mark this page's scripts.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Privacy · Causal Loop Diagram Generator",
  description: "What this site stores when you use it with Claude, and for how long.",
};

/** Spec §9.4: the facts, in plain text. Keep in step with the "Shared" popover. */
export default function Privacy() {
  return (
    <main className="cld-page">
      <h1>Privacy</h1>
      <p>
        This applies to diagrams made through the Claude connector. A diagram you only draw in this
        site stays in your browser.
      </p>
      <ul>
        <li>
          <strong>What is stored:</strong> the diagram itself. Nothing else about you; there are no
          accounts.
        </li>
        <li>
          <strong>Where:</strong> in an Upstash Redis database in the EU.
        </li>
        <li>
          <strong>Who can see it:</strong> anyone with the link. Treat the link like a secret.
        </li>
        <li>
          <strong>How long:</strong> 90 days after the diagram was last used.
        </li>
        <li>
          <strong>How to remove it:</strong> open the diagram here and use Remove from server in the
          Shared menu. It is deleted at once; your local copy stays.
        </li>
      </ul>
      <p>
        Your conversations stay with Claude. This site only receives the diagram edits, and our logs
        hold, for each tool call, the tool name, whether it worked and the diagram size in bytes,
        plus the hosting provider&rsquo;s request log (path, status code, timing). Never names,
        descriptions or explanations.
      </p>
      <p>
        Visits to this site are counted with Vercel Web Analytics: page, country, browser and
        referrer, without cookies. Diagram links are counted without their id.
      </p>
      <p>
        Product usage is counted with PostHog, hosted in the EU: page views and aggregate usage
        counts including anonymous client-class and a one-way session hash; no personal profiles. It
        sets no cookies: the only thing kept in your browser is an anonymous random ID in local
        storage, which lets repeat visits be counted as one returning visitor. It keeps no raw
        session ids and never receives a diagram link id.
      </p>
      <p>
        <Link href="/connect">Connect to Claude</Link>
      </p>
    </main>
  );
}
