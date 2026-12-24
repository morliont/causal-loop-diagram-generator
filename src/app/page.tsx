import type { Metadata } from "next";
import { connection } from "next/server";
import { Workspace } from "@/components/Workspace";
import { publicOrigin } from "@/shared/server";
import { jsonLdPayload, SOFTWARE_APPLICATION_JSON_LD } from "./discoverability";
import { SITE_DESCRIPTION, SITE_NAME, SITE_OPEN_GRAPH } from "./site-metadata";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: { ...SITE_OPEN_GRAPH, url: "/" },
  twitter: { card: "summary", title: SITE_NAME, description: SITE_DESCRIPTION },
};

export default async function Home() {
  // The public origin comes from the environment at request time, not at build time.
  await connection();
  return (
    <>
      {/* Structured data, server-rendered rather than client-only: Next's JSON-LD guide
          renders it from the page component. It is a data block, not executable code, so the
          nonce CSP in src/shared/contentSecurityPolicy.ts does not apply to it. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdPayload(SOFTWARE_APPLICATION_JSON_LD) }}
      />
      <Workspace shareOrigin={publicOrigin()} />
    </>
  );
}
